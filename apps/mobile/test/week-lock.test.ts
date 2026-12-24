import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import {
  buildPlannerWeek,
  type PlannerWeekLock,
  type SiteCrew,
  type SiteShift,
  type WeekBaseline,
  type WeekScheduleChange,
  type WorkOrder,
  type WorkOrderHold,
  type WorkOrderTime,
} from "@hum/session";
import type { Json, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { planWorkOrder } from "../src/work-orders/store.ts";
import {
  breakInOrdersOf,
  lockedMoveOf,
  lockPreviewOf,
  moveReasonMessage,
  type PendingMove,
  pendingMovesOf,
  reportInputsOf,
  unlockBody,
  unlockReason,
  type WeekRows,
  weekActionsOf,
  weekBandOf,
  weekLockOf,
  weekRowsOf,
  weekSpan,
  withAnswer,
} from "../src/work-orders/week-lock.ts";

// Locked weeks on the phone (#175). Sample: Northfield Foods, Dallas Plant
// 02, week 50 (Mon 7 – Sun 13 Dec 2026), site time Chicago; planner Priya Nair.

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const OTHER_SITE = "7a2d3b63-1e1f-4c76-8b68-2a1e8d4c0b12";
const LINE = "1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9";
const DAY = "8c9d0e1f-2a3b-4c5d-8e6f-7a8b9c0d1e2f";
const CREW_A = "a0e1f2a3-b4c5-4d6e-8f70-9c0d1e2f3a4b";
const CREW_B = "a1e1f2a3-b4c5-4d6e-8f70-9c0d1e2f3a4b";
const PRIYA = "0d9c8b7a-6f5e-4d3c-8b2a-1f0e9d8c7b6a";
const MARCUS = "0d9c8b7a-6f5e-4d3c-8b2a-1f0e9d8c7b6b";
const WEEK = "2026-12-07";
const TZ = "America/Chicago";
const WEEK_ID = "5a000000-0000-4000-8000-000000000001";
const B1 = "5b000000-0000-4000-8000-000000000001";
const B2 = "5b000000-0000-4000-8000-000000000002";
const A = "40000000-0000-4000-8000-00000000000a";
const B = "40000000-0000-4000-8000-00000000000b";
const C = "40000000-0000-4000-8000-00000000000c";
const D = "40000000-0000-4000-8000-00000000000d";
const E = "40000000-0000-4000-8000-00000000000e";
const F = "40000000-0000-4000-8000-00000000000f";

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const shifts: SiteShift[] = [
  {
    id: DAY,
    site_id: SITE,
    name: "Day shift",
    start_time: "06:00",
    end_time: "14:00",
    rotation_kind: "weekly",
    days_of_week: [1, 2, 3, 4, 5],
    cycle_pattern: null,
    effective_on: "2026-11-30",
    archived_at: null,
  } as SiteShift,
];
const crews: SiteCrew[] = [
  {
    id: CREW_A,
    site_id: SITE,
    name: "Crew A",
    shift_id: DAY,
    member_ids: [],
    archived_at: null,
    version: 1,
  },
  {
    id: CREW_B,
    site_id: SITE,
    name: "Crew B",
    shift_id: DAY,
    member_ids: [],
    archived_at: null,
    version: 1,
  },
];

function order(
  id: string,
  code: string,
  patch: Partial<WorkOrder> = {},
): WorkOrder {
  return {
    id,
    site_id: SITE,
    code,
    asset_id: null,
    location_id: LINE,
    title: `Work ${code}`,
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: 2,
    status: "scheduled",
    status_since: "2026-12-01T08:00:00.000Z",
    urgency: "normal",
    priority: 3,
    priority_overridden: false,
    target_from: "2026-12-01T08:00:00.000Z",
    finish_by: "2026-12-20T08:00:00.000Z",
    readiness: [],
    created_by: PRIYA,
    created_at: "2026-12-01T08:00:00.000Z",
    version: 1,
    lead_id: null,
    assignee_ids: [],
    crew_id: CREW_A,
    scheduled_day: "2026-12-08",
    scheduled_shift_id: DAY,
    scheduled_start_time: null,
    ...patch,
  };
}

const entry = (id: string, code: string, day = "2026-12-08") => ({
  work_order_id: id,
  code,
  title: `Work ${code}`,
  day,
  shift_id: DAY,
  crew_id: CREW_A,
  lead_id: null,
  hours: 2,
});

const baseline1: WeekBaseline = {
  id: B1,
  site_id: SITE,
  week_start: WEEK,
  entries: [entry(A, "WO-1001"), entry(B, "WO-1002")],
  locked_by_name: "Priya Nair",
  created_by: PRIYA,
  created_at: "2026-12-04T20:20:00.000Z",
};
const baseline2: WeekBaseline = {
  ...baseline1,
  id: B2,
  entries: [...baseline1.entries, entry(C, "WO-1003")],
  created_at: "2026-12-05T16:02:00.000Z",
};
const relocked: PlannerWeekLock = {
  id: WEEK_ID,
  site_id: SITE,
  week_start: WEEK,
  locked: true,
  baseline_id: B2,
  locked_at: "2026-12-05T16:02:00.000Z",
  locked_by: PRIYA,
  locked_by_name: "Priya Nair",
  unlocked_at: null,
  unlocked_by: null,
  unlocked_by_name: null,
  unlock_reason: null,
  version: 3,
};

function change(
  id: string,
  workOrderId: string,
  at: string,
  from: string | null,
  to: string | null,
  reason: string,
  toCrew = CREW_A,
): WeekScheduleChange {
  return {
    id,
    site_id: SITE,
    week_start: WEEK,
    work_order_id: workOrderId,
    from_day: from,
    from_shift_id: from && DAY,
    from_crew_id: from && CREW_A,
    from_lead_id: null,
    to_day: to,
    to_shift_id: to && DAY,
    to_crew_id: to && toCrew,
    to_lead_id: null,
    reason,
    actor_name: "Priya Nair",
    made_at: null,
    made_offline: false,
    created_by: PRIYA,
    created_at: at,
  };
}

const C1 = "5c000000-0000-4000-8000-000000000001";
const C2 = "5c000000-0000-4000-8000-000000000002";
const C3 = "5c000000-0000-4000-8000-000000000003";
const lockEvent = (baseline: typeof baseline1) => ({
  id:
    baseline.id === B1
      ? "5d000000-0000-4000-8000-000000000001"
      : "5d000000-0000-4000-8000-000000000002",
  site_id: baseline.site_id,
  week_start: baseline.week_start,
  kind: "locked" as const,
  baseline_id: baseline.id,
  reason: null,
  actor_name: baseline.locked_by_name,
  created_by: baseline.created_by,
  created_at: baseline.created_at,
});
const unlockedEvent = {
  ...lockEvent(baseline1),
  id: "5d000000-0000-4000-8000-000000000003",
  kind: "unlocked" as const,
  reason: "Line 2 down for retool",
  created_at: "2026-12-05T15:10:00.000Z",
};
const rows: WeekRows = {
  weeks: [relocked],
  baselines: [baseline2, baseline1],
  events: [lockEvent(baseline2), unlockedEvent, lockEvent(baseline1)],
  changes: [
    change(
      C1,
      B,
      "2026-12-05T10:00:00.000Z",
      "2026-12-08",
      "2026-12-09",
      "Parts late",
    ),
    change(
      C2,
      A,
      "2026-12-05T17:40:00.000Z",
      "2026-12-08",
      "2026-12-10",
      "Crew A short-handed",
      CREW_B,
    ),
    change(
      C3,
      D,
      "2026-12-05T18:00:00.000Z",
      null,
      "2026-12-09",
      "Leak on filler",
    ),
  ],
};

const orders = [
  order(A, "WO-1001", {
    scheduled_day: "2026-12-10",
    crew_id: CREW_B,
    status: "complete",
  }),
  order(B, "WO-1002", { scheduled_day: "2026-12-09", status: "complete" }),
  order(C, "WO-1003"),
  order(D, "WO-1004", { scheduled_day: "2026-12-09", estimated_hours: 3 }),
  order(E, "WO-1005", { status: "cancelled" }),
];
const done = (id: string, at: string) => ({
  work_order_id: id,
  to_status: "complete" as const,
  made_at: null,
  created_at: at,
});
const events = [
  done(A, "2026-12-10T19:00:00.000Z"),
  done(B, "2026-12-09T19:00:00.000Z"),
];

const worked: WorkOrderTime = {
  id: "5e000000-0000-4000-8000-000000000001",
  site_id: SITE,
  work_order_id: D,
  person_id: PRIYA,
  kind: "manual",
  started_at: "2026-12-09T15:00:00.000Z",
  ended_at: "2026-12-09T16:30:00.000Z",
  hold_id: null,
  stop_reason: null,
  created_by: PRIYA,
  created_at: "2026-12-09T17:00:00.000Z",
};

const hold: WorkOrderHold = {
  id: "5e000000-0000-4000-8000-000000000002",
  site_id: SITE,
  work_order_id: D,
  reason_key: "parts",
  reason: "Waiting for parts",
  note: null,
  from_status: "in_progress",
  started_at: "2026-12-09T16:30:00.000Z",
  held_by_name: "Priya Nair",
  ended_at: "2026-12-09T16:35:00.000Z",
  end_kind: "undone",
  ended_by: PRIYA,
  ended_by_name: "Priya Nair",
  created_by: PRIYA,
  created_at: "2026-12-09T16:30:00.000Z",
  version: 2,
};

const view = (
  over: Partial<Parameters<typeof weekLockOf>[0]> = {},
): ReturnType<typeof weekLockOf> =>
  weekLockOf({
    weekStart: WEEK,
    timeZone: TZ,
    rows,
    orders,
    confirmedOrders: orders,
    pending: new Map(),
    answer: null,
    events,
    times: [worked],
    shifts,
    crews,
    people: [
      { id: PRIYA, name: "Priya Nair" },
      { id: MARCUS, name: "Marcus Cole" },
    ],
    ...over,
  });

describe("a locked week on the phone (#175)", () => {
  it("is never locked until the site's week has a lock row", () => {
    const v = view({
      rows: { weeks: [], baselines: [], changes: [], events: [] },
    });
    assert.equal(v.state.kind, "never");
    assert.equal(weekBandOf(v, TZ), null, "no band before the first lock");
    assert.equal(v.breakIn.size, 0);
  });

  it("reads compliance rounded down, Break-in with its hours, and the relock's baseline", () => {
    const v = view();
    assert.equal(v.state.kind, "locked");
    assert.deepEqual(weekBandOf(v, TZ), {
      compliance: {
        kind: "ratio",
        value: "2 / 3",
        qualifier: "baseline work orders complete · 66%",
      },
      breakIn: {
        value: "1 · 1.5 h",
        qualifier: "done outside the baseline",
        zero: false,
      },
      baseline: "Baseline 2 · Locked Sat 5 Dec 10:02 by Priya Nair",
    });
    assert.deepEqual(
      [...v.breakIn],
      [D],
      "a Cancelled work order is never Break-in",
    );
  });

  it("marks added work while locked and excludes it from worked totals until work starts", () => {
    const v = view({ times: [] });
    assert.deepEqual([...v.breakIn], [D]);
    assert.deepEqual(weekBandOf(v, TZ)?.breakIn, {
      value: "0",
      qualifier: "done outside the baseline",
      zero: true,
    });
  });

  it("says the first lock without a baseline number, and zero Break-in without red", () => {
    const first: WeekRows = {
      weeks: [{ ...relocked, baseline_id: B1, version: 1 }],
      baselines: [baseline1],
      changes: [],
      events: [],
    };
    const band = weekBandOf(
      view({ rows: first, confirmedOrders: orders.slice(0, 2) }),
      TZ,
    );
    assert.equal(band?.baseline, "Locked Fri 4 Dec 14:20 by Priya Nair");
    assert.deepEqual(band?.breakIn, {
      value: "0",
      qualifier: "done outside the baseline",
      zero: true,
    });
    assert.deepEqual(band?.compliance, {
      kind: "ratio",
      value: "2 / 2",
      qualifier: "baseline work orders complete · 100%",
    });
  });

  it("shows no ratio or percentage for an empty baseline", () => {
    const empty: WeekRows = {
      weeks: [{ ...relocked, baseline_id: B1 }],
      baselines: [{ ...baseline1, entries: [] }],
      changes: [],
      events: [],
    };
    assert.deepEqual(weekBandOf(view({ rows: empty }), TZ)?.compliance, {
      kind: "empty",
      value: "No work in the baseline",
    });
  });

  it("keeps the band after an unlock and says who unlocked it", () => {
    const unlocked: WeekRows = {
      weeks: [
        {
          ...relocked,
          locked: false,
          baseline_id: B1,
          unlocked_at: "2026-12-05T15:10:00.000Z",
          unlocked_by: PRIYA,
          unlocked_by_name: "Priya Nair",
          unlock_reason: "Line 2 down for retool",
        },
      ],
      baselines: [baseline1],
      changes: [],
      events: [unlockedEvent, lockEvent(baseline1)],
    };
    const v = view({ rows: unlocked });
    assert.equal(v.state.kind, "unlocked");
    assert.equal(weekBandOf(v, TZ)?.breakIn.value, "1 · 1.5 h");
    assert.equal(v.breakIn.size, 0);
    assert.equal(
      breakInOrdersOf(unlocked, TZ, {
        confirmedOrders: orders,
        events,
        times: [worked],
      }).size,
      0,
    );
    assert.equal(
      weekBandOf(v, TZ)?.baseline,
      "Baseline 1 · Unlocked Sat 5 Dec 09:10 by Priya Nair",
    );
    assert.deepEqual(v.baselines[0], {
      number: 1,
      current: true,
      title: "Baseline 1 · Current",
      meta: "Locked Fri 4 Dec 14:20 by Priya Nair · Unlocked Sat 5 Dec 09:10 by Priya Nair · 2 / 2 complete",
      unlockReason: "“Line 2 down for retool”",
    });
    assert.equal(v.changes[0]?.icon, "lock");
    assert.equal(v.changes[0]?.reason, "Line 2 down for retool");
    assert.equal(
      unlockBody(v, TZ),
      "The baseline from Fri 4 Dec 14:20 and its history stay. Hum keeps reporting against it until you lock again.",
    );
  });

  it("lists baselines current first and each change with its placements, who, when and why", () => {
    const v = view();
    assert.deepEqual(
      v.baselines.map((b) => [b.title, b.meta]),
      [
        [
          "Baseline 2 · Current",
          "Locked Sat 5 Dec 10:02 by Priya Nair · 2 / 3 complete",
        ],
        [
          "Baseline 1",
          "Locked Fri 4 Dec 14:20 by Priya Nair · Unlocked Sat 5 Dec 09:10 by Priya Nair · 2 / 2 complete",
        ],
      ],
    );
    assert.deepEqual(
      v.changes.map((c) => [
        c.icon,
        c.code,
        c.line,
        c.who,
        c.reason,
        c.breakIn,
      ]),
      [
        [
          "break-in",
          "WO-1004",
          "Backlog → Wed 9 · Day shift · Crew A",
          "Priya Nair · Sat 5 Dec 12:00",
          "Leak on filler",
          true,
        ],
        [
          "history",
          "WO-1001",
          "Tue 8 · Day shift · Crew A → Thu 10 · Day shift · Crew B",
          "Priya Nair · Sat 5 Dec 11:40",
          "Crew A short-handed",
          false,
        ],
        [
          "lock",
          null,
          "Baseline 2",
          "Priya Nair · Sat 5 Dec 10:02",
          null,
          false,
        ],
      ],
    );
    assert.deepEqual(
      v.earlier.map((g) => [g.number, g.rows.map((r) => r.id)]),
      [[1, [unlockedEvent.id, C1, lockEvent(baseline1).id]]],
      "changes during baseline 1 are kept apart",
    );
    assert.equal(v.changeCount, 6);
    assert.equal(v.baselines[1]?.unlockReason, "“Line 2 down for retool”");
  });

  it("shows a move still on the device as pending and leaves it out of the band", () => {
    const pending = new Map<string, PendingMove>([
      [D, { sync: "queued", reason: "Crew A short-handed" }],
      [F, { sync: "saved_on_device", reason: "Leak on filler" }],
    ]);
    const v = view({
      pending,
      orders: [
        ...orders.map((o) =>
          o.id === D ? { ...o, scheduled_day: "2026-12-10" } : o,
        ),
        order(F, "WO-1006", { scheduled_day: "2026-12-11" }),
      ],
    });
    assert.equal(weekBandOf(v, TZ)?.breakIn.value, "1 · 1.5 h");
    assert.deepEqual(
      v.report?.breakIn.map((item) => item.work_order_id),
      [D],
    );
    const waiting = v.changes.filter((c) => c.sync !== null);
    assert.deepEqual(
      waiting.map((c) => [c.code, c.sync, c.line, c.reason]),
      [
        [
          "WO-1004",
          "queued",
          "Wed 9 · Day shift · Crew A → Thu 10 · Day shift · Crew A",
          "Crew A short-handed",
        ],
        [
          "WO-1006",
          "saved_on_device",
          "Backlog → Fri 11 · Day shift · Crew A",
          "Leak on filler",
        ],
      ],
    );
    assert.equal(v.changeCount, 8);
  });

  it("names the lead when nothing else changed, and only then", () => {
    const wed = "Wed 9 · Day shift · Crew A";
    const saved = (
      from: string | null,
      to: string | null,
      day = "2026-12-09",
    ) => {
      const move = change(
        C1,
        A,
        "2026-12-05T17:40:00.000Z",
        "2026-12-09",
        day,
        "Lead is away",
      );
      const v = view({
        rows: {
          ...rows,
          changes: [{ ...move, from_lead_id: from, to_lead_id: to }],
        },
      });
      return v.changes.find((c) => c.id === C1)?.line;
    };
    assert.equal(
      saved(PRIYA, MARCUS),
      `${wed} · Priya Nair → ${wed} · Marcus Cole`,
    );
    assert.equal(
      saved(null, MARCUS),
      `${wed} · No lead → ${wed} · Marcus Cole`,
    );
    assert.equal(
      saved(MARCUS, null),
      `${wed} · Marcus Cole → ${wed} · No lead`,
    );
    assert.equal(
      saved(F, PRIYA),
      `${wed} → ${wed} · Priya Nair`,
      "someone who has left the site has no name here",
    );
    assert.equal(
      saved(PRIYA, MARCUS, "2026-12-10"),
      `${wed} → Thu 10 · Day shift · Crew A`,
    );
    assert.equal(saved(PRIYA, PRIYA), `${wed} → ${wed}`);
  });

  it("names the lead of a move still on the device in the same way", () => {
    const placed = { scheduled_day: "2026-12-09" };
    const v = view({
      pending: new Map([[D, { sync: "queued", reason: "Lead is away" }]]),
      confirmedOrders: orders.map((o) =>
        o.id === D ? { ...o, ...placed } : o,
      ),
      orders: orders.map((o) =>
        o.id === D ? { ...o, ...placed, lead_id: MARCUS } : o,
      ),
    });
    const wed = "Wed 9 · Day shift · Crew A";
    assert.deepEqual(
      v.changes.filter((c) => c.sync !== null).map((c) => c.line),
      [`${wed} · No lead → ${wed} · Marcus Cole`],
    );
  });

  it("puts a lock answer on top of the synced rows until the pull brings a newer one", () => {
    const answer = {
      week: { ...relocked, locked: false, version: 4 },
      baselines: [],
      changes: [],
      events: [],
    };
    const merged = withAnswer(rows, answer);
    assert.equal(merged.weeks[0]?.locked, false);
    assert.equal(merged.baselines.length, 2, "a known baseline isn't repeated");
    const stale = withAnswer(merged, {
      ...answer,
      week: { ...relocked, version: 2 },
    });
    assert.equal(stale.weeks[0]?.locked, false, "an older answer never wins");
  });
});

describe("the lock dialog and the reason fields", () => {
  const plannerWeek = (list: WorkOrder[]) =>
    buildPlannerWeek({ weekStart: WEEK, orders: list, shifts, crews });

  it("previews the site, the week in site time, the baseline, crews and backlog", () => {
    const backlog = order(F, "WO-1006", {
      status: "planned",
      scheduled_day: null,
      scheduled_shift_id: null,
      crew_id: null,
    });
    const list = [...orders, backlog];
    const preview = lockPreviewOf({
      week: plannerWeek(list),
      orders: list,
      weekStart: WEEK,
      siteName: "Dallas Plant 02",
      timeZone: TZ,
    });
    assert.equal(preview.title, "Lock week 50?");
    const [site, span, baseline, crewRow, left] = preview.rows.map(
      (r) => r.text,
    );
    assert.equal(site, "Dallas Plant 02");
    assert.equal(span, "Mon 7 – Sun 13 Dec · site time, Chicago");
    assert.equal(baseline, "4 work orders in the baseline");
    assert.match(crewRow ?? "", /^2 crews · \d+(\.\d)? \/ \d+(\.\d)? h$/);
    assert.equal(left, "1 left in the backlog");
    assert.equal(preview.empty, false);
  });

  it("still allows locking an empty week and says why there's no percentage", () => {
    const preview = lockPreviewOf({
      week: plannerWeek([]),
      orders: [],
      weekStart: WEEK,
      siteName: "Dallas Plant 02",
      timeZone: TZ,
    });
    assert.equal(preview.rows[2]?.text, "No work orders in the baseline");
    assert.equal(
      preview.note,
      "Compliance shows no percentage until the baseline has work.",
    );
    assert.equal(preview.empty, true);
  });

  it("writes a week across two months in full", () => {
    assert.equal(weekSpan("2026-12-28"), "Mon 28 Dec – Sun 3 Jan");
  });

  it("asks for a reason to unlock and to move work in a locked week", () => {
    assert.deepEqual(unlockReason("  "), {
      ok: false,
      message: "Add a reason to unlock.",
    });
    assert.deepEqual(unlockReason(" Retool "), { ok: true, reason: "Retool" });
    assert.equal(unlockReason("x".repeat(501)).ok, false);
    assert.equal(moveReasonMessage(""), "Add a reason for the change.");
    assert.equal(moveReasonMessage("Crew short"), null);
  });

  it("asks for the reason when either day is in a locked week, and flags work outside the baseline", () => {
    const fromBacklog = { id: F, scheduled_day: null };
    assert.deepEqual(lockedMoveOf(rows, fromBacklog, "2026-12-09"), {
      reason: true,
      notInBaseline: true,
    });
    assert.deepEqual(
      lockedMoveOf(rows, { id: C, scheduled_day: "2026-12-08" }, "2026-12-10"),
      {
        reason: true,
        notInBaseline: false,
      },
    );
    assert.deepEqual(
      lockedMoveOf(rows, { id: C, scheduled_day: "2026-12-08" }, "2026-12-15"),
      {
        reason: true,
        notInBaseline: false,
      },
      "moving out of a locked week is recorded too",
    );
    assert.deepEqual(lockedMoveOf(rows, fromBacklog, "2026-12-15"), {
      reason: false,
      notInBaseline: false,
    });
    const unlocked = { ...rows, weeks: [{ ...relocked, locked: false }] };
    assert.deepEqual(lockedMoveOf(unlocked, fromBacklog, "2026-12-09"), {
      reason: false,
      notInBaseline: false,
    });
  });
});

describe("who sees which week action", () => {
  const base = {
    mayLock: true,
    mayPlan: true,
    online: true,
    draftAvailable: true,
    changeCount: 4,
  };

  it("gives a Planner Draft week and Lock week before the first lock", () => {
    assert.deepEqual(weekActionsOf({ ...base, state: "never" }), {
      draftWeek: true,
      lock: true,
      unlock: false,
      changes: null,
      offlineNote: false,
    });
  });

  it("hides Draft week while locked and offers Unlock week and the changes", () => {
    assert.deepEqual(weekActionsOf({ ...base, state: "locked" }), {
      draftWeek: false,
      lock: false,
      unlock: true,
      changes: 4,
      offlineNote: false,
    });
  });

  it("hides Draft week where the server says it isn't available", () => {
    assert.equal(
      weekActionsOf({ ...base, state: "unlocked", draftAvailable: false })
        .draftWeek,
      false,
    );
  });

  it("hides every connection action offline and says why", () => {
    assert.deepEqual(
      weekActionsOf({ ...base, online: false, state: "locked" }),
      {
        draftWeek: false,
        lock: false,
        unlock: false,
        changes: 4,
        offlineNote: true,
      },
    );
  });

  it("shows a Manager or Viewer the changes and no action, online or not", () => {
    const reader = {
      ...base,
      mayLock: false,
      mayPlan: false,
      draftAvailable: false,
    };
    for (const online of [true, false])
      assert.deepEqual(weekActionsOf({ ...reader, online, state: "locked" }), {
        draftWeek: false,
        lock: false,
        unlock: false,
        changes: 4,
        offlineNote: false,
      });
  });
});

describe("week rows on the device", () => {
  const row = (
    table: string,
    data: { id: string } & Record<string, Json>,
  ): SyncedRow => ({
    table,
    row: { version: 1, field_versions: {}, deleted_at: null, ...data },
  });

  function phone(): DeviceStore {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-week-"));
    dirs.push(dir);
    const store = DeviceStore.open(
      nodeSqliteDriver(path.join(dir, "phone.sqlite")),
    );
    const json = (v: unknown) =>
      JSON.parse(JSON.stringify(v)) as Record<string, Json> & { id: string };
    store.applyPull({
      sites: [SITE, OTHER_SITE],
      pages: [
        {
          site_id: SITE,
          cursor: "c1",
          more: false,
          rows: [
            row("planner_week", json(relocked)),
            row("planner_week_baseline", json(baseline2)),
            row("planner_week_change", json(rows.changes[1])),
            row("planner_week_event", json(lockEvent(baseline1))),
            row("planner_week_event", json(unlockedEvent)),
            row("planner_week_event", json(lockEvent(baseline2))),
            row("work_order", json(order(C, "WO-1003"))),
            row("work_order_time", json(worked)),
            row("work_order_hold", json(hold)),
          ],
        },
        {
          site_id: OTHER_SITE,
          cursor: "c1",
          more: false,
          rows: [
            row(
              "planner_week",
              json({
                ...relocked,
                id: "5a000000-0000-4000-8000-000000000009",
                site_id: OTHER_SITE,
              }),
            ),
          ],
        },
      ],
    });
    return store;
  }

  it("reads the site's lock, baseline, moves and lock events", () => {
    const got = weekRowsOf(phone(), SITE);
    assert.deepEqual(
      got.weeks.map((w) => [w.id, w.locked, w.baseline_id]),
      [[WEEK_ID, true, B2]],
    );
    assert.deepEqual(
      got.baselines.map((b) => b.entries.length),
      [3],
    );
    assert.deepEqual(
      got.changes.map((c) => c.reason),
      ["Crew A short-handed"],
    );
    assert.deepEqual(got.events.map((e) => e.reason).filter(Boolean), [
      "Line 2 down for retool",
    ]);
  });

  it("reads recorded time and hold outcomes from the pulled copy", () => {
    const inputs = reportInputsOf(phone(), SITE);
    assert.deepEqual(inputs.times, [worked]);
    assert.deepEqual(inputs.holds, [hold]);
  });

  it("shows the locally saved move's reason while reporting the last pulled placement", () => {
    const store = phone();
    assert.equal(pendingMovesOf(store, SITE).size, 0);
    const saved = planWorkOrder(
      store,
      C,
      { scheduled_day: "2026-12-11" },
      undefined,
      "New work order",
    );
    assert.equal(saved.ok, true);
    assert.deepEqual(pendingMovesOf(store, SITE).get(C), {
      sync: "saved_on_device",
      reason: "New work order",
    });
    assert.equal(pendingMovesOf(store, OTHER_SITE).size, 0);
    assert.equal(
      store.record("work_order", C)?.data.scheduled_day,
      "2026-12-11",
    );
    assert.equal(
      reportInputsOf(store, SITE).confirmedOrders[0]?.scheduled_day,
      "2026-12-08",
    );
  });
});
