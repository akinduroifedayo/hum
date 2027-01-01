import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  type Action,
  can,
  defaultPrioritySetting,
  draftChanges,
  draftOf,
  emptyDraft,
  emptyPlan,
  planOf,
  type Role,
  readinessOf,
  type SiteShift,
  sampleSession,
  siteDayTime,
  siteStepTime,
  type WorkOrder,
  type WorkOrderDetail,
  type WorkOrderEvent,
  type WorkOrdersView,
  withWorkType,
} from "@hum/session";
import { closeOutCopy as copy } from "../src/close-out-copy.ts";
import { unansweredSave } from "../src/close-out-model.ts";
import { readinessRows } from "../src/readiness-model.ts";
import {
  createWorkOrdersApi,
  parseWorkOrderError,
} from "../src/work-orders-api.ts";
import { workOrdersCopy } from "../src/work-orders-copy.ts";
import {
  activityNote,
  backIntroOf,
  createInput,
  defaultOrderDisplay,
  detailAfter,
  estimatedCostFact,
  finishLine,
  formProblems,
  humPriority,
  initialQueue,
  listAfter,
  listPlanCells,
  mayChangePriority,
  mayEdit,
  mayForOrder,
  mayPlan,
  mayReopen,
  moveOpensPlan,
  moveOptions,
  newerInList,
  newPriority,
  nextOrderSort,
  noReadOf,
  offShiftReason,
  optionalOrderColumns,
  orderGroupValue,
  overrideOf,
  planBlock,
  planBody,
  planContractors,
  planErrors,
  planFacts,
  planPeople,
  planSteps,
  priorityChipText,
  priorityHeader,
  queueOf,
  refusalReloads,
  refusalText,
  shiftChoices,
  shiftPatternHelp,
  statusTone,
  toggleOrderColumn,
  toggleOrderGroup,
  togglePriority,
  withLead,
  withOrder,
  workOrdersEmptyOf,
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
    ...emptyPlan,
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

it("recognizes parts refusals instead of treating a 400 as an unanswered save", async () => {
  const send = (status: number, body: unknown) =>
    createWorkOrdersApi(async () =>
      Response.json(body, { status }),
    ).editCloseOut("job", { parts_used: [{ name: "Ring", quantity: 0 }] });
  const uncertain = await send(500, {});
  assert.ok(!uncertain.ok);
  assert.equal(unansweredSave(uncertain.error), true);
  for (const [problem, message] of [
    ["quantity", copy.quantity],
    ["part_name_blank", copy.partBlank],
    ["too_many_parts", copy.tooManyParts],
    ["too_long", copy.partLong],
  ] as const) {
    const body = { error: "invalid", field: "parts_used", problem };
    const result = await send(400, body);
    assert.ok(!result.ok);
    const refusal = result.error;
    assert.equal(unansweredSave(refusal), false);
    assert.deepEqual(refusal, body);
    assert.equal(refusalText(refusal, "WO-1042", null), message);
  }
  assert.equal(
    parseWorkOrderError({
      error: "invalid",
      field: "parts_used",
      problem: "unknown",
    }),
    null,
  );
});

describe("the list and queue (144-13, 144-36)", () => {
  it("loads the Break-in markers with the same list used by local search", async () => {
    const belt = order({ title: "Replace drive belt" });
    const pump = order({ title: "Reseal pump" });
    const raw = {
      work_orders: [belt, pump],
      sub_types: [],
      priority_setting: defaultPrioritySetting,
      break_in_work_order_ids: [belt.id],
    };
    const requests: string[] = [];
    const api = createWorkOrdersApi(async (input) => {
      requests.push(String(input));
      return Response.json(raw);
    });
    const answer = await api.list(belt.site_id);
    assert.ok(answer.ok);
    const markers = new Set(answer.value.break_in_work_order_ids);
    const found = queueOf(answer.value.work_orders, "open", "belt");
    assert.deepEqual(
      found.rows.map((row) => row.id),
      [belt.id],
    );
    assert.ok(markers.has(belt.id));
    assert.equal(markers.has(pump.id), false);
    assert.deepEqual(requests, [
      `/api/sites/${belt.site_id}/work-orders?break_in=1`,
    ]);
  });

  it("accepts an older site list that omitted the Break-in projection", async () => {
    const belt = order({ title: "Replace drive belt" });
    const api = createWorkOrdersApi(async () =>
      Response.json({
        work_orders: [belt],
        sub_types: [],
        priority_setting: defaultPrioritySetting,
      }),
    );
    const answer = await api.list(belt.site_id);
    assert.ok(answer.ok);
    assert.equal(answer.value.break_in_work_order_ids, undefined);
  });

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
      "1 of 2 open work orders match · sorted by priority, then day",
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
        "1 open work order · sorted by priority, then day",
        "2 open work orders · sorted by priority, then day",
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
    assert.equal(statusTone("in_progress"), "focus");
    assert.equal(statusTone("on_hold"), "amber");
    assert.equal(statusTone("complete"), "clear");
    assert.equal(statusTone("cancelled"), "neutral");
    assert.equal(statusTone("closed"), "neutral");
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
      title: "Your role at Dallas Plant 02 doesn’t include work orders.",
      body: "Ask an Admin for a role that reads site records.",
    });
    for (const role of ["Viewer", "Technician", "Planner"] as const)
      assert.equal(noReadOf(as(role)), null, role);
  });

  it("gives them one line, who can help and the way to Home (#1345)", () => {
    const read = (file: string) =>
      readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    assert.match(
      read("work-orders/WorkOrdersPage.tsx"),
      /<main className="shell-sheet is-washed wo-no-access">\s*<h1 [^>]*>\{noRead\.title\}<\/h1>\s*<p [^>]*>\{noRead\.body\}<\/p>\s*<button\s+type="button"\s+className="hum-btn hum-btn--primary"\s+onClick=\{onHome\}\s*>\s*\{t\("web\.orderPage\.goHome"\)\}\s*<\/button>\s*<\/main>/,
    );
    assert.match(
      read("shell/Shell.tsx"),
      /<WorkOrdersPage\s[\s\S]{0,400}?onHome=\{returnHome\}/,
    );
    // One sheet and no list beside it, so it takes the page's full width.
    assert.match(
      read("work-orders.css"),
      /\.shell:not\(\.is-compact\):has\(> \.wo-no-access\)[^{]*\{\s*grid-template-columns: var\(--dock-width\) minmax\(0, 1fr\);/,
    );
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
    assert.match(
      refusalText(
        { error: "work_order_checkpoints_undecided" },
        "WO-1042",
        null,
      ),
      /^Every checkpoint needs a done, or a skip with a reason/,
    );
  });
});

