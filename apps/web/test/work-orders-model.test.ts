import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Action,
  can,
  defaultPrioritySetting,
  draftChanges,
  draftOf,
  emptyDraft,
  type Role,
  sampleSession,
  siteDayTime,
  siteStepTime,
  type WorkOrder,
  type WorkOrderEvent,
  withWorkType,
} from "@hum/session";
import { workOrdersCopy } from "../src/work-orders-copy.ts";
import {
  activityNote,
  createInput,
  detailAfter,
  finishLine,
  formProblems,
  humPriority,
  mayChangePriority,
  mayEdit,
  mayReopen,
  moveOptions,
  newPriority,
  noReadOf,
  overrideOf,
  priorityChipText,
  priorityHeader,
  queueOf,
  refusalReloads,
  refusalText,
  statusTone,
  togglePriority,
} from "../src/work-orders-model.ts";
import { assertNoBannedTerms } from "./glossary.ts";

let n = 0;
function order(over: Partial<WorkOrder> = {}): WorkOrder {
  n++;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    site_id: "00000000-0000-4000-8000-000000000d02",
    code: `WO-${String(1040 + n)}`,
    asset_id: "00000000-0000-4000-8000-0000000000a1",
    location_id: "00000000-0000-4000-8000-0000000000b1",
    title: `Work ${n}`,
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: 2.5,
    status: "approved",
    status_since: "2026-12-03T15:12:00.000Z",
    urgency: "normal",
    priority: 3,
    priority_overridden: false,
    target_from: "2026-12-01T15:12:00.000Z",
    finish_by: "2026-12-08T15:12:00.000Z",
    readiness: [],
    created_by: "planner",
    created_at: "2026-12-01T15:12:00.000Z",
    version: 1,
    ...over,
  };
}

function event(over: Partial<WorkOrderEvent>): WorkOrderEvent {
  n++;
  return {
    id: `00000000-0000-4000-8000-e${String(n).padStart(11, "0")}`,
    site_id: "00000000-0000-4000-8000-000000000d02",
    work_order_id: "w",
    kind: "created",
    from_status: null,
    to_status: null,
    from_priority: null,
    to_priority: null,
    reason: null,
    role: "Planner",
    company_role: false,
    actor_name: "Priya Nair",
    made_at: null,
    made_offline: false,
    created_at: `2026-12-03T1${n % 10}:00:00.000Z`,
    ...over,
  };
}

const as = (role: Role) => (action: Action) => can(role, action);

describe("the list and queue (144-13, 144-36)", () => {
  it("keeps Closed and Cancelled in their own view, and counts match the views", () => {
    const orders = [
      order({ status: "scheduled", title: "Replace drive belt" }),
      order({ status: "in_progress", title: "Bearing noise" }),
      order({ status: "closed", status_since: "2026-12-04T09:00:00.000Z" }),
      order({ status: "cancelled", status_since: "2026-12-03T09:00:00.000Z" }),
    ];
    const open = queueOf(orders, "open", "");
    assert.deepEqual([open.total, open.open, open.closed], [2, 2, 2]);
    assert.deepEqual(
      open.rows.map((w) => w.title),
      ["Bearing noise", "Replace drive belt"],
    );
    const found = queueOf(orders, "open", "belt");
    assert.deepEqual([found.rows.length, found.total], [1, 2]);
    assert.equal(
      workOrdersCopy.listFooter(found.rows.length, found.total, true),
      "1 of 2 open work orders match · sorted by priority, then newest",
    );
    assert.deepEqual(
      queueOf(orders, "closed", "").rows.map((w) => w.status),
      ["closed", "cancelled"],
    );
  });

  it("counts one work order in the singular, on both views", () => {
    const { listFooter, openCount, closedCount } = workOrdersCopy;
    assert.deepEqual(
      [listFooter(1, 1, true), listFooter(2, 2, true)],
      [
        "1 open work order · sorted by priority, then newest",
        "2 open work orders · sorted by priority, then newest",
      ],
    );
    assert.deepEqual(
      [listFooter(1, 1, false), listFooter(3, 3, false)],
      [
        "1 closed and cancelled work order · latest first",
        "3 closed and cancelled work orders · latest first",
      ],
    );
    assert.equal(
      listFooter(0, 1, false),
      "0 of 1 closed and cancelled work order match · latest first",
    );
    assert.deepEqual(
      [openCount(58), closedCount(1)],
      ["58 open", "1 closed and cancelled"],
    );
  });

  it("says who can reopen in the Close dialog", () => {
    assert.equal(
      workOrdersCopy.closeIntro,
      "Closing locks the work order. If something comes up later, a supervisor, manager or admin can reopen it with a reason.",
    );
  });

  it("draws each status with the design's pill", () => {
    assert.equal(statusTone("scheduled"), "outline");
    assert.equal(statusTone("in_progress"), "cobalt");
    assert.equal(statusTone("on_hold"), "amber");
    assert.equal(statusTone("complete"), "check");
    assert.equal(statusTone("cancelled"), "lock");
    assert.equal(statusTone("closed"), "outline");
  });

  it("dates in the site's time zone, the way the page and stepper show them", () => {
    assert.equal(
      siteDayTime("2026-12-03T15:12:00.000Z", "America/Chicago"),
      "Thu 3 Dec, 09:12",
    );
    assert.equal(
      siteStepTime("2026-12-01T15:12:00.000Z", "America/Chicago"),
      "1 Dec 09:12",
    );
  });
});

