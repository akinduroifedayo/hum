import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  newPmDraft,
  type Pm,
  type PmOutcome,
  pmCapabilities,
  pmDraftOf,
  pmPreview,
  type WorkOrder,
} from "@hum/session";
import { pmFieldProblemText } from "../src/pms/copy.ts";
import {
  happenedText,
  lastRecordedDue,
  mayEdit,
  nextText,
  openOrderText,
  outcomePill,
  type PmAsset,
  type PmEntry,
  pmEntries,
  pmListScreen,
  pmProvenance,
  pmSaveFailure,
  previewRows,
  refusalText,
  saveFailureText,
  settledSkips,
  siteSaveSteps,
  siteToleranceEdit,
  skipOffer,
  skipUndoable,
  skipWords,
  stateNotes,
  statePill,
  toleranceText,
  weekBandText,
} from "../src/pms/model.ts";
import type { PmNode } from "../src/pms/store.ts";

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const PRESS = "1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9";
const PUMP = "1b2c3d4e-5f60-4718-8293-a4b5c6d7e8fa";
const PM_A = "2c3d4e5f-6071-4829-93a4-b5c6d7e8f901";
const PM_B = "2c3d4e5f-6071-4829-93a4-b5c6d7e8f902";
const ORDER = "3d4e5f60-7182-4930-a4b5-c6d7e8f90112";

const pm = (extra: Partial<Pm> = {}): Pm => ({
  id: PM_A,
  site_id: SITE,
  code: "PM-0001",
  asset_id: PRESS,
  title: "Grease press bearings",
  sub_type_id: null,
  mode: "fixed",
  interval_days: 30,
  start_on: "2026-11-01",
  lead_days: 5,
  estimated_hours: null,
  default_crew_id: null,
  urgency: "normal",
  tolerance_share: null,
  switched_off: false,
  next_due_on: "2026-12-31",
  cycle_index: 2,
  version: 1,
  group_key: null,
  ...extra,
});

const node = (p: Pm, extra: Partial<PmNode> = {}): PmNode => ({
  pm: p,
  sync: "synced",
  skip: null,
  refusal: null,
  ...extra,
});

const assets: PmAsset[] = [
  {
    id: PRESS,
    name: "Press 4",
    code: "AST-0004",
    location: "Line 2",
    state: "in_service",
  },
  {
    id: PUMP,
    name: "Coolant pump",
    code: "AST-0007",
    location: "Line 2",
    state: "out_of_service",
  },
];

const order = (extra: Partial<WorkOrder> = {}): WorkOrder =>
  ({
    id: ORDER,
    code: "WO-0042",
    status: "approved",
    pm: {
      id: PM_A,
      cycle_index: 2,
      due_on: "2026-12-31",
      version: 1,
      tolerance_days: 3,
      on_time_from: "2026-12-28",
      on_time_through: "2027-01-03",
      group_key: `${PRESS}:2026-12-28`,
    },
    ...extra,
  }) as WorkOrder;

const outcome = (extra: Partial<PmOutcome> = {}): PmOutcome => ({
  id: "4e5f6071-8293-4a41-b5c6-d7e8f9011223",
  pm_id: PM_A,
  cycle_index: 1,
  due_on: "2026-12-01",
  ended_on: "2026-12-02",
  outcome: "on_time",
  reason: null,
  work_order_id: null,
  work_order_code: null,
  ...extra,
});

function entries(nodes: PmNode[], extra: { orders?: WorkOrder[] } = {}) {
  return pmEntries({
    nodes,
    outcomes: [
      outcome(),
      outcome({ id: "x", cycle_index: 0, outcome: "late" }),
    ],
    orders: extra.orders ?? [],
    assets,
    siteShare: 0.1,
  });
}

const notes = (entry: PmEntry | undefined) =>
  entry
    ? stateNotes(entry, "UTC").map(({ key, title, body }) => ({
        key,
        title,
        body,
      }))
    : [];

const planner = pmCapabilities(["Planner"]);
const teamLead = pmCapabilities(["Team lead"]);
const viewer = pmCapabilities(["Viewer"]);

