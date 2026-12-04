import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { AuditApi, AuditFailure } from "../audit-api.ts";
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
  const [state, dispatch] = useReducer(trailReducer, EMPTY_TRAIL);
  const [reloads, setReloads] = useState(0);
  const filterRef = useRef(filter);
  filterRef.current = filter;
  const cursor = useRef<string | null>(null);
  cursor.current = state.key === key ? state.nextCursor : null;

  const fail = useCallback(
    (failure: AuditFailure) => {
      const effect = failureEffect(failure);
      if (effect === "signed_out") onSignedOut();
      if (effect === "refused") {
        // A role that lost the trail must not keep reading it offline.
        writeSavedTrail(store, scope, null);
        onRefused();
      }
    },
    [onSignedOut, onRefused, store, scope],
  );

  const fetchPage = useCallback(
    (append: boolean) => {
      const wanted = { ...filterRef.current };
      if (append && cursor.current) wanted.cursor = cursor.current;
      api.page(siteId, wanted).then((result) => {
        if (result.ok) {
          dispatch({
            type: "loaded",
            key,
            page: result.value,
            append,
            at: new Date().toISOString(),
          });
          return;
        }
        fail(result.error);
        dispatch({ type: "failed", key, append });
      });
    },
    [api, siteId, key, fail],
  );

  useEffect(() => {
    void reloads;
    dispatch({
      type: "open",
      key,
      saved: unfiltered ? readSavedTrail(store, scope) : null,
    });
    fetchPage(false);
  }, [key, unfiltered, store, scope, fetchPage, reloads]);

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
      setReloads((n) => n + 1);
    }
    wasOnline.current = online;
  }, [online]);

  const loadMore = useCallback(() => {
    if (state.savedAt !== null) {
      setReloads((n) => n + 1);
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
    reload: () => setReloads((n) => n + 1),
    loadMore,
    /** The server filter for what is shown, which an export takes. */
    filter,
  };
}

export type AuditTrail = ReturnType<typeof useAuditTrail>;
