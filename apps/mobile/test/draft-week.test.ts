import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  proposeWeekDraft,
  type RejectedPlacements,
  type SiteCrew,
  type SiteShift,
  type WeekPm,
  type WorkOrder,
} from "@hum/session";
import {
  confirmedText,
  confirmPlanOf,
  type DraftState,
  draftReducer,
  draftViewOf,
  editPreviewOf,
  hasDraftableWork,
  idleDraft,
  preparingLine,
} from "../src/work-orders/draft-week.ts";
import { parseDraft } from "../src/work-orders/week-api.ts";

// Draft week on the phone (#175). Sample: Dallas Plant 02, week 50;
// planner Priya Nair, lead Dana Reyes.

const WEEK = "2026-12-07";
const day: SiteShift = {
  id: "s-day",
  site_id: "site-1",
  name: "Day shift",
  start_time: "06:00",
  end_time: "18:00",
  rotation_kind: "weekly",
  days_of_week: [1, 2, 3, 4],
  cycle_pattern: null,
  effective_on: "2026-11-30",
  archived_at: null,
  version: 1,
};
const crew = (id: string, name: string, member: string): SiteCrew => ({
  id,
  site_id: "site-1",
  name,
  shift_id: "s-day",
  member_ids: [member],
  archived_at: null,
  version: 1,
});
const crews = [crew("c-a", "Crew A", "p-1"), crew("c-b", "Crew B", "p-2")];
const people = [
  {
    id: "p-dana",
    name: "Dana Reyes",
    roles: ["Technician" as const],
    active: true,
  },
];

function order(over: Partial<WorkOrder>): WorkOrder {
  return {
    id: "wo-1",
    site_id: "site-1",
    code: "WO-1001",
    asset_id: "a-1",
    location_id: "loc-1",
    title: "Inspect belt",
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: 4,
    urgency: "normal",
    priority: 3,
    priority_overridden: false,
    target_from: "2026-12-07T00:00:00Z",
    finish_by: "2026-12-14T00:00:00Z",
    status: "planned",
    status_since: "2026-12-07T00:00:00Z",
    lead_id: null,
    assignee_ids: [],
    crew_id: null,
    scheduled_day: null,
    scheduled_shift_id: null,
    scheduled_start_time: null,
    readiness: [],
    created_at: "2026-12-06T00:00:00Z",
    created_by: "p-1",
    version: 3,
    ...over,
  };
}

const PERMIT: WorkOrder["readiness"] = [
  {
    check: "permit_or_lockout",
    met: false,
    note: null,
    applied_by_name: "Priya Nair",
    applied_by_role: "Planner",
    applied_at: "2026-12-06T09:00:00Z",
    marked_by: null,
    marked_by_name: null,
    marked_by_role: null,
    marked_at: null,
  },
];

const BELT = order({
  id: "wo-belt",
  code: "WO-1001",
  estimated_hours: 6,
  lead_id: "p-dana",
});
const PUMP = order({
  id: "wo-pump",
  code: "WO-1002",
  title: "Rebuild pump seal",
  estimated_hours: 4,
  readiness: PERMIT,
});
const FAN = order({
  id: "wo-fan",
  code: "WO-1003",
  title: "Balance fan",
  estimated_hours: 2,
});
const VALVE = order({
  id: "wo-valve",
  code: "WO-1004",
  title: "Replace valve",
  estimated_hours: 2,
  readiness: PERMIT,
});
const ctx = {
  weekStart: WEEK,
  orders: [BELT, PUMP, FAN, VALVE],
  shifts: [day],
  crews,
};

const proposal = proposeWeekDraft({
  ...ctx,
  placements: [
    {
      work_order_id: BELT.id,
      day: "2026-12-07",
      shift_id: "s-day",
      crew_id: "c-a",
      reason: null,
    },
    {
      work_order_id: PUMP.id,
      day: "2026-12-10",
      shift_id: "s-day",
      crew_id: "c-a",
      reason: null,
    },
  ],
});

const open = (): Extract<DraftState, { kind: "open" }> => {
  const state = draftReducer(draftReducer(idleDraft, { type: "start" }), {
    type: "received",
    proposal,
  });
  assert.equal(state.kind, "open");
  return state as Extract<DraftState, { kind: "open" }>;
};

