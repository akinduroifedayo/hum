import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  checkPmDraft,
  newPmDraft,
  type Pm,
  pmCapabilities,
  pmDraftOf,
  pmHistory,
  pmList,
  pmNotSwitchedOnYet,
  pmOpenOrderOf,
  pmPercent,
  pmPreview,
  pmSaveBody,
  pmScheduleChanged,
  pmShownState,
  pmSkipBody,
  pmSkipTarget,
  pmView,
  readPm,
  readPmOpenOrder,
  readPmOutcome,
  withPmNames,
} from "../src/pms.ts";
import { workOrderOf } from "../src/work-orders.ts";

const SITE = "11111111-1111-4111-8111-111111111111";
const PUMP = "22222222-2222-4222-8222-222222222222";
const FAN = "33333333-3333-4333-8333-333333333333";
const pmId = (n: number) =>
  `44444444-4444-4444-8444-${String(n).padStart(12, "0")}`;
const ORDER = "55555555-5555-4555-8555-555555555555";

function row(over: Record<string, unknown> = {}) {
  return {
    id: pmId(1),
    site_id: SITE,
    code: "PM-0001",
    asset_id: PUMP,
    title: "Pump bearing check",
    work_type: "preventive",
    sub_type_id: null,
    mode: "fixed",
    interval_days: 30,
    start_on: "2026-11-14",
    lead_days: 7,
    estimated_hours: "1.5",
    default_crew_id: null,
    urgency: "normal",
    tolerance_share: null,
    switched_off: false,
    next_due_on: "2026-12-14",
    cycle_index: 1,
    version: 2,
    ...over,
  };
}

function pm(over: Record<string, unknown> = {}): Pm {
  const read = readPm(row(over));
  assert.ok(read);
  return read;
}

const view = (p: Pm, facts: Partial<Parameters<typeof pmView>[1]> = {}) =>
  pmView(p, {
    assetState: "in_service",
    siteShare: 0.1,
    open: null,
    last: null,
    ...facts,
  });

describe("reading PM rows", () => {
  it("reads the synced row and the REST row alike", () => {
    const synced = pm({ start_on: "2026-11-14T00:00:00.000Z" });
    assert.equal(synced.start_on, "2026-11-14");
    assert.equal(synced.estimated_hours, 1.5);
    assert.equal(synced.group_key, `${PUMP}:2026-12-14`);
    assert.equal(synced.asset_name, undefined);

    const rest = pm({
      asset_state: "out_of_service",
      asset_name: "Feed pump",
      asset_code: "P-101",
      location_name: "Pump house",
      state: "paused",
      effective_tolerance_share: 0.1,
      open_due_on: null,
      switched_off_reason: null,
      last_outcome: null,
    });
    assert.equal(rest.asset_name, "Feed pump");
    assert.equal(rest.state, "paused");
    assert.equal(rest.last_outcome, null);
  });

  it("reads a default PM copy, and a row from before copies as no copy", () => {
    const TYPE = "66666666-6666-4666-8666-666666666666";
    const copy = pm({
      switched_off: true,
      switched_off_reason: "Copied from Pump defaults",
      switched_off_by_name: null,
      switched_off_by_import: false,
      next_due_on: null,
      copied_from_type_id: TYPE,
      copied_from_type_name: "Pump",
      copied_position: 2,
      not_switched_on_yet: true,
      start_on_chosen: false,
    });
    assert.equal(copy.copied_from_type_id, TYPE);
    assert.equal(copy.copied_from_type_name, "Pump");
    assert.equal(copy.copied_position, 2);
    assert.equal(copy.start_on_chosen, false);
    assert.equal(pmNotSwitchedOnYet(copy), true);
    assert.deepEqual(view(copy).next, {
      kind: "switched_off",
      imported: false,
    });
    const older = pm();
    assert.equal(older.copied_from_type_id, undefined);
    assert.equal(pmNotSwitchedOnYet(older), false);
    assert.equal(pmNotSwitchedOnYet({ ...copy, switched_off: false }), false);
  });

  it("refuses a row missing what a PM needs", () => {
    assert.equal(readPm(row({ mode: "weekly" })), null);
    assert.equal(readPm(row({ interval_days: 1.5 })), null);
    assert.equal(readPm(row({ asset_id: "pump" })), null);
    assert.equal(readPm(null), null);
  });

  it("reads outcomes and lists them newest first", () => {
    const a = readPmOutcome({
      id: pmId(9),
      pm_id: pmId(1),
      cycle_index: 1,
      due_on: "2026-11-14",
      ended_on: "2026-11-14",
      outcome: "on_time",
      reason: null,
      work_order_id: ORDER,
      work_order_code: "WO-1098",
    });
    const b = readPmOutcome({
      id: pmId(10),
      cycle_index: 2,
      due_on: "2026-12-14",
      ended_on: "2026-12-02",
      outcome: "paused",
      reason: "Pump out for rebuild",
      work_order_id: null,
    });
    assert.ok(a && b);
    assert.equal(b.work_order_code, null);
    assert.deepEqual(
      pmHistory([a, b]).map((o) => o.cycle_index),
      [2, 1],
    );
    assert.equal(readPmOutcome({ ...a, outcome: "done" }), null);
    const metered = { ...a, governing: "meter", due_reading: 1_000 };
    assert.equal(
      readPmOutcome({ ...metered, meter_unit: "hr" })?.meter_unit,
      "hr",
    );
    assert.equal(readPmOutcome(metered)?.meter_unit, null);
    assert.equal(
      "meter_unit" in (readPmOutcome({ ...a, meter_unit: "hr" }) ?? {}),
      false,
    );
    assert.equal(readPmOutcome({ ...a, failed_steps: 3 })?.failed_steps, 3);
    assert.equal(readPmOutcome({ ...a, failed_steps: 0 })?.failed_steps, 0);
    for (const failed_steps of [undefined, null, 1.5, "three"])
      assert.equal(
        "failed_steps" in (readPmOutcome({ ...a, failed_steps }) ?? {}),
        false,
      );
  });
});

