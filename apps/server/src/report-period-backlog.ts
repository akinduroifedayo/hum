import {
  type BacklogAnswer,
  type ReportBacklogChart,
  type ReportBacklogReading,
  reportBacklogResult,
} from "@hum/session";
import {
  type ReportClock,
  type ReportDates,
  type ReportEffectiveDates,
  type ReportEffectivePeriod,
  resolveReportDates,
  widgetDatesIn,
} from "@hum/session/report-period";
import type { BacklogService, EmptyPeriod } from "./backlog.ts";

export type BacklogReader = Pick<BacklogService, "read" | "readClose">;
type BacklogRefusal = Extract<
  Awaited<ReturnType<BacklogReader["read"]>>,
  { error: string }
>;

export interface ReportBacklog {
  current: BacklogAnswer | EmptyPeriod;
  previous: BacklogAnswer | EmptyPeriod | null;
}

export async function readReportBacklog(
  backlog: BacklogReader,
  person: string,
  site: string,
  dates: Exclude<ReportEffectiveDates, { state: "not_started" }>,
): Promise<ReportBacklog | BacklogRefusal> {
  const read = (period: ReportEffectivePeriod | null) =>
    period?.ended
      ? backlog.readClose(person, site, period)
      : backlog.read(person, site, undefined);
  const { current: period, previous: compared } =
    dates.state === "live" ? { current: null, previous: null } : dates;
  const current = await read(period);
  if ("error" in current) return current;
  if (compared === null) return { current, previous: null };
  const previous = await read(compared);
  return "error" in previous ? previous : { current, previous };
}

function readingOf(
  chart: ReportBacklogChart,
  answer: BacklogAnswer | EmptyPeriod,
  end: string,
): ReportBacklogReading {
  switch (answer.state) {
    case "available":
      return reportBacklogResult(chart, answer);
    case "empty_period":
      return {
        source: "unavailable",
        chart,
        as_of: end,
        reason: "empty_period",
      };
    case "unavailable":
      return {
        source: "unavailable",
        chart,
        as_of: answer.as_of,
        reason: answer.reason,
        recorded_from: answer.recorded_from,
      };
  }
}

/** A Backlog chart on the dates it follows, beside the close it compares with. */
export async function readBacklogChart(
  backlog: BacklogReader,
  person: string,
  site: string,
  chart: ReportBacklogChart,
  dashboard: ReportDates | null,
  clock: ReportClock,
): Promise<ReportBacklogReading | BacklogRefusal> {
  const now = clock.now.toISOString();
  const asked = widgetDatesIn(chart.dates, dashboard);
  if (!asked) {
    const answer = await backlog.read(person, site, undefined);
    return "error" in answer ? answer : readingOf(chart, answer, now);
  }

  const notReached: ReportBacklogReading = {
    source: "unavailable",
    chart,
    as_of: now,
    reason: "dates_not_reached",
  };
  const whole = resolveReportDates(asked, clock);
  const comparisonAhead =
    whole.state === "not_started" && whole.which === "comparison";
  const dates = comparisonAhead
    ? resolveReportDates(
        { period: asked.period, comparison: { kind: "none" } },
        clock,
      )
    : whole;
  if (dates.state === "not_started")
    return { ...notReached, period: { dates, previous: null } };

  const read = await readReportBacklog(backlog, person, site, dates);
  if ("error" in read) return read;
  const previous =
    read.previous && dates.previous
      ? readingOf(chart, read.previous, dates.previous.end)
      : comparisonAhead
        ? notReached
        : null;
  return {
    ...readingOf(chart, read.current, dates.current.end),
    period: { dates, previous },
  };
}
