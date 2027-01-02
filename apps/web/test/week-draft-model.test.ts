import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type DraftPlacement,
  draftImpact,
  type HeldPm,
  NONE_REJECTED,
  type RejectedPlacements,
  type WeekPm,
} from "@hum/session";
import {
  confirmRequest,
  type DraftState,
  draftReducer,
  draftSheetOf,
  editorPreview,
  idleDraft,
  shiftCrewChoices,
} from "../src/week-draft-model.ts";
import {
  CREW_A,
  CREW_B,
  DAY_SHIFT,
  order,
  PERMIT_UNMET,
  uuid,
  WEEK,
} from "./week-fixtures.ts";

const BELT = order({ id: uuid(101), code: "WO-1001", estimated_hours: 8 });
const PUMP = order({
  id: uuid(102),
  code: "WO-1002",
  title: "Rebuild pump seal",
  estimated_hours: 4,
  readiness: PERMIT_UNMET,
  lead_id: uuid(51),
});
const VALVE = order({ id: uuid(103), code: "WO-1003", estimated_hours: 2 });
const DRAFTY = order({ id: uuid(104), code: "WO-1004", status: "approved" });

const ctx = {
  weekStart: WEEK,
  orders: [BELT, PUMP, VALVE],
  shifts: [DAY_SHIFT],
  crews: [CREW_A, CREW_B],
};

const at = (
  o: { id: string },
  day: string,
  crew: string | null = CREW_A.id,
): DraftPlacement => ({
  work_order_id: o.id,
  day,
  shift_id: DAY_SHIFT.id,
  crew_id: crew,
  reason: null,
});

function opened(
  placements: DraftPlacement[],
  context = ctx,
  held: readonly HeldPm[] = [],
) {
  const state = draftReducer(draftReducer(idleDraft, { type: "start" }), {
    type: "drafted",
    placements,
    held,
    ctx: context,
  });
  assert.equal(state.kind, "open");
  return state as Extract<DraftState, { kind: "open" }>;
}

describe("drafting", () => {
  it("prepares, then opens Hum's proposal", () => {
    const preparing = draftReducer(idleDraft, { type: "start" });
    assert.deepEqual(preparing, { kind: "preparing" });
    const open = opened([at(BELT, "2026-12-08"), at(PUMP, "2026-12-09")]);
    assert.deepEqual(
      open.proposal.rows.map((r) => r.order.id),
      [BELT.id, PUMP.id],
    );
    assert.deepEqual(
      open.proposal.leftInBacklog.map((o) => o.id),
      [VALVE.id],
    );
  });

  it("says there is nothing to draft when no Planned work is waiting", () => {
    const state = draftReducer(
      { kind: "preparing" },
      {
        type: "drafted",
        placements: [],
        held: [],
        ctx: { ...ctx, orders: [DRAFTY] },
      },
    );
    assert.deepEqual(state, { kind: "nothing" });
  });

  it("shows work left in the backlog when no placement was proposed", () => {
    const sheet = draftSheetOf(opened([]), ctx, []);
    assert.deepEqual(
      sheet.left.map((row) => row.order.id),
      [BELT.id, PUMP.id, VALVE.id],
    );
  });

  it("says a draft couldn't be used, never that there is nothing to draft (#1799)", () => {
    const rejected: RejectedPlacements = {
      total: 1,
      rows: [{ row: 1, work_order_id: null, reason: "unreadable" }],
    };
    const refused = { type: "allRejected", rejected } as const;
    const state = draftReducer({ kind: "preparing" }, refused);
    assert.deepEqual(state, { kind: "rejected", rejected });
    assert.deepEqual(draftReducer(state, { type: "start" }), {
      kind: "preparing",
    });
    assert.deepEqual(draftReducer(idleDraft, refused), idleDraft);
    const nothingPlanned = draftReducer(
      { kind: "preparing" },
      {
        type: "drafted",
        placements: [],
        held: [],
        rejected,
        ctx: { ...ctx, orders: [DRAFTY] },
      },
    );
    assert.equal(nothingPlanned.kind, "open");
  });

  it("says why rejected work is still in the backlog, after your own choice and a held PM's reason (#1799)", () => {
    const rejected: RejectedPlacements = {
      total: 3,
      rows: [
        { row: 2, work_order_id: PUMP.id, reason: "outside_week" },
        { row: 3, work_order_id: VALVE.id, reason: "unreadable" },
      ],
    };
    const state = draftReducer(
      { kind: "preparing" },
      {
        type: "drafted",
        placements: [at(BELT, "2026-12-08")],
        held: [{ work_order_id: VALVE.id, reason: { kind: "outside_window" } }],
        rejected,
        ctx,
      },
    );
    assert.equal(state.kind, "open");
    if (state.kind !== "open") return;
    const left = draftSheetOf(state, ctx, []).left;
    assert.deepEqual(
      left.map((l) => [l.order.id, l.icon, l.reason]),
      [
        [PUMP.id, "warning", "Placement not used · Day outside this week"],
        [
          VALVE.id,
          "pm-schedule",
          "The draft has no on-time shift for this PM. Choose a shift yourself.",
        ],
      ],
    );
    const request = confirmRequest(state.proposal);
    assert.deepEqual(
      "placements" in request && request.placements.map((p) => p.work_order_id),
      [BELT.id],
    );
    assert.deepEqual(opened([]).rejected, NONE_REJECTED);
  });

  it("ignores an answer that arrives after Stop drafting", () => {
    const stopped = draftReducer({ kind: "preparing" }, { type: "close" });
    assert.deepEqual(
      draftReducer(stopped, {
        type: "drafted",
        placements: [at(BELT, "2026-12-08")],
        held: [],
        ctx,
      }),
      idleDraft,
    );
    assert.deepEqual(draftReducer(stopped, { type: "failed" }), idleDraft);
  });

  it("fails and dismisses back to the week", () => {
    const failed = draftReducer({ kind: "preparing" }, { type: "failed" });
    assert.deepEqual(failed, { kind: "failed" });
    assert.deepEqual(draftReducer(failed, { type: "close" }), idleDraft);
  });
});

