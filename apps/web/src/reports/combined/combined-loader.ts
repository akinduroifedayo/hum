import type { ReportCombination } from "@hum/session";
import type { Failure, Result } from "../../api-call.ts";
import type { CombinedError } from "./combined-api.ts";

export type CombinedProblem =
  | "gone"
  | "period"
  | "field"
  | "no_connection"
  | "server_error";

export interface Loaded<T> {
  /** The last answer that still holds; it stays while a new one is on its way. */
  value: T | null;
  loading: boolean;
  problem: CombinedProblem | null;
}

export const opening = { value: null, loading: true, problem: null } as const;

export function combinedProblemOf(
  failure: Failure<CombinedError>,
): CombinedProblem {
  switch (failure.error) {
    case "no_connection":
      return "no_connection";
    case "server_error":
      return "server_error";
    case "bad_request":
      return "field" in failure && failure.field === "period"
        ? "period"
        : "field";
    default:
      return "gone";
  }
}

/** Trying again can help with these; the others need a change first. */
export const canRetry = (problem: CombinedProblem): boolean =>
  problem === "no_connection" || problem === "server_error";

/**
 * Keeps only the answer to the last question asked. Losing the connection
 * keeps the figures already shown; losing access, or a setting Hum refuses,
 * clears them.
 */
export function createLatest<Asked, T>(
  load: (
    asked: Asked,
    signal: AbortSignal,
  ) => Promise<Result<T, CombinedError>>,
  tell: (now: Loaded<T>) => void,
) {
  let turn = 0;
  let running: AbortController | null = null;
  let value: T | null = null;
  return {
    async ask(asked: Asked): Promise<void> {
      turn += 1;
      const mine = turn;
      running?.abort();
      running = new AbortController();
      tell({ value, loading: true, problem: null });
      const result = await load(asked, running.signal);
      if (mine !== turn) return;
      if (result.ok) {
        value = result.value;
        tell({ value, loading: false, problem: null });
        return;
      }
      const problem = combinedProblemOf(result.error);
      if (!canRetry(problem)) value = null;
      tell({ value, loading: false, problem });
    },
    stop(): void {
      turn += 1;
      running?.abort();
    },
  };
}

/** What the figures depend on: a new title or chart type asks for nothing new. */
export const combinationSettings = (asked: ReportCombination): string =>
  JSON.stringify({ ...asked, title: null, chart: "table" });
