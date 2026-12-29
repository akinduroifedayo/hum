import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { AuditApi } from "../audit-api.ts";
import {
  EMPTY_TRAIL,
  failureEffect,
  isFiltered,
  NO_FILTERS,
  readSavedTrail,
  requestKey,
  SEARCH_DELAY_MS,
  savedFrom,
  serverFilter,
  type TrailFilters,
  trailReducer,
  writeSavedTrail,
} from "../audit-model.ts";
import type { KeyValueStore } from "../device.ts";

export function useAuditTrail({
  api,
  store,
  scope,
  siteId,
  timeZone,
  online,
  initial,
  onSignedOut,
  onRefused,
}: {
  api: AuditApi;
  store: KeyValueStore;
  scope: string;
  siteId: string;
  timeZone: string;
  online: boolean;
  initial?: Partial<TrailFilters>;
  onSignedOut: () => void;
  onRefused: () => void;
}) {
  const [filters, setFilters] = useState<TrailFilters>({
    ...NO_FILTERS,
    ...initial,
  });
  // The search asks the server 250ms after typing stops.
  const [query, setQuery] = useState(filters.query);
  useEffect(() => {
    if (filters.query.trim() === "") {
      setQuery("");
      return;
    }
    const timer = setTimeout(() => setQuery(filters.query), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [filters.query]);

  const applied = { ...filters, query };
  const unfiltered = !isFiltered(applied);
  const [day, setDay] = useState(() => new Date());
  const filter = serverFilter(applied, day, timeZone);
  const key = requestKey(scope, filter);
  /** `key` without the day, which moves by itself. */
  const chosen = `${scope} ${JSON.stringify(applied)}`;
  const [state, dispatch] = useReducer(trailReducer, EMPTY_TRAIL);
  const [reloads, setReloads] = useState({ asked: 0, again: 0 });
  /** What the person last asked for, and the last of it Hum answered. */
  const opened = useRef("");
  const answered = useRef("");
  const filterRef = useRef(filter);
  filterRef.current = filter;
  const cursor = useRef<string | null>(null);
  cursor.current = state.key === key ? state.nextCursor : null;

  // A late first page must not replace an append already under way.
  const latest = useRef<{ key: string } | null>(null);
  const fetchPage = useCallback(
    (append: boolean, automatic = false) => {
      const read = { key };
      latest.current = read;
      const asking = opened.current;
      const wanted = { ...filterRef.current };
      if (append && cursor.current) wanted.cursor = cursor.current;
      api.page(siteId, wanted, automatic).then((result) => {
        if (!result.ok) {
          const effect = failureEffect(result.error);
          if (effect === "refused" || effect === "signed_out") {
            // A refusal also outranks a concurrent success for the same trail.
            if (latest.current?.key === key) latest.current = null;
            if (effect === "signed_out") onSignedOut();
            else {
              writeSavedTrail(store, scope, null);
              onRefused();
            }
            dispatch({ type: "denied", key });
            return;
          }
        }
        if (read !== latest.current) return;
        if (result.ok) {
          answered.current = asking;
          dispatch({
            type: "loaded",
            key,
            page: result.value,
            append,
            at: new Date().toISOString(),
          });
          return;
        }
        dispatch({ type: "failed", key, append });
      });
    },
    [api, siteId, key, onSignedOut, onRefused, store, scope],
  );

  useEffect(() => {
    dispatch({
      type: "open",
      key,
      saved: unfiltered ? readSavedTrail(store, scope) : null,
    });
    const own = `${chosen} ${reloads.asked}`;
    opened.current = own;
    // A connection that came back reads again what the person already has.
    fetchPage(false, answered.current === own);
  }, [key, chosen, unfiltered, store, scope, fetchPage, reloads]);

  // The unfiltered trail is kept for reading offline.
  useEffect(() => {
    if (!unfiltered || state.key !== key) return;
    const saved = savedFrom(state, new Date());
    if (saved) writeSavedTrail(store, scope, saved);
  }, [state, unfiltered, key, store, scope]);

  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current) {
      setDay(new Date());
      setReloads((n) => ({ ...n, again: n.again + 1 }));
    }
    wasOnline.current = online;
  }, [online]);

  const loadMore = useCallback(() => {
    if (state.savedAt !== null) {
      setReloads((n) => ({ ...n, asked: n.asked + 1 }));
      return;
    }
    dispatch({ type: "more", key });
    fetchPage(true);
  }, [state.savedAt, key, fetchPage]);

  return {
    filters,
    setFilters,
    /** The filters the shown answer is for (search applied after its pause). */
    applied,
    state: state.key === key ? state : { ...EMPTY_TRAIL, key },
    reload: () => setReloads((n) => ({ ...n, asked: n.asked + 1 })),
    loadMore,
    /** The server filter for what is shown, which an export takes. */
    filter,
  };
}

export type AuditTrail = ReturnType<typeof useAuditTrail>;
