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
  Made,
  SavedList,
  Waiting,
} from "./saved.ts";
import { countsIn, type Pulled } from "./sync.ts";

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
  /** The site of a list this phone knows of, whether or not it has it now. */
  known: string | null;
  /** Hum is being asked again after it answered nothing usable. */
  retrying: boolean;
}

/** Where the list, or its row, can be what the person has in front of them. */
export interface Front {
  place: "today" | "page" | "more" | "sheet";
  site: string;
}

export interface FirstWeekStore {
  state(): FirstWeekState;
  subscribe(listener: () => void): () => void;
  setOnline(online: boolean): void;
  /** Whose roles and sites these are, now and at each change. */
  signedInAs(session: Session): void;
  /** What a sync's answers had rows for. */
  pulled(pulled: readonly Pulled[]): void;
  /** A sync ended well, so the phone knows which Hum it is talking to. */
  synced(): void;
  /** Reads the list again, unless this person has none. */
  refresh(): void;
  inFront(front: Front | null): void;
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

/** The list's own site, read yet or not, while the person is still an Admin there. */
export const firstWeekSite = (
  state: FirstWeekState | null,
  session: Session,
): Session["sites"][number] | null =>
  session.sites.find(
    ({ id, code }) =>
      id === (state?.list?.site_id ?? state?.known) && isAdminAt(session, code),
  ) ?? null;

/** Changes only when the person's roles or sites do. */
const accessOf = (session: Session): string =>
  JSON.stringify([
    session.companyRole,
    session.guest !== undefined,
    session.sites
      .map(({ id, code }) => [id, [...(session.rolesAt[code] ?? [])].sort()])
      .sort(([a], [b]) => (String(a) < String(b) ? -1 : 1)),
  ]);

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
  let known = saved.known();
  let online = false;
  let failed = false;
  /** A sync ended since the phone was last offline. */
  let proven = false;
  /** Hum was read since the phone was last offline. */
  let heard = false;
  /** Hum is to be read as soon as it can be. */
  let wanted = true;
  /** Something was sent since the last read. */
  let sent = false;
  /** Hum said this person has no list, so there is nothing to ask. */
  let none = false;
  let reading = false;
  /** The list went out of view during this read. */
  let left = false;
  /** The sites where what a step counts changed since the last read. */
  const changed = new Set<string>();
  let front: Front | null = null;
  let access: string | null = null;
  let adminAt = (_site: string): boolean => true;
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
        .filter(({ made }) => made.site === kept?.list.site_id)
        .reduce((made, { choice }) => withChoice(made, choice), kept.list);
    return {
      list,
      readAt: kept?.readAt ?? null,
      online,
      failed,
      lastCount: kept?.lastCount ?? null,
      onHome:
        list !== null && !list.hidden && (finishing || !list.completion_seen),
      known,
      retrying: failed && reading,
    };
  };
  const setKnown = (site: string | null) => {
    if (site === known) return;
    known = site;
    saved.saveKnown(site);
  };
  let state = read();
  const show = () => {
    if (closed) return;
    state = read();
    if (state.list) {
      const { site_id, hidden, completion_seen } = state.list;
      const shows = !hidden && !completion_seen && adminAt(site_id);
      setKnown(shows ? site_id : null);
      state = { ...state, known };
    }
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

  const madeAt = (site: string): Made => ({
    install: install(site),
    site,
    person: saved.person,
  });

  /** Drops what was chosen for another list or another Hum, unsent. */
  const prune = () => {
    const list = kept?.list;
    const now = madeAt(list?.site_id ?? "");
    const stays = queue.filter(
      ({ choice, made }) =>
        list !== undefined &&
        made.install !== null &&
        made.install === now.install &&
        made.site === now.site &&
        made.person === now.person &&
        !(choice.kind === "report" && reportDone(list)),
    );
    if (stays.length < queue.length) setQueue(stays);
  };

  const send = ({ choice, made }: Waiting) => {
    switch (choice.kind) {
      case "step":
        return api.skip(choice.step, choice.skipped);
      case "visibility":
        return api.hide(choice.hidden);
      case "completion-seen":
        return api.completionSeen();
      case "report":
        return api.reportOpened(made.site, choice.report);
    }
  };

  const isLost = (error: string): error is SessionLoss =>
    error === "signed_out" || error === "session_ended";

  /** Reads the list. True once it is Hum's own now. */
  async function readList(): Promise<boolean> {
    wanted = false;
    sent = false;
    left = false;
    changed.clear();
    heard = true;
    reading = true;
    if (failed) show();
    const answer = await api.read();
    reading = false;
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
      none = true;
      setKept(null);
      setKnown(null);
      setQueue([]);
      return false;
    }
    heard = false;
    failed = online || kept !== null;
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
    sent = true;
    return true;
  }

  /** One call at a time, so a read never lands over a later write. */
  async function run() {
    if (running) return;
    running = true;
    clearTimeout(timer);
    try {
      while (!closed && online && !none) {
        if (proven && heard) {
          prune();
          const [first] = queue;
          if (first) {
            const went = await sendFirst(first);
            show();
            if (!went) break;
            continue;
          }
          if (sent) wanted = true;
        }
        const holdsUp = proven && !heard && queue.length > 0;
        if (!wanted && !holdsUp) break;
        const isNow = await readList();
        show();
        if (!isNow) break;
      }
    } finally {
      running = false;
      show();
      if (!closed && online && queue.length > 0)
        timer = setTimeout(() => void run(), RETRY_MS);
    }
  }

  /** The list, its card or its row is in front of the person. */
  const inView = (): boolean =>
    front !== null &&
    (kept === null ||
      front.place !== "today" ||
      (front.site === kept.list.site_id && state.onHome));

  const ask = () => {
    wanted = true;
    void run();
  };

  const choose = (choice: Choice, site: string) => {
    const slot = slotOf(choice);
    setQueue([
      ...queue.filter(
        (each) => each.made.site !== site || slotOf(each.choice) !== slot,
      ),
      { choice, made: madeAt(site) },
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
        heard = false;
        if (!kept) failed = false;
        clearTimeout(timer);
      }
      show();
      // A sync's end can be heard before the connection's return.
      if (online) ask();
    },
    signedInAs(session) {
      const was = access;
      access = accessOf(session);
      if (access === was) return;
      const sites = session.sites.filter(({ code }) =>
        isAdminAt(session, code),
      );
      adminAt = (site) => sites.some(({ id }) => id === site);
      const listed = kept?.list.site_id ?? known;
      const lost = listed !== null && !adminAt(listed);
      if (lost) setKnown(null);
      show();
      if (was === null || !(none || lost)) return;
      none = false;
      ask();
    },
    pulled(pulled) {
      for (const each of pulled) if (countsIn(each)) changed.add(each.site);
    },
    synced() {
      proven = true;
      if (kept && changed.has(kept.list.site_id) && inView()) wanted = true;
      void run();
    },
    refresh: ask,
    inFront(next) {
      if (next?.place === front?.place && next?.site === front?.site) return;
      front = next;
      if (!next) left = true;
      // A read already on its way answers for someone who stayed.
      else if (inView() && (!reading || left)) ask();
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
      if (none) return;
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
