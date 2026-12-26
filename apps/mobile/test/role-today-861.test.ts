import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  type Action,
  can,
  type Role,
  type Session,
  type SiteRequest,
  type WorkOrder,
  weekRangeLabel,
} from "@hum/session";
import type { LocalRecord } from "@hum/sync/device";
import {
  liftOf,
  pendingText,
  type RoleSection,
  type RoleTodayInput,
  roleTodayOf,
  weekAsChart,
  weekOf,
} from "../src/home/role-today.ts";
import { shownLinkedStatus } from "../src/requests/linked.ts";

// Today by role (#861, DESIGN.md *Phone Today by role*): which groups a
// person's Home shows, in what order and state, from data the phone holds.

const ME = "a0000000-0000-4000-8000-000000000001";
const ASH = "a0000000-0000-4000-8000-000000000002";
const BEA = "a0000000-0000-4000-8000-000000000003";
const CAL = "a0000000-0000-4000-8000-000000000004";
const TZ = "America/Chicago";
const SITE = "5a1e0000-0000-4000-8000-0000000000f1";
// Thursday 3 December 2026, midday at the site; the week runs Mon 30 Nov to Sun 6 Dec.
const NOW = new Date("2026-12-03T18:00:00.000Z");
const TODAY = "2026-12-03";

function session(roles: Role[], guest = false): Session {
  return {
    person: { name: "Rowan Pike", initials: "RP" },
    sites: [
      {
        id: "5a1e0000-0000-4000-8000-0000000000f1",
        code: "F01",
        name: "Sample Plant",
        time_zone: TZ,
        currency: "USD",
      },
    ],
    rolesAt: { F01: roles },
    currentSiteCode: "F01",
    companyRole: null,
    ...(guest && { guest: { ends_on: "2026-12-31" } }),
  };
}

function order(id: string, over: Partial<WorkOrder> = {}): WorkOrder {
  return {
    id,
    site_id: "5a1e0000-0000-4000-8000-0000000000f1",
    code: `WO-${id}`,
    asset_id: null,
    location_id: "l1",
    title: `Pump check ${id}`,
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: 1,
    status: "scheduled",
    status_since: "2026-12-01T08:00:00.000Z",
    urgency: "normal",
    priority: 3,
    priority_overridden: false,
    target_from: "2026-12-01T08:00:00.000Z",
    finish_by: "2027-01-10T14:00:00.000Z",
    readiness: [],
    created_by: ME,
    created_at: "2026-12-01T08:00:00.000Z",
    version: 1,
    lead_id: null,
    assignee_ids: [],
    crew_id: null,
    scheduled_day: TODAY,
    scheduled_shift_id: "s1",
    scheduled_start_time: null,
    ...over,
  } as WorkOrder;
}

function request(
  id: string,
  state: SiteRequest["state"],
  created_at: string,
  over: Partial<SiteRequest> = {},
): SiteRequest {
  return {
    id,
    site_id: "5a1e0000-0000-4000-8000-0000000000f1",
    asset_id: null,
    location_id: "l1",
    description: `Leak by door ${id}`,
    state,
    work_order_id: null,
    reject_reason: null,
    decided_at: null,
    decided_by: "a0000000-0000-4000-8000-0000000000aa",
    decided_by_name: "Sam Quill",
    created_at,
    created_by: ME,
    photos: [],
    ...over,
  };
}

