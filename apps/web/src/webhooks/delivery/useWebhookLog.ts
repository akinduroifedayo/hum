import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useSyncExternalStore,
} from "react";
import type {
  WebhookLogApi,
  WebhookLogFailure,
  WebhookLogFilters,
} from "./api.ts";
import { initialWebhookLog, webhookLogReducer } from "./model.ts";
import { createWebhookResend, type ResendJournal } from "./resend.ts";

function sessionJournal(): ResendJournal | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

/** One person's log at one site: loads on open, on Refresh and on a filter change. */
export function useWebhookLog({
  api,
  siteId,
  personId,
  online,
  initial,
  onSignedOut,
  onRefused,
}: {
  api: WebhookLogApi;
  siteId: string;
  personId: string;
  online: boolean;
  initial: WebhookLogFilters;
  onSignedOut?: () => void;
  onRefused?: () => void;
}) {
  const [state, dispatch] = useReducer(
    webhookLogReducer,
    initial,
    initialWebhookLog,
  );
  const latest = useRef({ state, onSignedOut, onRefused });
  latest.current = { state, onSignedOut, onRefused };
  const moreRequest = useRef<AbortController | null>(null);

  /** Drops everything shown once the session or the role has gone. */
  const lost = useCallback(({ error }: WebhookLogFailure, atSite = false) => {
    if (error === "signed_out" || error === "session_ended") {
      dispatch({ type: "refused" });
      latest.current.onSignedOut?.();
    } else if (
      error === "forbidden" ||
      error === "role_refused" ||
      (atSite && error === "not_found")
    ) {
      dispatch({ type: "refused" });
      latest.current.onRefused?.();
    }
  }, []);

  const readWebhooks = useCallback(
    async (signal?: AbortSignal) => {
      const result = await api.webhooks(siteId, signal);
      if (signal?.aborted) return;
      if (result.ok) dispatch({ type: "webhooks", webhooks: result.value });
      else lost(result.error, true);
    },
    [api, siteId, lost],
  );

  const { seq, status, filters } = state;
  // Apart from the log's own request, which ends as soon as the log arrives.
  useEffect(() => {
    if (!online) return;
    const request = new AbortController();
    void readWebhooks(request.signal);
    return () => request.abort();
  }, [online, seq, readWebhooks]);

  useEffect(() => {
    if (status !== "loading") return;
    moreRequest.current?.abort();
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
        dispatch({ type: "failed", seq });
        lost(result.error, true);
      }
    });
    return () => request.abort();
  }, [api, siteId, online, seq, status, filters, lost]);

  useEffect(() => () => moreRequest.current?.abort(), []);

  const loadMore = () => {
    const { seq, next, more, filters } = latest.current.state;
    if (!online || next === null || more === "loading") return;
    dispatch({ type: "more" });
    const request = new AbortController();
    moreRequest.current = request;
    void api.list(siteId, filters, next, request.signal).then((result) => {
      if (request.signal.aborted) return;
      if (result.ok) dispatch({ type: "moreLoaded", seq, page: result.value });
      else {
        dispatch({ type: "moreFailed", seq });
        lost(result.error, true);
      }
    });
  };

  const sender = useMemo(
    () =>
      createWebhookResend({
        api,
        siteId,
        personId,
        journal: sessionJournal(),
        onRefused: lost,
      }),
    [api, siteId, personId, lost],
  );
  const resend = useSyncExternalStore(sender.subscribe, sender.current);
  useEffect(() => {
    if (resend.kind === "done") {
      dispatch({ type: "rows", rows: resend.details.map((d) => d.delivery) });
      dispatch({ type: "choose", ids: resend.answer.sent, on: false });
    } else if (resend.kind !== "refused") return;
    else if (resend.error === "workspace_read_only")
      dispatch({ type: "readOnly" });
    else if (resend.error === "webhook_off") void readWebhooks();
  }, [resend, readWebhooks]);

  return { state, dispatch, loadMore, sender, resend, lost };
}
