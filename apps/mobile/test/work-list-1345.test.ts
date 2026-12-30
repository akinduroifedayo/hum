import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { importedWorkOf, type WorkOrderStatus } from "@hum/session";
import {
  activeFilters,
  byFinish,
  clockText,
  defaultSort,
  finishDayOf,
  type ListChoice,
  type ListSite,
  rowStateOf,
  runningJobOf,
  startingChoice,
  thirdLineOf,
  withoutFilters,
  withSort,
  workListOf,
  workRowOf,
} from "../src/work-orders/list.ts";
import type { WorkOrderNode } from "../src/work-orders/store.ts";

const NOW = Date.parse("2026-12-23T15:00:00Z");
const NEW_YORK = "America/New_York";

const check = (name: string, met = false) => ({ check: name, met });

function order(over: Record<string, unknown> = {}): WorkOrderNode {
  return {
    id: "w1",
    site_id: "s1",
    code: "WO-1",
    title: "Replace seal",
    status: "approved",
    priority: 3,
    asset_id: null,
    location_id: "p1",
    lead_id: null,
    assignee_ids: [],
    crew_id: null,
    scheduled_day: null,
    shift_id: null,
    scheduled_start_time: null,
    readiness: [],
    finish_by: "2026-12-24T15:00:00Z",
    status_since: "2026-12-20T10:00:00Z",
    created_at: "2026-12-20T10:00:00Z",
    sync: "synced",
    media: null,
    refusal: null,
    ...over,
  } as unknown as WorkOrderNode;
}

const site = (
  orders: WorkOrderNode[],
  over: Partial<ListSite> = {},
): ListSite => ({
  orders,
  assets: [
    { id: "a1", name: "Pump 3", code: "A-0003" },
    {
      id: "a2",
      name: "Filler 1",
      code: "A-0001",
      downtime: { restarted_at: null },
    },
  ],
  places: [{ id: "p1", name: "Line 2" }],
  holds: [],
  schedule: {
    shifts: [],
    crews: [],
    people: [{ id: "me", name: "Sam Rivers" }],
  } as unknown as ListSite["schedule"],
  timeZone: NEW_YORK,
  personId: "me",
  ...over,
});

const choice = (over: Partial<ListChoice> = {}): ListChoice => ({
  ...startingChoice,
  ...over,
});
const ids = (orders: WorkOrderNode[], over?: Partial<ListChoice>) =>
  workListOf(site(orders), choice(over), NOW).rows.map((w) => w.id);

describe("the new work list's order", () => {
  const orders = [
    order({ id: "later", code: "WO-1", title: "C", priority: 1 }),
    order({
      id: "late",
      code: "WO-10",
      title: "B",
      priority: 4,
      finish_by: "2026-12-20T10:00:00Z",
    }),
    order({
      id: "done",
      code: "WO-2",
      title: "A",
      priority: 2,
      status: "complete",
      finish_by: "2026-12-19T10:00:00Z",
    }),
  ];

  it("starts late first, then by finish time, and finished work isn't late", () => {
    assert.deepEqual(ids(orders), ["late", "done", "later"]);
  });

  it("keeps today's open order where finish times are equal", () => {
    const tied = [
      order({ id: "p3", priority: 3 }),
      order({ id: "p1", priority: 1 }),
      order({ id: "p2", priority: 2 }),
    ];
    assert.deepEqual(ids(tied), ["p1", "p2", "p3"]);
    assert.equal(byFinish(NOW)(tied[0] as never, tied[1] as never), 0);
  });

  it("lets a chosen sort win", () => {
    assert.deepEqual(ids(orders, { sort: "priority" }), [
      "later",
      "done",
      "late",
    ]);
    assert.deepEqual(ids(orders, { sort: "title" }), ["done", "late", "later"]);
    assert.deepEqual(ids(orders, { sort: "code" }), ["later", "done", "late"]);
  });

  it("keeps today's order in History", () => {
    const over = (id: string, priority: number, since: string, by: string) =>
      order({
        id,
        priority,
        status: "closed",
        status_since: since,
        finish_by: by,
      });
    const closed = [
      over("old", 2, "2026-12-01T00:00:00Z", "2026-11-01T00:00:00Z"),
      over("new", 2, "2026-12-09T00:00:00Z", "2026-12-08T00:00:00Z"),
      over("first", 1, "2026-11-01T00:00:00Z", "2026-12-30T00:00:00Z"),
    ];
    assert.deepEqual(ids(closed, { tab: "closed" }), ["first", "new", "old"]);
  });
});

