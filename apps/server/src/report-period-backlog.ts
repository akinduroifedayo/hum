import {
  type BacklogAnswer,
  type ReportEffectiveDates,
  type ReportEffectivePeriod,
  reportPeriodClose,
} from "@hum/session";
import type { BacklogService } from "./backlog.ts";

type BacklogReader = Pick<BacklogService, "read">;
type BacklogRefusal = Extract<
  Awaited<ReturnType<BacklogReader["read"]>>,
  { error: string }
>;

export interface ReportBacklog {
  current: BacklogAnswer;
  previous: BacklogAnswer | null;
}

export async function readReportBacklog(
  backlog: BacklogReader,
  person: string,
  site: string,
  dates: Exclude<ReportEffectiveDates, { state: "not_started" }>,
): Promise<ReportBacklog | BacklogRefusal> {
  const readClose = (period: ReportEffectivePeriod | null) =>
    backlog.read(
      person,
      site,
      (period && reportPeriodClose(period)) ?? undefined,
    );
  const { current: period, previous: compared } =
    dates.state === "live" ? { current: null, previous: null } : dates;
  const current = await readClose(period);
  if ("error" in current) return current;
  if (compared === null) return { current, previous: null };
  const previous = await readClose(compared);
  return "error" in previous ? previous : { current, previous };
}
