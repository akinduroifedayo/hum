import {
  type PmAssetState,
  type PmPlan,
  type PmState,
  type PmStep,
  startPm,
  stepPm,
} from "./pm-schedule.ts";

/** What a PM's schedule starts against. */
export interface PmStartFacts {
  day: number;
  /** The meter's last confirmed reading; null without one or with no meter. */
  reading: number | null;
  assets: Record<string, PmAssetState>;
  /** Why the PM is switched off, or null when it is on. */
  switched_off_reason: string | null;
}

export interface PmEditFacts extends PmStartFacts {
  /** The due day of the latest cycle on record; null with none. */
  last_due_day: number | null;
  /** The plan reads the same meter as before. */
  same_meter: boolean;
  /** The meter's rollovers and replacements the schedule doesn't carry yet. */
  meter_shift: number;
}

type Triggers = Pick<PmPlan, "mode" | "time" | "meter">;

const sameTime = (a: Triggers, b: Triggers) =>
  a.mode === b.mode &&
  a.time?.interval_days === b.time?.interval_days &&
  a.time?.lead_days === b.time?.lead_days &&
  a.time?.start_day === b.time?.start_day;

const sameMeter = (a: Triggers, b: Triggers) =>
  a.mode === b.mode &&
  a.meter?.interval === b.meter?.interval &&
  a.meter?.lead_share === b.meter?.lead_share &&
  a.meter?.start_reading === b.meter?.start_reading;

/** Whether two plans ask for the same schedule: the on-time window is not part of it. */
export const samePmTriggers = (a: PmPlan, b: PmPlan) =>
  sameTime(a, b) && sameMeter(a, b);

/**
 * The triggers an edit keeps counting from their running start point: one it
 * leaves alone, and a meter trigger given only another interval or lead.
 */
export const pmKeptStarts = (
  previous: Triggers,
  plan: PmPlan,
  same_meter: boolean,
) => ({
  time: sameTime(previous, plan),
  meter:
    same_meter &&
    previous.meter !== null &&
    previous.meter.start_reading === plan.meter?.start_reading,
});

/** The plan counted from these start points; null keeps the plan's own. */
export const pmPlanFrom = (
  plan: PmPlan,
  start: { time: number | null; meter: number | null },
): PmPlan => ({
  ...plan,
  time: plan.time && {
    ...plan.time,
    start_day: start.time ?? plan.time.start_day,
  },
  meter: plan.meter && {
    ...plan.meter,
    start_reading: start.meter ?? plan.meter.start_reading,
  },
});

function startAt(
  plan: PmPlan,
  from: PmPlan,
  facts: PmStartFacts,
  carry?: (step: PmStep) => void,
): PmStep {
  const { day, switched_off_reason: reason } = facts;
  const step = startPm(from, facts);
  step.state.plan = plan;
  carry?.(step);
  if (reason === null) return step;
  if (step.state.ended) {
    step.state.switched_off = true;
    step.state.switched_off_reason = reason;
    return step;
  }
  const off = stepPm(
    { ...step.state, open: null },
    { type: "switch_off", day, reason },
  );
  return { ...off, records: [...step.records, ...off.records] };
}

/** A PM's first schedule, on or switched off. */
export function startPmSchedule(plan: PmPlan, facts: PmStartFacts): PmStep {
  return startAt(plan, plan, facts);
}

/**
 * An edited plan on a PM with no open work order. A trigger the edit leaves
 * alone keeps its running start point, as does a meter trigger given another
 * interval or lead; any other counts from the plan's start. Cycle numbers run
 * on, and a due day already on record never falls due a second time.
 */
export function editPmSchedule(
  previous: PmState,
  plan: PmPlan,
  facts: PmEditFacts,
): PmStep {
  const kept = pmKeptStarts(previous.plan, plan, facts.same_meter);
  const was =
    kept.meter && facts.meter_shift !== 0
      ? stepPm(previous, { type: "meter_shift", delta: facts.meter_shift })
          .state
      : previous;
  const meterStart = kept.meter ? was.meter_start : null;
  const from = pmPlanFrom(plan, {
    time: kept.time ? was.time_start : null,
    meter: meterStart,
  });
  const day =
    facts.last_due_day === null
      ? facts.day
      : Math.max(facts.day, facts.last_due_day + 1);
  return startAt(
    plan,
    from,
    { ...facts, day },
    ({ state, records, effects }) => {
      const ended = was.cycle - 1;
      state.cycle += ended;
      state.last_completed_day = was.last_completed_day;
      if (meterStart !== null) {
        state.last_completed_reading = was.last_completed_reading;
        state.completed = was.completed ?? null;
        state.meter_from_reading = was.meter_from_reading;
      }
      if (state.open) state.open.cycle += ended;
      for (const record of records) record.cycle += ended;
      for (const effect of effects)
        if (effect.type === "create_work_order")
          effect.work_order.cycle += ended;
    },
  );
}