function input(
  roles: Role[],
  over: Partial<RoleTodayInput> = {},
): RoleTodayInput {
  const shown = session(roles);
  return {
    shown,
    guest: false,
    personId: ME,
    siteName: "Sample Plant",
    timeZone: TZ,
    now: NOW,
    may: (action: Action) => roles.some((role) => can(role, action)),
    sync: { syncedAt: NOW.getTime() - 60_000, online: true, syncError: false },
    workOrders: {
      orders: [],
      schedule: {
        shifts: [
          {
            id: "s1",
            site_id: "5a1e0000-0000-4000-8000-0000000000f1",
            name: "Day shift",
          } as never,
        ],
        crews: [
          {
            id: "c1",
            site_id: "5a1e0000-0000-4000-8000-0000000000f1",
            name: "Line 2 crew",
            shift_id: "s1",
            member_ids: [ME, ASH, BEA, CAL],
            archived_at: null,
            version: 1,
          },
        ],
        people: [
          { id: ME, name: "Rowan Pike", roles: ["Supervisor"], active: true },
          { id: ASH, name: "Ash Moreno", roles: ["Technician"], active: true },
          { id: BEA, name: "Bea Lund", roles: ["Technician"], active: true },
          { id: CAL, name: "Cal Ines", roles: ["Technician"], active: true },
        ],
      },
      crewTime: () => ({ running: new Map(), unsettled: new Set() }),
      flagged: () => null,
    },
    requests: null,
    ...over,
  };
}

function work(): NonNullable<RoleTodayInput["workOrders"]> {
  const base = input([]).workOrders;
  assert.ok(base);
  return base;
}

const noUnread: ReadonlySet<string> = new Set();
const noRequests = { list: [], unread: noUnread };
const kinds = (sections: readonly RoleSection[]) => sections.map((s) => s.kind);
function section<K extends RoleSection["kind"]>(
  sections: readonly RoleSection[],
  kind: K,
): Extract<RoleSection, { kind: K }> {
  const found = sections.find((s) => s.kind === kind);
  assert.ok(found, `no ${kind} section`);
  return found as Extract<RoleSection, { kind: K }>;
}

describe("who gets which Today", () => {
  it("leaves Technician, Viewer, Admin and a guest on their Home", () => {
    assert.equal(roleTodayOf(input(["Technician"])).frame, "plate");
    assert.equal(roleTodayOf(input(["Viewer"])).frame, "existing");
    assert.equal(roleTodayOf(input(["Admin"])).frame, "existing");
    const guest = roleTodayOf({
      ...input(["Supervisor"]),
      shown: session(["Supervisor"], true),
      guest: true,
    });
    assert.equal(guest.frame, "plate");
    assert.deepEqual(guest.sections, []);
  });

  it("keeps Manager and Storekeeper on their existing content under the frame", () => {
    for (const [role, own] of [
      ["Manager", "site"],
      ["Storekeeper", "stores"],
    ] as const) {
      const today = roleTodayOf(input([role]));
      assert.equal(today.frame, "role");
      assert.deepEqual(kinds(today.sections), [own, "existing"]);
      assert.deepEqual(today.facts, ["Sample Plant", "Thu 3 Dec"]);
    }
  });

  it("shows each group once, in DESIGN.md's order, for mixed duties", () => {
    const today = roleTodayOf(
      input(["Requester", "Planner", "Supervisor", "Manager", "Storekeeper"], {
        requests: { ...noRequests, linked: () => null, opens: true },
      }),
    );
    assert.deepEqual(kinds(today.sections), [
      "site",
      "crew",
      "week",
      "stores",
      "requests",
      "review",
      "existing",
    ]);
    assert.equal(new Set(kinds(today.sections)).size, today.sections.length);
    // My requests has its own group, so the entry under the title goes.
    assert.equal(today.entry, false);
  });

  it("puts a Technician-Supervisor's groups under the plate", () => {
    const today = roleTodayOf(input(["Technician", "Supervisor"]));
    assert.equal(today.frame, "plate");
    assert.deepEqual(kinds(today.sections), ["crew", "review"]);
  });

  it("names site, period, shift and personal scope once each", () => {
    assert.deepEqual(roleTodayOf(input(["Planner"])).facts, [
      "Sample Plant",
      weekRangeLabel("2026-11-30"),
    ]);
    assert.deepEqual(roleTodayOf(input(["Supervisor"])).facts, [
      "Sample Plant",
      "Thu 3 Dec",
      "Day shift",
    ]);
    assert.deepEqual(
      roleTodayOf(
        input(["Requester"], {
          requests: { ...noRequests, linked: () => null, opens: true },
        }),
      ).facts,
      ["Sample Plant", "My requests"],
    );
  });
});