describe("the state a PM shows", () => {
  it("ends with a Retired asset, pauses ahead of a switch-off", () => {
    assert.equal(pmShownState(false, "in_service"), "on");
    assert.equal(pmShownState(true, "in_service"), "switched_off");
    assert.equal(pmShownState(true, "in_storage"), "paused");
    assert.equal(pmShownState(false, "retired"), "ended");
    assert.equal(pmShownState(false, "in_service", true), "ended");
  });

  it("says why there is no next due date", () => {
    assert.deepEqual(view(pm()).next, {
      kind: "date",
      due_on: "2026-12-14",
      group_key: `${PUMP}:2026-12-14`,
    });
    const floating = pm({
      mode: "floating",
      next_due_on: null,
      open_due_on: "2026-12-14",
    });
    assert.deepEqual(view(floating).next, { kind: "after_completion" });
    const byReading = { ...floating, open_due_on: null };
    assert.deepEqual(view({ ...byReading, open_due_reading: 14_520 }).next, {
      kind: "after_completion",
    });
    assert.deepEqual(view(pm({ next_due_on: null })).next, {
      kind: "not_scheduled",
    });
    assert.deepEqual(view(pm({ switched_off: true, next_due_on: null })).next, {
      kind: "switched_off",
      imported: true,
    });
    assert.deepEqual(
      view(pm({ switched_off: true, switched_off_reason: "Line moved" })).next,
      { kind: "switched_off", imported: false },
    );
    for (const imported of [true, false])
      assert.deepEqual(
        view(
          pm({
            switched_off: true,
            switched_off_reason: "import",
            switched_off_by_import: imported,
          }),
        ).next,
        { kind: "switched_off", imported },
      );
    assert.deepEqual(view(pm(), { assetState: "retired" }).next, {
      kind: "ended",
    });
  });

  it("keeps a paused PM's date and names the pause", () => {
    const paused = view(pm(), { assetState: "in_storage" });
    assert.equal(paused.state, "paused");
    assert.equal(paused.pausedBy, "in_storage");
    assert.equal(paused.next.kind, "date");
  });

  it("uses the site's tolerance unless the PM has its own", () => {
    assert.deepEqual(view(pm()).tolerance, {
      share: 0.1,
      source: "site",
      days: 3,
    });
    assert.deepEqual(view(pm({ tolerance_share: 0.2 })).tolerance, {
      share: 0.2,
      source: "pm",
      days: 6,
    });
    assert.equal(pmPercent(0.125), 12.5);
  });

  it("gives a 7-day PM one day each side, and none at 0% (PM rule 7, #1042)", () => {
    assert.equal(
      view(pm({ interval_days: 7, lead_days: 3 })).tolerance.days,
      1,
    );
    assert.equal(
      view(pm({ interval_days: 7, lead_days: 3, tolerance_share: 0 })).tolerance
        .days,
      0,
    );
  });
});

