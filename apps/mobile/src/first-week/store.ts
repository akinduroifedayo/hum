import {
  type FirstWeek,
  type FirstWeekStep,
  type FirstWeekStepState,
  firstWeekProgress,
  type Session,
} from "@hum/session";
import type { FirstWeekApi } from "./api.ts";
import type {
  Choice,
  Count,
  FirstWeekSaved,
  SavedList,
  Waiting,
} from "./saved.ts";

/**
 * The first Admin's list on this phone (#1517): what Hum last said, with the
 * person's own waiting choices over it. A step is only ever done because Hum
 * said so.
 */

export interface FirstWeekState {
  /** Null while this phone knows of no list, which is nearly everybody. */
  list: FirstWeek | null;
  readAt: number | null;
  online: boolean;
  /** Hum answered nothing usable last time, so the list may be out of date. */
  failed: boolean;
  lastCount: Count | null;
  /** The card is on Home: not hidden, and not already seen finished. */
  onHome: boolean;
}

export interface FirstWeekStore {
  state(): FirstWeekState;
  subscribe(listener: () => void): () => void;
  setOnline(online: boolean): void;
  /** A sync ended well, so the phone knows which Hum it is talking to. */
  synced(): void;
  refresh(): void;
  skip(step: FirstWeekStep, skipped: boolean): void;
  setHidden(hidden: boolean): void;
  /** Home opened or was left. A finished list shows there once. */
  homeShown(shown: boolean): void;
  /** The person opened a report at `site`; null for one of Hum's own. */
  reportOpened(site: string, report: string | null): void;
  close(): void;
}

type SessionLoss = "signed_out" | "session_ended";

/**
 * Which Hum a site's records last came from, as far as a phone can tell. Hum
 * doesn't send its install's id, but starts every pull cursor with a hash of
 * it. The hash also covers what the person may read, and the ids of the
 * purchase orders with comments that they can read. So a change of access, or
 * somebody's first comment on a purchase order, looks like another Hum too:
 * that drops a waiting choice, and never sends one where it wasn't made.
 */
export const installOf = (
  cursors: Readonly<Record<string, string>>,
  site: string,
): string | null => cursors[site]?.split(":")[0] || null;

const isAdminAt = (session: Session, code: string): boolean =>
  !session.guest &&
  (session.companyRole === "Admin" ||
    (session.rolesAt[code] ?? []).includes("Admin"));

export const isAdminSomewhere = (session: Session): boolean =>
  session.sites.some(({ code }) => isAdminAt(session, code));

/** The list's own site, while the person is still an Admin there. */
export const firstWeekSite = (
  state: FirstWeekState | null,
  session: Session,
): Session["sites"][number] | null =>
  session.sites.find(
    ({ id, code }) => id === state?.list?.site_id && isAdminAt(session, code),
  ) ?? null;

const RETRY_MS = 30_000;

const slotOf = (choice: Choice): string =>
  choice.kind === "step"
    ? `step:${choice.step}`
    : choice.kind === "report"
      ? `report:${choice.report}`
      : choice.kind;

function withChoice(list: FirstWeek, choice: Choice): FirstWeek {
  switch (choice.kind) {
    case "step": {
      const steps = list.steps.map(
        (each): FirstWeekStepState =>
          each.step === choice.step && each.known && !each.done
            ? { ...each, skipped: choice.skipped }
            : each,
      );
      return { ...list, steps: steps as unknown as FirstWeek["steps"] };
    }
    case "visibility":
      return { ...list, hidden: choice.hidden };
    case "completion-seen":
      return { ...list, completion_seen: true };
    case "report":
      return list;
  }
}

const reportDone = ({ steps: [, , , , , report] }: FirstWeek): boolean =>
  report.known && report.done !== null;

