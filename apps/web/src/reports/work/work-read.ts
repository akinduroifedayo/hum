import { newestMoveFirst } from "@hum/session/work-movement";
import type {
  WorkMoveRead,
  WorkMovesRead,
  WorkMoveTotalsRead,
} from "@hum/session/work-report";
import type { Result } from "../../api-call.ts";
import { moveKey, type WorkReturn } from "./work-return.ts";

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
/** The reader may see none of this any more. */
export const accessLost = (error: string): boolean =>
  readRefused(error) || readSignedOut(error);

/** Old figures stay after a failure, but never after access has gone. */
export function settleRead<T>(
  was: ReadState<T>,
  key: string,
  result: Result<T, { error: string }>,
): ReadState<T> {
  if (result.ok) return { key, value: result.value, failed: null };
  const { error } = result.error;
  return accessLost(error)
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

/**
 * Whether to read the next page before the list is shown. The same figures
 * read again go as far down as before. Back from a job it goes on until the
 * job's row, or the place it had if it has gone, is there with what was below
 * it: the person can be on any of those rows by now.
 */
export function readsOn(
  list: MovesList,
  was: { key: string; rows: readonly unknown[] } | null,
  back: Pick<WorkReturn, "move" | "below"> | null,
): boolean {
  if (list.cursor === null || list.rows.length >= list.total) return false;
  if (!back) return was?.key === list.key && list.rows.length < was.rows.length;
  const wanted = moveKey(back.move);
  const at = list.rows.findIndex((row) => moveKey(row) === wanted);
  if (at >= 0) return list.rows.length - 1 - at < back.below;
  const next = list.rows.findIndex(
    (row) => newestMoveFirst(row, back.move) > 0,
  );
  return next < 0 || list.rows.length - next < back.below;
}

/** A list whose next page was already read, or that brought no rows, ends there. */
export const endedAt = (
  list: MovesList,
  asked: ReadonlySet<string>,
  brought: number,
): MovesList =>
  list.cursor !== null && (brought === 0 || asked.has(list.cursor))
    ? { ...list, cursor: null }
    : list;

type Read = Pick<MovesList, "rows" | "cursor">;

/**
 * Whether a list read again is what the rows from before already show. Where
 * those were all there are, one more at the end is a change.
 */
export const sameRows = (was: Read, next: Read): boolean =>
  (was.rows.length > 0 || next.rows.length === 0) &&
  JSON.stringify(was.rows) ===
    JSON.stringify(next.rows.slice(0, was.rows.length)) &&
  (was.cursor !== null ||
    (next.cursor === null && next.rows.length === was.rows.length));

/** Whether rows that stay can't yet be told from the list read so far. */
export const mayBeSame = (was: Read, next: Read): boolean =>
  next.cursor !== null &&
  next.rows.length < was.rows.length &&
  sameRows({ ...next, rows: was.rows.slice(0, next.rows.length) }, next);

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
