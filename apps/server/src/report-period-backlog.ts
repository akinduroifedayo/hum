import type { BacklogAnswer } from "@hum/session";
import type {
  ReportEffectiveDates,
  ReportEffectivePeriod,
} from "@hum/session/report-period";
import type { BacklogService, EmptyPeriod } from "./backlog.ts";

type BacklogReader = Pick<BacklogService, "read" | "readClose">;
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