describe("the PM list on the phone (#518)", () => {
  const all = { query: "", state: "all" as const };

  it("tells loading, failed and offline uncached apart before the site is saved", () => {
    const base = {
      held: false,
      entries: [],
      filter: all,
      may: planner,
      failed: false,
    };
    assert.equal(
      pmListScreen({ ...base, online: true }).screen.kind,
      "loading",
    );
    assert.equal(
      pmListScreen({ ...base, online: true, failed: true }).screen.kind,
      "failed",
    );
    assert.equal(
      pmListScreen({ ...base, online: false, failed: true }).screen.kind,
      "uncached",
      "offline never offers Try again",
    );
  });

  it("offers New PM on an empty site only to builders online", () => {
    const base = { held: true, entries: [], filter: all, failed: false };
    assert.deepEqual(
      pmListScreen({ ...base, online: true, may: planner }).screen,
      { kind: "empty", mayCreate: true },
    );
    assert.deepEqual(
      pmListScreen({ ...base, online: false, may: planner }).screen,
      { kind: "empty", mayCreate: false },
    );
    assert.deepEqual(
      pmListScreen({ ...base, online: true, may: viewer }).screen,
      { kind: "empty", mayCreate: false },
    );
  });

  it("keeps the query for no matches, and labels saved data offline or after a failed refresh", () => {
    const rows = entries([node(pm())]);
    const none = pmListScreen({
      held: true,
      online: false,
      failed: false,
      entries: rows,
      filter: { query: "chiller", state: "all" },
      may: planner,
    });
    assert.deepEqual(none.screen, {
      kind: "no_matches",
      query: "chiller",
      state: "all",
    });
    assert.equal(none.notice, "offline");
    const failed = pmListScreen({
      held: true,
      online: true,
      failed: true,
      entries: rows,
      filter: all,
      may: planner,
    });
    assert.equal(failed.notice, "failed");
    assert.equal(failed.screen.kind, "list");
  });

  it("groups by asset and names the paused state by the asset's state", () => {
    const rows = entries([
      node(pm()),
      node(pm({ id: PM_B, asset_id: PUMP, code: "PM-0002", title: "Seals" })),
    ]);
    const { screen } = pmListScreen({
      held: true,
      online: true,
      failed: false,
      entries: rows,
      filter: all,
      may: planner,
    });
    assert.ok(screen.kind === "list");
    assert.deepEqual(
      screen.list.groups.map((g) => g.asset.name),
      ["Coolant pump", "Press 4"],
    );
    const pump = rows.find((r) => r.view.pm.id === PM_B) as PmEntry;
    assert.deepEqual(statePill(pump.view), {
      label: "Paused",
      tone: "slate",
      icon: "pause",
    });
    assert.deepEqual(notes(pump), [
      {
        key: "paused",
        title: "Paused · Out of service",
        body: "This PM resumes when the asset returns to In service. Hum creates no new work orders until then.",
      },
    ]);
  });
});

describe("a PM's states (#518)", () => {
  it("reads After completion for a floating PM waiting on its open order", () => {
    const [entry] = entries(
      [node(pm({ mode: "floating", next_due_on: null }))],
      {
        orders: [order()],
      },
    );
    assert.equal(
      nextText(entry?.view.next ?? { kind: "ended" }),
      "After completion",
    );
    assert.equal(entry?.view.open?.code, "WO-0042");
    const [waiting, ...more] = notes(entry);
    assert.match(waiting?.body ?? "", /set when the open work order/);
    assert.equal(more.length, 0);
  });

  it("explains an imported switch-off and a retired asset", () => {
    const [off] = entries([
      node(pm({ switched_off: true, next_due_on: null })),
    ]);
    assert.equal(
      nextText(off?.view.next ?? { kind: "ended" }),
      "Imported switched off for review",
    );
    assert.deepEqual(notes(off), [
      {
        key: "switched_off",
        title: "Imported switched off for review",
        body: "Hum creates no new work orders while this PM is switched off.",
      },
    ]);
    const retired = pmEntries({
      nodes: [node(pm())],
      outcomes: [],
      orders: [],
      assets: [{ ...(assets[0] as PmAsset), state: "retired" }],
      siteShare: 0.1,
    })[0] as PmEntry;
    assert.equal(retired.view.state, "ended");
    assert.deepEqual(
      notes(retired).map((note) => note.key),
      ["ended"],
    );
    assert.match(notes(retired)[0]?.body ?? "", /Press 4 is retired/);
    assert.equal(
      mayEdit(retired, planner, true),
      false,
      "history is read-only",
    );
    assert.equal(skipOffer(retired, teamLead), null);
  });

  it("says why a person switched a PM off, and who", () => {
    const [off] = entries([
      node(
        pm({
          switched_off: true,
          next_due_on: null,
          switched_off_reason: "Line rebuilt, new plan coming",
          switched_off_by_name: "Sample Planner",
        }),
      ),
    ]);
    assert.equal(nextText(off?.view.next ?? { kind: "ended" }), "Switched off");
    assert.deepEqual(notes(off), [
      {
        key: "switched_off",
        title: "Switched off by Sample Planner",
        body: "Line rebuilt, new plan coming. Hum creates no new work orders while this PM is switched off.",
      },
    ]);
  });

  it("uses the newest cycle as the last outcome", () => {
    const [entry] = entries([node(pm())]);
    assert.equal(entry?.view.last?.outcome, "on_time");
    assert.equal(entry?.history.length, 2);
  });

  it("shows the tolerance as a percent each side with its days", () => {
    const [entry] = entries([node(pm())]);
    assert.equal(
      toleranceText(
        entry?.view.tolerance ?? { share: 0, source: "site", days: 0 },
      ),
      "10% each side · 3 days",
    );
  });

  it("shows only the percent before there's an interval", () => {
    assert.equal(
      toleranceText({ share: 0.1, source: "site", days: 0 }, false),
      "10% each side",
    );
  });
});

