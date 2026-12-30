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
import {
  type AiNow,
  type FirstWeekWriting,
  firstWeekWriting,
  suggestionSubject,
} from "./suggestion.ts";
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
  /** Has its own listeners, so its changes redraw nothing else. */
  suggestion: FirstWeekWriting;
  subscribe(listener: () => void): () => void;
  setOnline(online: boolean): void;
  /** Whose roles and sites these are, now and at each change. */
  signedInAs(session: Session): void;
  /** What a sync's answers had rows for. */
  pulled(pulled: readonly Pulled[]): void;
  /** A sync ended well. */
  synced(): void;
  /** Reads the list again, unless this person has none. */
  refresh(): void;
  inFront(front: Front | null): void;
  siteOpened(site: string): void;
  /** The app came back from the background. */
  returned(): void;
  /** What AI settings say, read or changed on this phone. */
  aiRead(now: AiNow): void;
  /** What Hum said of Ask Hum itself at `site`. */
  askHumRead(site: string, on: boolean): void;
  /** Ask Hum was on at `site` when this phone last heard. */
  askHumAt(site: string): boolean;
  skip(step: FirstWeekStep, skipped: boolean): void;
  setHidden(hidden: boolean): void;
  /** Home opened or was left. A finished list shows there once. */
  homeShown(shown: boolean): void;
  /** The person opened a report at `site`; null for one of Hum's own. */
  reportOpened(site: string, report: string | null): void;
  close(): void;
}