describe("scope changes", () => {
  it("changes the key and drops the group when a permission goes", () => {
    const orders = [order("1", { status: "complete" })];
    const before = roleTodayOf(
      input(["Supervisor"], {
        workOrders: { ...work(), orders },
      }),
    );
    assert.equal(section(before.sections, "review").rows.length, 1);
    const revoked = roleTodayOf(
      input(["Supervisor"], {
        workOrders: { ...work(), orders },
        may: (action) =>
          action !== "closeWorkOrders" &&
          action !== "settleAnyConflict" &&
          action !== "readSiteRecords" &&
          can("Supervisor", action),
      }),
    );
    assert.notEqual(revoked.key, before.key);
    assert.deepEqual(revoked.sections, []);
    assert.doesNotMatch(JSON.stringify(revoked), /WO-1|Pump check/);
  });

  it("changes the key on a site or person change", () => {
    const here = roleTodayOf(input(["Planner"]));
    const there = roleTodayOf({
      ...input(["Planner"]),
      shown: {
        ...session([]),
        rolesAt: { F01: [], F02: ["Planner"] },
        currentSiteCode: "F02",
      },
    });
    const other = roleTodayOf({ ...input(["Planner"]), personId: ASH });
    assert.notEqual(here.key, there.key);
    assert.notEqual(here.key, other.key);
  });
});