describe("editing the proposal", () => {
  it("moves a placement and recalculates the preview", () => {
    const open = opened([at(BELT, "2026-12-08"), at(PUMP, "2026-12-08")]);
    const editing = draftReducer(open, {
      type: "edit",
      editor: {
        workOrderId: PUMP.id,
        day: "2026-12-10",
        shiftId: DAY_SHIFT.id,
        crewId: CREW_B.id,
        leadId: uuid(52),
        startTime: "09:15",
      },
    });
    const moved = draftReducer(editing, { type: "update", ctx });
    assert.equal(moved.kind, "open");
    if (moved.kind !== "open") return;
    const pump = moved.proposal.rows.find((r) => r.order.id === PUMP.id);
    assert.equal(pump?.day, "2026-12-10");
    assert.equal(pump?.crew_id, CREW_B.id);
    assert.equal(pump?.lead_id, uuid(52));
    assert.equal(pump?.start_time, "09:15");
    assert.match(
      draftSheetOf(moved, ctx, [{ id: uuid(52), name: "Ana Diaz" }]).rows[1]
        ?.place ?? "",
      /09:15 · Lead Ana Diaz$/,
    );
    const request = confirmRequest(moved.proposal);
    assert.ok("placements" in request);
    assert.deepEqual(request.placements[1], {
      work_order_id: PUMP.id,
      version: PUMP.version,
      day: "2026-12-10",
      shift_id: DAY_SHIFT.id,
      crew_id: CREW_B.id,
      lead_id: uuid(52),
      scheduled_start_time: "09:15",
    });
    assert.equal(pump?.preview.ok && pump.preview.beforePlanned, 0);
    assert.equal(moved.edited, true);
    assert.equal(moved.editor, null);
  });

  it("previews the editor's target with the other placements counted", () => {
    const open = opened([at(BELT, "2026-12-08"), at(PUMP, "2026-12-09")]);
    const preview = editorPreview(
      open.proposal,
      {
        workOrderId: PUMP.id,
        day: "2026-12-08",
        shiftId: DAY_SHIFT.id,
        crewId: CREW_A.id,
        leadId: null,
        startTime: null,
      },
      ctx,
    );
    assert.ok(preview?.ok);
    assert.match(preview.text, /^Crew A · Tue 8 · 8 \/ \d+ h → 12 \/ \d+ h$/);
    assert.equal(preview.notReady, "Not ready · Permit or lockout");
    assert.equal(preview.problem, null);
  });

  it("gives the reason and the working shifts for an off-shift target", () => {
    const open = opened([at(BELT, "2026-12-08")]);
    const preview = editorPreview(
      open.proposal,
      {
        workOrderId: BELT.id,
        day: "2026-12-12",
        shiftId: DAY_SHIFT.id,
        crewId: CREW_A.id,
        leadId: null,
        startTime: null,
      },
      ctx,
    );
    assert.equal(preview?.ok, false);
  });

  it("leaves a placement in the backlog", () => {
    const open = opened([at(BELT, "2026-12-08"), at(PUMP, "2026-12-09")]);
    const left = draftReducer(open, {
      type: "leave",
      workOrderId: PUMP.id,
      ctx,
    });
    assert.equal(left.kind, "open");
    if (left.kind !== "open") return;
    assert.deepEqual(
      left.proposal.rows.map((r) => r.order.id),
      [BELT.id],
    );
    assert.ok(left.proposal.leftInBacklog.some((o) => o.id === PUMP.id));
  });

  it("asks before discarding edits, and not before discarding none", () => {
    const open = opened([at(BELT, "2026-12-08"), at(PUMP, "2026-12-09")]);
    assert.deepEqual(draftReducer(open, { type: "cancel" }), idleDraft);
    const edited = draftReducer(open, {
      type: "leave",
      workOrderId: PUMP.id,
      ctx,
    });
    const asking = draftReducer(edited, { type: "cancel" });
    assert.equal(asking.kind === "open" && asking.askingDiscard, true);
    const kept = draftReducer(asking, { type: "keepEditing" });
    assert.equal(kept.kind === "open" && kept.askingDiscard, false);
    assert.deepEqual(draftReducer(asking, { type: "close" }), idleDraft);
  });
});