describe("asking Hum for a Draft week", () => {
  it("prepares, then opens the proposal", () => {
    const preparing = draftReducer(idleDraft, { type: "start" });
    assert.equal(preparing.kind, "preparing");
    assert.equal(preparingLine(WEEK), "Proposal · Hum is drafting week 50…");
    assert.equal(open().proposal.rows.length, 2);
  });

  it("drops an answer that arrives after Stop drafting", () => {
    const stopped = draftReducer(draftReducer(idleDraft, { type: "start" }), {
      type: "stop",
    });
    assert.deepEqual(
      draftReducer(stopped, { type: "received", proposal }),
      idleDraft,
    );
    assert.deepEqual(draftReducer(stopped, { type: "failed" }), idleDraft);
  });

  it("says when there's nothing to draft, or that the draft failed, until dismissed", () => {
    const start = draftReducer(idleDraft, { type: "start" });
    assert.equal(draftReducer(start, { type: "nothing" }).kind, "nothing");
    const failed = draftReducer(start, { type: "failed" });
    assert.equal(failed.kind, "failed");
    assert.deepEqual(draftReducer(failed, { type: "dismiss" }), idleDraft);
    assert.equal(hasDraftableWork([order({ status: "scheduled" })]), false);
    assert.equal(hasDraftableWork([FAN]), true);
  });
});

describe("a draft with rows Hum couldn't use (#1799)", () => {
  const rejected: RejectedPlacements = {
    total: 2,
    rows: [
      { row: 1, work_order_id: FAN.id, reason: "outside_week" },
      { row: 3, work_order_id: VALVE.id, reason: "unreadable" },
    ],
  };
  const answered = {
    proposal: { rows: proposal.rows, leftInBacklog: [], totals: [] },
    held_pms: [],
  };

  it("reads the rejected rows, and an older server's answer without them", () => {
    const placements = proposal.rows.map((r) => ({
      work_order_id: r.order.id,
      day: r.day,
      shift_id: r.shift_id,
      crew_id: r.crew_id,
      reason: null,
    }));
    assert.deepEqual(
      parseDraft({ ...answered, rejected_placements: rejected }),
      { kind: "placements", placements, held: [], rejected },
    );
    assert.deepEqual(parseDraft(answered), {
      kind: "placements",
      placements,
      held: [],
      rejected: { total: 0, rows: [] },
    });
    assert.deepEqual(
      parseDraft({
        proposal: null,
        reason: "all_rejected",
        rejected_placements: rejected,
      }),
      { kind: "all_rejected", rejected },
    );
    assert.deepEqual(parseDraft({ proposal: null, reason: "unavailable" }), {
      kind: "unavailable",
    });
  });

  it("refuses an answer with a broken row instead of dropping the row", () => {
    const rows = [...proposal.rows, { order: BELT, day: "Monday" }];
    assert.throws(() => parseDraft({ ...answered, proposal: { rows } }));
    assert.throws(() =>
      parseDraft({ ...answered, rejected_placements: { total: 1 } }),
    );
  });

  it("says the draft couldn't be used, never that there is nothing to draft", () => {
    const refused = { type: "allRejected", rejected } as const;
    const start = draftReducer(idleDraft, { type: "start" });
    const state = draftReducer(start, refused);
    assert.deepEqual(state, { kind: "rejected", rejected });
    assert.deepEqual(draftReducer(idleDraft, refused), idleDraft);
    assert.deepEqual(draftReducer(state, { type: "dismiss" }), idleDraft);
  });

  it("says why rejected work is still in the backlog, and confirms only the valid rows", () => {
    const state = draftReducer(
      { kind: "preparing" },
      { type: "received", proposal, rejected },
    );
    assert.equal(state.kind, "open");
    if (state.kind !== "open") return;
    assert.deepEqual(
      draftViewOf(state, { shifts: [day], crews, people }).left.map((l) => [
        l.order.code,
        l.icon,
        l.reason,
      ]),
      [
        ["WO-1003", "warning", "Placement not used · Day outside this week"],
        [
          "WO-1004",
          "warning",
          "Placement not used · Missing or unreadable details",
        ],
      ],
    );
    const plan = confirmPlanOf(state.proposal);
    assert.deepEqual(
      plan.kind === "send" && plan.placements.map((p) => p.work_order_id),
      [BELT.id, PUMP.id],
    );
  });
});

