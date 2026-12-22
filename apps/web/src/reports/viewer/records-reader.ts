import {
  REPORT_PAGE_ROWS,
  type ReportEvidenceAsk,
  type ReportEvidencePage,
} from "@hum/session";
import type { Answer } from "../delivery/follow.ts";

/** The chart, or the one group of it, whose records are asked for. */
export interface RecordsAsk {
  readonly chart: string;
  readonly group: { readonly key: string | null } | null;
}

export interface RecordsState {
  readonly ask: RecordsAsk;
  readonly pages: readonly ReportEvidencePage[];
  /** Where the next page begins; null after the last row. */
  readonly next: number | null;
  readonly loading: boolean;
  readonly problem: "offline" | "server" | null;
}

export const isRefused = (error: string) =>
  error === "not_found" ||
  error === "access_refused" ||
  error === "role_refused";

/** Reads the records behind one figure at a time, a page at a time. */
export function createRecordsReader({
  read,
  refused,
}: {
  read: (chart: string, ask: ReportEvidenceAsk) => Answer<ReportEvidencePage>;
  /** The records can't be read now. Nothing of them is kept. */
  refused: (error: string) => void;
}) {
  const listeners = new Set<() => void>();
  let state: RecordsState | null = null;
  let turn = 0;

  function set(next: RecordsState | null) {
    state = next;
    for (const listener of listeners) listener();
  }

  async function load() {
    if (!state || state.next === null || state.loading) return;
    const asked = { ...state, loading: true, problem: null };
    const { ask, next: from } = asked;
    if (from === null) return;
    const mine = turn;
    set(asked);
    const answer = await read(ask.chart, {
      from,
      limit: REPORT_PAGE_ROWS,
      ...(ask.group && { group: ask.group }),
    });
    if (mine !== turn) return;
    if (answer.ok) {
      set({
        ...asked,
        pages: [...asked.pages, answer.value],
        next: answer.value.next,
        loading: false,
      });
      return;
    }
    const { error } = answer.error;
    if (error === "no_connection" || error === "server_error") {
      set({
        ...asked,
        loading: false,
        problem: error === "no_connection" ? "offline" : "server",
      });
      return;
    }
    close();
    refused(error);
  }

  function close() {
    turn += 1;
    if (state) set(null);
  }

  return {
    current: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    open(ask: RecordsAsk) {
      turn += 1;
      set({ ask, pages: [], next: 0, loading: false, problem: null });
      return load();
    },
    more: load,
    close,
  };
}

export type RecordsReader = ReturnType<typeof createRecordsReader>;