describe("Requester: My requests", () => {
  // The restricted projection a Requester-only phone pulls, read through the
  // same decision as the request's page.
  const projected = { "wo-a": "scheduled", "wo-m": "closed" } as const;
  const store = {
    confirmedRecords: (table: string): LocalRecord[] =>
      table === "request_work_order"
        ? Object.entries(projected).map(([id, status]) => ({
            table,
            id,
            site_id: SITE,
            version: 1,
            field_versions: {},
            data: { id, status },
          }))
        : [],
  };
  const linked: NonNullable<RoleTodayInput["requests"]>["linked"] = (
    request,
    fresh,
  ) =>
    shownLinkedStatus(store, request, {
      fresh,
      readsSite: false,
      siteId: SITE,
    });
  const list = [
    request("s", "sent", "2026-12-03T15:00:00.000Z"),
    request("a", "approved", "2026-12-02T15:00:00.000Z", {
      work_order_id: "wo-a",
    }),
    request("m", "merged", "2026-12-01T15:00:00.000Z", {
      work_order_id: "wo-m",
    }),
    request("r", "rejected", "2026-11-20T15:00:00.000Z", {
      reject_reason: "The light is on a dimmer.",
    }),
    request("x", "approved", "2026-11-19T15:00:00.000Z", {
      work_order_id: "gone",
    }),
  ];
  const mine = (over: Partial<RoleTodayInput> = {}) =>
    section(
      roleTodayOf(
        input(["Requester"], {
          workOrders: null,
          requests: { list, unread: noUnread, linked, opens: true },
          ...over,
        }),
      ).sections,
      "requests",
    );

  it("groups the last 3 site days and earlier, newest first", () => {
    const groups = mine().groups;
    assert.deepEqual(
      groups.map((g) => [g.title, g.rows.map((r) => r.id)]),
      [
        ["Last 3 days", ["s", "a", "m"]],
        ["Earlier", ["r", "x"]],
      ],
    );
  });

  it("reads all four states, the linked status and the public reason", () => {
    const rows = mine().groups.flatMap((g) => g.rows);
    const by = new Map(rows.map((r) => [r.id, r]));
    assert.equal(by.get("s")?.stateText, "Sent");
    assert.equal(by.get("s")?.extra, null);
    assert.equal(by.get("a")?.extra, "Work order status: Scheduled");
    assert.equal(by.get("m")?.extra, "Work order status: Closed");
    assert.equal(by.get("r")?.stateText, "Rejected");
    assert.equal(by.get("r")?.extra, "The light is on a dimmer.");
    // A link the phone can't confirm shows no line.
    assert.equal(by.get("x")?.extra, null);
    assert.equal(
      by.get("a")?.label,
      "Leak by door a. Approved · Wed 2 Dec. Work order status: Scheduled",
    );
  });

  it("never names the work order or who worked on it", () => {
    const text = JSON.stringify(mine());
    assert.doesNotMatch(text, /wo-a|wo-m|WO-|Sam Quill/);
  });

  it("drops linked statuses when access can't be checked", () => {
    const offline = mine({
      sync: {
        syncedAt: NOW.getTime() - 60_000,
        online: false,
        syncError: false,
      },
    });
    const rows = offline.groups.flatMap((g) => g.rows);
    assert.equal(offline.state, "offline-cached");
    assert.ok(rows.every((r) => !r.extra?.startsWith("Work order status")));
    assert.equal(
      rows.find((r) => r.id === "r")?.extra,
      "The light is on a dimmer.",
    );
    const failed = mine({
      sync: { syncedAt: NOW.getTime(), online: true, syncError: true },
    }).groups.flatMap((g) => g.rows);
    assert.ok(failed.every((r) => !r.extra?.startsWith("Work order status")));
  });

  it("is quiet when none are Sent, keeping the decisions under it", () => {
    const decided = mine({
      requests: {
        list: list.filter((r) => r.state !== "sent"),
        unread: noUnread,
        linked,
        opens: true,
      },
    });
    assert.equal(decided.state, "quiet");
    assert.equal(decided.quiet, "No requests waiting for review");
    assert.equal(decided.groups.flatMap((g) => g.rows).length, 4);
  });

  it("says where requests appear with no history, with no check", () => {
    const none = mine({ requests: { ...noRequests, linked, opens: true } });
    assert.equal(none.quiet, null);
    assert.equal(none.firstUse, "Your sent requests appear here.");
  });

  it("marks, counts and filters unread updates in date order (#1309)", () => {
    const requests = {
      list,
      unread: new Set(["r", "a", "not-mine"]),
      linked,
      opens: true,
    };
    const all = mine({ requests });
    assert.equal(all.unread, 2);
    assert.deepEqual(
      all.groups.flatMap((g) => g.rows.map((r) => [r.id, r.unread])),
      [
        ["s", false],
        ["a", true],
        ["m", false],
        ["r", true],
        ["x", false],
      ],
    );
    const filtered = mine({ requests: { ...requests, filter: "unread" } });
    assert.equal(filtered.unread, 2);
    assert.deepEqual(
      filtered.groups.map((g) => [g.id, g.rows.map((r) => r.id)]),
      [
        ["recent", ["a"]],
        ["earlier", ["r"]],
      ],
    );
    const read = mine({
      requests: { ...requests, unread: noUnread, filter: "unread" },
    });
    assert.deepEqual([read.groups, read.unread], [[], 0]);
    assert.equal(read.firstUse, null);
  });

  it("is a Requester's whole Home, and goes when the role does (#1309)", () => {
    const requests = { list, unread: new Set(["a"]), linked, opens: true };
    const home = roleTodayOf(
      input(["Requester"], { workOrders: null, requests }),
    );
    assert.deepEqual(kinds(home.sections), ["requests"]);
    assert.equal(home.frame, "role");
    const ended = roleTodayOf(input([], { workOrders: null, requests }));
    assert.notEqual(ended.key, home.key);
    assert.deepEqual(ended.sections, []);
  });

  it("needs a place to open the request", () => {
    const today = roleTodayOf(
      input(["Requester"], {
        workOrders: null,
        requests: { list, unread: noUnread, linked, opens: false },
      }),
    );
    assert.deepEqual(today.sections, []);
  });
});