describe("the finish day", () => {
  it("is the site's day, not the phone's or UTC's", () => {
    const by = {
      status: "approved",
      finish_by: "2026-12-24T03:00:00Z",
    } as const;
    assert.equal(finishDayOf(by, NEW_YORK, NOW).text, "Wed 23");
    assert.equal(finishDayOf(by, "Asia/Tokyo", NOW).text, "Thu 24");
  });

  it("names its month only when that isn't the site's month now", () => {
    const finish = (finish_by: string, timeZone = NEW_YORK) =>
      finishDayOf({ status: "approved", finish_by }, timeZone, NOW).text;
    const newYear = "2027-01-01T03:00:00Z";
    assert.equal(finish(newYear), "Thu 31");
    assert.equal(finish(newYear, "Asia/Tokyo"), "Fri 1 Jan");
    assert.equal(finish("2027-01-06T17:00:00Z"), "Wed 6 Jan");
    assert.equal(finish("2025-12-23T15:00:00Z"), "Tue 23 Dec");
    // The month turns at the site's midnight, not at UTC's.
    const now = Date.parse("2027-01-01T03:00:00Z");
    const at = (timeZone: string) =>
      finishDayOf(
        { status: "approved", finish_by: "2027-01-06T17:00:00Z" },
        timeZone,
        now,
      ).text;
    assert.equal(at(NEW_YORK), "Wed 6 Jan");
    assert.equal(at("Asia/Tokyo"), "Thu 7");
  });

  it("is said with its month, this month or not", () => {
    const spoken = (finish_by: string) => {
      const w = order({ finish_by });
      return workRowOf(w, site([w]), { now: NOW, plan: false, large: false })
        .spoken;
    };
    assert.match(spoken("2026-12-23T20:00:00Z"), /Wed 23 Dec/);
    assert.match(spoken("2027-01-06T17:00:00Z"), /Wed 6 Jan/);
  });

  it("is late once its time has passed, unless the work is over", () => {
    const late = (status: WorkOrderStatus, finish_by: string) =>
      finishDayOf({ status, finish_by }, NEW_YORK, NOW).late;
    const past = "2026-12-23T14:59:00Z";
    assert.equal(late("approved", past), true);
    assert.equal(late("on_hold", past), true);
    assert.equal(late("approved", "2026-12-23T15:01:00Z"), false);
    for (const over of ["complete", "closed", "cancelled"] as const)
      assert.equal(late(over, past), false);
  });
});

