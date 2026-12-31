import type {
  WorkMoveRead,
  WorkMovesRead,
  WorkMoveTotalsRead,
} from "@hum/session/work-report";
import type { Result } from "../../api-call.ts";

/** What a read shows: the last good answer stays until a newer one arrives. */
export interface ReadState<T> {
  key: string | null;
  value: T | null;
  failed: { key: string; error: string } | null;
}

export const nothingRead = { key: null, value: null, failed: null };

const REFUSED = ["role_refused", "not_found"];
const SIGNED_OUT = ["signed_out", "session_ended", "access_ended"];

export const readRefused = (error: string | undefined): boolean =>
  error !== undefined && REFUSED.includes(error);
export const readSignedOut = (error: string): boolean =>
  SIGNED_OUT.includes(error);

/** Old figures stay after a failure, but never after access has gone. */
export function settleRead<T>(
  was: ReadState<T>,
  key: string,
  result: Result<T, { error: string }>,
): ReadState<T> {
  if (result.ok) return { key, value: result.value, failed: null };
  const { error } = result.error;
  return readRefused(error) || readSignedOut(error)
    ? { ...nothingRead, failed: { key, error } }
    : { ...was, failed: { key, error } };
}

export interface MovesList {
  key: string;
  asOf: string;
  totals: WorkMoveTotalsRead;
  total: number;
  rows: WorkMoveRead[];
  cursor: string | null;
}

export type MovesNotice = "changed" | "failed" | null;

export const firstMoves = (
  key: string,
  asOf: string,
  { totals, total, moves, next_cursor }: WorkMovesRead,
): MovesList => ({
  key,
  asOf,
  totals,
  total,
  rows: moves,
  cursor: next_cursor,
});

export const moreMoves = (
  list: MovesList,
  { moves, next_cursor }: WorkMovesRead,
): MovesList => ({
  ...list,
  rows: [...list.rows, ...moves],
  cursor: next_cursor,
});

/** The figures on screen may be old, so reading them again can answer it. */
export const staleAnswer = (error: string): boolean =>
  error === "figures_changed" || readRefused(error);

/** Work that moved since the report was read, or a page that no longer fits. */
export const movesChanged = (error: string): boolean =>
  ["records_changed", "figures_changed", "cursor_invalid"].includes(error);
