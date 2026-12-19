import { useCallback, useEffect, useRef, useState } from "react";
import {
  type ActivityPlace,
  type ActivityReturn,
  entryShows,
  leaveStep,
  movedOn,
  openStamps,
  type RequestArrival,
  type RequestPlace,
  readStamp,
  returnInput,
  type SourceRef,
  type Stamp,
  screenStamp,
  stampState,
} from "../activity-return.ts";
import {
  inActivityRetry,
  requestPlace,
  STOPS,
} from "../activity-return-dom.ts";
import { createTraversal } from "../activity-traversal.ts";
import type { RequestWayIn } from "../request-ways-in-model.ts";

// Going back (web, #768): the tab's history for a request opened from work
// order or asset Activity. Hum stamps two entries, and one more for a record
// or page the reader opens after Back, and keeps the rest native.

/** The Navigation API, which TypeScript's DOM types don't have yet. */
interface TabNavigation {
  readonly currentEntry: { readonly index: number } | null;
  readonly canGoForward: boolean;
  entries(): { readonly key: string }[];
  traverseTo(key: string): {
    committed: Promise<unknown>;
    finished: Promise<unknown>;
  };
}

/**
 * The tab's history, where Hum can traverse to one entry by its place
 * rather than by a distance. Without it Hum stamps nothing and Back and
 * Forward stay the browser's own.
 */
const tabNavigation = () =>
  (window as Window & { navigation?: TabNavigation }).navigation ?? null;

export interface ActivityHistory {
  /** The Activity a traversal is putting back, until it lands or the reader moves on. */
  returning: ActivityReturn | null;
  returned: (id: number) => void;
  /** A request opened from Activity: the source entry keeps `place`, one entry is added. */
  opened: (way: RequestWayIn, place: ActivityPlace | undefined) => void;
  openedScreens: (source: string, destination: string) => boolean;
  /** The crumb or S5 `Back` on a request this history opened: traverse to its source. */
  back: () => boolean;
}

