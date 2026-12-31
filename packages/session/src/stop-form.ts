import {
  type DowntimeTimes,
  downtimeTimesOf,
  type Planned,
  type StopFacts,
} from "./asset-downtime.ts";
import { siteDateTimeInput, siteInstantOf } from "./sites.ts";

/** What a person types to record a stop: site days (`2026-12-03`) and clocks (`08:05`). */
export interface StopDraft {
  stopDay: string;
  stopTime: string;
  uncertain: boolean;
  restartDay: string;
  restartTime: string;
  planned: Planned;
}

const typed = (at: string, timeZone: string): [string, string] => {
  const [day = "", time = ""] = siteDateTimeInput(at, timeZone).split("T");
  return [day, time];
};

/** A new stop starts now; an old one as it was recorded. */
export function openStopDraft(
  stop: DowntimeTimes & Partial<StopFacts>,
  timeZone: string,
): StopDraft {
  const [stopDay, stopTime] = typed(stop.stopped_at, timeZone);
  const [restartDay, restartTime] = stop.restarted_at
    ? typed(stop.restarted_at, timeZone)
    : ["", ""];
  return {
    stopDay,
    stopTime,
    uncertain: stop.start_uncertain ?? false,
    restartDay,
    restartTime,
    planned: stop.planned ?? "unknown",
  };
}

/** `Restarted now?`: the restart filled in with this moment. */
export function restartedAt(
  draft: StopDraft,
  now: string,
  timeZone: string,
): StopDraft {
  const [restartDay, restartTime] = typed(now, timeZone);
  return { ...draft, restartDay, restartTime };
}

/**
 * The stop as Hum keeps it, or null when a time can't be read or the restart
 * isn't later. A clock shows minutes, so one that still reads as the `exact`
 * instant it was filled in from is that instant. A restart with no day is on the day it stopped.
 */
export function readStopDraft(
  draft: StopDraft,
  timeZone: string,
  exact: DowntimeTimes,
): (DowntimeTimes & StopFacts) | null {
  const read = (day: string, time: string, from: string | null) => {
    const local = `${day.trim()}T${time.trim().padStart(5, "0")}`;
    return from && siteDateTimeInput(from, timeZone) === local
      ? from
      : siteInstantOf(local, timeZone);
  };
  const stopped_at = read(draft.stopDay, draft.stopTime, exact.stopped_at);
  const restarts = Boolean(draft.restartDay || draft.restartTime.trim());
  const restarted_at = restarts
    ? read(
        draft.restartDay || draft.stopDay,
        draft.restartTime,
        exact.restarted_at,
      )
    : null;
  if (!stopped_at || (restarts && !restarted_at)) return null;
  const times = downtimeTimesOf({ stopped_at, restarted_at });
  return (
    times && {
      ...times,
      planned: draft.planned,
      start_uncertain: draft.uncertain,
    }
  );
}