describe("confirming", () => {
  it("sends each placement with the version the Planner saw", () => {
    const open = opened([at(BELT, "2026-12-08", null)]);
    assert.deepEqual(confirmRequest(open.proposal), {
      placements: [
        {
          work_order_id: BELT.id,
          version: 1,
          day: "2026-12-08",
          shift_id: DAY_SHIFT.id,
          crew_id: null,
          lead_id: null,
          scheduled_start_time: null,
        },
      ],
    });
  });

  it("flags rows the page already knows are invalid without asking Hum", () => {
    const withDraft = { ...ctx, orders: [...ctx.orders, DRAFTY] };
    const open = opened(
      [at(BELT, "2026-12-08"), at(DRAFTY, "2026-12-09")],
      withDraft,
    );
    assert.equal(
      draftImpact(open.proposal, withDraft, {}).review,
      "Review 1 placement",
    );
    assert.deepEqual(confirmRequest(open.proposal), {
      refused: [{ work_order_id: DRAFTY.id, reason: "Plan it first" }],
    });
  });

  it("moves refused rows to the top with their reasons, then clears a fixed one", () => {
    const open = opened([at(BELT, "2026-12-08"), at(PUMP, "2026-12-09")]);
    const refused = draftReducer(draftReducer(open, { type: "confirming" }), {
      type: "refused",
      rows: [{ work_order_id: PUMP.id, reason: "WO-1002 is now On hold" }],
    });
    assert.equal(refused.kind, "open");
    assert.equal(
      draftImpact(refused.proposal, ctx, refused.flags).review,
      null,
    );
    if (refused.kind !== "open") return;
    assert.equal(refused.confirming, false);
    const sheet = draftSheetOf(refused, ctx, []);
    assert.equal(sheet.flagged, 1);
    assert.deepEqual(
      sheet.rows.map((r) => [r.row.order.id, r.flag]),
      [
        [PUMP.id, "WO-1002 is now On hold"],
        [BELT.id, null],
      ],
    );
    const fixed = draftReducer(refused, {
      type: "leave",
      workOrderId: PUMP.id,
      ctx,
    });
    assert.equal(
      fixed.kind === "open" && draftSheetOf(fixed, ctx, []).flagged,
      0,
    );
  });

  it("keeps the Planner's own reason through a failed confirm, and asks before discarding it (#1265)", () => {
    const open = opened([at(BELT, "2026-12-08")]);
    assert.deepEqual([open.reason, open.reasonMissing], ["", false]);
    const missing = draftReducer(open, { type: "reasonMissing" });
    const blank = draftReducer(missing, { type: "reason", text: "  " });
    assert.equal(blank.kind === "open" && blank.reasonMissing, true);
    const typed = draftReducer(blank, { type: "reason", text: "Late parts" });
    assert.equal(typed.kind === "open" && typed.reasonMissing, false);
    const failed = draftReducer(draftReducer(typed, { type: "confirming" }), {
      type: "confirmFailed",
    });
    assert.equal(failed.kind === "open" && failed.reason, "Late parts");
    const asking = draftReducer(failed, { type: "cancel" });
    assert.equal(asking.kind === "open" && asking.askingDiscard, true);
  });

  it("keeps the draft open when the confirm fails", () => {
    const open = opened([at(BELT, "2026-12-08")]);
    const failed = draftReducer(draftReducer(open, { type: "confirming" }), {
      type: "confirmFailed",
    });
    assert.equal(failed.kind, "open");
    assert.equal(failed.kind === "open" && failed.confirming, false);
    assert.match(
      failed.kind === "open" ? (failed.problem ?? "") : "",
      /Nothing was scheduled/,
    );
  });
});