export function firstWeekStore({
  api,
  saved,
  install,
  now,
  onLost,
}: {
  api: FirstWeekApi;
  saved: FirstWeekSaved;
  /** What this phone last knew of the Hum that holds a site's records. */
  install: (site: string) => string | null;
  now: () => number;
  onLost: (error: SessionLoss) => void;
}): FirstWeekStore {
  let kept: SavedList | null = saved.list();
  let queue: Waiting[] = saved.queue();
  let online = false;
  let failed = false;
  /** A sync ended since the phone was last offline. */
  let proven = false;
  /** Hum has to be read before anything is sent or trusted. */
  let stale = true;
  let running = false;
  let closed = false;
  /** Home shows the finished list until the person leaves it. */
  let finishing = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  const read = (): FirstWeekState => {
    const list =
      kept &&
      queue
        .filter(({ site }) => site === kept?.list.site_id)
        .reduce((made, { choice }) => withChoice(made, choice), kept.list);
    return {
      list,
      readAt: kept?.readAt ?? null,
      online,
      failed,
      lastCount: kept?.lastCount ?? null,
      onHome:
        list !== null && !list.hidden && (finishing || !list.completion_seen),
    };
  };
  let state = read();
  const show = () => {
    if (closed) return;
    state = read();
    for (const listener of listeners) listener();
  };

  const setQueue = (next: Waiting[]) => {
    queue = next;
    saved.saveQueue(queue);
  };
  const setKept = (next: SavedList | null) => {
    kept = next;
    saved.saveList(kept);
  };

  /** Drops what was chosen for another list or another Hum, unsent. */
  const prune = () => {
    const list = kept?.list;
    const left = queue.filter(
      ({ choice, site, install: madeAt }) =>
        list !== undefined &&
        site === list.site_id &&
        madeAt !== null &&
        madeAt === install(site) &&
        !(choice.kind === "report" && reportDone(list)),
    );
    if (left.length < queue.length) setQueue(left);
  };

  const send = ({ choice, site }: Waiting) => {
    switch (choice.kind) {
      case "step":
        return api.skip(choice.step, choice.skipped);
      case "visibility":
        return api.hide(choice.hidden);
      case "completion-seen":
        return api.completionSeen();
      case "report":
        return api.reportOpened(site, choice.report);
    }
  };

  const isLost = (error: string): error is SessionLoss =>
    error === "signed_out" || error === "session_ended";

  /** Reads the list. True once it is Hum's own now. */
  async function readList(): Promise<boolean> {
    stale = false;
    const answer = await api.read();
    if (closed) return false;
    if (answer.kind === "ok") {
      const { done, skipped } = firstWeekProgress(answer.value.steps);
      failed = false;
      setKept({
        list: answer.value,
        readAt: now(),
        lastCount:
          done === null || skipped === null
            ? (kept?.lastCount ?? null)
            : { done, skipped },
      });
      return true;
    }
    if (answer.kind === "refused" && answer.error.error === "not_found") {
      failed = false;
      setKept(null);
      setQueue([]);
      return false;
    }
    stale = true;
    failed = true;
    if (answer.kind === "refused" && isLost(answer.error.error))
      onLost(answer.error.error);
    return false;
  }

  /** Sends the oldest waiting choice. False when the rest must wait too. */
  async function sendFirst(waiting: Waiting): Promise<boolean> {
    const answer = await send(waiting);
    if (closed) return false;
    if (answer.kind === "unreachable") return false;
    if (answer.kind === "refused") {
      const { error } = answer.error;
      if (isLost(error)) onLost(error);
      if (isLost(error) || error === "too_many_requests") return false;
    } else if (kept)
      setKept({ ...kept, list: withChoice(kept.list, waiting.choice) });
    // Changed while it was on its way, the newer one still goes. A refusal
    // drops it: reading the list again says what is so.
    setQueue(queue.filter((each) => each !== waiting));
    stale = true;
    return true;
  }

  /** One call at a time, so a read never lands over a later write. */
  async function run() {
    if (running) return;
    running = true;
    clearTimeout(timer);
    try {
      while (!closed && online && proven) {
        if (stale) {
          const isNow = await readList();
          show();
          if (!isNow) break;
        }
        prune();
        const [first] = queue;
        if (first) {
          const went = await sendFirst(first);
          show();
          if (!went) break;
        } else if (!stale) break;
      }
    } finally {
      running = false;
      show();
      if (!closed && online && queue.length > 0)
        timer = setTimeout(() => void run(), RETRY_MS);
    }
  }

  const choose = (choice: Choice, site: string) => {
    const slot = slotOf(choice);
    setQueue([
      ...queue.filter(
        (each) => each.site !== site || slotOf(each.choice) !== slot,
      ),
      { choice, site, install: install(site) },
    ]);
    show();
    void run();
  };

  /** Home has the finished list up: it counts as seen, here and on the web. */
  let home = false;
  const finish = () => {
    const { list, onHome } = state;
    if (!home || finishing || !list || !onHome) return;
    if (!firstWeekProgress(list.steps).finished) return;
    finishing = true;
    choose({ kind: "completion-seen" }, list.site_id);
  };
  listeners.add(finish);

  return {
    state: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setOnline(next) {
      if (next === online) return;
      online = next;
      if (!online) {
        proven = false;
        stale = true;
        clearTimeout(timer);
      }
      show();
      // A sync's end can be heard before the connection's return.
      void run();
    },
    synced() {
      proven = true;
      stale = true;
      void run();
    },
    refresh() {
      stale = true;
      void run();
    },
    skip(step, skipped) {
      if (kept) choose({ kind: "step", step, skipped }, kept.list.site_id);
    },
    setHidden(hidden) {
      if (kept) choose({ kind: "visibility", hidden }, kept.list.site_id);
    },
    homeShown(shown) {
      if (shown === home) return;
      home = shown;
      if (!home) finishing = false;
      show();
    },
    reportOpened(site, report) {
      if (kept && (kept.list.site_id !== site || reportDone(kept.list))) return;
      choose({ kind: "report", report }, site);
    },
    close() {
      closed = true;
      clearTimeout(timer);
      listeners.clear();
    },
  };
}
