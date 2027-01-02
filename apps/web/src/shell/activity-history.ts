import { useCallback, useEffect, useRef, useState } from "react";
import {
  type ActivityPlace,
  type ActivityReturn,
  entryShows,
  everStamped,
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
  sourceStamp,
  stampState,
} from "../activity-return.ts";
import {
  inActivityRetry,
  requestPlace,
  STOPS,
} from "../activity-return-dom.ts";
import { createTraversal } from "../activity-traversal.ts";
import { workOrderLink } from "../links.ts";
import {
  addressedOrder,
  clearAddress,
  followAddress,
  setAddress,
} from "../order-address.ts";
import type { RequestWayIn } from "../request-ways-in-model.ts";

// Going back (web, #768): the tab's history for a request opened from work
// order or asset Activity. Hum stamps two entries, and one more for a record
// or page the reader opens after Back, and keeps the rest native.

/** The part of the Navigation API that Hum uses. */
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
export const tabNavigation = () =>
  (window as { navigation?: TabNavigation }).navigation ?? null;

/** A place in one record's Activity. */
export interface ActivityOrigin {
  source: SourceRef;
  place: ActivityPlace;
}

export function entryKey() {
  const tab = tabNavigation();
  return tab?.currentEntry
    ? (tab.entries()[tab.currentEntry.index]?.key ?? null)
    : null;
}

export interface ActivityHistory {
  /** The screen behind a temporary panel, using the same name as its stamp. */
  shows: string;
  /** The Activity a traversal is putting back, until it lands or the reader moves on. */
  returning: ActivityReturn | null;
  returned: (id: number) => void;
  /** A request opened from Activity: the source entry keeps `place`, one entry is added. */
  opened: (way: RequestWayIn, place: ActivityPlace | undefined) => void;
  /**
   * `orders` are the two addresses when a link to a work order was followed;
   * `from` is where in a record's Activity the link sat, so Back returns there.
   */
  openedScreens: (
    source: string,
    destination: string,
    orders?: { source: string; destination: string },
    from?: ActivityOrigin,
  ) => boolean;
  /** The crumb or S5 `Back` on a request this history opened: traverse to its source. */
  back: () => boolean;
  /** Whether this visit stamped an entry, so its Back is handled here. */
  stamped: (state: unknown) => boolean;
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
  /** The page loaded at a link whose screen isn't up yet, so `shows` isn't it. */
  landing: boolean;
  /** The address of the work order on screen, or null. */
  order: string | null;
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

  // The address the tab is on while its work order is still opening.
  const opening = useRef(addressedOrder());
  /** A stamp's `idx` plus this is its entry's place in the tab. */
  const shift = useRef(0);
  /** Stamps the entry the tab is on, which no stamp of this sign-in marks. */
  const adopt = useCallback((shows: string) => {
    const at = tabNavigation()?.currentEntry;
    if (!at) return null;
    const { siteId } = latest.current;
    const idx = at.index - shift.current;
    const stamp = screenStamp(idx, token.current, siteId, shows);
    // What the page keeps of its own in the entry stays there.
    const kept = { ...history.state, ...stampState(stamp) };
    setAddress(addressedOrder() ?? undefined, kept);
    return stamp;
  }, []);

  // After the effect above, whose new entry starts with the address it left.
  const { order, landing } = shell;
  useEffect(() => {
    const address = addressedOrder();
    if (address !== null && address !== order && address === opening.current)
      return;
    opening.current = null;
    clearAddress(order);
    // Reloaded, or at another site: Back needs an entry to leave from.
    if (nav.here || settling || landing) return;
    if (addressedOrder() === null && !everStamped(history.state)) return;
    shift.current = 0;
    const stamp = adopt(shows);
    if (!stamp) return;
    nav.moved(stamp);
    armed.current = true;
  }, [nav, adopt, landing, order, shows, settling]);
  useEffect(() => {
    const on = readStamp(history.state, token.current, latest.current.siteId);
    const at = tabNavigation()?.currentEntry;
    if (on && at) shift.current = at.index - on.idx;
  });

  const closeAsk = useRef<(() => void) | null>(null);
  useEffect(() => {
    /** A work order's entry with no stamp to leave from: opened by its address. */
    const land = (id: string) => {
      const go = () => latest.current.showScreen(`work_order:${id}`);
      if (!latest.current.guarded()) return go();
      closeAsk.current = latest.current.ask(go, () => {
        opening.current = null;
        setAddress(latest.current.order ?? "/");
      });
    };
    const onPop = (event: PopStateEvent) => {
      closeAsk.current?.();
      closeAsk.current = null;
      const address = addressedOrder();
      opening.current = address === latest.current.order ? null : address;
      const id = workOrderLink(window.location.search)?.id;
      if (id && !nav.here) {
        if (opening.current) land(id);
        return;
      }
      if (id) {
        const { siteId } = latest.current;
        const on = readStamp(event.state, token.current, siteId);
        nav.popped(on ?? adopt(`work_order:${id}`), true);
        return;
      }
      nav.popped(readStamp(event.state, token.current, latest.current.siteId));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [nav, adopt]);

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
    (
      source: string,
      destination: string,
      orders?: { source: string; destination: string },
      origin?: ActivityOrigin,
    ) => {
      if (orders) opening.current = orders.destination;
      if (!tabNavigation()) {
        if (orders) followAddress(orders.source, orders.destination);
        return false;
      }
      const siteId = latest.current.siteId;
      const on = readStamp(history.state, token.current, siteId);
      const idx = on?.idx ?? nav.here?.idx ?? 0;
      const from = origin
        ? sourceStamp(idx, token.current, siteId, origin.source, origin.place)
        : screenStamp(idx, token.current, siteId, source);
      const to = screenStamp(idx + 1, token.current, siteId, destination);
      // What a page keeps of its own in the entry it leaves stays there.
      const kept = { ...history.state, ...stampState(from) };
      history.replaceState(kept, "", orders?.source);
      history.pushState(stampState(to), "", orders?.destination);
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

  const stamped = useCallback(
    (state: unknown) =>
      readStamp(state, token.current, latest.current.siteId) !== null,
    [],
  );

  return { shows, returning, returned, opened, openedScreens, back, stamped };
}
