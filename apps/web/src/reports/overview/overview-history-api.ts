import { type BacklogAnswer, parseBacklogHistory } from "@hum/session";
import {
  createCaller,
  type Fetch,
  humFetch,
  type Result,
} from "../../api-call.ts";
import { parseReportError } from "../../pm-compliance-api.ts";
import { pmComplianceRefused } from "../../pm-compliance-model.ts";
import type { OverviewReadings } from "./overview-model.ts";

type HistoryResult = Result<OverviewReadings, { error: string }>;

export function createOverviewHistoryApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  return {
    /** Backlog at every instant in one request, keyed by instant. */
    read: (
      site: string,
      instants: readonly string[],
      signal?: AbortSignal,
    ): Promise<HistoryResult> =>
      call(
        `/api/sites/${encodeURIComponent(site)}/backlog/history`,
        { method: "POST", body: { instants }, signal },
        (body) => {
          const { readings } = parseBacklogHistory(body, instants);
          if (readings.some(({ site_id }) => site_id !== site))
            throw new Error("history is of another site");
          return new Map<string, BacklogAnswer>(
            readings.map((reading) => [
              new Date(reading.as_of).toISOString(),
              reading,
            ]),
          );
        },
      ),
  };
}

export type OverviewHistoryApi = ReturnType<typeof createOverviewHistoryApi>;

/** Asks once. After the returned stop, a late answer is dropped. */
export function readOverviewHistory(
  api: OverviewHistoryApi,
  site: string,
  instants: readonly string[],
  take: (result: HistoryResult) => void,
): () => void {
  const stop = new AbortController();
  void api.read(site, instants, stop.signal).then((result) => {
    if (!stop.signal.aborted) take(result);
  });
  return () => stop.abort();
}

export interface OverviewHistory {
  siteId: string;
  readings: OverviewReadings;
  error: string | null;
}

const NO_READINGS: OverviewReadings = new Map();

/** What is kept for this site; another site's readings never show. */
export const overviewHistoryOf = (
  kept: OverviewHistory | null,
  siteId: string,
): OverviewHistory =>
  kept?.siteId === siteId
    ? kept
    : { siteId, readings: NO_READINGS, error: null };

/** Adds an answer to its site's readings, or clears them once access is refused. */
export function keepOverviewHistory(
  kept: OverviewHistory | null,
  siteId: string,
  result: HistoryResult,
): OverviewHistory {
  const { readings } = overviewHistoryOf(kept, siteId);
  if (result.ok)
    return {
      siteId,
      readings: new Map([...readings, ...result.value]),
      error: null,
    };
  const { error } = result.error;
  return {
    siteId,
    readings: pmComplianceRefused(error) ? NO_READINGS : readings,
    error,
  };
}
