import type { BacklogAnswer, Priority } from "@hum/session";
import type { Answer } from "../auth/api.ts";
import type { BacklogError } from "../backlog/api.ts";
import type { Slot } from "../pm-compliance/store.ts";
import { readStatus } from "../pms/contents.ts";
import {
  type Arrangement,
  type OverviewWeeks,
  parseArrangement,
} from "./overview-model.ts";

// Android opens at most five connections to a host, and one stays free for the
// live Backlog.
const AT_ONCE = 4;

export interface OverviewView {
  readonly weeks: OverviewWeeks;
  readonly compare: boolean;
  readonly tab: "work" | "pms";
  /** The records' own narrowing, from a priority bar or a trend mark. */
  readonly priority: Priority | null;
  readonly since: string | null;
  /** The trend day being read; null is now. */
  readonly day: string | null;
  readonly all: boolean;
}

export const openingOverviewView: OverviewView = {
  weeks: "12",
  compare: true,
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
   * Asks for the readings still missing, in order, and stops any other one
   * waiting or on its way. Nothing wanted stops them all.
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

export function overviewStore({
  api,
  saved,
  now,
  onLost,
}: {
  api: {
    at(
      at: string,
      signal: AbortSignal,
    ): Promise<Answer<BacklogAnswer, BacklogError>>;
  };
  saved: { get(): string | null; set(value: string): void };
  now: () => number;
  onLost: (error: "signed_out" | "session_ended") => void;
}): OverviewStore {
  const listeners = new Set<() => void>();
  const readings = new Map<string, Slot<BacklogAnswer>>();
  const running = new Map<string, AbortController>();
  let waiting: string[] = [];
  let view = openingOverviewView;
  let arrangement = parseArrangement(saved.get());
  let version = 0;
  let gone = false;
  let closed = false;
  const changed = () => {
    version += 1;
    for (const listener of listeners) listener();
  };
  const stop = () => {
    waiting = [];
    for (const control of running.values()) control.abort();
    running.clear();
  };
  const drop = () => {
    stop();
    readings.clear();
    view = openingOverviewView;
  };
  const ask = async (at: string) => {
    const control = new AbortController();
    running.set(at, control);
    readings.set(at, { saved: null, status: "loading" });
    const answer = await api.at(at, control.signal);
    if (running.get(at) !== control) return;
    running.delete(at);
    const status = readStatus(answer);
    if (answer.kind === "ok") {
      gone = false;
      readings.set(at, {
        saved: { value: answer.value, savedAt: now() },
        status: "ok",
      });
    } else if (status === "gone") {
      drop();
      gone = true;
    } else {
      readings.set(at, { saved: null, status: "failed" });
      if (status === "signed_out" || answer.kind === "unreachable") {
        for (const other of [...waiting, ...running.keys()])
          readings.set(other, { saved: null, status: "failed" });
        stop();
      }
      if (status === "signed_out")
        onLost(
          answer.kind === "refused" && answer.error.error === "session_ended"
            ? "session_ended"
            : "signed_out",
        );
    }
    changed();
    pump();
  };
  const pump = () => {
    while (!closed && running.size < AT_ONCE) {
      const at = waiting.shift();
      if (at === undefined) return;
      void ask(at);
    }
  };
  return {
    now,
    view: () => view,
    show: (change) => {
      view = { ...view, ...change };
      changed();
    },
    arrangement: () => arrangement,
    arrange: (next) => {
      arrangement = next;
      saved.set(JSON.stringify(next));
      changed();
    },
    reading: (at) => readings.get(at) ?? NOTHING,
    want: (ats) => {
      const unwanted = [...running].filter(([at]) => !ats.includes(at));
      for (const [at, control] of unwanted) {
        running.delete(at);
        readings.set(at, NOTHING);
        control.abort();
      }
      waiting = ats.filter(
        (at) => !running.has(at) && readings.get(at)?.status !== "ok",
      );
      if (waiting.length === 0 && unwanted.length === 0) return;
      for (const at of waiting) readings.set(at, NOTHING);
      pump();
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
