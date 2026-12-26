import type {
  FullExport,
  FullExportContents,
  FullExportPage,
} from "@hum/session";
import type { Failure } from "./api-call.ts";
import type {
  AskedBy,
  FullExportApi,
  FullExportError,
} from "./full-export-api.ts";
import {
  contentsShown,
  failureEffect,
  finishedToast,
  mayHaveStarted,
} from "./full-export-model.ts";

/** Between the end of one read and the start of the next. */
export const POLL_MS = 3000;

/**
 * What became of the person's start. `checking`: it got no answer that says,
 * so only a read sent after it can.
 */
export type StartState = "idle" | "sending" | "checking" | "failed";

/** While true, the person can't ask for another. */
export const isStarting = (start: StartState): boolean =>
  start === "sending" || start === "checking";

export interface FullExportState {
  /** The last answer, kept after the panel closes. */
  page: FullExportPage | null;
  /** Hum's counts of today, once this visit has them. */
  counted: FullExportContents | null;
  /** Whether this visit's first read has ended, well or not. */
  settled: boolean;
  /** Whether the last read failed. */
  failed: boolean;
  start: StartState;
}

const EMPTY: FullExportState = {
  page: null,
  counted: null,
  settled: false,
  failed: false,
  start: "idle",
};

interface Timers {
  set: (run: () => void, ms: number) => unknown;
  clear: (timer: unknown) => void;
}

export const browserTimers: Timers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};

export const strongest = (a: AskedBy | null, b: AskedBy): AskedBy =>
  a === "person" ? a : b;

const kind = (page: FullExportPage | null) =>
  page?.latest ? `${page.latest.id} ${page.latest.state}` : "none";

/**
 * Keeps one browser's view of the company's full export true: read on entering
 * the panel, then again and again while the panel is open or a build is known.
 * One read at a time, and a start outranks them all.
 */
export function createFullExportWatch({
  api,
  personId,
  tell,
  timers = browserTimers,
}: {
  api: FullExportApi;
  personId: string;
  tell: {
    toast: (toast: { text: string; done: boolean }) => void;
    signedOut: () => void;
    refused: () => void;
  };
  timers?: Timers;
}) {
  let state = EMPTY;
  const listeners = new Set<() => void>();
  const may = { enabled: false, online: false, visible: true };
  let open = false;

  let timer: unknown = null;
  let reading = false;
  /** Raised to drop the answer to the read, start or count under way. */
  let readNo = 0;
  let startNo = 0;
  /** The newest export when the person pressed, which their start follows. */
  let followed: FullExport | null = null;
  let countNo = 0;
  let counting = false;
  /** A read or a count to make as soon as it can be, and who asked. */
  let due: AskedBy | null = null;
  let countDue: AskedBy | null = null;
  /** Hum said no: the timer waits for the person, or for the session to change. */
  let halted = false;

  const active = () => may.enabled && may.online && may.visible;
  const following = () =>
    open ||
    state.start === "checking" ||
    state.page?.latest?.state === "building";

  function update(change: Partial<FullExportState>) {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }

  /** Makes the read that is due, or waits for the next one. */
  function next() {
    timers.clear(timer);
    if (!active() || reading || state.start === "sending") return;
    if (due) void read(due);
    else if (following() && !halted)
      timer = timers.set(() => {
        due = "timer";
        next();
      }, POLL_MS);
  }

  function ask(by: AskedBy) {
    halted = false;
    due = strongest(due, by);
    next();
  }

  async function read(by: AskedBy) {
    due = null;
    reading = true;
    const mine = ++readNo;
    const result = await api.page(by);
    reading = false;
    if (mine === readNo) {
      if (result.ok) land(result.value, by);
      else {
        update({ settled: true, failed: true });
        refuse(result.error);
      }
    }
    next();
  }

  function land(page: FullExportPage, by: AskedBy) {
    const toast = finishedToast(
      state.page,
      page,
      personId,
      state.start === "idle" ? undefined : { after: followed },
    );
    const changed = kind(page) !== kind(state.page);
    if (changed) {
      countNo++;
      countDue = strongest(countDue, by);
    }
    update({
      page,
      settled: true,
      failed: false,
      start: startAfter(page, changed),
      ...(changed ? { counted: null } : {}),
    });
    void count();
    if (toast) tell.toast(toast);
  }

  /** What a page says of the start: nothing new follows the export it followed, or something does. */
  function startAfter(page: FullExportPage, changed: boolean): StartState {
    if (state.start === "checking")
      return page.latest?.id === followed?.id ? "failed" : "idle";
    return state.start === "failed" && !changed ? "failed" : "idle";
  }

  function refuse(error: Failure<FullExportError>) {
    const effect = failureEffect(error);
    if (effect !== "signed_out" && effect !== "refused") return;
    halted = true;
    if (effect === "signed_out") return tell.signedOut();
    update({
      page: null,
      counted: null,
      start: state.start === "checking" ? "idle" : state.start,
    });
    tell.refused();
  }

  /** Only just after an answer, so the counts belong to the state shown. */
  async function count() {
    if (!contentsShown(state.page, null).live) countDue = null;
    if (!countDue || counting || !open || !active()) return;
    const by = countDue;
    countDue = null;
    counting = true;
    const mine = countNo;
    const result = await api.contents(by);
    counting = false;
    if (mine !== countNo) return;
    if (result.ok) update({ counted: result.value });
    else countDue = strongest(countDue, "timer");
  }

  return {
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /** Whether this person may see one, Hum can be reached, the tab is in view. */
    set(change: Partial<typeof may>) {
      const was = active();
      Object.assign(may, change);
      if (!may.enabled) {
        readNo++;
        startNo++;
        countNo++;
        due = null;
        update(EMPTY);
      } else if (active() && !was && (following() || !state.page)) {
        countDue = strongest(countDue, "timer");
        ask("timer");
        return;
      }
      next();
    },

    /** The panel is on screen, until the function it answers is called. */
    enter() {
      open = true;
      // An answer from before this visit may be out of date.
      readNo++;
      countNo++;
      countDue = "person";
      update({
        counted: null,
        settled: false,
        failed: false,
        start: state.start === "failed" ? "idle" : state.start,
      });
      ask("person");
      return () => {
        open = false;
        readNo++;
        countNo++;
        due = state.page ? null : "timer";
        next();
      };
    },

    reload: () => ask("person"),

    /** True once Hum has answered with the export that follows the one on screen. */
    async start(siteId: string): Promise<boolean> {
      if (isStarting(state.start)) return false;
      readNo++;
      const mine = ++startNo;
      followed = state.page?.latest ?? null;
      update({ start: "sending" });
      const result = await api.start(siteId, followed?.id ?? null);
      if (mine !== startNo) return false;
      if (result.ok) land(result.value, "person");
      else {
        due = strongest(due, "timer");
        update({ start: mayHaveStarted(result.error) ? "checking" : "failed" });
        refuse(result.error);
      }
      next();
      return result.ok;
    },
  };
}

export type FullExportWatch = ReturnType<typeof createFullExportWatch>;
