import { useCallback, useEffect, useRef, useState } from "react";
import {
  type ActivityPlace,
  type ActivityReturn,
  openStamps,
  type RequestArrival,
  type RequestPlace,
  readStamp,
  type Stamp,
  stampState,
} from "../activity-return.ts";
import { requestPlace, STOPS } from "../activity-return-dom.ts";
import { createTraversal } from "../activity-traversal.ts";
import type { RequestSource, RequestWayIn } from "../request-ways-in-model.ts";

// Going back (web, #768): the tab's history for a request opened from work
// order or asset Activity. Hum stamps two entries and keeps the rest native.

export interface ActivityHistory {
  /** The Activity a traversal is putting back, until it lands or the reader moves on. */
  returning: ActivityReturn | null;
  returned: (id: number) => void;
  /** A request opened from Activity: the source entry keeps `place`, one entry is added. */
  opened: (way: RequestWayIn, place: ActivityPlace | undefined) => void;
  /** The crumb or S5 `Back` on a request this history opened: traverse to its source. */
  back: () => boolean;
}

export function useActivityHistory(shell: {
  siteId: string;
  /** Whether the page shown asks before it is left. */
  guarded: () => boolean;
  /** Runs a move through the page's leave checks; `stay` when the reader cancels. */
  ask: (go: () => void, stay: () => void) => void;
  showSource: (source: RequestSource) => void;
  showRequest: (
    requestId: string,
    source: RequestSource,
    arrival: RequestArrival,
  ) => void;
  /** Whether the request view shows a request opened from Activity. */
  onRequest: () => boolean;
}): ActivityHistory {
  const latest = useRef(shell);
  latest.current = shell;
  // This sign-in at this site: a stamp from any other never reopens anything.
  const token = useRef(crypto.randomUUID());
  const visits = useRef(new Map<number, RequestPlace>());
  const [returning, setReturning] = useState<ActivityReturn | null>(null);
  const returns = useRef(0);

  const show = (to: Stamp, from: Stamp) => {
    const now = latest.current;
    if (from.entry.at === "request" && now.onRequest()) {
      const left = requestPlace();
      if (left) visits.current.set(from.idx, left);
    }
    if (to.entry.at === "source") {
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
  const [nav] = useState(() =>
    createTraversal({
      go: (delta) => history.go(delta),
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
  useEffect(() => {
    const was = history.scrollRestoration;
    history.scrollRestoration = "manual";
    return () => {
      history.scrollRestoration = was;
    };
  }, []);

  useEffect(() => {
    const onPop = (event: PopStateEvent) =>
      nav.popped(readStamp(event.state, token.current, latest.current.siteId));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [nav]);

  // A pending return ends when the reader scrolls, points, touches or types.
  const pending = returning !== null;
  useEffect(() => {
    if (!pending) return;
    const stop = () => setReturning(null);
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
      if (!place) return;
      const stamps = openStamps(
        nav.here?.idx ?? null,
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

  const back = useCallback(() => {
    if (nav.here?.entry.at !== "request" || !latest.current.onRequest())
      return false;
    history.back();
    return true;
  }, [nav]);

  return { returning, returned, opened, back };
}