describe("tabs, search and filters", () => {
  const orders = [
    order({ id: "ready", lead_id: "me", asset_id: "a1" }),
    order({
      id: "held",
      readiness: [check("tools_or_contractor_booked")],
      unplanned: true,
    }),
    order({ id: "both", lead_id: "me", unplanned: true }),
    order({ id: "gone", status: "closed" }),
  ];

  it("counts every tab whatever is filtered", () => {
    const list = workListOf(
      site(orders),
      choice({ mine: true, query: "pump" }),
      NOW,
    );
    assert.deepEqual(list.counts, { open: 3, waiting: 1, closed: 1 });
    assert.deepEqual(
      list.rows.map((w) => w.id),
      ["ready"],
    );
  });

  it("keeps only what every filter that is on allows", () => {
    const shown = (over: Partial<ListChoice>) => ids(orders, over).toSorted();
    assert.deepEqual(shown({ mine: true }), ["both", "ready"]);
    assert.deepEqual(shown({ unplanned: true }), ["both", "held"]);
    assert.deepEqual(shown({ mine: true, unplanned: true }), ["both"]);
  });

  it("finds by ID, title, machine and place", () => {
    for (const query of ["wo-1", "seal", "A-0003", "line 2"])
      assert.ok(ids(orders, { query }).includes("ready"), query);
    assert.deepEqual(ids(orders, { query: "gearbox" }), []);
  });

  it("narrows to complete work, with the search, the sort and the tabs", () => {
    const all = [
      ...orders,
      order({ id: "b", code: "WO-8", title: "B belt", status: "complete" }),
      order({ id: "a", code: "WO-9", title: "A belt", status: "complete" }),
    ];
    const shown = (over: Partial<ListChoice>) =>
      ids(all, { complete: true, ...over });
    assert.deepEqual(shown({ sort: "title" }), ["a", "b"]);
    assert.deepEqual(shown({ query: "wo-8" }), ["b"]);
    assert.deepEqual(shown({ tab: "closed" }), []);
    const list = workListOf(site(all), choice({ query: "belt" }), NOW);
    assert.deepEqual([list.complete, list.offers.complete], [2, true]);
    assert.equal(
      workListOf(site(orders), choice(), NOW).offers.complete,
      false,
    );
    assert.equal(
      workListOf(site([]), choice({ complete: true }), NOW).offers.complete,
      true,
      "stays to be taken off",
    );
  });

  it("counts a filter with the search and the other filter on", () => {
    const list = workListOf(site(orders), choice({ unplanned: true }), NOW);
    assert.equal(list.mine, 1);
    assert.equal(list.unplanned, 2);
  });

  it("offers a filter only where it finds something, and never Mine to a guest", () => {
    const offers = (over: Partial<ListSite>, tab: ListChoice["tab"]) =>
      workListOf(site(orders, over), choice({ tab }), NOW).offers;
    assert.deepEqual(offers({}, "open"), {
      mine: true,
      unplanned: true,
      complete: false,
    });
    assert.deepEqual(offers({}, "closed"), {
      mine: false,
      unplanned: false,
      complete: false,
    });
    assert.equal(offers({ guest: true }, "open").mine, false);
  });

  it("names what is on, and takes one away at a time", () => {
    assert.deepEqual(activeFilters(choice({ query: "pump" })), []);
    const all = choice({
      mine: true,
      unplanned: true,
      complete: true,
      sort: "title",
      plan: true,
      query: "pump",
    });
    const on = activeFilters(all);
    assert.deepEqual(
      on.map((f) => f.label),
      [
        "Mine",
        "Unplanned",
        "Complete",
        "Sorted by Title",
        "Plan and readiness",
      ],
    );
    assert.deepEqual(on[0]?.without, { ...all, mine: false });
    assert.deepEqual(on[3]?.without, { ...all, sort: null });
    assert.deepEqual(
      withoutFilters({ ...all, tab: "waiting" }),
      choice({ tab: "waiting", query: "pump" }),
    );
  });

  it("doesn't call a tab's own order a filter", () => {
    assert.equal(defaultSort("waiting"), "finish");
    assert.equal(withSort(choice({ sort: "title" }), "finish").sort, null);
    const history = choice({ tab: "closed" });
    assert.equal(withSort(history, "priority").sort, null);
    assert.equal(withSort(history, "finish").sort, "finish");
    assert.deepEqual(
      activeFilters({ ...choice({ sort: "priority" }), tab: "closed" }),
      [],
    );
  });
});