describe("the proposal sheet", () => {
  it("counts overlapping proposed work once, keeping invalid rows and unknown hours apart", () => {
    const day = "2026-12-08";
    const unknown = { ...DRAFTY, estimated_hours: null };
    const context = { ...ctx, orders: [...ctx.orders, unknown] };
    const draft = opened(
      context.orders.map((job) => at(job, day)),
      context,
    );
    const impact = draftImpact(draft.proposal, context, {});
    assert.equal(impact.blocked, "1 placement needs changes");
    assert.equal(impact.unestimated, "1 job without an estimate");
    assert.deepEqual(
      impact.overloads.map((cell) => [cell.name, cell.load, cell.excess]),
      [["Crew A · Day shift", "14 / 12 h", "2 h over"]],
    );
    assert.equal(
      draftSheetOf(draft, context, []).rows.find(
        (r) => r.row.order.id === unknown.id,
      )?.hours,
      "No estimate",
    );
    const change = draftReducer(draft, {
      type: "leave",
      workOrderId: unknown.id,
      ctx: context,
    });
    assert.ok(change.kind === "open");
    assert.equal(
      draftSheetOf(change, context, []).left.find(
        (row) => row.order.id === unknown.id,
      )?.reason,
      "You left it in the backlog",
    );
    assert.equal(draftImpact(change.proposal, context, {}).blocked, null);
    const back = draftReducer(change, {
      type: "leave",
      workOrderId: BELT.id,
      ctx: context,
    });
    assert.ok(back.kind === "open");
    assert.deepEqual(draftImpact(back.proposal, context, {}).overloads, []);
  });
  it("summarises placements and hours and names each row's place", () => {
    const open = opened([at(BELT, "2026-12-08"), at(PUMP, "2026-12-09")]);
    const sheet = draftSheetOf(open, ctx, [
      { id: uuid(51), name: "Dana Reyes" },
    ]);
    assert.equal(sheet.summary, "2 placements · 12 h");
    assert.deepEqual(
      sheet.rows.map((r) => [r.place, r.hours, r.notReady]),
      [
        ["Tue 8 · Day shift · Crew A", "8 h", null],
        [
          "Wed 9 · Day shift · Crew A · Lead Dana Reyes",
          "4 h",
          "Not ready · Permit or lockout",
        ],
      ],
    );
    assert.deepEqual(
      sheet.left.map((l) => [l.order.id, l.icon, l.reason]),
      [[VALVE.id, "crew", "No crew with free hours"]],
    );
  });

  it("offers each crew on its shift, then the shift with no crew", () => {
    assert.deepEqual(
      shiftCrewChoices([DAY_SHIFT], [CREW_A, CREW_B]).map((c) => c.label),
      ["Crew A · Day shift", "Crew B · Day shift", "Day shift · No crew"],
    );
  });
});