describe("Supervisor: crew and review", () => {
  const orders = [order("7", { status: "in_progress" })];
  const crew = (over: Partial<RoleTodayInput> = {}) =>
    section(
      roleTodayOf(
        input(["Supervisor"], {
          workOrders: {
            ...work(),
            orders,
            crewTime: () => ({
              running: new Map([[ASH, "7"]]),
              unsettled: new Set(),
            }),
          },
          ...over,
        }),
      ).sections,
      "crew",
    );

  it("shows the running work order or a confirmed Free", () => {
    const members = crew().crews[0]?.members ?? [];
    const by = new Map(members.map((m) => [m.id, m]));
    assert.equal(by.get(ASH)?.statusText, "WO-7");
    assert.deepEqual(by.get(ASH)?.status, {
      kind: "working",
      orderId: "7",
      code: "WO-7",
    });
    assert.equal(by.get(BEA)?.statusText, "Free");
    assert.equal(by.get(BEA)?.initial, "B");
  });

  it("never infers Free before a pull or from a saved copy offline", () => {
    for (const sync of [
      { syncedAt: null, online: true, syncError: false },
      { syncedAt: NOW.getTime(), online: false, syncError: false },
      { syncedAt: NOW.getTime(), online: true, syncError: true },
    ]) {
      const members = crew({ sync }).crews[0]?.members ?? [];
      assert.ok(members.every((m) => m.statusText === "Status unavailable"));
    }
  });

  it("never infers Free without the time entries behind it", () => {
    // `work_order_time` syncs only to people who may start work.
    const members =
      crew({
        may: (action) =>
          action !== "startAndCompleteWork" && can("Supervisor", action),
      }).crews[0]?.members ?? [];
    assert.equal(members.length, 4);
    assert.ok(members.every((m) => m.status.kind === "unknown"));
    assert.ok(members.every((m) => m.statusText === "Status unavailable"));
  });

  it("withholds Free and the work order from anyone with a queued change", () => {
    const members =
      crew({
        workOrders: {
          ...work(),
          orders,
          crewTime: () => ({
            running: new Map([[ASH, "7"]]),
            unsettled: new Set([ASH, BEA]),
          }),
        },
      }).crews[0]?.members ?? [];
    const by = new Map(members.map((m) => [m.id, m.status.kind]));
    assert.equal(by.get(ASH), "unknown");
    assert.equal(by.get(BEA), "unknown");
    assert.equal(by.get(CAL), "free");
  });

  it("never infers Free without confirmed crew time", () => {
    const members =
      crew({ workOrders: { ...work(), orders, crewTime: null } }).crews[0]
        ?.members ?? [];
    assert.ok(members.every((m) => m.status.kind === "unknown"));
  });

  it("omits the strip for a person on no crew", () => {
    const today = roleTodayOf({ ...input(["Supervisor"]), personId: "nobody" });
    assert.deepEqual(kinds(today.sections), ["review"]);
  });

  it("lists completed and flagged work to review, or says none", () => {
    const today = roleTodayOf(
      input(["Supervisor"], {
        workOrders: {
          ...work(),
          orders: [
            order("1", {
              status: "complete",
              status_since: "2026-12-02T08:00:00Z",
            }),
            order("2", {
              status: "in_progress",
              status_since: "2026-12-01T08:00:00Z",
            }),
            order("3"),
          ],
          flagged: (id) => (id === "2" ? "late" : null),
        },
      }),
    );
    const review = section(today.sections, "review");
    assert.deepEqual(
      review.rows.map((r) => [r.code, r.reason]),
      [
        ["WO-2", "Late entry"],
        ["WO-1", "Complete"],
      ],
    );
    const clear = section(
      roleTodayOf(input(["Supervisor"])).sections,
      "review",
    );
    assert.equal(clear.state, "quiet");
    assert.equal(clear.quiet, "No work orders to review");
  });

  it("names work held only for a count's approval Awaiting approval, not Late entry (#1121)", () => {
    const today = roleTodayOf(
      input(["Supervisor"], {
        workOrders: {
          ...work(),
          orders: [order("1"), order("2")],
          flagged: (id) => (id === "1" ? "approval" : "late"),
        },
      }),
    );
    assert.deepEqual(
      section(today.sections, "review")
        .rows.map((r) => [r.code, r.reason])
        .sort(),
      [
        ["WO-1", "Awaiting approval"],
        ["WO-2", "Late entry"],
      ],
    );
  });
});