describe("state and outcome pills, in web's words and icons (#518)", () => {
  it("says On for a PM with a due date", () => {
    const [entry] = entries([node(pm())]);
    assert.deepEqual(entry && statePill(entry.view), {
      label: "On",
      tone: "clear",
      icon: "check",
    });
  });

  it("gives every outcome an icon as well as its tone", () => {
    assert.deepEqual(outcomePill("on_time"), {
      label: "On time",
      tone: "clear",
      icon: "check",
    });
    assert.deepEqual(outcomePill("late"), {
      label: "Late",
      tone: "amber",
      icon: "timer",
    });
    assert.equal(outcomePill("skipped").icon, "ban");
  });
});

describe("PM form words (#518)", () => {
  it("names the field in a blank days or date error, as web does", () => {
    assert.equal(
      pmFieldProblemText("interval_days", "blank"),
      "Enter whole days.",
    );
    assert.equal(pmFieldProblemText("lead_days", "blank"), "Enter whole days.");
    assert.equal(pmFieldProblemText("start_on", "blank"), "Pick a start date.");
  });
});

describe("skip and setup actions (#518)", () => {
  it("offers Skip cycle to Team lead, not to Viewer, and not while a skip is pending", () => {
    const [entry] = entries([node(pm())], { orders: [order()] });
    const target = skipOffer(entry as PmEntry, teamLead);
    assert.ok(target);
    assert.equal(skipOffer(entry as PmEntry, viewer), null);
    const words = skipWords(target);
    assert.equal(words.question, "Skip the cycle due Thu 31 Dec 2026?");
    assert.equal(words.order, "Skipping cancels WO-0042 with the same reason.");
    const [pending] = entries([
      node(pm(), {
        sync: "queued",
        skip: {
          change_id: "c",
          cycle_index: 2,
          reason: "Refit",
          paused: false,
        },
      }),
    ]);
    assert.equal(skipOffer(pending as PmEntry, teamLead), null);
  });

  it("lets a paused asset's open order be skipped, with the pause as the cause", () => {
    const pumpPm = pm({ id: PM_B, asset_id: PUMP });
    const [entry] = entries([node(pumpPm)], {
      orders: [
        order({
          pm: { ...(order().pm as NonNullable<WorkOrder["pm"]>), id: PM_B },
        }),
      ],
    });
    const target = skipOffer(entry as PmEntry, teamLead);
    assert.equal(target?.pausedBy, "out_of_service");
  });

  it("hides setup offline and from roles that don't build", () => {
    const [entry] = entries([node(pm())]);
    assert.equal(mayEdit(entry as PmEntry, planner, true), true);
    assert.equal(mayEdit(entry as PmEntry, planner, false), false);
    assert.equal(mayEdit(entry as PmEntry, teamLead, true), false);
  });

  it("names a refused skip's reason", () => {
    assert.match(
      refusalText({
        change_id: "c",
        reason: "invalid",
        detail: "pm_cycle_changed",
      }),
      /moved on/,
    );
    assert.match(
      refusalText({ change_id: "c", reason: "not_allowed", detail: null }),
      /no longer lets you skip/,
    );
  });

  it("keeps the draft on every save failure and shows the current PM on a concurrent edit", () => {
    assert.deepEqual(
      pmSaveFailure({ kind: "refused", error: { error: "pm_changed" } }),
      { kind: "changed" },
    );
    assert.deepEqual(
      pmSaveFailure({ kind: "refused", error: { error: "role_refused" } }),
      { kind: "not_allowed" },
    );
    assert.deepEqual(
      pmSaveFailure({
        kind: "refused",
        error: { error: "bad_request", field: "lead_days" },
      }),
      { kind: "field", field: "lead_days" },
    );
    assert.deepEqual(pmSaveFailure({ kind: "unreachable" }), {
      kind: "unreachable",
    });
    assert.equal(
      saveFailureText({ kind: "unreachable" }),
      "Couldn’t reach Hum. Your edits stay in this open form.",
    );
  });

  it("lists the preview from the engine, with After completion for floating", () => {
    const draft = {
      ...newPmDraft("2026-12-13", PRESS),
      title: "Grease",
      interval_days: "30",
      lead_days: "5",
      mode: "floating" as const,
    };
    const rows = previewRows(
      pmPreview(draft, { today: "2026-12-13", siteShare: 0.1 }),
    );
    assert.deepEqual(
      rows.map((r) => r.label),
      ["Due", "Work order made", "On time", "Tolerance", "Next due after that"],
    );
    assert.equal(rows[0]?.value, "Tue 12 Jan 2027");
    assert.equal(rows.at(-1)?.value, "After completion");
    assert.deepEqual(
      previewRows(
        pmPreview(
          { ...draft, interval_days: "" },
          { today: "2026-12-13", siteShare: 0.1 },
        ),
      ),
      [],
      "an unfinished draft clears the preview",
    );
  });
});

