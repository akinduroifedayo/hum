import {
  type PmMeterInfo,
  type PmOpensAt,
  type PmTriggers,
  pmTriggersAt,
} from "./pm-meter.ts";
import { type PmPlan, pmDay, pmIsoDay } from "./pm-schedule.ts";
import type { PmRow, PmScheduleRow, PmShownState } from "./pms.ts";

/** The triggers a synced PM row asks for, with the site's share or its own. */
export function pmRowPlan(
  pm: PmScheduleRow,
  siteShare: number,
): Pick<PmPlan, "mode" | "time" | "meter"> {
  const share = pm.tolerance_share ?? siteShare;
  return {
    mode: pm.mode,
    time:
      pm.interval_days !== null && pm.lead_days !== null && pm.start_on !== null
        ? {
            start_day: pmDay(pm.start_on),
            interval_days: pm.interval_days,
            lead_days: pm.lead_days,
            tolerance_share: share,
          }
        : null,
    meter:
      pm.meter_id && pm.meter_interval != null && pm.start_reading != null
        ? {
            interval: pm.meter_interval,
            lead_share: (pm.meter_lead_percent ?? 10) / 100,
            start_reading: pm.start_reading,
            tolerance_share: share,
          }
        : null,
  };
}

/**
 * The server's `triggers`, `opens_at` and open due points for a synced PM
 * row, which carries the next due points but not the schedule behind them.
 * A phone builds them from the row and the readings it holds, so they also
 * show offline. A cycle always runs one interval, so the due point gives its
 * start.
 */
export function pmRowFacts(
  pm: PmRow,
  known: {
    state: PmShownState;
    meter: PmMeterInfo | null;
    siteShare: number;
    open: { due_on: string | null; due_reading: number | null } | null;
    /** The site's calendar day. */
    today: string;
  },
): {
  meter: PmMeterInfo | null;
  triggers: PmTriggers;
  opens_at: PmOpensAt | null;
  open_due_on: string | null;
  open_due_reading: number | null;
} {
  const { time, meter } = pmRowPlan(pm, known.siteShare);
  const day = pm.next_due_on === null ? null : pmDay(pm.next_due_on);
  const reading = pm.next_due_reading ?? null;
  const next = {
    time:
      time && day !== null
        ? {
            start: day - time.interval_days,
            due: day,
            lead: day - time.lead_days,
          }
        : null,
    meter:
      meter && reading !== null
        ? {
            start: reading - meter.interval,
            due: reading,
            lead: reading - meter.lead_share * meter.interval,
          }
        : null,
  };
  const opens =
    known.state === "on" && meter && !known.open && (next.time || next.meter);
  return {
    meter: meter ? known.meter : null,
    triggers: pmTriggersAt(
      next,
      { time, meter },
      known.meter,
      pmDay(known.today),
    ),
    opens_at: opens
      ? {
          reading: next.meter?.lead ?? null,
          on: next.time ? pmIsoDay(next.time.lead) : null,
        }
      : null,
    open_due_on: known.open?.due_on ?? null,
    open_due_reading: known.open?.due_reading ?? null,
  };
}