describe("Admin: work to review", () => {
  const orders = [order("1", { status: "complete" }), order("2")];
  const home = (roles: Role[], over: Partial<RoleTodayInput> = {}) =>
    roleTodayOf(input(roles, { workOrders: { ...work(), orders }, ...over }));

  it("starts an Admin's own Home with it, or says none", () => {
    const today = home(["Admin"]);
    assert.equal(today.frame, "existing");
    assert.deepEqual(kinds(today.sections), ["review"]);
    const review = section(today.sections, "review");
    assert.deepEqual(
      review.rows.map((r) => [r.code, r.reason]),
      [["WO-1", "Complete"]],
    );
    assert.equal(review.filled, true);
    assert.equal(today.lift, "approval");
    const quiet = roleTodayOf(input(["Admin"]));
    assert.equal(
      section(quiet.sections, "review").quiet,
      "No work orders to review",
    );
    assert.equal(quiet.lift, null);
  });

  it("lists it once beside other duties, and gives way to running work", () => {
    assert.deepEqual(kinds(home(["Admin", "Supervisor"]).sections), [
      "crew",
      "review",
    ]);
    const running = home(["Admin", "Technician"], {
      plateInProgress: true,
      plateFilled: true,
    });
    assert.equal(running.frame, "plate");
    assert.equal(running.lift, "personalWork");
    assert.equal(section(running.sections, "review").filled, false);
  });

  it("lifts nothing from a saved copy", () => {
    const offline = home(["Admin"], {
      sync: { syncedAt: NOW.getTime(), online: false, syncError: false },
    });
    assert.equal(section(offline.sections, "review").state, "offline-cached");
    assert.equal(offline.lift, null);
  });

  it("goes with the right to read, close or settle, and never shows a guest", () => {
    for (const lost of [
      home(["Admin"], { may: () => false }),
      home(["Admin"], { may: (action) => action === "readSiteRecords" }),
      home(["Admin"], { shown: session(["Admin"], true), guest: true }),
      home(["Viewer"]),
      home(["Technician"]),
    ]) {
      assert.deepEqual(lost.sections, []);
      assert.doesNotMatch(JSON.stringify(lost), /WO-1|Pump check/);
    }
  });
});