describe("a role that can't read work orders", () => {
  it("shows a Requester a plain note naming the site, not a load error", () => {
    const as = (role: Role) => ({ ...sampleSession, rolesAt: { D02: [role] } });
    assert.deepEqual(noReadOf(as("Requester")), {
      title: "No work orders to show",
      body: "Your role at Dallas Plant 02 doesn’t include work orders.",
    });
    for (const role of ["Viewer", "Technician", "Planner"] as const)
      assert.equal(noReadOf(as(role)), null, role);
  });
});

describe("Change status (144-05)", () => {
  it("shows a Planner the forward step, back with a reason and cancel, and asks before the ones that need it", () => {
    assert.deepEqual(
      moveOptions("scheduled", as("Planner")).map((o) => [o.label, o.asks]),
      [
        ["In progress", false],
        ["Back to Planned…", true],
        ["Cancel work order…", true],
      ],
    );
  });

  it("names who closes after Complete", () => {
    assert.equal(
      moveOptions("in_progress", as("Technician"))[0]?.effect,
      "The work is done. A supervisor, manager or admin closes it next.",
    );
  });

  it("hides every move a role may not make", () => {
    assert.deepEqual(
      moveOptions("scheduled", as("Technician")).map((o) => o.label),
      ["In progress"],
    );
    assert.deepEqual(moveOptions("scheduled", as("Viewer")), []);
    assert.deepEqual(moveOptions("approved", as("Manager")), []);
    assert.deepEqual(
      moveOptions("complete", as("Manager")).map((o) => [o.label, o.asks]),
      [["Closed", true]],
    );
    assert.deepEqual(moveOptions("cancelled", as("Supervisor")), []);
  });

  it("offers Reopen on a Closed one only to a Supervisor, Manager or Admin", () => {
    for (const role of ["Supervisor", "Manager", "Admin"] as const)
      assert.ok(mayReopen("closed", as(role)), role);
    for (const role of ["Planner", "Technician"] as const)
      assert.ok(!mayReopen("closed", as(role)), role);
    assert.ok(!mayReopen("cancelled", as("Admin")));
  });

  it("lets only a Planner edit, and never a locked one", () => {
    assert.ok(mayEdit(order(), as("Planner")));
    assert.ok(!mayEdit(order(), as("Supervisor")));
    assert.ok(!mayEdit(order({ status: "closed" }), as("Planner")));
  });

  it("says plainly why Hum refused a move", () => {
    assert.equal(
      refusalText({ error: "work_order_status_changed" }, "WO-1042", "planned"),
      "Someone moved WO-1042 since you opened it. It’s Planned now.",
    );
    assert.equal(
      refusalText({ error: "work_order_locked" }, "WO-1042", null),
      "WO-1042 is locked. Nothing was changed.",
    );
    assert.equal(
      refusalText({ error: "no_connection" }, "WO-1042", null),
      workOrdersCopy.noConnectionNote,
    );
  });
});

describe("a failed refresh keeps the saved copy (144-39, 144-40)", () => {
  it("keeps what Hum last answered and says how old it is", () => {
    const detail = { work_order: order(), events: [], media: [] };
    const loaded = detailAfter(
      undefined,
      { ok: true, value: detail },
      "2026-12-03T14:12:00.000Z",
    );
    const failed = detailAfter(
      loaded,
      { ok: false, error: { error: "no_connection" } },
      "2026-12-03T14:20:00.000Z",
    );
    assert.equal(failed.kind, "stale");
    assert.equal(
      failed.kind === "stale" && failed.at,
      "2026-12-03T14:12:00.000Z",
    );
    assert.equal(
      detailAfter(
        undefined,
        { ok: false, error: { error: "server_error", status: 500 } },
        "t",
      ).kind,
      "failed",
    );
    assert.equal(
      detailAfter(loaded, { ok: false, error: { error: "not_found" } }, "t")
        .kind,
      "failed",
    );
  });
});