describe("the proposal sheet", () => {
  it("lists each placement with its day, shift, crew, lead, hours and unmet check", () => {
    const view = draftViewOf(open(), { shifts: [day], crews, people });
    assert.equal(view.summary, "2 placements · 10 h");
    assert.deepEqual(
      view.rows.map((r) => [r.row.order.code, r.line, r.hours, r.notReady]),
      [
        [
          "WO-1001",
          "Mon 7 · Day shift · Crew A · Lead Dana Reyes",
          "6 h",
          null,
        ],
        [
          "WO-1002",
          "Thu 10 · Day shift · Crew A",
          "4 h",
          "Not ready · Permit or lockout",
        ],
      ],
    );
    assert.deepEqual(
      view.left.map((l) => [l.order.code, l.icon, l.reason]),
      [
        ["WO-1003", "crew", "No crew with free hours"],
        ["WO-1004", "warning", "Not ready · Permit or lockout"],
      ],
    );
    assert.equal(view.flagged, null);
  });

  it("previews an edit with the rest of the proposal counted, and changes only the proposal", () => {
    const state = open();
    const to = { day: "2026-12-07", shiftId: "s-day", crewId: "c-a" };
    const { lines, preview } = editPreviewOf(state.proposal, PUMP.id, to, ctx);
    assert.equal(preview?.ok, true);
    assert.match(
      lines[0] ?? "",
      /^Crew A · Mon 7 · 6 \/ \d+\u00a0h → 10 \/ \d+\u00a0h$/,
    );
    assert.equal(lines[1], "Not ready · Permit or lockout");
    const moved = draftReducer(state, { type: "update", id: PUMP.id, to, ctx });
    assert.equal(moved.kind === "open" && moved.edited, true);
    assert.deepEqual(
      moved.kind === "open" &&
        moved.proposal.rows.map((r) => [r.order.id, r.day]),
      [
        [BELT.id, "2026-12-07"],
        [PUMP.id, "2026-12-07"],
      ],
    );
  });

  it("names the shifts that work when the target day is off", () => {
    const { lines, preview } = editPreviewOf(
      proposal,
      PUMP.id,
      { day: "2026-12-12", shiftId: "s-day", crewId: "c-a" },
      ctx,
    );
    assert.equal(preview?.ok, false);
    assert.ok(lines.length >= 1);
  });

  it("leaves a placement in the backlog and says the Planner left it there", () => {
    const state = draftReducer(open(), { type: "leave", id: BELT.id, ctx });
    assert.equal(state.kind, "open");
    if (state.kind !== "open") return;
    assert.deepEqual(
      state.proposal.rows.map((r) => r.order.id),
      [PUMP.id],
    );
    const left = draftViewOf(state, { shifts: [day], crews, people }).left;
    assert.deepEqual(
      left.find((l) => l.order.id === BELT.id),
      { order: BELT, icon: "history", reason: "You left it in the backlog" },
    );
  });

  it("asks before discarding edits, and closes at once when nothing was edited", () => {
    assert.deepEqual(draftReducer(open(), { type: "cancel" }), idleDraft);
    const edited = draftReducer(open(), { type: "leave", id: FAN.id, ctx });
    const asking = draftReducer(edited, { type: "cancel" });
    assert.equal(asking.kind === "open" && asking.askDiscard, true);
    const kept = draftReducer(asking, { type: "keepEditing" });
    assert.equal(kept.kind === "open" && kept.askDiscard, false);
    assert.deepEqual(draftReducer(asking, { type: "discard" }), idleDraft);
  });
});

