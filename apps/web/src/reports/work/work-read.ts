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
  /** The rows a person may go on looking at: each of them is looked for. */
  kept: readonly WorkMoveRead[] = [],
): boolean {
  if (list.cursor === null || list.rows.length >= list.total) return false;
  const [last, oldest] = [list.rows.at(-1), kept.at(-1)];
  if (last && oldest && newestMoveFirst(last, oldest) < 0) return true;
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

/** Whether a list read again is what the rows from before already show. */
export const sameRows = (
  was: readonly WorkMoveRead[],
  next: readonly WorkMoveRead[],
): boolean =>
  (was.length > 0 || next.length === 0) &&
  JSON.stringify(was) === JSON.stringify(next.slice(0, was.length));

/** The rows from before that the reader still has, as they were. */
export function stillThere<T extends MovesList>(
  was: T,
  next: readonly WorkMoveRead[],
): T {
  const there = new Set(next.map(moveKey));
  const rows = was.rows.filter((row) => there.has(moveKey(row)));
  return rows.length === was.rows.length ? was : { ...was, rows };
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