describe("a PM work order's provenance (#518)", () => {
  it("shows the order's own PM version, due point and window", () => {
    const shown = pmProvenance(
      order({
        pm: {
          ...(order().pm as NonNullable<WorkOrder["pm"]>),
          code: "PM-0001",
          title: "Grease press bearings",
        },
      }),
    );
    assert.deepEqual(shown, {
      pmId: PM_A,
      name: "PM-0001 · Grease press bearings",
      number: 1,
      version: "Version 1",
      due: "Thu 31 Dec 2026",
      window: "Mon 28 Dec to Sun 3 Jan",
    });
    assert.equal(pmProvenance(order({ pm: undefined })), null);
  });
});

describe("a skip on its way (#518)", () => {
  const skip = (change_id: string) => ({
    change_id,
    cycle_index: 2,
    reason: "Line down for the shutdown week",
    paused: false,
  });

  it("offers Undo only until the skip starts uploading", () => {
    assert.equal(
      skipUndoable(node(pm(), { sync: "queued", skip: skip("c1") })),
      true,
    );
    assert.equal(
      skipUndoable(node(pm(), { sync: "uploading", skip: skip("c1") })),
      false,
    );
    assert.equal(skipUndoable(node(pm())), false);
  });

  it("says Synced when a skip leaves the outbox without a refusal", () => {
    const before = new Map([
      [PM_A, "c1"],
      [PM_B, "c2"],
    ]);
    const nodes = [node(pm()), node(pm({ id: PM_B }), { skip: skip("c2") })];
    const { now, synced } = settledSkips(before, nodes, new Set());
    assert.deepEqual(synced, [PM_A]);
    assert.deepEqual([...now], [[PM_B, "c2"]]);
  });

  it("doesn't call an undone skip or a vanished PM synced", () => {
    const before = new Map([
      [PM_A, "c1"],
      [PM_B, "c2"],
    ]);
    const { synced } = settledSkips(before, [node(pm())], new Set(["c1"]));
    assert.deepEqual(synced, []);
  });
});