describe("New work order (144-04)", () => {
  it("asks for the asset or location, a title and hours it can read", () => {
    assert.deepEqual(Object.keys(formProblems(emptyDraft(), false)), [
      "place",
      "urgency",
      "title",
    ]);
    assert.deepEqual(
      formProblems(
        emptyDraft({
          on: "location",
          location_id: "l",
          title: "Roof",
          hours: "x",
          urgency: "low",
        }),
        false,
      ),
      { hours: workOrdersCopy.hoursProblem },
    );
    assert.deepEqual(
      createInput(
        emptyDraft({
          on: "asset",
          asset_id: "a",
          location_id: "l",
          title: "  Replace belt ",
          hours: "2,5",
          description: "  ",
          urgency: "high",
        }),
        "id",
        2,
      ),
      {
        id: "id",
        asset_id: "a",
        location_id: null,
        title: "Replace belt",
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 2.5,
        urgency: "high",
      },
    );
  });

  it("keeps a sub-type only while it sits under the work type", () => {
    const subs = [
      { id: "belts", work_type: "corrective" as const },
      { id: "guards", work_type: "safety" as const },
    ];
    const form = emptyDraft({ sub_type_id: "belts" });
    assert.equal(withWorkType(form, "safety", subs).sub_type_id, null);
    assert.equal(withWorkType(form, "corrective", subs).sub_type_id, "belts");
  });

  it("edits send only the fields the person changed", () => {
    const w = order({ title: "Replace belt", estimated_hours: 2 });
    assert.deepEqual(draftChanges(draftOf(w), w), {});
    assert.deepEqual(
      draftChanges({ ...draftOf(w), hours: "3", title: "Replace belt" }, w),
      { estimated_hours: 3 },
    );
  });
});

