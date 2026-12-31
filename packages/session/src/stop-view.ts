import { t } from "@hum/i18n/session";
import type { DowntimeTimes, Planned, StopFacts } from "./asset-downtime.ts";
import { siteDayTime, siteStepTime } from "./sites.ts";

// How a stop reads everywhere it's shown (#1734). A start the person wasn't
// sure of always says so: the time is when it was seen, not when it stopped.

type Started = Pick<DowntimeTimes, "stopped_at"> & Partial<StopFacts>;
type Stop = DowntimeTimes & Partial<StopFacts>;

const sure = (stop: Partial<StopFacts>, start: string): string =>
  stop.start_uncertain ? t("session.stop-view.before", { start }) : start;

/** `Thu 3 Dec, 08:05`, or `Before Thu 3 Dec, 08:05`. */
export const stopStart = (stop: Started, timeZone: string): string =>
  sure(stop, siteDayTime(stop.stopped_at, timeZone));

/** One end of a report's record: the start of a stop nobody was sure of says so. */
export function stopRecordTime(
  stops: readonly Started[],
  at: string,
  shown: string,
): string {
  const stop = stops.find(
    ({ stopped_at, start_uncertain }) =>
      start_uncertain && Date.parse(stopped_at) === Date.parse(at),
  );
  return sure(stop ?? {}, shown);
}

/** `Stopped 3 Dec 08:05 · Restarted –`; `spoken` is what a screen reader says. */
export function stopLine(
  stop: Stop,
  timeZone: string,
): { shown: string; spoken: string } {
  const start = siteStepTime(stop.stopped_at, timeZone);
  const line = (end: string) =>
    stop.start_uncertain
      ? t("session.stop-view.line.before", { start, end })
      : t("session.stop-view.line", { start, end });
  const end = stop.restarted_at && siteStepTime(stop.restarted_at, timeZone);
  return {
    shown: line(end ?? "–"),
    spoken: line(end ?? t("session.stop-view.notYet")),
  };
}

/** `Thu 3 Dec, 08:05 to 08:25`, with the day again only where it changed. */
export function stopSpan(stop: Stop, timeZone: string): string {
  const start = siteDayTime(stop.stopped_at, timeZone);
  if (!stop.restarted_at)
    return stop.start_uncertain
      ? t("session.stop-view.sinceBefore", { start })
      : t("session.stop-view.since", { start });
  const full = siteDayTime(stop.restarted_at, timeZone);
  const day = (words: string) => words.slice(0, words.lastIndexOf(","));
  const end =
    day(full) === day(start) ? full.slice(day(full).length + 2) : full;
  return stop.start_uncertain
    ? t("session.stop-view.spanBefore", { start, end })
    : t("session.stop-view.span", { start, end });
}

const length = (ms: number): string => {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return t("session.stop-view.minutes", { minutes });
  return minutes % 60 === 0
    ? t("session.stop-view.hours", { hours })
    : t("session.stop-view.hoursMinutes", { hours, minutes: minutes % 60 });
};

/** `20 min`, `At least 20 min` where the start isn't known, `1 min so far` while stopped. */
export function stopLasted(stop: Stop, now: number): string {
  const lasted = length(
    (stop.restarted_at ? Date.parse(stop.restarted_at) : now) -
      Date.parse(stop.stopped_at),
  );
  if (stop.restarted_at)
    return stop.start_uncertain
      ? t("session.stop-view.atLeast", { lasted })
      : lasted;
  return stop.start_uncertain
    ? t("session.stop-view.atLeastSoFar", { lasted })
    : t("session.stop-view.soFar", { lasted });
}

export const plannedLabel = (planned: Planned): string =>
  ({
    planned: t("session.stop-view.planned"),
    unplanned: t("session.stop-view.unplanned"),
    unknown: t("session.stop-view.unknown"),
  })[planned];