describe("the site tolerance field (#518)", () => {
  it("reads the saved share as unchanged, compared to two decimals", () => {
    assert.deepEqual(siteToleranceEdit("10", 0.1), {
      share: 0.1,
      changed: false,
    });
    assert.equal(siteToleranceEdit("14.29", 0.142857).changed, false);
  });

  it("takes a comma as the decimal point", () => {
    assert.deepEqual(siteToleranceEdit("12,5", 0.1), {
      share: 0.125,
      changed: true,
    });
  });

  it("gives no share outside 0 to 99.99 and still counts as changed", () => {
    for (const typed of ["100", "", "ten", "1.234", "-5"])
      assert.deepEqual(siteToleranceEdit(typed, 0.1), {
        share: null,
        changed: true,
      });
    assert.equal(siteToleranceEdit("0", 0.1).share, 0);
  });
});

describe("the site form's one Save (#518)", () => {
  it("sends nothing while either part is invalid", () => {
    assert.deepEqual(siteSaveSteps(false, null), { kind: "invalid" });
    assert.deepEqual(siteSaveSteps(false, { share: 0.1, changed: true }), {
      kind: "invalid",
    });
    assert.deepEqual(siteSaveSteps(true, { share: null, changed: true }), {
      kind: "invalid",
    });
  });

  it("sends the tolerance only when it changed", () => {
    assert.deepEqual(siteSaveSteps(true, { share: 0.12, changed: true }), {
      kind: "send",
      share: 0.12,
    });
    assert.deepEqual(siteSaveSteps(true, { share: 0.1, changed: false }), {
      kind: "send",
      share: null,
    });
    assert.deepEqual(siteSaveSteps(true, null), { kind: "send", share: null });
  });
});

describe("PM page and list words, as web reads them (#518)", () => {
  it("names a week band as one week on one asset", () => {
    assert.equal(weekBandText("2026-12-14"), "Same asset · 14–20 Dec");
    assert.equal(weekBandText("2026-11-30"), "Same asset · 30 Nov–6 Dec");
    assert.equal(weekBandText("2026-12-28"), "Same asset · 28 Dec–3 Jan");
  });

  it("gives the open order's due point and on-time window", () => {
    const open = {
      id: ORDER,
      code: "WO-1042",
      status: "scheduled" as const,
      cycle_index: 3,
      due_on: "2026-12-16",
      version: 1,
      on_time_from: "2026-12-13",
      on_time_through: "2026-12-19",
      group_key: null,
    };
    assert.equal(
      openOrderText(open),
      "Due Wed 16 Dec · On-time window 13–19 Dec",
    );
    assert.equal(
      openOrderText({ ...open, on_time_from: null, on_time_through: null }),
      "Due Wed 16 Dec",
    );
  });

  it("says what each recorded cycle did, with its reason and order", () => {
    assert.equal(
      happenedText(outcome({ work_order_code: "WO-1042" })),
      "Completed Wed 2 Dec · WO-1042",
    );
    assert.equal(
      happenedText(
        outcome({
          outcome: "skipped",
          reason: "Line down for the changeover",
          work_order_code: "WO-1042",
        }),
      ),
      "Line down for the changeover · WO-1042 cancelled",
    );
    assert.equal(happenedText(outcome({ outcome: "skipped" })), "Skipped");
    assert.equal(
      happenedText(outcome({ outcome: "paused" })),
      "Asset not in service. Left out of compliance.",
    );
    assert.equal(
      happenedText(outcome({ outcome: "overdue", due_on: null })),
      "The previous work order was still open. No additional work order was created.",
    );
  });

  it("takes the latest recorded due point for the preview", () => {
    assert.equal(lastRecordedDue([]), null);
    assert.equal(
      lastRecordedDue([
        outcome({ due_on: "2026-11-01" }),
        outcome({ due_on: null }),
        outcome({ due_on: "2026-12-01" }),
      ]),
      "2026-12-01",
    );
  });

  it("shows a changed schedule applying after the open order", () => {
    const saved = pm({ open_due_on: "2026-12-31" });
    const draft = { ...pmDraftOf(saved), interval_days: "45" };
    const rows = previewRows(
      pmPreview(draft, {
        today: "2026-12-13",
        siteShare: 0.1,
        current: saved,
        lastDue: "2026-12-01",
      }),
    );
    assert.deepEqual(rows.at(-1), {
      label: "Current next due",
      value: "Applies after the open work order, due Thu 31 Dec 2026",
    });
  });
});