describe("confirming a Draft week", () => {
  it("sends every placement with the version the Planner saw", () => {
    assert.deepEqual(confirmPlanOf(proposal), {
      kind: "send",
      placements: [
        {
          work_order_id: BELT.id,
          version: 3,
          day: "2026-12-07",
          shift_id: "s-day",
          crew_id: "c-a",
        },
        {
          work_order_id: PUMP.id,
          version: 3,
          day: "2026-12-10",
          shift_id: "s-day",
          crew_id: "c-a",
        },
      ],
    });
  });

  it("sends an edited start time and an explicitly cleared lead", () => {
    const opened = draftReducer(
      { kind: "preparing" },
      { type: "received", proposal },
    );
    const edited = draftReducer(opened, {
      type: "update",
      id: BELT.id,
      to: {
        day: "2026-12-07",
        shiftId: "s-day",
        crewId: "c-a",
        leadId: null,
        startTime: "08:30",
      },
      ctx,
    });
    assert.equal(edited.kind, "open");
    const plan = confirmPlanOf(edited.proposal);
    assert.equal(plan.kind, "send");
    assert.deepEqual(
      plan.placements.find((p) => p.work_order_id === BELT.id),
      {
        work_order_id: BELT.id,
        version: 3,
        day: "2026-12-07",
        shift_id: "s-day",
        crew_id: "c-a",
        lead_id: null,
        scheduled_start_time: "08:30",
      },
    );
  });

  it("flags rows the phone already knows can't be scheduled, without asking the server", () => {
    const approved = order({
      id: "wo-new",
      code: "WO-1009",
      estimated_hours: null,
      status: "approved",
    });
    const withToPlan = proposeWeekDraft({
      ...ctx,
      orders: [...ctx.orders, approved],
      placements: [
        {
          work_order_id: approved.id,
          day: "2026-12-08",
          shift_id: "s-day",
          crew_id: "c-b",
          reason: null,
        },
      ],
    });
    const view = draftViewOf(
      { ...open(), proposal: withToPlan },
      { ...ctx, people },
    );
    assert.equal(view.flagged, null);
    assert.equal(view.rows[0]?.problem, "Plan it first");
    assert.equal(view.rows[0]?.hours, "No estimate");
    assert.deepEqual(confirmPlanOf(withToPlan), {
      kind: "flag",
      rows: [{ work_order_id: approved.id, reason: "Plan it first" }],
    });
  });

  it("keeps the draft open on a refusal, moves flagged rows first and clears a flag once fixed", () => {
    const confirming = draftReducer(open(), { type: "confirming" });
    const refused = draftReducer(confirming, {
      type: "refused",
      rows: [
        { work_order_id: PUMP.id, reason: "No longer Planned" },
        { work_order_id: "wo-elsewhere", reason: "Not found at this site" },
      ],
    });
    assert.equal(refused.kind, "open");
    if (refused.kind !== "open") return;
    assert.equal(refused.confirming, false);
    const view = draftViewOf(refused, { shifts: [day], crews, people });
    assert.equal(
      view.flagged,
      "1 placement changed since Hum drafted. Fix it or leave it in the backlog, then confirm again.",
    );
    assert.deepEqual(
      view.rows.map((r) => [r.row.order.id, r.problem]),
      [
        [PUMP.id, "No longer Planned"],
        [BELT.id, null],
      ],
    );
    const fixed = draftReducer(refused, {
      type: "update",
      id: PUMP.id,
      to: { day: "2026-12-08", shiftId: "s-day", crewId: "c-b" },
      ctx,
    });
    assert.equal(fixed.kind === "open" && Object.keys(fixed.flags).length, 0);
  });

  it("keeps the Planner's own reason through a failed confirm, and asks before discarding it (#1265)", () => {
    assert.deepEqual([open().reason, open().reasonProblem], ["", null]);
    const refused = draftReducer(open(), {
      type: "reasonRefused",
      problem: "Add a reason",
    });
    assert.equal(
      refused.kind === "open" && refused.reasonProblem,
      "Add a reason",
    );
    const typed = draftReducer(refused, { type: "reason", text: "Late parts" });
    assert.equal(typed.kind === "open" && typed.reasonProblem, null);
    const failed = draftReducer(draftReducer(typed, { type: "confirming" }), {
      type: "confirmFailed",
    });
    assert.equal(failed.kind === "open" && failed.reason, "Late parts");
    const asking = draftReducer(failed, { type: "cancel" });
    assert.equal(asking.kind === "open" && asking.askDiscard, true);
  });

  it("keeps the draft when the confirm doesn't reach Hum, and closes it once confirmed", () => {
    const failed = draftReducer(draftReducer(open(), { type: "confirming" }), {
      type: "confirmFailed",
    });
    assert.equal(failed.kind === "open" && failed.confirmFailed, true);
    assert.deepEqual(draftReducer(failed, { type: "confirmed" }), idleDraft);
  });

  it("tells the Planner how many were scheduled and how many stay in the backlog", () => {
    assert.equal(
      confirmedText(9, 2),
      "Draft week confirmed · 9 work orders scheduled · 2 stay in the backlog",
    );
    assert.equal(
      confirmedText(1, 1),
      "Draft week confirmed · 1 work order scheduled · 1 stays in the backlog",
    );
  });
});