describe("a row's one state", () => {
  const table: [
    WorkOrderStatus,
    { check: string; met: boolean }[],
    string,
    string,
  ][] = [
    ["on_hold", [check("permit_or_lockout")], "On hold", "amber"],
    ["in_progress", [check("parts_kitted")], "In progress", "focus"],
    ["complete", [check("parts_kitted")], "Complete", "clear"],
    [
      "scheduled",
      [
        check("parts_kitted"),
        check("permit_or_lockout"),
        check("tools_or_contractor_booked"),
      ],
      "Permit +2",
      "amber",
    ],
    ["approved", [check("machine_available")], "Machine", "amber"],
    ["approved", [check("machine_available", true)], "To plan", "quiet"],
    ["cancelled", [check("machine_available")], "Cancelled", "quiet"],
  ];
  for (const [status, readiness, label, tone] of table)
    it(`${status} with ${readiness.length} checks says ${label}`, () => {
      const state = rowStateOf({ status, readiness } as never);
      assert.equal(state.label, label);
      assert.equal(state.tone, tone);
      assert.equal(
        state.icon === "lock",
        label.startsWith("Permit") || status === "cancelled",
      );
    });

  it("draws the unmet check's own icon", () => {
    const icon = (name: string) =>
      rowStateOf({ status: "approved", readiness: [check(name)] } as never)
        .icon;
    assert.deepEqual(
      [
        "permit_or_lockout",
        "parts_kitted",
        "machine_available",
        "tools_or_contractor_booked",
      ].map(icon),
      ["lock", "cube", "machine-access", "vendor"],
    );
  });
});

describe("a row's third line", () => {
  const none = { stopped: false, needsDayAndShift: false, breakIn: false };
  const all = { stopped: true, needsDayAndShift: true, breakIn: true };

  it("is absent with nothing to say, and an unmet check says itself above", () => {
    assert.deepEqual(thirdLineOf(order(), none), []);
    assert.deepEqual(
      thirdLineOf(
        order({ readiness: [check("tools_or_contractor_booked")] }),
        none,
      ),
      [],
    );
  });

  it("puts what needs review first and a change on its way last", () => {
    const keys = (over: Record<string, unknown>) =>
      thirdLineOf(
        order({
          status: "on_hold",
          readiness: [check("tools_or_contractor_booked")],
          unplanned: true,
          ...over,
        }),
        all,
      ).map((item) => item.key);
    const facts = ["check", "stopped", "plan", "breakIn", "unplanned"];
    assert.deepEqual(keys({ sync: "needs_review" }), ["sync", ...facts]);
    assert.deepEqual(keys({ sync: "queued" }), [...facts, "sync"]);
  });

  it("colours warnings and leaves facts quiet", () => {
    const tones = Object.fromEntries(
      thirdLineOf(order({ unplanned: true }), all).map((i) => [i.key, i.tone]),
    );
    assert.deepEqual(tones, {
      stopped: "redline",
      plan: "amber",
      breakIn: "quiet",
      unplanned: "quiet",
    });
  });
});

describe("a row", () => {
  const row = (
    over: Record<string, unknown>,
    at: Partial<ListSite> = {},
    plan = false,
  ) => {
    const w = order(over);
    return workRowOf(w, site([w], at), { now: NOW, plan, large: false });
  };

  it("names the machine, or the place when there is none", () => {
    assert.equal(row({ asset_id: "a1" }).where, "Pump 3");
    assert.equal(row({}).where, "Line 2");
  });

  it("has no priority bars once the work is over", () => {
    assert.equal(row({}).priority, 3);
    assert.equal(row({ status: "closed" }).priority, null);
  });

  it("reads everything out, with the ID, the hold's reason and since when", () => {
    const { spoken, lead } = row(
      {
        status: "on_hold",
        asset_id: "a2",
        lead_id: "me",
        readiness: [check("permit_or_lockout")],
        unplanned: true,
        sync: "queued",
        finish_by: "2026-12-22T15:00:00Z",
      },
      {
        holds: [
          {
            work_order_id: "w2",
            reason: "Another job's",
            started_at: "2026-12-22T14:05:00Z",
            ended_at: null,
          },
          {
            work_order_id: "w1",
            reason: "Waiting for parts",
            started_at: "2026-12-22T14:05:00Z",
            ended_at: null,
          },
        ] as unknown as ListSite["holds"],
        week: { breakIn: new Set(["w1"]) },
      },
    );
    assert.equal(lead, "SR");
    for (const words of [
      "WO-1",
      "Replace seal",
      "Late, finish by Tue 22 Dec",
      "On hold",
      "Waiting for parts, since Tue 22 Dec, 09:05",
      "A-0001",
      "Filler 1",
      "Priority 3",
      "Lead Sam Rivers",
      "Permit",
      "Unplanned",
      "Asset stopped",
      "Break-in work",
    ])
      assert.match(spoken, new RegExp(words, "i"), words);
    assert.doesNotMatch(spoken, /Another job/);
  });

  it("adds the plan's lines only when asked", () => {
    const waiting = {
      lead_id: "me",
      readiness: [check("tools_or_contractor_booked")],
    };
    assert.equal(row(waiting).plan, null);
    const { plan } = row(waiting, {}, true);
    assert.match(plan?.text ?? "", /Sam Rivers/);
    assert.equal(plan?.start?.kind, "warn");
  });
});