describe("the open order", () => {
  it("reads the REST detail's order with its window", () => {
    const open = readPmOpenOrder({
      id: ORDER,
      code: "WO-1142",
      status: "scheduled",
      pm_cycle_index: 2,
      pm_due_on: "2026-12-14",
      pm_version: 2,
      pm_tolerance_days: 3,
      group_key: `${PUMP}:2026-12-14`,
    });
    assert.deepEqual(open, {
      id: ORDER,
      code: "WO-1142",
      status: "scheduled",
      cycle_index: 2,
      due_on: "2026-12-14",
      version: 2,
      on_time_from: "2026-12-11",
      on_time_through: "2026-12-17",
      group_key: `${PUMP}:2026-12-14`,
    });
  });

  it("finds it among synced orders on the PM's current cycle only", () => {
    const order = (cycle: number, status: string, id = ORDER) =>
      workOrderOf({
        id,
        site_id: SITE,
        code: "WO-1142",
        title: "Pump bearing check",
        status,
        work_type: "preventive",
        urgency: "normal",
        priority: 3,
        asset_id: PUMP,
        location_id: FAN,
        target_from: "2026-12-07T00:00:00.000Z",
        finish_by: "2026-12-14T00:00:00.000Z",
        created_by: "Hum",
        created_at: "2026-12-07T00:00:00.000Z",
        status_since: "2026-12-07T00:00:00.000Z",
        pm_id: pmId(1),
        pm_cycle_index: cycle,
        pm_due_on: "2026-12-14",
        pm_version: 2,
        pm_tolerance_days: 3,
      });
    const current = pm({ cycle_index: 2 });
    const open = order(2, "scheduled");
    const earlier = order(1, "in_progress", pmId(77));
    assert.ok(open && earlier);
    assert.equal(pmOpenOrderOf(current, [earlier, open])?.id, ORDER);
    assert.equal(pmOpenOrderOf(current, [earlier]), null);
    const done = order(2, "complete");
    assert.ok(done);
    assert.equal(pmOpenOrderOf(current, [done]), null);
    const named = withPmNames(open, [current]);
    assert.equal(named.pm?.code, "PM-0001");
    assert.equal(named.pm?.title, "Pump bearing check");
  });
});

describe("permissions", () => {
  it("lets builders build, leads skip, Admins set tolerance", () => {
    assert.deepEqual(pmCapabilities(["Admin"]), {
      read: true,
      build: true,
      skip: false,
      editTolerance: true,
      apply: false,
      templates: false,
    });
    assert.deepEqual(pmCapabilities(["Planner"]), {
      read: true,
      build: true,
      skip: true,
      editTolerance: false,
      apply: true,
      templates: true,
    });
    assert.deepEqual(pmCapabilities(["Team lead"]), {
      read: true,
      build: false,
      skip: true,
      editTolerance: false,
      apply: false,
      templates: false,
    });
    assert.equal(pmCapabilities(["Supervisor"]).apply, false);
    const viewer = pmCapabilities(["Viewer"]);
    assert.equal(viewer.build || viewer.skip || viewer.editTolerance, false);
    assert.deepEqual(pmCapabilities(["Admin"], true), {
      read: false,
      build: false,
      skip: false,
      editTolerance: false,
      apply: false,
      templates: false,
    });
  });
});

