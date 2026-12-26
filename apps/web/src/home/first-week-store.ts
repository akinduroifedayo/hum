import {
  type FirstWeek,
  type FirstWeekStep,
  firstWeekProgress,
} from "@hum/session";
import type { KeyValueStore } from "../device.ts";
import type { FirstWeekApi } from "../first-week-api.ts";
import type { FirstWeekCount } from "./first-week-model.ts";

export interface FirstWeekState {
  /** Null until it is read, and for anyone who has none. */
  list: FirstWeek | null;
  /** The last count known, for a head whose list now has a step missing. */
  counted: FirstWeekCount | null;
  readAt: Date | null;
  /** The last read didn't come back. */
  failed: boolean;
  reading: boolean;
  /** Something pressed is on its way to Hum. */
  saving: boolean;
  /** The site whose Home had the panel last time in this browser. */
  expected: string | null;
  /** A finished list stays on this visit to Home: just shown, or asked for. */
  staying: boolean;
  /** Goes up each time the person asks for the list, to move focus to it. */
  asked: number;
}

/** What Home at `site` draws. Null leaves no gap. */
export function firstWeekPanel(
  { list, failed, expected, staying }: FirstWeekState,
  site: string,
): "list" | "loading" | "failed" | null {
  if (!list) return expected === site ? (failed ? "failed" : "loading") : null;
  if (list.site_id !== site) return null;
  if (staying) return "list";
  if (list.hidden) return null;
  return list.completion_seen && firstWeekProgress(list.steps).finished
    ? null
    : "list";
}

const keyOf = (personId: string) => `hum.first_week:${personId}`;

/**
 * The first Admin's list for the whole web app: Home's panel, the account
 * menu's row and the reports they open. Everyone else's stays empty after one
 * read.
 */
export function createFirstWeekStore({
  api,
  automatic = api,
  kept,
  personId,
  justSetUp = null,
  now = () => new Date(),
}: {
  api: FirstWeekApi;
  /** The same calls as a timer asks for them, which aren't the person's activity. */
  automatic?: Pick<FirstWeekApi, "read">;
  kept: KeyValueStore;
  personId: string;
  /** The site first run made a moment ago, whose Admin this is. */
  justSetUp?: string | null;
  now?: () => Date;
}) {
  const listeners = new Set<() => void>();
  const remembered = () => {
    try {
      return kept.getItem(keyOf(personId)) || null;
    } catch {
      return null;
    }
  };
  let state: FirstWeekState = {
    list: null,
    counted: null,
    readAt: null,
    failed: false,
    reading: false,
    saving: false,
    expected: justSetUp ?? remembered(),
    staying: false,
    asked: 0,
  };
  /** The server said this person has no list. */
  let none = false;
  let saving = 0;
  let readAgain = false;
  let writes: Promise<unknown> = Promise.resolve();

  function set(change: Partial<FirstWeekState>) {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }

  /** The panel's place is held next time only where it would show. */
  function remember() {
    const { list } = state;
    const next =
      list && firstWeekPanel({ ...state, staying: false }, list.site_id)
        ? list.site_id
        : null;
    if (next === state.expected) return;
    state = { ...state, expected: next };
    try {
      kept.setItem(keyOf(personId), next ?? "");
    } catch {
      // A browser that refuses storage only loses the placeholder.
    }
  }

  function setList(list: FirstWeek, read: Partial<FirstWeekState> = {}) {
    const { done, skipped } = firstWeekProgress(list.steps);
    set({
      ...read,
      list,
      ...(done !== null && skipped !== null && { counted: { done, skipped } }),
    });
    remember();
  }

  async function read(from: Pick<FirstWeekApi, "read">) {
    if (state.reading || saving > 0) {
      readAgain = true;
      return;
    }
    readAgain = false;
    set({ reading: true });
    const answer = await from.read();
    // Something was pressed meanwhile, so this may be from before it.
    if (readAgain || saving > 0) {
      set({ reading: false });
      if (saving === 0) await read(from);
      return;
    }
    if (answer.ok) {
      none = false;
      setList(answer.value, {
        reading: false,
        failed: false,
        readAt: now(),
      });
      return;
    }
    const { error } = answer.error;
    if (error === "no_connection" || error === "server_error") {
      set({ reading: false, failed: true });
      return;
    }
    none = error === "not_found";
    set({
      reading: false,
      failed: false,
      list: null,
      counted: null,
      staying: false,
    });
    remember();
  }

  /** One at a time and in order, so the last press is the one Hum keeps. */
  async function save(
    write: () => Promise<{ ok: boolean }>,
    undo?: () => void,
  ): Promise<boolean> {
    saving += 1;
    if (!state.saving) set({ saving: true });
    if (state.reading) readAgain = true;
    const turn = writes.then(write);
    writes = turn;
    const { ok } = await turn;
    saving -= 1;
    if (!ok) undo?.();
    if (saving === 0) {
      // The read starts first, so nobody sees a moment with neither.
      if (readAgain) void read(api);
      set({ saving: false });
    }
    return ok;
  }

  function change(edit: (list: FirstWeek) => FirstWeek) {
    if (state.list) setList(edit(state.list));
  }
  const setSkipped = (step: FirstWeekStep, skipped: boolean) =>
    change((list) => ({
      ...list,
      steps: list.steps.map((each) =>
        each.step === step && each.known ? { ...each, skipped } : each,
      ) as FirstWeek["steps"],
    }));
  const hide = (hidden: boolean) => change((list) => ({ ...list, hidden }));
  const finished = () =>
    state.list !== null && firstWeekProgress(state.list.steps).finished;

  function setHidden(hidden: boolean): Promise<boolean> {
    if (hidden) set({ staying: false });
    hide(hidden);
    return save(
      () => api.setHidden(hidden),
      () => hide(!hidden),
    );
  }

  return {
    current: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** One already on its way answers this too. */
    refresh() {
      if (!state.reading) void read(api);
    },
    /** Home's own minute. */
    tick() {
      if (state.list) void read(automatic);
    },
    /** Something was saved in Hum, which may have finished a step. */
    dataChanged() {
      if (state.list && !(finished() && state.list.completion_seen))
        void read(api);
    },
    skip(step: FirstWeekStep, skipped: boolean): Promise<boolean> {
      const saved = save(
        () => api.skip(step, skipped),
        () => setSkipped(step, !skipped),
      );
      setSkipped(step, skipped);
      return saved;
    },
    setHidden,
    /** From the account menu, or `Undo` after hiding. */
    open() {
      if (!state.list) return;
      set({ asked: state.asked + 1, staying: finished() });
      if (state.list.hidden) void setHidden(false);
    },
    /** All six ticks were really in front of the person. */
    finishedShown() {
      const { list } = state;
      if (!list || !finished()) return;
      if (!state.staying) set({ staying: true });
      if (list.completion_seen) return;
      const seen = (completion_seen: boolean) =>
        change((now) => ({ ...now, completion_seen }));
      seen(true);
      void save(
        () => api.completionSeen(),
        () => seen(false),
      );
    },
    leftHome() {
      if (state.staying) set({ staying: false });
    },
    /** Told only while the report step waits. If it fails, nobody is bothered. */
    reportOpened(site: string, report: string | null) {
      const { list } = state;
      const step = list?.steps.find((each) => each.step === "report");
      if (none || list?.site_id !== site || !step?.known || step.done) return;
      void save(() => api.reportOpened(site, report));
    },
  };
}

export type FirstWeekStore = ReturnType<typeof createFirstWeekStore>;