describe("priority (WO rule 6, #156)", () => {
  const setting = defaultPrioritySetting;
  const critA = {
    id: "a",
    criticality: { safety: 5, production: 2, quality: 1, repairCost: 1 },
  };
  const unscored = { id: "u", criticality: null };

  it("sorts open work by priority, filters by the chosen levels and counts each level", () => {
    const orders = [
      order({ priority: 3, title: "Lube route" }),
      order({ priority: 1, title: "Air leak" }),
      order({ priority: 4, title: "Paint guard" }),
      order({ priority: 1, title: "Seal heater" }),
    ];
    const all = queueOf(orders, "open", "");
    assert.deepEqual(
      all.rows.map((w) => w.title),
      ["Seal heater", "Air leak", "Lube route", "Paint guard"],
    );
    assert.deepEqual(all.byPriority, { 1: 2, 2: 0, 3: 1, 4: 1 });
    const chosen = togglePriority(togglePriority([], 4), 1);
    assert.deepEqual(chosen, [1, 4]);
    assert.deepEqual(
      queueOf(orders, "open", "", chosen).rows.map((w) => w.priority),
      [1, 1, 4],
    );
    assert.equal(queueOf(orders, "open", "", chosen).total, 4);
    assert.equal(priorityChipText([]), "Priority");
    assert.equal(priorityChipText([4, 1]), "Priority: 1, 4");
    assert.deepEqual(togglePriority(chosen, 1), [4]);
  });

  it("puts the chip and Finish by in the header, in the site's time", () => {
    assert.deepEqual(
      priorityHeader(
        { priority: 2, finish_by: "2026-12-04T16:52:00.000Z" },
        "America/Chicago",
      ),
      { chip: "Priority 2", finish: "Finish by Fri 4 Dec, 10:52" },
    );
  });

  it("gives a new work order no priority until its place and urgency are chosen", () => {
    const form = emptyDraft({ on: "asset", asset_id: "a" });
    assert.equal(newPriority(form, [critA], setting), null);
    assert.equal(
      newPriority({ ...form, urgency: "normal", asset_id: null }, [], setting),
      null,
    );
  });

  it("works priority out from the asset's criticality and the urgency, and says how", () => {
    const made = newPriority(
      emptyDraft({ on: "asset", asset_id: "a", urgency: "normal" }),
      [critA],
      setting,
    );
    assert.deepEqual(made, {
      given: 2,
      card: {
        priority: 2,
        within: "Finish within 24 hours",
        rule: "Crit A with Normal urgency gives Priority 2.",
      },
    });
  });

  it("treats an unscored asset and a bare location as Crit C", () => {
    const asset = newPriority(
      emptyDraft({ on: "asset", asset_id: "u", urgency: "high" }),
      [unscored],
      setting,
    );
    const place = newPriority(
      emptyDraft({ on: "location", location_id: "l", urgency: "high" }),
      [],
      setting,
    );
    assert.equal(
      asset?.card.rule,
      "Crit C with High urgency gives Priority 2.",
    );
    assert.equal(
      place?.card.rule,
      "Crit C with High urgency gives Priority 2.",
    );
  });

  it("asks a reason for an override and sends it with the create", () => {
    const form = emptyDraft({
      on: "location",
      location_id: "l",
      title: "Roof drain",
      urgency: "low",
      priority: 2,
    });
    const made = newPriority(form, [], setting);
    assert.equal(made?.given, 4);
    assert.deepEqual(made?.card, {
      priority: 2,
      within: "Finish within 24 hours",
      rule: "Crit C with Low urgency gives Priority 4.",
    });
    assert.deepEqual(overrideOf(4, 2, 4), {
      heading: "Priority changed from 4 to 2",
      useGiven: 4,
    });
    assert.deepEqual(formProblems(form, false, 4), {
      reason: workOrdersCopy.reasonBlank,
    });
    const reasoned = { ...form, priority_reason: "Roof leaks over the MCC" };
    assert.deepEqual(formProblems(reasoned, false, 4), {});
    assert.deepEqual(createInput(reasoned, "id", 4).override, {
      priority: 2,
      reason: "Roof leaks over the MCC",
    });
    assert.equal(
      createInput({ ...reasoned, priority: 4 }, "id", 4).override,
      undefined,
    );
  });

  it("offers Hum's own level back, even after an earlier override", () => {
    const overridden = order({ priority: 3, priority_overridden: true });
    const detail = {
      work_order: overridden,
      events: [
        event({ kind: "created", to_priority: 2 }),
        event({ kind: "priority_changed", from_priority: 2, to_priority: 3 }),
      ],
      media: [],
    };
    assert.equal(humPriority(detail), 2);
    assert.equal(overrideOf(3, 3, 2), null);
    assert.deepEqual(overrideOf(3, 4, 2), {
      heading: "Priority changed from 3 to 4",
      useGiven: 2,
    });
    assert.deepEqual(overrideOf(3, 2, 2), {
      heading: "Priority changed from 3 to 2",
      useGiven: null,
    });
    assert.equal(
      humPriority({ ...detail, events: [] }),
      null,
      "an override with no history can't name Hum's level",
    );
    assert.equal(
      humPriority({
        work_order: order({ priority: 4 }),
        events: [],
        media: [],
      }),
      4,
    );
  });

  it("gives the new Finish by from when it was created, and says when it has passed", () => {
    const w = order({ target_from: "2026-12-03T16:52:00.000Z" });
    const zone = "America/Chicago";
    const at = new Date("2026-12-04T12:00:00.000Z");
    assert.deepEqual(finishLine(w, setting.targets, 2, zone, at), {
      text: "Finish by Fri 4 Dec, 10:52 · 24 hours from when it was created.",
      past: false,
    });
    assert.equal(finishLine(w, setting.targets, 1, zone, at).past, true);
  });

  it("lets only a Planner change the priority, and never on Closed or Cancelled work", () => {
    assert.ok(mayChangePriority(order(), as("Planner")));
    for (const role of [
      "Supervisor",
      "Manager",
      "Admin",
      "Technician",
    ] as const)
      assert.ok(!mayChangePriority(order(), as(role)), role);
    for (const status of ["closed", "cancelled"] as const)
      assert.ok(!mayChangePriority(order({ status }), as("Planner")), status);
  });

  it("reloads and says so when someone changed the priority first", () => {
    const refused = { error: "work_order_priority_changed" } as const;
    assert.equal(
      refusalText(refused, "WO-1048", null),
      "Someone changed the priority of WO-1048 since you opened it. Nothing was changed.",
    );
    assert.ok(refusalReloads(refused));
  });

  it("notes Hum's level under a Priority changed entry only", () => {
    assert.equal(activityNote("Priority changed", 2), "Hum gave Priority 2");
    assert.equal(activityNote("Status changed", 2), null);
    assert.equal(activityNote("Priority changed", null), null);
  });
});

describe("words", () => {
  it("keep out the words the glossary bans", () => {
    const texts = Object.values(workOrdersCopy).flatMap((v) =>
      typeof v === "string"
        ? [v]
        : typeof v === "function"
          ? [(v as (...a: unknown[]) => string)("WO-1042", "planned")]
          : Object.values(v).map((x) =>
              typeof x === "function"
                ? (x as (...a: unknown[]) => string)("WO-1042", "planned")
                : String(x),
            ),
    );
    assertNoBannedTerms(texts);
  });
});