describe("the list", () => {
  const assets: Record<string, { name: string; code: string }> = {
    [PUMP]: { name: "Feed pump", code: "P-101" },
    [FAN]: { name: "Air handler", code: "AC-02" },
  };
  const assetOf = (p: Pm) => ({
    id: p.asset_id,
    name: assets[p.asset_id]?.name ?? "",
    code: assets[p.asset_id]?.code ?? null,
    location: null,
  });
  const views = [
    view(
      pm({ id: pmId(1), title: "Bearing check", next_due_on: "2026-12-16" }),
    ),
    view(
      pm({
        id: pmId(2),
        code: "PM-0002",
        title: "Seal check",
        next_due_on: "2026-12-14",
      }),
    ),
    view(
      pm({
        id: pmId(3),
        code: "PM-0003",
        title: "Motor clean",
        next_due_on: "2027-01-20",
      }),
    ),
    view(
      pm({
        id: pmId(4),
        code: "PM-0004",
        title: "Belt check",
        next_due_on: null,
        switched_off: true,
      }),
    ),
    view(
      pm({
        id: pmId(5),
        code: "PM-0005",
        asset_id: FAN,
        title: "Filter swap",
        next_due_on: "2026-12-20",
      }),
      {
        assetState: "out_of_service",
      },
    ),
  ];

  it("sorts asset groups by the earliest next date and keeps the week band together", () => {
    const list = pmList(views, assetOf, {
      query: "",
      state: "all",
      dueFirst: true,
    });
    assert.deepEqual(
      list.groups.map((g) => g.asset.name),
      ["Feed pump", "Air handler"],
    );
    assert.equal(list.groups[0]?.items[0]?.kind, "week");
    const original = pmList(views, assetOf, { query: "", state: "all" });
    assert.deepEqual(list.groups, [...original.groups].reverse());
  });

  it("groups by asset and bands PMs due the same week", () => {
    const list = pmList(views, assetOf, { query: "", state: "all" });
    assert.deepEqual(
      list.groups.map((g) => g.asset.name),
      ["Air handler", "Feed pump"],
    );
    const pump = list.groups[1];
    assert.ok(pump);
    assert.equal(pump.items[0]?.kind, "week");
    const band = pump.items[0];
    assert.ok(band?.kind === "week");
    assert.equal(band.week_start, "2026-12-14");
    assert.deepEqual(
      band.rows.map((r) => r.pm.title),
      ["Seal check", "Bearing check"],
    );
    assert.deepEqual(
      pump.items.slice(1).map((i) => (i.kind === "row" ? i.row.pm.title : "")),
      ["Motor clean", "Belt check"],
    );
    assert.equal(list.total, 5);
    assert.equal(list.shown, 5);
  });

  it("searches PM title and number and asset name and code", () => {
    const titles = (query: string) =>
      pmList(views, assetOf, { query, state: "all" }).groups.flatMap((g) =>
        g.items
          .flatMap((i) => (i.kind === "row" ? [i.row] : i.rows))
          .map((r) => r.pm.title),
      );
    assert.deepEqual(titles("pm-0003"), ["Motor clean"]);
    assert.deepEqual(titles("AC-02"), ["Filter swap"]);
    assert.deepEqual(titles("  SEAL "), ["Seal check"]);
    assert.equal(titles("feed").length, 4);
    const none = pmList(views, assetOf, { query: "compressor", state: "all" });
    assert.equal(none.shown, 0);
    assert.equal(none.total, 5);
  });

  it("searches without regard to accents (#518)", () => {
    const shown = (query: string) =>
      pmList(views, assetOf, { query, state: "all" }).shown;
    assert.equal(shown("séal"), 1);
    assert.equal(shown("FÏLTER"), 1);
  });

  it("filters by shown state", () => {
    const shown = (state: "paused" | "switched_off") =>
      pmList(views, assetOf, { query: "", state }).shown;
    assert.equal(shown("paused"), 1);
    assert.equal(shown("switched_off"), 1);
  });
});