describe("PMs in the Proposal (#533)", () => {
  const pm = (o: { id: string }, change: Partial<WeekPm> = {}): WeekPm => ({
    work_order_id: o.id,
    asset_id: "asset-1",
    due_this_week: true,
    due_on: "2026-12-10",
    due_reading: null,
    forecast: null,
    governing: "time",
    day: "2026-12-10",
    window: {
      kind: "days",
      from: "2026-12-08",
      through: "2026-12-12",
      forecast: false,
      opened: false,
    },
    no_forecast: null,
    group_key: null,
    ...change,
  });
  const pms = (list: WeekPm[]) => ({
    pms: list,
    assetName: (id: string) => (id === "asset-1" ? "Drive Motor M-304" : ""),
  });

  it("counts PMs inside their window, and recounts after an edit", () => {
    const open = opened([at(BELT, "2026-12-09"), at(VALVE, "2026-12-10")]);
    const both = pms([pm(BELT), pm(VALVE)]);
    assert.equal(
      draftSheetOf(open, ctx, [], both).summary,
      "2 placements · 10 h · 2 PMs inside their window",
    );
    const editing = draftReducer(open, {
      type: "edit",
      editor: {
        workOrderId: VALVE.id,
        day: "2026-12-07",
        shiftId: DAY_SHIFT.id,
        crewId: CREW_A.id,
        leadId: null,
        startTime: null,
      },
    });
    const moved = draftReducer(editing, { type: "update", ctx });
    assert.equal(moved.kind, "open");
    if (moved.kind !== "open") return;
    const sheet = draftSheetOf(moved, ctx, [], both);
    assert.equal(sheet.summary, "2 placements · 10 h · 1 PM inside its window");
    const valve = sheet.rows.find((r) => r.row.order.id === VALVE.id);
    assert.equal(valve?.reading?.reading, "early");
    assert.equal(valve?.reading?.status, "Early here");
  });

  it("leaves the summary as it was with no PM, or before the week's answer", () => {
    const open = opened([at(BELT, "2026-12-09")]);
    assert.equal(
      draftSheetOf(open, ctx, [], null).summary,
      "1 placement · 8 h",
    );
    assert.equal(
      draftSheetOf(open, ctx, [], pms([])).summary,
      "1 placement · 8 h",
    );
  });

  it("puts PMs on one asset placed together under one head", () => {
    const open = opened([
      at(BELT, "2026-12-09"),
      at(PUMP, "2026-12-09"),
      at(VALVE, "2026-12-09"),
    ]);
    const sheet = draftSheetOf(
      open,
      ctx,
      [],
      pms([pm(BELT, { group_key: "g" }), pm(VALVE, { group_key: "g" })]),
    );
    assert.deepEqual(
      sheet.rows.map((r) => r.row.order.id),
      [BELT.id, VALVE.id, PUMP.id],
    );
    assert.deepEqual(sheet.rows[0]?.groupHead, {
      text: "Drive Motor M-304 · 2 PMs placed together",
      hours: "10 h",
    });
    assert.equal(sheet.rows[1]?.groupHead, null);
  });

  it("keeps a group apart when its members land on different days", () => {
    const open = opened([at(BELT, "2026-12-09"), at(VALVE, "2026-12-10")]);
    const sheet = draftSheetOf(
      open,
      ctx,
      [],
      pms([pm(BELT, { group_key: "g" }), pm(VALVE, { group_key: "g" })]),
    );
    assert.ok(sheet.rows.every((r) => r.groupHead === null));
  });

  it("says why Hum held a PM back", () => {
    const open = opened([at(BELT, "2026-12-09")], ctx, [
      {
        work_order_id: VALVE.id,
        reason: { kind: "no_forecast", reason: "few_readings" },
      },
    ]);
    const valve = draftSheetOf(open, ctx, []).left.find(
      (l) => l.order.id === VALVE.id,
    );
    assert.equal(valve?.icon, "no-forecast");
    assert.match(
      valve?.reason ?? "",
      /^No forecast · .*\. Choose a shift yourself\.$/,
    );
  });

  it("reads the edited day in the editor preview", () => {
    const open = opened([at(BELT, "2026-12-09")]);
    const preview = editorPreview(
      open.proposal,
      {
        workOrderId: BELT.id,
        day: "2026-12-10",
        shiftId: DAY_SHIFT.id,
        crewId: CREW_A.id,
        leadId: null,
        startTime: null,
      },
      ctx,
      pm(BELT, {
        window: {
          kind: "days",
          from: "2026-12-07",
          through: "2026-12-09",
          forecast: false,
          opened: false,
        },
      }),
    );
    assert.ok(preview?.ok);
    if (!preview?.ok) return;
    assert.equal(preview.reading?.status, "Late here");
  });
});