describe("a failed refresh keeps the saved copy (144-39, 144-40)", () => {
  const detail = {
    work_order: order(),
    events: [],
    media: [],
    holds: [],
    time: [],
    late_time: [],
    closeout: null,
    late_closeout: [],
  };
  it("is read again when the list holds a newer version", () => {
    const at = (version: number) => ({ ...order(), version });
    const opened = detailAfter(
      undefined,
      { ok: true, value: { ...detail, work_order: at(3) } },
      "t",
    );
    assert.equal(newerInList(opened, at(4))?.version, 4);
    assert.equal(newerInList(opened, at(3)), null);
    assert.equal(newerInList(undefined, at(4)), null);
  });
  it("keeps request photos across writes only for the same order until the next read", () => {
    const withPhoto = { ...detail, request_photo_ids: ["original"] };
    const loaded = detailAfter(undefined, { ok: true, value: withPhoto }, "t");
    const saved = detailAfter(loaded, { ok: true, value: detail }, "t", true);
    assert.equal(saved.kind, "loaded");
    assert.deepEqual(saved.detail.request_photo_ids, ["original"]);
    const next = detailAfter(saved, { ok: true, value: detail }, "t");
    assert.equal(next.kind, "loaded");
    assert.equal(next.detail.request_photo_ids, undefined);
    const other = detailAfter(
      saved,
      {
        ok: true,
        value: {
          ...detail,
          work_order: { ...detail.work_order, id: "another" },
        },
      },
      "t",
      true,
    );
    assert.equal(other.kind, "loaded");
    assert.equal(other.detail.request_photo_ids, undefined);
  });
  it("keeps an approval through an answer that doesn't say, until one does", () => {
    const held = { state: "held" } as const;
    const { approval: _, ...silent } = detail.work_order;
    const answer = (approval?: typeof held | null): WorkOrderDetail => ({
      ...detail,
      work_order: { ...silent, ...(approval !== undefined && { approval }) },
    });
    const shown = (state: ReturnType<typeof detailAfter>) =>
      state.kind === "loaded" ? state.detail.work_order.approval : "none";
    const known = detailAfter(
      undefined,
      { ok: true, value: answer(held) },
      "t",
    );
    const kept = detailAfter(known, { ok: true, value: answer() }, "t", true);
    assert.deepEqual(shown(kept), held);
    const released = detailAfter(kept, { ok: true, value: answer(null) }, "t");
    assert.equal(shown(released), null);

    const list = (approval?: typeof held | null) =>
      ({ work_orders: [answer(approval).work_order] }) as WorkOrdersView;
    const first = (view: WorkOrdersView) => view.work_orders[0]?.approval;
    assert.deepEqual(first(listAfter(list(held), list())), held);
    assert.equal(first(listAfter(list(held), list(null))), null);
    assert.equal(first(listAfter(null, list())), undefined);
    assert.deepEqual(first(withOrder(list(held), answer().work_order)), held);
    assert.equal(first(withOrder(list(held), answer(null).work_order)), null);
  });
  it("keeps what Hum last answered and says how old it is", () => {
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

  it("says what a crew size and labour hours take, before and after sending (#1251)", () => {
    const form = emptyDraft({
      on: "location",
      location_id: "l",
      title: "Roof",
      urgency: "low",
      headcount: "1.5",
      labour_override: "0",
    });
    const crewSize = "Give the crew size as a whole number, 1 to 999.";
    const labour =
      "Give the labour hours as a number from 0.01 to 9999, like 7.5, or leave them blank.";
    assert.deepEqual(formProblems(form, false), {
      headcount: crewSize,
      labour_override: labour,
    });
    for (const [field, problem, said] of [
      ["planned_headcount", "not_headcount", crewSize],
      ["labour_hours_override", "not_hours", labour],
    ] as const) {
      const refused = parseWorkOrderError({ error: "invalid", field, problem });
      assert.ok(refused);
      assert.equal(refusalText(refused, "WO-1042", null), said);
    }
    assert.partialDeepStrictEqual(
      createInput(
        { ...form, headcount: "3", labour_override: "7.5" },
        "id",
        null,
      ),
      { planned_headcount: 3, labour_hours_override: 7.5 },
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
      holds: [],
      time: [],
      late_time: [],
      closeout: null,
      late_closeout: [],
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
        holds: [],
        time: [],
        late_time: [],
        closeout: null,
        late_closeout: [],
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

describe("assignment and scheduling (#157; WO rules 7 and 8, #144 Plan block)", () => {
  const DANA = "00000000-0000-4000-8000-00000000da0a";
  const MARCO = "00000000-0000-4000-8000-00000000a1c0";
  const AHMED = "00000000-0000-4000-8000-00000000a4ed";
  const PRIYA = "00000000-0000-4000-8000-00000000b41a";
  const CREW_A = "00000000-0000-4000-8000-0000000c0e0a";
  const CREW_B = "00000000-0000-4000-8000-0000000c0e0b";
  const dayShift: SiteShift = {
    id: "00000000-0000-4000-8000-0000000000d1",
    site_id: "00000000-0000-4000-8000-000000000d02",
    name: "Day shift",
    start_time: "06:00",
    end_time: "14:00",
    rotation_kind: "weekly",
    days_of_week: [1, 2, 3, 4, 5],
    cycle_pattern: null,
    effective_on: "2026-11-30",
    archived_at: null,
    version: 1,
  };
  const nightShift: SiteShift = {
    ...dayShift,
    id: "00000000-0000-4000-8000-0000000000e1",
    name: "Night shift",
    start_time: "18:00",
    end_time: "06:00",
    rotation_kind: "cycle",
    days_of_week: null,
    cycle_pattern: [true, true, true, true, false, false, false, false],
    effective_on: "2026-12-01",
  };
  const people = [
    {
      id: DANA,
      name: "Dana Reyes",
      roles: ["Technician" as const],
      active: true,
    },
    {
      id: MARCO,
      name: "Marco Vélez",
      roles: ["Team lead" as const],
      active: true,
    },
    {
      id: AHMED,
      name: "Ahmed Siddiqui",
      roles: ["Technician" as const],
      active: true,
    },
    {
      id: PRIYA,
      name: "Priya Nair",
      roles: ["Planner" as const],
      active: true,
    },
  ];
  const crewA = {
    id: CREW_A,
    site_id: dayShift.site_id,
    name: "Crew A",
    shift_id: dayShift.id,
    member_ids: [AHMED],
    archived_at: null,
    version: 1,
  };
  const crews = [crewA];
  const view = { shifts: [dayShift, nightShift], crews, people };

  it("shows the Plan block's four columns, and plain values with nothing planned", () => {
    const planned = order({
      estimated_hours: 2.5,
      planned_headcount: 4,
      lead_id: DANA,
      assignee_ids: [MARCO],
      crew_id: CREW_A,
      scheduled_day: "2026-12-03",
      scheduled_shift_id: dayShift.id,
    });
    assert.deepEqual(planBlock(planned, view), {
      dayAndShift: "Thu 3 Dec · Day shift",
      needsDayAndShift: false,
      shiftLine: "06:00–14:00 · start time not set",
      hours: "2.5 h",
      crewSize: "4",
      labour: "10 h",
      lead: "Dana Reyes",
      with: "Marco Vélez, Crew: Crew A",
    });
    assert.equal(
      planBlock({ ...planned, scheduled_start_time: "07:30" }, view).shiftLine,
      "06:00–14:00 · starts 07:30",
    );
    const costs = [undefined, null, 0, 4850, 438.27].map((estimated_cost) =>
      estimatedCostFact(order({ estimated_cost }), "USD"),
    );
    assert.deepEqual(costs, ["None", "None", "$0", "$4,850", "$438.27"]);
    assert.deepEqual(planBlock(order({ estimated_hours: null }), view), {
      dayAndShift: "Not scheduled",
      needsDayAndShift: false,
      shiftLine: null,
      hours: "Not set",
      crewSize: "Not set",
      labour: "Needs a duration and crew size",
      lead: "No lead yet",
      with: "Nobody else yet",
    });
    assert.deepEqual(listPlanCells(order(), view), {
      dayAndShift: "Not scheduled",
      lead: "No lead yet",
    });
  });

  it("tells the Planner the picked shift's pattern under Shift", () => {
    assert.equal(
      shiftPatternHelp(dayShift.id, view.shifts),
      "Day shift works Mon–Fri, 06:00–14:00",
    );
    assert.equal(
      shiftPatternHelp(nightShift.id, view.shifts),
      "Night shift works 4 on / 4 off from Tue 1 Dec, 18:00–06:00 next day",
    );
    assert.equal(
      shiftPatternHelp(dayShift.id, [
        { ...dayShift, days_of_week: [1, 2, 3, 4, 5, 6, 7] },
      ]),
      "Day shift works every day, 06:00–14:00",
    );
    assert.equal(shiftPatternHelp(null, view.shifts), null);
  });

  it("names the runs the picked shift works either side of a day it's off", () => {
    assert.equal(
      offShiftReason(dayShift.id, "2026-12-06", view.shifts),
      "Day shift is off on Sun 6 Dec. It works Mon 30 Nov – Fri 4 and Mon 7 – Fri 11.",
    );
    assert.equal(
      offShiftReason(nightShift.id, "2026-12-05", view.shifts),
      "Night shift is off on Sat 5 Dec. It works Tue 1 – Fri 4 and Wed 9 – Sat 12.",
    );
    assert.equal(offShiftReason(dayShift.id, "2026-12-09", view.shifts), null);
    assert.equal(
      offShiftReason(nightShift.id, "2026-12-07", view.shifts),
      "Night shift is off on Mon 7 Dec. It works Tue 1 – Fri 4 and Wed 9 – Sat 12.",
    );
    const archived = { ...nightShift, archived_at: "2026-12-01T00:00:00Z" };
    assert.equal(offShiftReason(archived.id, "2026-12-07", [archived]), null);
    const choices = shiftChoices(view.shifts, "2026-12-07");
    assert.deepEqual(
      [choices.working.map((s) => s.name), choices.off.map((s) => s.name)],
      [["Day shift"], ["Night shift"]],
    );
  });

  it("blocks Save until the day and shift go together, and keeps the lead off the others", () => {
    const base = { ...emptyPlan };
    assert.deepEqual(
      planErrors({ ...base, scheduled_day: "2026-12-03" }, view.shifts),
      { shift: "Pick a shift for this day." },
    );
    assert.deepEqual(
      planErrors({ ...base, scheduled_shift_id: dayShift.id }, view.shifts),
      { day: "Pick a day for this shift." },
    );
    assert.deepEqual(
      planErrors({ ...base, scheduled_start_time: "07:30" }, view.shifts),
      { start: "Choose a day and shift before a start time." },
    );
    const withMarco = { ...base, assignee_ids: [MARCO, DANA] };
    assert.deepEqual(withLead(withMarco, DANA).assignee_ids, [MARCO]);
  });

  it("shows an archived shift or crew on the plan at once, before the off-day check", () => {
    const gone = "2026-12-01T00:00:00Z";
    const shifts = [{ ...nightShift, archived_at: gone }, dayShift];
    const oldCrews = [{ ...crewA, archived_at: gone }];
    const plan = {
      ...emptyPlan,
      crew_id: CREW_A,
      scheduled_day: "2026-12-07",
      scheduled_shift_id: nightShift.id,
    };
    const both = {
      crew: "This crew was archived. Pick another.",
      shift: "This shift was archived. Pick another.",
    };
    assert.deepEqual(planFacts(plan, shifts, oldCrews), both);
    assert.deepEqual(planErrors(plan, shifts, "scheduled", oldCrews), both);
    const changedLead = { ...plan, lead_id: DANA };
    assert.deepEqual(
      planFacts(changedLead, shifts, oldCrews, { changedFrom: plan }),
      {},
    );
    assert.deepEqual(
      planErrors(changedLead, shifts, "scheduled", oldCrews, {
        changedFrom: plan,
      }),
      {},
    );
    assert.deepEqual(
      planFacts({ ...plan, scheduled_day: "2026-12-08" }, shifts, oldCrews, {
        changedFrom: plan,
      }),
      { shift: "This shift was archived. Pick another." },
    );
    assert.deepEqual(
      planFacts(
        { ...plan, crew_id: CREW_B },
        shifts,
        [...oldCrews, { ...crewA, id: CREW_B, archived_at: gone }],
        { changedFrom: plan },
      ),
      { crew: "This crew was archived. Pick another." },
    );
    assert.deepEqual(planFacts(plan, view.shifts, crews), {
      shift:
        "Night shift is off on Mon 7 Dec. It works Tue 1 – Fri 4 and Wed 9 – Sat 12.",
    });
    assert.deepEqual(
      planFacts(changedLead, view.shifts, crews, { changedFrom: plan }),
      {},
    );
    assert.deepEqual(planFacts(emptyPlan, view.shifts, crews), {});
  });

  it("keeps people on the plan who no longer work here, marked, so they can be taken off", () => {
    const LEFT = "00000000-0000-4000-8000-0000000000ff";
    const list = [
      ...people.slice(0, 3),
      {
        id: PRIYA,
        name: "Priya Nair",
        roles: ["Technician" as const],
        active: false,
      },
    ];
    const picked = planPeople(list, {
      lead_id: PRIYA,
      assignee_ids: [MARCO, LEFT, PRIYA],
    });
    assert.deepEqual(
      picked.map((p) => [p.name, p.gone]),
      [
        ["Ahmed Siddiqui", false],
        ["Dana Reyes", false],
        ["Marco Vélez", false],
        ["Priya Nair", true],
        ["No longer at this site", true],
      ],
    );
    assert.deepEqual(
      planPeople(list, { lead_id: null, assignee_ids: [] }).map((p) => p.name),
      ["Ahmed Siddiqui", "Dana Reyes", "Marco Vélez"],
    );
  });

  it("lists contractor guests apart, never as a technician or lead (#176)", () => {
    const KAI = "00000000-0000-4000-8000-00000000ca10";
    const LEE = "00000000-0000-4000-8000-00000000ca11";
    const list = [
      ...people.slice(0, 1),
      {
        id: KAI,
        name: "Kai Brandt",
        roles: [],
        active: true,
        guest: true as const,
      },
      {
        id: LEE,
        name: "Lee Okoro",
        roles: [],
        active: false,
        guest: true as const,
      },
    ];
    const plan = { lead_id: null, assignee_ids: [KAI, LEE] };
    assert.ok(
      !planPeople(list, plan).some((p) => p.id === KAI || p.id === LEE),
    );
    assert.deepEqual(
      planContractors(list, plan).map((p) => [p.name, p.gone]),
      [
        ["Kai Brandt", false],
        ["Lee Okoro", true],
      ],
    );
    assert.deepEqual(
      planContractors(list, { assignee_ids: [] }).map((p) => p.name),
      ["Kai Brandt"],
    );
  });

  it("sends only the plan fields that changed", () => {
    const was = order({ lead_id: DANA, assignee_ids: [MARCO] });
    assert.deepEqual(
      planBody(
        {
          ...emptyPlan,
          lead_id: DANA,
          assignee_ids: [MARCO],
          scheduled_day: "2026-12-03",
          scheduled_shift_id: dayShift.id,
        },
        was,
      ),
      { scheduled_day: "2026-12-03", scheduled_shift_id: dayShift.id },
    );
  });

  it("lets only a Planner plan, on open work", () => {
    assert.equal(mayPlan(order(), as("Planner")), true);
    assert.equal(mayPlan(order(), as("Supervisor")), false);
    assert.equal(mayPlan(order({ status: "closed" }), as("Planner")), false);
  });

  it("hides Start from someone not on assigned work, and keeps it for its people and a Supervisor", () => {
    const assigned = order({ status: "scheduled", lead_id: DANA });
    const kinds = (who: string, role: Role) =>
      moveOptions(
        "scheduled",
        mayForOrder(
          assigned,
          as(role),
          { personId: who, roles: [role] },
          crews,
        ),
      ).map((o) => o.kind);
    assert.ok(!kinds(MARCO, "Technician").includes("start"));
    assert.ok(kinds(DANA, "Technician").includes("start"));
    assert.ok(kinds(MARCO, "Supervisor").includes("start"));
    const open = order({ status: "scheduled" });
    assert.ok(
      moveOptions(
        "scheduled",
        mayForOrder(
          open,
          as("Technician"),
          { personId: MARCO, roles: ["Technician"] },
          crews,
        ),
      )
        .map((o) => o.kind)
        .includes("start"),
      "unassigned work stays open to every role that starts work",
    );
  });

  it("hides Mark met on Permit or lockout from a Technician not on assigned work (#159)", () => {
    const assigned = order({
      status: "scheduled",
      lead_id: DANA,
      readiness: [
        {
          check: "permit_or_lockout",
          met: false,
          note: null,
          applied_by_name: "Pat Planner",
          applied_by_role: "Planner",
          applied_at: "2026-12-06T08:00:00.000Z",
          marked_by: null,
          marked_by_name: null,
          marked_by_role: null,
          marked_at: null,
        },
      ],
    });
    const action = (who: string, role: Role) =>
      readinessRows(
        assigned,
        mayForOrder(
          assigned,
          as(role),
          { personId: who, roles: [role] },
          crews,
        ),
        "UTC",
      )[0]?.action;
    assert.equal(action(MARCO, "Technician"), null);
    assert.equal(action(DANA, "Technician"), "mark");
    assert.equal(action(MARCO, "Team lead"), "mark");
    assert.equal(
      refusalText({ error: "work_order_readiness_not_assigned" }, "WO-1", null),
      "Only the people on WO-1, a team lead, planner or supervisor mark Permit or lockout. Nothing was changed.",
    );
  });

  it("says Back to Planned takes it off its day and shift", () => {
    const scheduled = order({
      status: "scheduled",
      scheduled_day: "2026-12-03",
      scheduled_shift_id: dayShift.id,
    });
    assert.equal(
      backIntroOf(scheduled, "planned", view.shifts),
      "This takes it off Thu 3 Dec · Day shift. The reason stays in Activity.",
    );
    assert.equal(
      backIntroOf(order({ status: "planned" }), "approved", view.shifts),
      "The reason stays in Activity.",
    );
  });

  it("puts each schedule refusal into words", () => {
    for (const error of [
      "work_order_shift_off",
      "work_order_schedule_incomplete",
      "work_order_person_invalid",
      "work_order_crew_invalid",
      "work_order_shift_invalid",
      "work_order_lead_twice",
      "work_order_not_assigned",
    ] as const)
      assert.notEqual(
        refusalText({ error }, "WO-1042", null),
        workOrdersCopy.refused.other,
        error,
      );
    assert.equal(refusalReloads({ error: "work_order_not_assigned" }), true);
  });

  describe("Scheduled needs a day and shift (WO rule 7, #157)", () => {
    const SHIFT = "00000000-0000-4000-8000-0000000000d1";
    const day = (over: Partial<WorkOrder> = {}) =>
      order({
        status: "planned",
        scheduled_day: "2026-12-03",
        scheduled_shift_id: SHIFT,
        ...over,
      });
    const shifts: SiteShift[] = [
      {
        id: SHIFT,
        site_id: "00000000-0000-4000-8000-000000000d02",
        name: "Day shift",
        start_time: "06:00",
        end_time: "14:00",
        rotation_kind: "weekly",
        days_of_week: [1, 2, 3, 4, 5],
        cycle_pattern: null,
        effective_on: "2026-11-30",
        archived_at: null,
        version: 1,
      },
    ];

    it("opens the day and shift pick for every move into Scheduled on work with neither", () => {
      const bare = order({ status: "planned" });
      assert.equal(
        moveOpensPlan(bare, { kind: "schedule", to: "scheduled" }),
        "schedule",
      );
      assert.equal(
        moveOpensPlan(
          { ...bare, status: "in_progress" },
          { kind: "back", to: "scheduled" },
        ),
        "back",
      );
      assert.equal(
        moveOpensPlan(day(), { kind: "schedule", to: "scheduled" }),
        null,
      );
      assert.equal(
        moveOpensPlan(bare, { kind: "cancel", to: "cancelled" }),
        null,
      );
      const schedule = moveOptions("planned", as("Planner"), false, true).find(
        (o) => o.kind === "schedule",
      );
      assert.equal(schedule?.effect, "Asks for a day and shift first.");
      const back = moveOptions("in_progress", as("Planner"), false, true).find(
        (o) => o.kind === "back",
      );
      assert.equal(back?.effect, "Asks for a day and shift, then a reason.");
    });

    it("needs both before Schedule saves, then sends the plan and then the move", () => {
      const bare = order({ status: "planned" });
      assert.deepEqual(planErrors(planOf(bare), shifts, "scheduled"), {
        day: "Scheduled work needs a day and a shift. Choose both.",
      });
      const picked = {
        ...planOf(bare),
        scheduled_day: "2026-12-03",
        scheduled_shift_id: SHIFT,
      };
      assert.deepEqual(planErrors(picked, shifts, "scheduled"), {});
      assert.deepEqual(planSteps(picked, bare, "schedule"), {
        body: { scheduled_day: "2026-12-03", scheduled_shift_id: SHIFT },
        move: { kind: "schedule", from: "planned" },
      });
      assert.equal(planSteps(picked, bare, "back").move, null);
      assert.equal(planSteps(picked, bare, undefined).move, null);
    });

    it("reads work Scheduled before the rule as Needs a day and shift, and won't clear Scheduled work's day", () => {
      const legacy = order({ status: "scheduled" });
      const view = { shifts, crews: [], people: [] };
      assert.equal(
        planBlock(legacy, view).dayAndShift,
        "Needs a day and shift",
      );
      assert.equal(planBlock(legacy, view).needsDayAndShift, true);
      assert.equal(
        listPlanCells(legacy, view).dayAndShift,
        "Needs a day and shift",
      );
      const scheduled = day({ status: "scheduled" });
      assert.deepEqual(
        planErrors(
          {
            ...planOf(scheduled),
            scheduled_day: null,
            scheduled_shift_id: null,
          },
          shifts,
          "scheduled",
        ),
        { day: "Scheduled work needs a day and a shift. Choose both." },
      );
      assert.equal(
        refusalText({ error: "work_order_needs_schedule" }, "WO-1042", null),
        "WO-1042 needs a day and a shift to be Scheduled. Pick both, then try again. Nothing was changed.",
      );
    });
  });
});

describe("the work order list with no rows (#822)", () => {
  it("a search alone is text only with Clear search", () => {
    assert.deepEqual(
      workOrdersEmptyOf({ query: " pump ", chosen: [], view: "open" }),
      { kind: "search", reset: "clearSearch" },
    );
  });

  it("any priority chosen is filtered to nothing, reset by Clear filters", () => {
    assert.deepEqual(
      workOrdersEmptyOf({ query: "pump", chosen: [1], view: "open" }),
      { kind: "filtered", reset: "clearFilters" },
    );
    assert.deepEqual(
      workOrdersEmptyOf({ query: "", chosen: [2], view: "closed" }),
      { kind: "filtered", reset: "clearFilters" },
    );
  });

  it("the open view with nothing filtered is all done; the closed view is first use", () => {
    assert.deepEqual(
      workOrdersEmptyOf({ query: "  ", chosen: [], view: "open" }),
      { kind: "allDone" },
    );
    assert.deepEqual(
      workOrdersEmptyOf({ query: "", chosen: [], view: "closed" }),
      { kind: "closed" },
    );
  });
});

describe("The work queue keeps start checks separate from status", () => {
  const readiness = readinessOf({ permit_or_lockout: { met: false } });
  const waiting = order({
    title: "Replace bearing",
    status: "scheduled",
    priority: 2,
    readiness,
  });
  const ready = order({
    title: "Inspect belt",
    status: "scheduled",
    priority: 1,
    unplanned: true,
  });
  const complete = order({ status: "complete", priority: 3, readiness });
  const closed = order({ status: "closed", priority: 4, readiness });
  const jobs = [waiting, closed, complete, ready];

  it("keeps the register totals stable across searches and history", () => {
    const working = order({ status: "in_progress" });
    for (const view of ["open", "closed"] as const) {
      const counts = queueOf([...jobs, working], view, "unmatched");
      assert.equal(counts.rows.length, 0);
      assert.equal(counts.progressTotal, 1);
      assert.equal(counts.waitingTotal, 1);
    }
  });
  it("finds a typed machine name, code or place with or without its separator", () => {
    const fault = order({ title: "Inspect C‑14", code: "WO-0022" });
    for (const query of ["C14", "C-14", "wo0022", "WO 0022", "ast0015"]) {
      assert.deepEqual(
        queueOf([fault], "open", query, [], initialQueue, () => "AST-0015")
          .rows,
        [fault],
      );
    }
  });
  it("finds a lead, an individually assigned person and their crew across the other filters", () => {
    const team = {
      personId: "me",
      crews: [{ id: "line3", member_ids: ["me"] }],
    };
    const rows = [
      order({ lead_id: "me" }),
      order({ assignee_ids: ["me"] }),
      order({ crew_id: "line3", readiness }),
      order({ lead_id: "other", readiness }),
    ];
    const personal = queueOf(
      rows,
      "open",
      "",
      [],
      { ...initialQueue, mine: true },
      undefined,
      team,
    );
    assert.equal(personal.rows.length, 3);
    assert.equal(personal.notReady, 1);
    const preparation = queueOf(
      rows,
      "open",
      "",
      [],
      { ...initialQueue, notReady: true },
      undefined,
      team,
    );
    assert.equal(preparation.personal, 1);
    assert.equal(preparation.rows.length, 2);
  });
  it("filters on actual unmet checks and excludes work that no longer needs a start", () => {
    const result = queueOf(jobs, "open", "", [], {
      ...initialQueue,
      notReady: true,
    });
    assert.deepEqual(result.rows, [waiting]);
    assert.equal(result.notReady, 1);
    assert.equal(result.total, 3);
    assert.equal(result.byStatus.get("scheduled"), 1);
    assert.equal(result.unplanned, 0);
    assert.equal(queueOf(jobs, "closed", "").notReady, 0);
  });
  it("uses other active choices when showing counts and clears a filtered empty state", () => {
    const result = queueOf(jobs, "open", "", [2], {
      ...initialQueue,
      statuses: ["scheduled"],
    });
    assert.deepEqual(result.rows, [waiting]);
    assert.deepEqual(result.byPriority, { 1: 1, 2: 1, 3: 0, 4: 0 });
    assert.equal(result.notReady, 1);
    assert.equal(result.unplanned, 0);
    assert.deepEqual(
      workOrdersEmptyOf({
        query: "",
        chosen: [],
        filtered: true,
        view: "open",
      }),
      { kind: "filtered", reset: "clearFilters" },
    );
  });
  it("searches visible equipment and returns to priority order after the third press", () => {
    const result = queueOf(jobs, "open", "m-304", [], initialQueue, (w) =>
      w === waiting ? "Drive Motor M-304" : "",
    );
    assert.deepEqual(result.rows, [waiting]);
    const asc = nextOrderSort(null, "priority");
    const desc = nextOrderSort(asc, "priority");
    const reset = nextOrderSort(desc, "priority");
    assert.equal(reset, null);
    assert.deepEqual(
      queueOf(jobs, "open", "", [], { ...initialQueue, sort: desc }).rows,
      [complete, waiting, ready],
    );
    assert.deepEqual(queueOf(jobs, "open", "").rows, [
      ready,
      waiting,
      complete,
    ]);
    assert.deepEqual(jobs, [waiting, closed, complete, ready]);
  });
});

describe("work register presentation", () => {
  it("keeps identity and status fixed while allowing optional fields to return", () => {
    assert.deepEqual(optionalOrderColumns, [
      "id",
      "priority",
      "type",
      "dayAndShift",
      "lead",
    ]);
    const reduced = toggleOrderColumn(defaultOrderDisplay, "dayAndShift");
    assert.deepEqual(reduced.hidden, ["dayAndShift"]);
    assert.deepEqual(
      toggleOrderColumn(reduced, "dayAndShift"),
      defaultOrderDisplay,
    );
  });
  it("groups by record identity, including separate shifts on the same day", () => {
    const morning = order({
      lead_id: "one",
      scheduled_day: "2026-12-21",
      scheduled_shift_id: "day",
    });
    const evening = { ...morning, scheduled_shift_id: "night", lead_id: "two" };
    assert.notEqual(
      orderGroupValue(morning, "dayAndShift"),
      orderGroupValue(evening, "dayAndShift"),
    );
    assert.notEqual(
      orderGroupValue(morning, "lead"),
      orderGroupValue(evening, "lead"),
    );
    assert.equal(
      orderGroupValue(morning, "status"),
      orderGroupValue(evening, "status"),
    );
    assert.equal(orderGroupValue(order({ lead_id: null }), "lead"), null);
    const collapsed = toggleOrderGroup(defaultOrderDisplay, "lead:one");
    assert.deepEqual(collapsed.folded, ["lead:one"]);
    assert.deepEqual(
      toggleOrderGroup(collapsed, "lead:one"),
      defaultOrderDisplay,
    );
  });
});
