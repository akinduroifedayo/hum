import {
  type PmComplianceEnded,
  type PmComplianceFacts,
  type PmComplianceOpen,
  type PmCompliancePmFacts,
  type PmComplianceStop,
  windowClose,
} from "./pm-compliance.ts";
import type { PmCycleOutcome } from "./pm-schedule.ts";

/** A moment on the site's calendar: the instant, and the site day it falls on. */
export interface PmComplianceMoment {
  instant: string;
  day: number;
}

const by = (at: string | null | undefined, { instant }: PmComplianceMoment) =>
  at != null && Date.parse(at) <= Date.parse(instant);

/** An earlier day's record counts, though Hum may have heard of it since. */
const endedBy = (cycle: PmComplianceEnded, moment: PmComplianceMoment) =>
  cycle.ended_day < moment.day ||
  (cycle.ended_day === moment.day && by(cycle.happened_at, moment));

function stopOutcome(
  stop: PmComplianceStop | undefined,
  due: number,
  close: number,
): PmCycleOutcome {
  if (stop?.status === "skipped") return "skipped";
  if (stop?.day === undefined) return "late";
  if (stop.day > close) return "late";
  return stop.day < due - (close - due) ? "early" : "on_time";
}

/** A cycle ended since, as it stood: late once its window had passed, else not counted yet. */
function stillOpen(
  pm: PmCompliancePmFacts,
  cycle: PmComplianceEnded,
  moment: PmComplianceMoment,
): PmComplianceEnded[] {
  const { due_day: due, governing, work_order: order } = cycle;
  const close = windowClose(due, governing, order, pm.state?.plan);
  if (!order || due === null || close === null || moment.day <= close)
    return [];
  const stops = new Map(
    cycle.stops
      .filter((stop) => by(stop.at, moment))
      .map((stop) => [stop.asset_id, stop]),
  );
  return [
    {
      ...cycle,
      outcome: "late",
      ended_day: moment.day,
      checkpoints: cycle.checkpoints.map(({ asset_id, outcome }) => ({
        asset_id,
        outcome:
          outcome === "paused"
            ? outcome
            : stopOutcome(stops.get(asset_id), due, close),
      })),
    },
  ];
}

function openThen(
  pm: PmCompliancePmFacts,
  moment: PmComplianceMoment,
): Pick<PmCompliancePmFacts, "state" | "open"> {
  const { state, open } = pm;
  const cycle = state?.open;
  // Hum keeps no past reading here, so only a due date can have passed by then.
  if (
    !state ||
    !open ||
    !cycle ||
    cycle.due_day === null ||
    cycle.created_day > moment.day
  )
    return { state, open: null };
  const then: PmComplianceOpen = {
    ...open,
    stops: open.stops.filter((stop) => by(stop.at, moment)),
    asset_changes: Object.fromEntries(
      Object.entries(open.asset_changes).map(([asset, changes]) => [
        asset,
        changes.filter(({ day }) => day <= moment.day),
      ]),
    ),
  };
  return {
    state: { ...state, plan: { ...state.plan, meter: null } },
    open: then,
  };
}

/** The PMs as they stood at `moment`, so an earlier period is judged like the one still running. */
export const pmComplianceAsOf = (
  pms: PmComplianceFacts["pms"],
  moment: PmComplianceMoment,
): PmCompliancePmFacts[] =>
  pms.map((pm) => {
    const ended = pm.ended.filter((cycle) => endedBy(cycle, moment));
    const [next] = pm.ended
      .filter((cycle) => !endedBy(cycle, moment))
      .sort((a, b) => a.cycle - b.cycle);
    return next
      ? { ...pm, ended: [...ended, ...stillOpen(pm, next, moment)], open: null }
      : { ...pm, ended, ...openThen(pm, moment) };
  });
