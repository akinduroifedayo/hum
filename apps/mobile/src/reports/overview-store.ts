import type { BacklogAnswer, BacklogHistory, Priority } from "@hum/session";
import type { Answer } from "../auth/api.ts";
import type { BacklogError } from "../backlog/api.ts";
import type { Slot } from "../pm-compliance/store.ts";
import { readStatus } from "../pms/contents.ts";
import {
  type Arrangement,
  type ChosenDates,
  openingDates,
  parseArrangement,
  parseChosenDates,
} from "./overview-model.ts";

export interface OverviewView extends ChosenDates {
  readonly tab: "work" | "pms";
  /** The records' own narrowing, from a priority bar or a trend mark. */
  readonly priority: Priority | null;
  readonly since: string | null;
  /** The trend day being read; null is now. */
  readonly day: string | null;
  readonly all: boolean;
}

export const openingOverviewView: OverviewView = {
  ...openingDates,
  tab: "work",
  priority: null,
  since: null,
  day: null,
  all: false,
};

export interface OverviewStore {
  now(): number;
  view(): OverviewView;
  show(change: Partial<OverviewView>): void;
  arrangement(): Arrangement;
  arrange(next: Arrangement): void;
  reading(at: string): Slot<BacklogAnswer>;
  /**
   * Asks for the readings still missing in one request, unless the one on its
   * way brings them all. Any other request stops, as it does with none missing.
   */
  want(ats: readonly string[]): void;
  gone(): boolean;
  /** Drops every reading and the view, once Hum refuses Backlog elsewhere. */
  forget(): void;
  subscribe(listener: () => void): () => void;
  version(): number;
  close(): void;
}

const NOTHING: Slot<BacklogAnswer> = { saved: null, status: "idle" };

interface Asked {
  readonly ats: readonly string[];
  readonly control: AbortController;
}

export function overviewStore({
  api,
  saved,
  now,
  onLost,
}: {
  api: {
    history(
      instants: readonly string[],
      signal: AbortSignal,
    ): Promise<Answer<BacklogHistory, BacklogError>>;
  };
  saved: { get(): string | null; set(value: string): void };
  now: () => number;
  onLost: (error: "signed_out" | "session_ended") => void;
}): OverviewStore {
  const listeners = new Set<() => void>();
  const readings = new Map<string, Slot<BacklogAnswer>>();
  let running: Asked | null = null;
  let dates = parseChosenDates(saved.get());
  let view: OverviewView = { ...openingOverviewView, ...dates };
  let arrangement = parseArrangement(saved.get());
  let version = 0;
  let gone = false;
  let closed = false;
  const changed = () => {
    version += 1;
    for (const listener of listeners) listener();
  };
  const stop = () => {
    const asked = running;
    if (!asked) return;
    running = null;
    for (const at of asked.ats) readings.delete(at);
    asked.control.abort();
  };
  const drop = () => {
    stop();
    readings.clear();
    view = { ...openingOverviewView, ...dates };
  };
  const keep = () => saved.set(JSON.stringify({ ...arrangement, ...dates }));
  const ask = async (ats: readonly string[]) => {
    const asked: Asked = { ats, control: new AbortController() };
    running = asked;
    for (const at of ats) readings.set(at, { saved: null, status: "loading" });
    const answer = await api.history(ats, asked.control.signal);
    if (running !== asked) return;
    running = null;
    const status = readStatus(answer);
    if (answer.kind === "ok") {
      gone = false;
      const savedAt = now();
      for (const [index, value] of answer.value.readings.entries()) {
        const at = ats[index];
        if (at !== undefined)
          readings.set(at, { saved: { value, savedAt }, status: "ok" });
      }
    } else if (status === "gone") {
      drop();
      gone = true;
    } else {
      for (const at of ats) readings.set(at, { saved: null, status: "failed" });
      if (status === "signed_out")
        onLost(
          answer.kind === "refused" && answer.error.error === "session_ended"
            ? "session_ended"
            : "signed_out",
        );
    }
    changed();
  };
  return {
    now,
    view: () => view,
    show: (change) => {
      view = { ...view, ...change };
      if (change.period || change.compare !== undefined) {
        dates = { period: view.period, compare: view.compare };
        keep();
      }
      changed();
    },
    arrangement: () => arrangement,
    arrange: (next) => {
      arrangement = next;
      keep();
      changed();
    },
    reading: (at) => readings.get(at) ?? NOTHING,
    want: (ats) => {
      if (closed) return;
      const missing = [...new Set(ats)].filter(
        (at) => readings.get(at)?.status !== "ok",
      );
      const coming = running?.ats ?? [];
      if (missing.length === 0 && coming.length === 0) return;
      if (missing.length > 0 && missing.every((at) => coming.includes(at)))
        return;
      stop();
      if (missing.length > 0) void ask(missing);
      changed();
    },
    gone: () => gone,
    forget: () => {
      drop();
      changed();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    version: () => version,
    close: () => {
      closed = true;
      stop();
      listeners.clear();
    },
  };
}