describe("PMs in the Proposal (#533)", () => {
  // Two PMs on Conveyor C-2 drafted together, a meter PM Hum couldn't date.
  const GREASE = order({
    id: "wo-grease",
    code: "WO-2556",
    title: "Monthly grease",
    work_type: "preventive",
    estimated_hours: 2,
  });
  const OIL = order({
    id: "wo-oil",
    code: "WO-2557",
    title: "Oil sample",
    work_type: "preventive",
    estimated_hours: 1.5,
  });
  const HOURS = order({
    id: "wo-hours",
    code: "WO-2558",
    title: "Gearbox service",
    work_type: "preventive",
  });
  const pm = (id: string, over: Partial<WeekPm> = {}): WeekPm => ({
    work_order_id: id,
    asset_id: "a-1",
    due_this_week: true,
    due_on: "2026-12-08",
    due_reading: null,
    forecast: null,
    governing: "time",
    day: "2026-12-08",
    window: {
      kind: "days",
      from: "2026-12-07",
      through: "2026-12-09",
      forecast: false,
      opened: false,
    },
    no_forecast: null,
    group_key: "a-1:2026-W50",
    ...over,
  });
  const pms = [
    pm(GREASE.id),
    pm(OIL.id),
    pm(HOURS.id, {
      due_on: null,
      due_reading: { value: 3250, unit: "hr", from: 3200, through: 3300 },
      governing: "meter",
      day: null,
      window: null,
      no_forecast: "no_readings",
      group_key: null,
    }),
  ];
  const pmCtx = { ...ctx, orders: [GREASE, OIL, HOURS, VALVE] };
  const placed = (id: string) => ({
    work_order_id: id,
    day: "2026-12-08",
    shift_id: "s-day",
    crew_id: "c-a",
    reason: null,
  });
  const drafted = draftReducer(draftReducer(idleDraft, { type: "start" }), {
    type: "received",
    proposal: proposeWeekDraft({
      ...pmCtx,
      placements: [placed(GREASE.id), placed(OIL.id)],
    }),
    held: [
      {
        work_order_id: HOURS.id,
        reason: { kind: "no_forecast", reason: "no_readings" },
      },
    ],
  }) as Extract<DraftState, { kind: "open" }>;
  const draftPms = {
    pms,
    weekStart: WEEK,
    assetName: (id: string) => (id === "a-1" ? "Conveyor C-2" : id),
  };
  const viewOf = (state: Extract<DraftState, { kind: "open" }>) =>
    draftViewOf(state, { shifts: [day], crews, people }, draftPms);

  it("counts PMs inside their window and reads each PM row", () => {
    const view = viewOf(drafted);
    assert.equal(
      view.summary,
      "2 placements · 3.5 h · 2 PMs inside their window",
    );
    assert.deepEqual(
      view.rows.map((r) => r.reading?.status),
      ["On time", "On time"],
    );
  });

  it("heads PMs placed together with the asset and summed hours", () => {
    const [first, second] = viewOf(drafted).rows;
    assert.deepEqual(first?.groupHead, {
      text: "Conveyor C-2 · 2 PMs placed together",
      hours: "3.5 h",
    });
    assert.equal(second?.groupHead, null);
  });

  it("says why Hum left a PM in the backlog, with its icon", () => {
    const left = viewOf(drafted).left;
    const hours = left.find((l) => l.order.id === HOURS.id);
    assert.equal(hours?.icon, "no-forecast");
    assert.match(hours?.reason ?? "", /^No forecast/);
    assert.match(hours?.reason ?? "", /Choose a shift yourself\.$/);
    // Other work keeps the #150 readiness reason.
    assert.equal(left.find((l) => l.order.id === VALVE.id)?.icon, "warning");
    const outside = draftReducer(draftReducer(idleDraft, { type: "start" }), {
      type: "received",
      proposal: drafted.proposal,
      held: [{ work_order_id: VALVE.id, reason: { kind: "outside_window" } }],
    }) as Extract<DraftState, { kind: "open" }>;
    assert.equal(
      viewOf(outside).left.find((l) => l.order.id === VALVE.id)?.icon,
      "pm-schedule",
    );
  });

  it("reads an edit's new day, and recounts after Update", () => {
    const to = { day: "2026-12-10", shiftId: "s-day", crewId: "c-a" };
    const { reading, preview } = editPreviewOf(
      drafted.proposal,
      OIL.id,
      to,
      pmCtx,
      pms[1],
    );
    // Late here warns; the move stays allowed.
    assert.equal(preview?.ok, true);
    assert.equal(reading?.reading, "late");
    assert.equal(reading?.status, "Late here");
    const moved = draftReducer(drafted, {
      type: "update",
      id: OIL.id,
      to,
      ctx: pmCtx,
    }) as Extract<DraftState, { kind: "open" }>;
    const view = viewOf(moved);
    assert.equal(view.summary, "2 placements · 3.5 h · 1 PM inside its window");
    assert.ok(view.rows.every((r) => r.groupHead === null));
  });

  it("shows no reading or count without the week's answer", () => {
    const view = draftViewOf(drafted, { shifts: [day], crews, people });
    assert.equal(view.summary, "2 placements · 3.5 h");
    assert.ok(view.rows.every((r) => r.reading === null));
  });
});
