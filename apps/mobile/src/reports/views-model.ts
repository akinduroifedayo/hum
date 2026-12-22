import type {
  HomePin,
  SavedBacklogView,
  SavedPmComplianceView,
} from "@hum/session";
import type { Answer } from "../auth/api.ts";
import type { LoadStatus } from "../pm-compliance/model.ts";
import { readStatus } from "../pms/contents.ts";

/** A list as last read. A failed read keeps its rows; a refused one drops them. */
export interface Listed<T> {
  rows: readonly T[] | null;
  status: LoadStatus;
}

export type ViewRow =
  | { kind: "backlog"; view: SavedBacklogView }
  | { kind: "pm_compliance"; view: SavedPmComplianceView };

export const unread = <T>(): Listed<T> => ({ rows: null, status: "idle" });
export const refusedList = <T>(): Listed<T> => ({ rows: null, status: "gone" });

export function listed<T>(
  was: Listed<T>,
  answer: Answer<T[], { error: string }>,
): Listed<T> {
  if (answer.kind === "ok") return { rows: answer.value, status: "ok" };
  return readStatus(answer) === "gone"
    ? refusedList()
    : { rows: was.rows, status: "failed" };
}

/** Changes the rows a list holds; one that never loaded stays unread. */
export const withRows = <T>(
  was: Listed<T>,
  change: (rows: readonly T[]) => readonly T[],
): Listed<T> => (was.rows ? { ...was, rows: change(was.rows) } : was);

/** Puts `row` in the place of the one with its id, or last. */
export const putRow = <T extends { id: string }>(
  rows: readonly T[],
  row: T,
): readonly T[] =>
  rows.some(({ id }) => id === row.id)
    ? rows.map((each) => (each.id === row.id ? row : each))
    : [...rows, row];

export const dropRow = <T extends { id: string }>(
  rows: readonly T[],
  gone: string,
): readonly T[] => rows.filter(({ id }) => id !== gone);

export const linkedPinOf = (
  pins: readonly HomePin[],
  { kind, view }: ViewRow,
): HomePin | undefined =>
  pins.find(
    (pin) =>
      pin.kind === kind && pin.link === "linked" && pin.view_id === view.id,
  );
