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
  /** A suggestion refusal prompted this read. Don't ask again from it. */
  ownershipOnly?: boolean;
  /** The last read didn't come back. */
  failed: boolean;
  reading: boolean;
  /** A press is still on its way to Hum. */
  saving: boolean;
  /** The site whose Home had the panel last time in this browser. */
  expected: string | null;
  /** A finished list stays on this visit to Home: just shown, or asked for. */
  staying: boolean;
  /** Goes up each time the person asks for the list, to move focus to it. */
  asked: number;
}

/** What one press makes of the list. */
type Press = (list: FirstWeek) => FirstWeek;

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

/** Whether the panel at `site` has a next step, whose button it shows. */
export const firstWeekStepShown = (
  week: FirstWeekState,
  site: string,
): boolean =>
  firstWeekPanel(week, site) === "list" &&
  week.list !== null &&
  firstWeekProgress(week.list.steps).next !== null;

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
  /** The list as Hum last had it. `state.list` adds the presses still on their way. */
  let known: FirstWeek | null = null;
  let presses: Press[] = [];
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

  function draw(change: Partial<FirstWeekState> = {}) {
    if (!known) return;
    const list = presses.reduce((now, press) => press(now), known);
    const { done, skipped } = firstWeekProgress(list.steps);
    set({
      ...change,
      saving: presses.length > 0,
      list,
      ...(done !== null && skipped !== null && { counted: { done, skipped } }),
    });
    remember();
  }

  async function read(from: Pick<FirstWeekApi, "read">, ownershipOnly = false) {
    if (state.reading || presses.length > 0) {
      readAgain = true;
      return;
    }
    readAgain = false;
    set({ reading: true });
    const answer = await from.read();
    // Something was pressed meanwhile, so this may be from before it.
    if (readAgain || presses.length > 0) {
      if (presses.length > 0) {
        set({ reading: false });
        return;
      }
      // Straight into the next read, so nobody sees it as settled.
      state = { ...state, reading: false };
      await read(from);
      return;
    }
    if (answer.ok) {
      none = false;
      known = answer.value;
      draw({ reading: false, failed: false, readAt: now(), ownershipOnly });
      return;
    }
    const { error } = answer.error;
    if (error === "no_connection" || error === "server_error") {
      set({ reading: false, failed: true });
      return;
    }
    none = error === "not_found";
    known = null;
    set({
      reading: false,
      failed: false,
      list: null,
      counted: null,
      staying: false,
    });
    remember();
  }

  /**
   * One at a time and in order, so the last press is the one Hum keeps. Each
   * is for the Hum whose list the person pressed on, whatever is read since.
   */
  async function save(
    press: Press,
    write: (install: string) => ReturnType<FirstWeekApi["setHidden"]>,
  ): Promise<boolean> {
    if (!known) return false;
    const { install } = known;
    presses.push(press);
    if (state.reading) readAgain = true;
    draw();
    const turn = writes.then(() => write(install));
    writes = turn;
    const answer = await turn;
    presses = presses.filter((each) => each !== press);
    if (answer.ok) known = known && press(known);
    // Another Hum's list needs a new look at it, never the same press again.
    else if (answer.error.error === "install_changed") readAgain = true;
    // The read starts first, so nobody sees a moment with neither.
    if (presses.length === 0 && readAgain) void read(api);
    draw();
    return answer.ok;
  }

  const finished = () =>
    state.list !== null && firstWeekProgress(state.list.steps).finished;

  function setHidden(hidden: boolean): Promise<boolean> {
    if (hidden) set({ staying: false });
    return save(
      (list) => ({ ...list, hidden }),
      (install) => api.setHidden(install, hidden),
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
    /** Only the suggestion for the current read can question its ownership. */
    recheckOwnership(readAt: Date) {
      if (
        state.list &&
        state.readAt === readAt &&
        !state.reading &&
        !state.saving
      )
        void read(automatic, true);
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
      return save(
        (list) => ({
          ...list,
          steps: list.steps.map((each) =>
            each.step === step && each.known ? { ...each, skipped } : each,
          ) as FirstWeek["steps"],
        }),
        (install) => api.skip(install, step, skipped),
      );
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
      void save(
        (now) => ({ ...now, completion_seen: true }),
        api.completionSeen,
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
      void save(
        (now) => now,
        (install) => api.reportOpened(install, site, report),
      );
    },
  };
}

export type FirstWeekStore = ReturnType<typeof createFirstWeekStore>;
