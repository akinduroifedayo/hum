import { useCallback, useEffect, useReducer, useRef } from "react";
import type { Failure } from "../api-call.ts";
import type {
  DeliveryFilters,
  DeliveryLogApi,
  DeliveryLogError,
} from "../delivery-log-api.ts";
import { initialLog, type LogState, logReducer } from "./model.ts";

export interface DeliveryLogHooks {
  /** 401: the session ended. */
  onSignedOut?: () => void;
  /** 403 or 404: no longer an Admin here, or the site is gone. */
  onRefused?: () => void;
}

/**
 * Loads the log on open, on `reload` and on each filter change, never live.
 * Every answer is matched to the load that asked, so a slow answer to an old
 * filter, refresh or site is dropped (the reducer checks `seq`, and the
 * request is aborted too).
 */
export function useDeliveryLog({
  api,
  siteId,
  online,
  initial,
  onSignedOut,
  onRefused,
}: {
  api: DeliveryLogApi;
  siteId: string;
  online: boolean;
  initial: DeliveryFilters;
} & DeliveryLogHooks) {
  const [state, dispatch] = useReducer(logReducer, initial, initialLog);
  const latest = useRef<LogState>(state);
  latest.current = state;
  const hooks = useRef<DeliveryLogHooks>({});
  hooks.current = { onSignedOut, onRefused };
  const moreRequest = useRef<AbortController | null>(null);

  const refused = useCallback((error: Failure<DeliveryLogError>) => {
    if (error.error === "signed_out" || error.error === "session_ended")
      hooks.current.onSignedOut?.();
    else if (error.error === "forbidden" || error.error === "not_found")
      hooks.current.onRefused?.();
  }, []);

  // A new site starts again without a person picked at the old one.
  const shownSite = useRef(siteId);
  useEffect(() => {
    if (shownSite.current === siteId) return;
    shownSite.current = siteId;
    dispatch({ type: "site" });
  }, [siteId]);

  const { seq, status, filters } = state;
  useEffect(() => {
    if (status !== "loading") return;
    // A new load drops the older page being fetched for the last one.
    moreRequest.current?.abort();
    moreRequest.current = null;
    if (!online) return;
    const request = new AbortController();
    void api.list(siteId, filters, null, request.signal).then((result) => {
      if (request.signal.aborted) return;
      if (result.ok)
        dispatch({
          type: "loaded",
          seq,
          page: result.value,
          at: new Date().toISOString(),
        });
      else {
        refused(result.error);
        dispatch({ type: "failed", seq });
      }
    });
    return () => request.abort();
  }, [api, siteId, online, seq, status, filters, refused]);

  useEffect(() => () => moreRequest.current?.abort(), []);

  const loadMore = useCallback(() => {
    const now = latest.current;
    const before = now.next;
    if (
      !online ||
      now.status !== "loaded" ||
      before === null ||
      now.more === "loading"
    )
      return;
    dispatch({ type: "more" });
    const request = new AbortController();
    moreRequest.current?.abort();
    moreRequest.current = request;
    const asked = now.seq;
    void api
      .list(siteId, now.filters, before, request.signal)
      .then((result) => {
        if (request.signal.aborted) return;
        if (moreRequest.current === request) moreRequest.current = null;
        if (result.ok)
          dispatch({
            type: "moreLoaded",
            seq: asked,
            before,
            page: result.value,
          });
        else {
          refused(result.error);
          dispatch({ type: "moreFailed", seq: asked, before });
        }
      });
  }, [api, siteId, online, refused]);

  const setFilters = useCallback(
    (next: DeliveryFilters) => dispatch({ type: "filters", filters: next }),
    [],
  );
  const reload = useCallback(() => dispatch({ type: "reload" }), []);

  return { state, setFilters, reload, loadMore };
}
