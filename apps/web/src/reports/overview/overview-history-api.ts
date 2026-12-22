import { type BacklogAnswer, parseBacklogAnswer } from "@hum/session";
import {
  createCaller,
  type Fetch,
  humFetch,
  type Result,
} from "../../api-call.ts";
import { parseReportError } from "../../pm-compliance-api.ts";

const LANES = 4;
const ACCESS_LOST = [
  "signed_out",
  "session_ended",
  "access_ended",
  "role_refused",
  "not_found",
];

export function createOverviewHistoryApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  return {
    at: (site: string, at: string, signal?: AbortSignal) =>
      call(
        `/api/sites/${encodeURIComponent(site)}/backlog?${new URLSearchParams({ at })}`,
        { method: "GET", signal },
        parseBacklogAnswer,
      ),
  };
}

export interface OverviewHistoryAnswer {
  readings: Map<string, BacklogAnswer>;
  error: string | null;
}

/** Reads a few dates at a time, keeps those that load and stops once access ends. */
export async function readOverviewHistory(
  instants: readonly string[],
  read: (at: string) => Promise<Result<BacklogAnswer, { error: string }>>,
): Promise<OverviewHistoryAnswer> {
  const queue = [...instants];
  const answer: OverviewHistoryAnswer = { readings: new Map(), error: null };
  let ended = false;
  const lane = async () => {
    for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
      const result = await read(at);
      if (ended) return;
      if (result.ok) {
        answer.readings.set(at, result.value);
        continue;
      }
      answer.error = result.error.error;
      if (ACCESS_LOST.includes(result.error.error)) {
        ended = true;
        queue.length = 0;
        answer.readings.clear();
      }
    }
  };
  await Promise.all(Array.from({ length: LANES }, lane));
  return answer;
}