describe("the running job", () => {
  const sheet = (running: Record<string, string | null>) => (id: string) => ({
    people: [
      { person_id: "you", running: "2026-12-23T14:00:00Z" },
      { person_id: "me", running: running[id] ?? null },
    ],
  });
  const orders = [
    order({ id: "a", status: "in_progress" }),
    order({ id: "b", status: "in_progress" }),
  ];

  it("is the person's own timer, never another's", () => {
    assert.equal(runningJobOf(orders, "me", sheet({})), null);
    const found = runningJobOf(
      orders,
      "me",
      sheet({ b: "2026-12-23T14:17:42Z" }),
    );
    assert.equal(found?.order.id, "b");
    assert.equal(found?.since, "2026-12-23T14:17:42Z");
  });

  it("is only a job in progress", () => {
    const done = [order({ id: "a", status: "complete" })];
    const timers = sheet({ a: "2026-12-23T14:17:42Z" });
    assert.equal(runningJobOf(done, "me", timers), null);
  });

  it("reads as hours, minutes and seconds", () => {
    assert.equal(clockText(2_538_000), "0:42:18");
    assert.equal(clockText(36_065_999), "10:01:05");
    assert.equal(clockText(-5_000), "0:00:00");
  });
});

describe("the finish day of imported work (#1489)", () => {
  // The day Hum works out by itself, which the file never gave.
  const FALLBACK = "2027-01-04T15:00:00Z";
  const row = (over: Record<string, unknown>, large = false) => {
    const o = order({ finish_by: FALLBACK, ...over });
    const { day, spoken } = workRowOf(o, site([o]), {
      now: NOW,
      plan: false,
      large,
    });
    return [day.text, spoken.match(/(Late, f|F)inish by [^,]+/)?.[0]];
  };
  const old = (days: Record<string, unknown>, closed_there = true) =>
    importedWorkOf({ closed_there, ...days });

  it("shows and says none for finished work whose file gave none", () => {
    for (const large of [false, true])
      for (const over of [
        { status: "closed", imported: old({ completed_on: "2026-09-30" }) },
        { status: "closed", imported: old({}) },
        { status: "closed", imported: old({}, false) },
        { status: "cancelled", imported: old({}, false) },
      ])
        assert.deepEqual(row(over, large), ["", undefined]);
  });

  it("gives the file's own day when it has one", () => {
    assert.deepEqual(
      row({ status: "closed", imported: old({ due: "2026-10-02" }) }),
      ["Fri 2 Oct", "Finish by Fri 2 Oct"],
    );
  });

  it("keeps Hum's finish time on imported work still to do, and on work made in Hum", () => {
    const hums = ["Mon 4 Jan", "Finish by Mon 4 Jan"];
    for (const status of ["approved", "scheduled", "in_progress"])
      assert.deepEqual(row({ status, imported: old({}, false) }), hums);
    for (const status of ["approved", "closed", "cancelled"])
      assert.deepEqual(row({ status }), hums);
  });
});