export function useActivityHistory(shell: {
  siteId: string;
  /** Whether the page shown asks before it is left. */
  guarded: () => boolean;
  /**
   * Runs a move through the page's leave checks; `stay` when the reader
   * cancels. Returns what closes the check unanswered.
   */
  ask: (go: () => void, stay: () => void) => () => void;
  /** A replayed open: by id only, read again before anything of it shows. */
  showSource: (source: SourceRef) => void;
  /** A record or page the reader opened after Back, opened again by its name. */
  showScreen: (shows: string) => void;
  showRequest: (
    requestId: string,
    source: SourceRef,
    arrival: RequestArrival,
  ) => void;
  /** Whether the request view shows a request opened from Activity. */
  onRequest: () => boolean;
  /** The record or page on screen, named as `entryShows` names an entry's. */
  shows: string;
  /** A move of Hum's is still opening its record (a work order, an asset). */
  settling: boolean;
}): ActivityHistory {
  const latest = useRef(shell);
  latest.current = shell;
  // This sign-in at this site: a stamp from any other never reopens anything.
  const token = useRef(crypto.randomUUID());
  const visits = useRef(new Map<number, RequestPlace>());
  const [returning, setReturning] = useState<ActivityReturn | null>(null);
  const returns = useRef(0);
  const armed = useRef(false);

  const show = (to: Stamp, from: Stamp) => {
    const now = latest.current;
    armed.current = false;
    if (from.entry.at === "request" && now.onRequest()) {
      const left = requestPlace();
      if (left) visits.current.set(from.idx, left);
    }
    if (to.entry.at === "screen") {
      setReturning(null);
      now.showScreen(to.entry.shows);
    } else if (to.entry.at === "source") {
      returns.current += 1;
      setReturning({
        ...to.entry.place,
        id: returns.current,
        table: to.entry.source.table,
        recordId: to.entry.source.recordId,
      });
      now.showSource(to.entry.source);
    } else {
      setReturning(null);
      const place = visits.current.get(to.idx);
      now.showRequest(
        to.entry.requestId,
        to.entry.source,
        place ? { kind: "revisit", place } : { kind: "heading" },
      );
    }
  };
  const traverse = (to: Stamp, missed: () => void) => {
    const tab = tabNavigation();
    const now = readStamp(history.state, token.current, latest.current.siteId);
    const entry =
      tab?.currentEntry && now
        ? tab.entries()[tab.currentEntry.index + to.idx - now.idx]
        : undefined;
    // Not an entry this sign-in stamped: the tab's history is the browser's.
    if (!tab || !entry) return nav.moved(null);
    const { committed, finished } = tab.traverseTo(entry.key);
    finished.catch(() => {});
    committed.catch(missed);
  };
  const [nav] = useState(() =>
    createTraversal({
      traverse,
      guarded: () => latest.current.guarded(),
      ask: (go, stay) => latest.current.ask(go, stay),
      show,
    }),
  );

  const siteWas = useRef(shell.siteId);
  useEffect(() => {
    if (siteWas.current === shell.siteId) return;
    siteWas.current = shell.siteId;
    token.current = crypto.randomUUID();
    nav.moved(null);
    visits.current.clear();
    setReturning(null);
  }, [nav, shell.siteId]);

  // Hum puts the place back itself; the browser's own restore would fight it.
  // Without Going back the browser keeps its own.
  useEffect(() => {
    if (!tabNavigation()) return;
    const was = history.scrollRestoration;
    history.scrollRestoration = "manual";
    return () => {
      history.scrollRestoration = was;
    };
  }, []);

  const { shows, settling } = shell;
  useEffect(() => {
    const here = nav.here;
    const next = movedOn(armed.current, {
      shows,
      expected: here ? entryShows(here) : null,
      settling,
    });
    armed.current = next.armed;
    if (!next.left) return;
    const siteId = latest.current.siteId;
    const on = readStamp(history.state, token.current, siteId);
    const step = leaveStep({
      on,
      here,
      ahead: tabNavigation()?.canGoForward ?? false,
    });
    if (step === "mark" || !on) return nav.left();
    // A new navigation after Back: one entry for it, so the browser drops
    // the forward path as usual. Filtering and scrolling never get here.
    const idx = step === "push" ? on.idx + 1 : on.idx;
    const stamp = screenStamp(idx, token.current, siteId, shows);
    if (step === "push") history.pushState(stampState(stamp), "");
    else history.replaceState(stampState(stamp), "");
    nav.moved(stamp);
    armed.current = true;
    for (const was of visits.current.keys())
      if (was >= idx) visits.current.delete(was);
  }, [nav, shows, settling]);

  useEffect(() => {
    const onPop = (event: PopStateEvent) =>
      nav.popped(readStamp(event.state, token.current, latest.current.siteId));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [nav]);

  // A pending return ends when the reader scrolls, points, touches or types,
  // except on Activity's own Try again, which resumes it.
  const pending = returning?.id;
  useEffect(() => {
    if (pending === undefined) return;
    const end = () => setReturning((was) => (was?.id === pending ? null : was));
    const stop = (event: Event) => {
      const input = returnInput({
        type: event.type,
        key: event instanceof KeyboardEvent ? event.key : undefined,
        onRetry: inActivityRetry(event.target),
      });
      if (input === "end") end();
      // After the browser has moved focus.
      else if (input === "focus")
        setTimeout(() => {
          if (!inActivityRetry(document.activeElement)) end();
        });
    };
    for (const type of STOPS)
      window.addEventListener(type, stop, { capture: true, passive: true });
    return () => {
      for (const type of STOPS) window.removeEventListener(type, stop, true);
    };
  }, [pending]);

  const returned = useCallback(
    (id: number) => setReturning((was) => (was?.id === id ? null : was)),
    [],
  );

  const opened = useCallback(
    (way: RequestWayIn, place: ActivityPlace | undefined) => {
      if (!place || !tabNavigation()) return;
      armed.current = false;
      // From a dead entry too: the new ones go after it, never beside one.
      const on = readStamp(history.state, token.current, latest.current.siteId);
      const stamps = openStamps(
        on?.idx ?? nav.here?.idx ?? null,
        token.current,
        latest.current.siteId,
        way.source,
        place,
        way.requestId,
      );
      history.replaceState(stampState(stamps.source), "");
      history.pushState(stampState(stamps.request), "");
      nav.moved(stamps.request);
      for (const idx of visits.current.keys())
        if (idx >= stamps.request.idx) visits.current.delete(idx);
      setReturning(null);
    },
    [nav],
  );

  const openedScreens = useCallback(
    (source: string, destination: string) => {
      if (!tabNavigation()) return false;
      const siteId = latest.current.siteId;
      const on = readStamp(history.state, token.current, siteId);
      const idx = on?.idx ?? nav.here?.idx ?? 0;
      const from = screenStamp(idx, token.current, siteId, source);
      const to = screenStamp(idx + 1, token.current, siteId, destination);
      history.replaceState(stampState(from), "");
      history.pushState(stampState(to), "");
      nav.moved(to);
      armed.current = false;
      for (const key of visits.current.keys())
        if (key >= to.idx) visits.current.delete(key);
      setReturning(null);
      return true;
    },
    [nav],
  );

  const back = useCallback(() => {
    if (nav.here?.entry.at !== "request" || !latest.current.onRequest())
      return false;
    history.back();
    return true;
  }, [nav]);

  return { returning, returned, opened, openedScreens, back };
}