describe("Planner: the week", () => {
  const unmet = [
    { check: "parts_kitted", met: false },
  ] as WorkOrder["readiness"];

  it("keeps prior shifts separate from the weekly readiness count", () => {
    const week = weekOf(
      [
        order("night", { scheduled_day: "2026-11-29", readiness: unmet }),
        order("mon", { scheduled_day: "2026-11-30", readiness: unmet }),
        order("done", { scheduled_day: "2026-11-29", status: "complete" }),
      ],
      TODAY,
    );
    assert.equal(week.total, 1);
    assert.equal(week.days[0]?.notReady, 1);
    assert.equal(week.notReady, 1);
    assert.deepEqual(
      week.earlier.map((r) => r.id),
      ["night"],
    );
    assert.deepEqual(
      week.affected.map((r) => r.id),
      ["mon"],
    );
    assert.equal(
      weekOf([order("night", { scheduled_day: "2026-11-29" })], TODAY).quiet,
      null,
    );
  });
  it("labels every day, including zero, and the total", () => {
    const week = weekOf(
      [order("1", { scheduled_day: "2026-12-04" }), order("2")],
      TODAY,
    );
    assert.deepEqual(
      week.days.map((d) => [d.short, d.count]),
      [
        ["Mon", 0],
        ["Tue", 0],
        ["Wed", 0],
        ["Thu", 1],
        ["Fri", 1],
        ["Sat", 0],
        ["Sun", 0],
      ],
    );
    assert.equal(week.footer, "2 work orders · None late");
    assert.equal(
      weekOf([order("1", { scheduled_day: "2026-12-04" })], TODAY).footer,
      "1 work order · None late",
    );
    assert.equal(week.quiet, "All work orders are ready");
  });

  it("says each day row's status with its icon and colour, not in the facts", () => {
    const row = weekOf([order("1", { status: "in_progress" })], TODAY)
      .days.flatMap((d) => d.rows)
      .at(0);
    assert.deepEqual(row?.facts, []);
    assert.equal(row?.status?.label, "In progress");
    assert.equal(row?.status?.tone, "focus");
    assert.match(row?.label ?? "", /In progress/);
  });

  it("names a day's unready work and lists late and unready work first", () => {
    const week = weekOf(
      [
        order("late", {
          scheduled_day: "2026-11-30",
          scheduled_start_time: "07:00",
        }),
        order("f1", { scheduled_day: "2026-12-04", readiness: unmet }),
        order("f2", { scheduled_day: "2026-12-04", readiness: unmet }),
        order("f3", { scheduled_day: "2026-12-04" }),
        order("done", { scheduled_day: "2026-12-04", status: "complete" }),
        order("sat", {
          scheduled_day: "2026-12-05",
          scheduled_start_time: "08:30",
        }),
      ],
      TODAY,
    );
    assert.deepEqual(week.exceptions, ["Friday · 2 of 4 not ready"]);
    assert.equal(week.notReady, 2);
    assert.match(week.affected[1]?.label ?? "", /Fri 4 Dec/);
    assert.deepEqual(
      week.affected.map((r) => [r.id, r.day, r.time, r.waits]),
      [
        ["late", null, "07:00", ["Scheduled Mon 30 Nov"]],
        ["f1", "Fri 4 Dec", null, ["Not ready · Parts kitted"]],
        ["f2", "Fri 4 Dec", null, ["Not ready · Parts kitted"]],
      ],
    );
    assert.deepEqual(
      week.later.map((d) => [d.label, d.rows.map((r) => r.id)]),
      [
        ["Fri 4 Dec", ["f3"]],
        ["Sat 5 Dec", ["sat"]],
      ],
    );
    assert.equal(week.quiet, null);
    // `late` is still Scheduled on Monday: the footer drops `None late`.
    assert.equal(week.footer, "6 work orders");
    assert.deepEqual(
      week.days[4]?.rows.map((row) => row.id),
      ["f1", "f2", "f3", "done"],
    );
    assert.equal(week.days[4]?.rows.length, week.days[4]?.count);
    assert.deepEqual(week.days[2]?.rows, []);
    assert.match(week.days[4]?.spoken ?? "", /Fri 4 Dec, 4, Friday · 2 of 4/);
  });

  it("says when nothing is scheduled this week", () => {
    assert.equal(weekOf([], TODAY).quiet, "No work orders scheduled this week");
  });

  it("falls back to seven rows at large text or when columns would collide", () => {
    assert.equal(weekAsChart({ width: 335, fontScale: 1, largest: 6 }), true);
    assert.equal(
      weekAsChart({ width: 335, fontScale: 1.5, largest: 6 }),
      false,
    );
    assert.equal(weekAsChart({ width: 160, fontScale: 1, largest: 6 }), false);
    assert.equal(
      weekAsChart({ width: 320, fontScale: 1.3, largest: 1200 }),
      false,
    );
  });
});