describe("setup", () => {
  const today = "2026-11-14";
  const at = { today, siteShare: 0.1 };
  const filled = {
    ...newPmDraft(today, PUMP),
    title: "Pump bearing check",
    interval_days: "30",
    lead_days: "7",
  };

  it("starts a new PM Fixed and Normal from today", () => {
    const draft = newPmDraft(today);
    assert.equal(draft.mode, "fixed");
    assert.equal(draft.urgency, "normal");
    assert.equal(draft.start_on, today);
    assert.equal(draft.tolerance, "site");
    assert.deepEqual(Object.keys(checkPmDraft(draft, at).problems).sort(), [
      "asset_id",
      "interval_days",
      "lead_days",
      "title",
    ]);
  });

  it("shows the lead limit from the engine's own plan check", () => {
    const check = checkPmDraft({ ...filled, lead_days: "30" }, at);
    assert.equal(check.problems.lead_days, "lead_not_shorter");
    assert.equal(check.leadMax, 29);
    assert.equal(check.ok, false);
    assert.equal(checkPmDraft(filled, at).ok, true);
    assert.equal(
      checkPmDraft({ ...filled, interval_days: "0" }, at).problems
        .interval_days,
      "interval_not_positive",
    );
    assert.equal(
      checkPmDraft({ ...filled, interval_days: "2.5" }, at).problems
        .interval_days,
      "not_whole_days",
    );
    assert.equal(
      checkPmDraft({ ...filled, interval_days: "4000000" }, at).problems
        .interval_days,
      "too_far",
    );
    assert.equal(
      checkPmDraft({ ...filled, start_on: "2026-02-30" }, at).problems.start_on,
      "not_a_date",
    );
    assert.equal(
      checkPmDraft({ ...filled, estimated_hours: "-1" }, at).problems
        .estimated_hours,
      "not_hours",
    );
    assert.equal(
      checkPmDraft({ ...filled, tolerance: "pm", tolerance_percent: "100" }, at)
        .problems.tolerance_share,
      "share_out_of_range",
    );
  });

  it("never sends tolerance from someone who may not set it", () => {
    const own = {
      ...filled,
      tolerance: "pm" as const,
      tolerance_percent: "15",
    };
    assert.equal(
      "tolerance_share" in pmSaveBody(own, { editTolerance: false }),
      false,
    );
    assert.equal(
      pmSaveBody(own, { editTolerance: true }).tolerance_share,
      0.15,
    );
    assert.equal(
      "tolerance_share" in pmSaveBody(filled, { editTolerance: true }),
      false,
    );

    const current = pm({ tolerance_share: 0.2 });
    const draft = pmDraftOf(current);
    assert.equal(draft.tolerance_percent, "20");
    const unchanged = pmSaveBody(draft, { editTolerance: true, current });
    assert.equal("tolerance_share" in unchanged, false);
    assert.equal(unchanged.version, 2);
    assert.equal(
      pmSaveBody(
        { ...draft, tolerance: "site" },
        { editTolerance: true, current },
      ).tolerance_share,
      null,
    );
  });

  it("writes blanks as nulls and numbers as numbers", () => {
    const body = pmSaveBody(filled, { editTolerance: false });
    assert.deepEqual(body, {
      asset_id: PUMP,
      title: "Pump bearing check",
      mode: "fixed",
      interval_days: 30,
      start_on: today,
      lead_days: 7,
      sub_type_id: null,
      estimated_hours: null,
      default_crew_id: null,
      urgency: "normal",
      checklist: [],
      parts: [],
    });
  });

  it("knows when an edit changes the schedule", () => {
    const current = pm();
    const draft = pmDraftOf(current);
    assert.equal(pmScheduleChanged(draft, current), false);
    assert.equal(pmScheduleChanged({ ...draft, title: "New" }, current), false);
    assert.equal(
      pmScheduleChanged({ ...draft, interval_days: "60" }, current),
      true,
    );
  });
});