type SessionLoss = "signed_out" | "session_ended";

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
  now,
  onLost,
}: {
  api: FirstWeekApi;
  saved: FirstWeekSaved;
  now: () => number;
  onLost: (error: SessionLoss) => void;
}): FirstWeekStore {
  let kept: SavedList | null = saved.list();
  let queue: Waiting[] = saved.queue();
  let known = saved.known();
  let online = false;
  let failed = false;
  /** The list was read in this run, since the last time offline. */
  let fresh = false;
  let openSite: string | null = null;
  /** Hum is to be read as soon as it can be. */
  let wanted = false;
  /** What was tried and must stay. It lets the others go first. */
  const tried = new Set<Waiting>();
  /** Answered 404, which only the list can explain. */
  let missed: Waiting | null = null;
  /** Hum said this person has no list, so there is nothing to ask. */
  let none = false;
  /** A missing suggestion needs the list itself to confirm ownership. */
  let verifyOwner = false;
  let ownerScope = 0;
  /** Access may be given back before the next session snapshot. */
  let revoked = false;
  /** Only this read can identify the list for a report seen while it runs. */
  let firstRead: {
    reports: Map<string, string | null>;
    synced: Set<string>;
  } | null = null;
  let reading: ReturnType<FirstWeekApi["read"]> | null = null;
  /** A restored list needs its own site's AI settings before we can ask. */
  let needsSettings: string | null = null;
  /** The list went out of view during this read. */
  let left = false;
  /** The sites where what a step counts changed since the last read. */
  const changed = new Set<string>();
  let front: Front | null = null;
  let access: string | null = null;
  let adminAt = (_site: string): boolean => true;
  /** Where they were an Admin after each change of access since the read on its way was sent. */
  let accessSince: (typeof adminAt)[] = [];
  let running = false;
  let closed = false;
  /** Home shows the finished list until the person leaves it. */
  let finishing = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const writing = firstWeekWriting({
    ask: api.suggest,
    now,
    refused: (error) => {
      if (closed || !saved.signedIn()) return;
      if (error === "not_found" || error === "forbidden") {
        // Keep this visit's asked subjects. A valid list must not retry the
        // same missing suggestion.
        verifyOwner = true;
        ask();
        return;
      }
      if (!isLost(error)) return;
      loseAi();
      onLost(error);
    },
    saved,
  });
  let askHum = saved.askHum();
  /** The list is in front of the person, or only the site sheet is over it. */
  let visiting = false;

  const read = (): FirstWeekState => {
    const list =
      kept &&
      queue.reduce((made, { choice }) => withChoice(made, choice), kept.list);
    return {
      list,
      readAt: kept?.readAt ?? null,
      online,
      failed,
      lastCount: kept?.lastCount ?? null,
      onHome:
        list !== null && !list.hidden && (finishing || !list.completion_seen),
      known,
      retrying: failed && reading !== null,
    };
  };
  const setKnown = (site: string | null) => {
    if (site === known) return;
    known = site;
    saved.saveKnown(site);
  };
  let state = read();
  const inFrontNow = () =>
    front?.site === state.list?.site_id &&
    (front?.place === "page" || (front?.place === "today" && state.onHome));
  const suggest = () => {
    const { list } = state;
    const theirs =
      list !== null &&
      !list.hidden &&
      adminAt(list.site_id) &&
      (openSite === null || openSite === list.site_id);
    const old = !online || failed;
    writing.follow(theirs ? suggestionSubject(list) : null, {
      old,
      ready:
        !old &&
        inFrontNow() &&
        fresh &&
        needsSettings === null &&
        !running &&
        !wanted &&
        queue.length === 0,
    });
  };
  const setAskHum = (site: string | null) => {
    if (site === askHum || (site !== null && none)) return;
    askHum = site;
    saved.saveAskHum(site);
    show();
  };
  /** Nothing the AI says about this list is theirs to read now. */
  const loseAi = () => {
    outdateSettings();
    writing.drop();
    setAskHum(null);
  };
  const show = () => {
    if (closed) return;
    state = read();
    if (state.list) {
      const { site_id, hidden, completion_seen } = state.list;
      const shows = !hidden && !completion_seen && adminAt(site_id);
      setKnown(shows ? site_id : null);
      state = { ...state, known };
    }
    suggest();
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

  /** Drops what the list just read rules out: another Hum's, another site's, a done report's. */
  const prune = (list: FirstWeek) => {
    const stays = queue.filter(
      ({ choice, made }) =>
        made.install === list.install &&
        made.site === list.site_id &&
        !(choice.kind === "report" && reportDone(list)),
    );
    if (stays.length < queue.length) setQueue(stays);
  };
  if (kept) prune(kept.list);

  const send = ({ choice, made }: Waiting) => {
    switch (choice.kind) {
      case "step":
        return api.skip(made.install, choice.step, choice.skipped);
      case "visibility":
        return api.hide(made.install, choice.hidden);
      case "completion-seen":
        return api.completionSeen(made.install);
      case "report":
        return api.reportOpened(made.install, made.site, choice.report);
    }
  };

  const isLost = (error: string): error is SessionLoss =>
    error === "signed_out" || error === "session_ended";

  /**
   * The answer is about access that changed while it was on its way: a 404
   * before any change, or a list whose site they stopped being an Admin at,
   * even if they are one again. Hum is asked again, once for all the changes.
   */
  const isOutdated = (answer: Awaited<ReturnType<FirstWeekApi["read"]>>) =>
    answer.kind === "ok"
      ? accessSince.some((isAdmin) => !isAdmin(answer.value.site_id))
      : answer.kind === "refused" &&
        answer.error.error === "not_found" &&
        accessSince.length > 0;

  /** Reads the list. True once it is Hum's own now, or must be read again. */
  async function readList(): Promise<boolean> {
    const verifying = verifyOwner;
    const scope = ownerScope;
    verifyOwner = false;
    const asked = missed;
    missed = null;
    wanted = false;
    left = false;
    changed.clear();
    accessSince = [];
    if (!kept) firstRead = { reports: new Map(), synced: new Set() };
    writing.readStarts();
    reading = api.read();
    if (failed) show();
    const answer = await reading;
    reading = null;
    const early = firstRead;
    firstRead = null;
    if (closed || !saved.signedIn()) return false;
    if (verifying && scope !== ownerScope) return wanted;
    if (isOutdated(answer)) {
      // Lost for now, so it goes even if Hum can't be asked again.
      if (kept && !adminAt(kept.list.site_id)) setKept(null);
      wanted = true;
      return true;
    }
    if (answer.kind === "ok") {
      const { done, skipped } = firstWeekProgress(answer.value.steps);
      failed = false;
      fresh = true;
      // Another Hum's AI is not this one's.
      if (kept && kept.list.install !== answer.value.install) {
        loseAi();
        needsSettings = answer.value.site_id;
        void recheckOff();
      } else if (needsSettings !== null && rechecks === 0) {
        // Retry an unanswered settings read with the next fresh list.
        void recheckOff();
      }
      writing.read(suggestionSubject(answer.value));
      setKept({
        list: answer.value,
        readAt: now(),
        lastCount:
          done === null || skipped === null
            ? (kept?.lastCount ?? null)
            : { done, skipped },
      });
      prune(answer.value);
      const site = answer.value.site_id;
      if (early && adminAt(site)) {
        const report = early.reports.get(site);
        if (report !== undefined && !reportDone(answer.value))
          choose({ kind: "report", report });
        if (early.synced.has(site) && inView(read())) wanted = true;
      }
      // Their list is there, so the 404 was about the report.
      if (asked?.choice.kind === "report")
        setQueue(queue.filter((each) => each !== asked));
      return true;
    }
    if (answer.kind === "refused" && answer.error.error === "not_found") {
      failed = false;
      none = true;
      revoked = verifying;
      needsSettings = null;
      setKept(null);
      setKnown(null);
      loseAi();
      return false;
    }
    failed = online || kept !== null;
    if (answer.kind === "refused" && isLost(answer.error.error)) {
      loseAi();
      onLost(answer.error.error);
    }
    return false;
  }

  /** Sends one waiting choice. False when the rest must wait too. */
  async function sendOne(waiting: Waiting): Promise<boolean> {
    const answer = await send(waiting);
    if (closed) return false;
    const error = answer.kind === "refused" ? answer.error.error : null;
    if (
      answer.kind === "ok" ||
      error === "install_changed" ||
      error === "not_finished" ||
      error === "bad_request"
    ) {
      // Changed while it was on its way, the newer one still goes, unless
      // this is another Hum, which says the same of all made on that one.
      setQueue(
        queue.filter((each) =>
          error === "install_changed"
            ? each.made.install !== waiting.made.install
            : each !== waiting,
        ),
      );
      if (answer.kind === "ok" && kept)
        setKept({ ...kept, list: withChoice(kept.list, waiting.choice) });
      wanted = true;
      return true;
    }
    tried.add(waiting);
    if (error === "not_found") {
      missed = waiting;
      wanted = true;
      return true;
    }
    if (error !== null && isLost(error)) {
      wanted = false;
      loseAi();
      onLost(error);
      return false;
    }
    return error !== null && error !== "too_many_requests";
  }

  /** One call at a time, so a read never lands over a later write. */
  async function run() {
    if (running) return;
    running = true;
    clearTimeout(timer);
    if (queue.every((each) => tried.has(each))) tried.clear();
    let sending = true;
    try {
      while (!closed && online && !none) {
        const next =
          sending && !missed && queue.find((each) => !tried.has(each));
        if (next) sending = await sendOne(next);
        else if (!wanted || !(await readList())) break;
        show();
      }
    } finally {
      running = false;
      show();
      if (!closed && online && !none && queue.length > 0)
        timer = setTimeout(() => void run(), RETRY_MS);
    }
  }

  /** The list, its card or its row is in front of the person. */
  const inView = (current = state): boolean =>
    front !== null &&
    (kept === null ||
      front.place !== "today" ||
      (front.site === kept.list.site_id && current.onHome));

  const ask = () => {
    wanted = true;
    void run();
  };

  /** What was asked of AI settings and what changed what they say, in order. */
  let settingsAt = 0;
  /** An answer asked for before this is out of date. */
  let settingsFrom = 0;
  const outdateSettings = () => {
    settingsAt += 1;
    settingsFrom = settingsAt;
  };
  const takeSettings = ({ site, suggestions, askHum }: AiNow) => {
    if (needsSettings === site) needsSettings = null;
    writing.setOff(site, !suggestions);
    setAskHum(askHum ? site : null);
  };
  const aiRead = (now: AiNow) => {
    if (closed || now.site !== openSite) return;
    outdateSettings();
    takeSettings(now);
  };
  let rechecks = 0;
  /** Someone may have switched it on elsewhere. Only AI settings can say so. */
  const recheckOff = async () => {
    const site = openSite;
    if (!online || site === null || !adminAt(site)) return;
    if (needsSettings !== site && !writing.isOffAt(site)) return;
    settingsAt += 1;
    const asked = settingsAt;
    rechecks += 1;
    const answer = await api.ai(site);
    // Let the list identify the install before publishing either switch.
    if (reading) await reading;
    rechecks -= 1;
    if (closed || asked < settingsFrom || site !== openSite) return;
    if (answer.kind !== "ok" || answer.value.site !== site) return;
    settingsFrom = asked;
    takeSettings(answer.value);
    suggest();
  };
  /** Replace an outdated read or resume a restore when access returns. */
  const recheckAgain = () => {
    if (rechecks > 0 || needsSettings !== null) void recheckOff();
  };

  /** Pins a choice to the list in front of the person, for good. */
  const choose = (choice: Choice) => {
    if (!kept) return;
    const { install, site_id: site } = kept.list;
    const slot = slotOf(choice);
    setQueue([
      ...queue.filter((each) => slotOf(each.choice) !== slot),
      { choice, made: { install, site, person: saved.person } },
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
    choose({ kind: "completion-seen" });
  };
  listeners.add(finish);

  return {
    state: () => state,
    suggestion: writing,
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
        fresh = false;
        if (!kept) failed = false;
        clearTimeout(timer);
      }
      show();
      if (!online) return;
      tried.clear();
      ask();
    },
    signedInAs(session) {
      const was = access;
      access = accessOf(session);
      if (access === was && !revoked) return;
      ownerScope++;
      verifyOwner = false;
      if (was !== null) writing.accessChanged();
      const sites = session.sites.filter(({ code }) =>
        isAdminAt(session, code),
      );
      adminAt = (site) => sites.some(({ id }) => id === site);
      if (was !== null) accessSince.push(adminAt);
      if (firstRead)
        for (const site of firstRead.reports.keys())
          if (!adminAt(site)) firstRead.reports.delete(site);
      const listed = kept?.list.site_id ?? known;
      const lost = listed !== null && !adminAt(listed);
      if (lost) {
        setKnown(null);
        loseAi();
      } else if (was !== null) {
        outdateSettings();
        recheckAgain();
      }
      show();
      if ((was === null && !revoked) || !(none || lost)) return;
      revoked = false;
      none = false;
      tried.clear();
      ask();
    },
    pulled(pulled) {
      for (const each of pulled) {
        if (!countsIn(each)) continue;
        changed.add(each.site);
        if (!kept || kept.list.site_id === each.site)
          writing.changed(inFrontNow());
      }
    },
    synced() {
      if (!inView()) return;
      if (kept && changed.has(kept.list.site_id)) ask();
      else if (firstRead) firstRead.synced = new Set(changed);
    },
    refresh: ask,
    inFront(next) {
      if (next?.place === front?.place && next?.site === front?.site) return;
      const elsewhere = !visiting || next?.site !== front?.site;
      front = next;
      if (next?.place !== "sheet")
        visiting = next?.place === "today" || next?.place === "page";
      if (visiting && elsewhere) writing.visit("opened");
      if (!next) left = true;
      // A read already on its way answers for someone who stayed.
      else if (inView() && (!reading || left)) ask();
    },
    siteOpened(site) {
      if (site !== openSite) {
        openSite = site;
        ownerScope++;
        verifyOwner = false;
        outdateSettings();
        recheckAgain();
      }
      writing.openedAt(site);
      if (askHum !== site) setAskHum(null);
      suggest();
    },
    returned() {
      if (visiting) writing.visit("returned");
      ask();
      void recheckOff();
    },
    aiRead,
    askHumRead(site, on) {
      if (site !== openSite) return;
      if (on) setAskHum(site);
      else if (askHum === site) setAskHum(null);
    },
    askHumAt: (site) => askHum === site,
    skip(step, skipped) {
      choose({ kind: "step", step, skipped });
    },
    setHidden(hidden) {
      choose({ kind: "visibility", hidden });
    },
    homeShown(shown) {
      if (shown === home) return;
      home = shown;
      if (!home) finishing = false;
      show();
    },
    reportOpened(site, report) {
      if (closed || !saved.signedIn() || !adminAt(site)) return;
      if (!kept) {
        firstRead?.reports.set(site, report);
        return;
      }
      if (kept.list.site_id !== site || reportDone(kept.list)) return;
      choose({ kind: "report", report });
    },
    close() {
      closed = true;
      writing.close();
      clearTimeout(timer);
      listeners.clear();
    },
  };
}
