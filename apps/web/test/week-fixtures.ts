import type {
  PlannerWeekLock,
  SiteCrew,
  SiteShift,
  WeekBaseline,
  WeekLockEvent,
  WeekScheduleChange,
  WorkOrder,
} from "@hum/session";
import type { WeekView } from "../src/week-api.ts";

// Invented week 50 at a Chicago site, shared by the #175 web tests.

export const WEEK = "2026-12-07";
export const ZONE = "America/Chicago";
export const SITE = "00000000-0000-4000-8000-000000000001";
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const DAY_SHIFT: SiteShift = {
  id: uuid(11),
  site_id: SITE,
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

export const CREW_A: SiteCrew = {
  id: uuid(21),
  site_id: SITE,
  name: "Crew A",
  shift_id: DAY_SHIFT.id,
  member_ids: [],
  archived_at: null,
  version: 1,
};

export const CREW_B: SiteCrew = { ...CREW_A, id: uuid(22), name: "Crew B" };

export function order(over: Partial<WorkOrder>): WorkOrder {
  return {
    id: uuid(101),
    site_id: SITE,
    code: "WO-1001",
    asset_id: null,
    location_id: uuid(2),
    follow_up_of: null,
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
    version: 1,
    ...over,
  } as WorkOrder;
}

export const PERMIT_UNMET: WorkOrder["readiness"] = [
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

export function lockedWeek(
  over: Partial<PlannerWeekLock> = {},
): PlannerWeekLock {
  return {
    id: uuid(31),
    site_id: SITE,
    week_start: WEEK,
    locked: true,
    baseline_id: uuid(41),
    // Fri 4 Dec 14:20 in Chicago.
    locked_at: "2026-12-04T20:20:00.000Z",
    locked_by: uuid(51),
    locked_by_name: "Priya Nair",
    unlocked_at: null,
    unlocked_by: null,
    unlocked_by_name: null,
    unlock_reason: null,
    version: 1,
    ...over,
  };
}

export function baseline(workOrderIds: string[]): WeekBaseline {
  return {
    id: uuid(41),
    site_id: SITE,
    week_start: WEEK,
    entries: workOrderIds.map((id, i) => ({
      work_order_id: id,
      code: `WO-${2000 + i}`,
      title: `Baseline work ${i + 1}`,
      day: "2026-12-08",
      shift_id: DAY_SHIFT.id,
      crew_id: CREW_A.id,
      lead_id: null,
      hours: 2,
    })),
    locked_by_name: "Priya Nair",
    created_by: uuid(51),
    created_at: "2026-12-04T20:20:00.000Z",
  };
}

export function change(over: Partial<WeekScheduleChange>): WeekScheduleChange {
  return {
    id: uuid(61),
    site_id: SITE,
    week_start: WEEK,
    work_order_id: uuid(101),
    from_day: "2026-12-08",
    from_shift_id: DAY_SHIFT.id,
    from_crew_id: CREW_A.id,
    from_lead_id: null,
    to_day: "2026-12-10",
    to_shift_id: DAY_SHIFT.id,
    to_crew_id: CREW_B.id,
    to_lead_id: null,
    reason: "Crew A is short a fitter",
    actor_name: "Priya Nair",
    // Sat 5 Dec 11:40 in Chicago.
    made_at: "2026-12-05T17:40:00.000Z",
    made_offline: false,
    created_by: uuid(51),
    created_at: "2026-12-05T17:40:00.000Z",
    ...over,
  };
}

export function event(over: Partial<WeekLockEvent> = {}): WeekLockEvent {
  const week = lockedWeek();
  return {
    id: uuid(71),
    site_id: SITE,
    week_start: WEEK,
    kind: "locked",
    baseline_id: week.baseline_id,
    reason: null,
    actor_name: week.locked_by_name,
    created_by: week.locked_by,
    created_at: week.locked_at,
    ...over,
  };
}

export function view(over: Partial<WeekView> = {}): WeekView {
  return {
    week: null,
    baseline: null,
    changes: [],
    report: null,
    baselines:
      over.baseline && over.report
        ? [{ number: 1, baseline: over.baseline, report: over.report }]
        : [],
    events: [],
    ...over,
  };
}

export { uuid };