describe("the schedule preview", () => {
  const today = "2026-11-14";
  const filled = {
    ...newPmDraft(today, PUMP),
    title: "Pump bearing check",
    interval_days: "30",
    lead_days: "7",
  };

  it("shows the first cycle from the engine", () => {
    const preview = pmPreview(filled, { today, siteShare: 0.1 });
    assert.equal(preview.kind, "ready");
    assert.ok(preview.kind === "ready");
    assert.deepEqual(preview.first, {
      due_on: "2026-12-14",
      order_on: "2026-12-07",
      on_time_from: "2026-12-11",
      on_time_through: "2026-12-17",
    });
    assert.deepEqual(preview.following, { kind: "date", due_on: "2027-01-13" });
    assert.equal(preview.current, null);
    assert.equal(preview.tolerance.source, "site");
  });

  it("counts a floating PM's next cycle from completion", () => {
    const preview = pmPreview(
      { ...filled, mode: "floating" },
      { today, siteShare: 0.1 },
    );
    assert.ok(preview.kind === "ready");
    assert.deepEqual(preview.following, { kind: "after_completion" });
  });

  it("shows the next due not behind today for a start in the past", () => {
    const preview = pmPreview(
      { ...filled, start_on: "2026-09-01" },
      { today, siteShare: 0.1 },
    );
    assert.ok(preview.kind === "ready");
    assert.equal(preview.first.due_on, "2026-10-01");
    assert.deepEqual(preview.current, { kind: "date", due_on: "2026-11-30" });
  });

  it("shows a saved PM's next due when the schedule is unchanged", () => {
    const current = pm({ start_on: "2026-09-01", next_due_on: "2026-12-30" });
    const preview = pmPreview(pmDraftOf(current), {
      today,
      siteShare: 0.1,
      current,
    });
    assert.ok(preview.kind === "ready");
    assert.deepEqual(preview.current, { kind: "date", due_on: "2026-12-30" });
  });

  it("applies a changed schedule after the open order, as the server does", () => {
    const current = pm({
      start_on: "2026-09-01",
      next_due_on: "2026-12-30",
      open_due_on: "2026-11-30",
    });
    const preview = pmPreview(
      { ...pmDraftOf(current), interval_days: "45" },
      { today, siteShare: 0.1, current },
    );
    assert.ok(preview.kind === "ready");
    assert.deepEqual(preview.current, {
      kind: "after_open_order",
      due_on: "2026-11-30",
    });
  });

  it("restarts a changed schedule after the last recorded due point", () => {
    const current = pm({ start_on: "2026-09-01", next_due_on: "2026-11-30" });
    const edited = { ...pmDraftOf(current), lead_days: "5" };
    const fromToday = pmPreview(edited, { today, siteShare: 0.1, current });
    assert.ok(fromToday.kind === "ready");
    assert.deepEqual(fromToday.current, { kind: "date", due_on: "2026-11-30" });
    const afterSkip = pmPreview(edited, {
      today,
      siteShare: 0.1,
      current,
      lastDue: "2026-11-30",
    });
    assert.ok(afterSkip.kind === "ready");
    assert.deepEqual(afterSkip.current, { kind: "date", due_on: "2026-12-30" });
  });

  it("shows no current date for a switched-off PM", () => {
    const current = pm({
      start_on: "2026-09-01",
      switched_off: true,
      next_due_on: null,
    });
    const preview = pmPreview(
      { ...pmDraftOf(current), interval_days: "45" },
      { today, siteShare: 0.1, current },
    );
    assert.ok(preview.kind === "ready");
    assert.equal(preview.current, null);
  });

  it("shows a 7-day PM on time from the day before to the day after its due day, and its due day only at 0% (PM rule 7, #1042)", () => {
    const weekly = { ...filled, interval_days: "7", lead_days: "3" };
    const preview = pmPreview(weekly, { today, siteShare: 0.1 });
    assert.ok(preview.kind === "ready");
    assert.deepEqual(preview.first, {
      due_on: "2026-11-21",
      order_on: "2026-11-18",
      on_time_from: "2026-11-20",
      on_time_through: "2026-11-22",
    });
    assert.equal(preview.tolerance.days, 1);
    const none = pmPreview(
      { ...weekly, tolerance: "pm", tolerance_percent: "0" },
      { today, siteShare: 0.1 },
    );
    assert.ok(none.kind === "ready");
    assert.equal(none.first.on_time_from, "2026-11-21");
    assert.equal(none.first.on_time_through, "2026-11-21");
    assert.equal(none.tolerance.days, 0);
  });

  it("clears while the fields don't make a schedule", () => {
    assert.deepEqual(
      pmPreview({ ...filled, lead_days: "30" }, { today, siteShare: 0.1 }),
      {
        kind: "none",
      },
    );
  });
});

describe("skipping a cycle", () => {
  it("skips the open order's cycle, or the next one", () => {
    const open = readPmOpenOrder({
      id: ORDER,
      code: "WO-1142",
      pm_cycle_index: 2,
      pm_due_on: "2026-12-14",
      pm_tolerance_days: 3,
    });
    const withOrder = pmSkipTarget(
      view(pm({ cycle_index: 2, next_due_on: "2027-01-13" }), { open }),
    );
    assert.equal(withOrder?.cycle_index, 2);
    assert.equal(withOrder?.due_on, "2026-12-14");
    const none = pmSkipTarget(view(pm()));
    assert.equal(none?.cycle_index, 1);
    assert.equal(none?.order, null);
  });

  it("offers Paused only while the asset is paused", () => {
    const paused = pmSkipTarget(view(pm(), { assetState: "out_of_service" }));
    assert.ok(paused);
    assert.deepEqual(pmSkipBody(paused, " Pump out for rebuild ", true), {
      cycle_index: 1,
      reason: "Pump out for rebuild",
      because: "asset_not_in_service",
    });
    const on = pmSkipTarget(view(pm()));
    assert.ok(on);
    assert.equal("because" in pmSkipBody(on, "Shutdown week", true), false);
  });

  it("has nothing to skip on an ended or switched-off PM", () => {
    assert.equal(pmSkipTarget(view(pm(), { assetState: "retired" })), null);
    assert.equal(pmSkipTarget(view(pm({ switched_off: true }))), null);
    assert.equal(pmSkipTarget(view(pm({ next_due_on: null }))), null);
  });
});