describe("states", () => {
  const states = (sync: RoleTodayInput["sync"]) =>
    roleTodayOf(input(["Planner", "Supervisor"], { sync })).sections.map((s) =>
      "state" in s ? s.state : null,
    );

  it("loads, fails or waits for a connection with no saved copy", () => {
    assert.deepEqual(
      states({ syncedAt: null, online: true, syncError: false }),
      ["loading", "loading", "loading"],
    );
    assert.deepEqual(
      states({ syncedAt: null, online: true, syncError: true }),
      ["error", "error", "error"],
    );
    assert.deepEqual(
      states({ syncedAt: null, online: false, syncError: false }),
      ["unavailable", "unavailable", "unavailable"],
    );
  });

  it("says what couldn't load, with Try again online or Connect offline", () => {
    assert.deepEqual(pendingText("requests", "error"), {
      title: "Couldn’t load requests",
      body: null,
      retry: true,
    });
    assert.deepEqual(pendingText("crew", "unavailable"), {
      title: "Couldn’t load crew status",
      body: "Connect to Hum to load crew status.",
      retry: false,
    });
    for (const kind of ["week", "review"] as const) {
      assert.equal(
        pendingText(kind, "error")?.title,
        "Couldn’t load work orders",
      );
      assert.equal(
        pendingText(kind, "unavailable")?.body,
        "Connect to Hum to load work orders.",
      );
    }
    for (const state of [
      "loading",
      "ready",
      "quiet",
      "offline-cached",
    ] as const)
      assert.equal(pendingText("week", state), null);
  });

  it("draws no quiet line for a group that hasn't loaded", () => {
    const today = roleTodayOf(
      input(["Planner", "Supervisor"], {
        sync: { syncedAt: null, online: true, syncError: true },
      }),
    );
    assert.equal(section(today.sections, "week").week, null);
    assert.equal(section(today.sections, "review").quiet, null);
  });

  it("is quiet only after a successful load", () => {
    assert.deepEqual(
      states({ syncedAt: NOW.getTime(), online: true, syncError: false }),
      ["ready", "quiet", "quiet"],
    );
  });
});

describe("what leads", () => {
  it("puts personal work first, then by DESIGN.md's order", () => {
    assert.equal(
      liftOf(["approval", "personalWork", "stockout"]),
      "personalWork",
    );
    assert.equal(liftOf(["approval", "stockout"]), "stockout");
    assert.equal(liftOf([]), null);
  });

  it("leads with the plate only while its work is in progress", () => {
    assert.equal(
      roleTodayOf(
        input(["Technician", "Supervisor"], { plateInProgress: true }),
      ).lift,
      "personalWork",
    );
    assert.equal(roleTodayOf(input(["Technician", "Supervisor"])).lift, null);
    assert.equal(
      roleTodayOf(input(["Planner"], { plateInProgress: true })).lift,
      null,
    );
  });
});

describe("a request row opens over Home", () => {
  const source = (file: string) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

  it("pushes My requests on that request, Requests tab or not", () => {
    const shell = source("shell/PhoneShell.tsx");
    const open = shell.match(/onOpenRequest: \(id: string\) => \{[^}]*\}/);
    assert.ok(open, "onOpenRequest");
    assert.match(open[0], /setMyRequestFrom\(id\)/);
    assert.match(open[0], /setMyRequestsSite\(site\.id\)/);
    assert.doesNotMatch(open[0], /selectTab/);
    assert.match(
      shell,
      /const visibleMyRequests =\s*tab === "home" && myRequestsSite === site\.id && ownRequests/,
    );
    assert.match(
      shell,
      /<MyRequests[^>]*initial=\{myRequestFrom \?\? undefined\}/,
    );
  });

  it("goes back from that request to Home, not the list", () => {
    const page = source("requests/MyRequests.tsx");
    assert.match(
      page,
      /const leaves = active !== undefined && active\.request\.id === initial;/,
    );
    assert.match(
      page,
      /active && !leaves \? setOpened\(null\) : onClose\?\.\(\)/,
    );
    assert.match(page, /active && !leaves\s*\? words\.title/);
  });
});
