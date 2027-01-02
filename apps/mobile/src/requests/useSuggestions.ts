import { type RequestSuggestion, suggestionReader } from "@hum/session";
import { useEffect, useMemo, useState } from "react";
import { AppState } from "react-native";
import { requestSuggestionsApi } from "./api.ts";
import type { RequestsInbox } from "./model.ts";

/**
 * Hum's suggestions for the waiting requests. They aren't in sync, so each
 * finished sync asks whether Hum still gives them. After the app was away or
 * had no connection, none shows until Hum has said so: an urgency nobody
 * picked must not rest on a suggestion that may be withdrawn.
 */
export function useSuggestions(
  server: string,
  token: string | null,
  siteId: string | null,
  inbox: RequestsInbox | null,
  online: boolean,
  syncedAt: number | null,
): Readonly<Record<string, RequestSuggestion>> {
  const mayRead = inbox !== null;
  const [, changed] = useState({});
  const reader = useMemo(() => {
    if (!mayRead || !token || !siteId) return null;
    const call = requestSuggestionsApi(server);
    return suggestionReader(
      async (id) => {
        const answer = await call(token, siteId, id);
        return answer.kind === "ok"
          ? { suggestion: answer.value }
          : answer.kind === "refused"
            ? { suggestion: null }
            : "failed";
      },
      () => changed({}),
    );
  }, [server, token, siteId, mayRead]);
  const ids = inbox?.rows
    .filter(({ queued }) => !queued)
    .map(({ request }) => request.id)
    .join(",");
  useEffect(() => reader?.want(ids ? ids.split(",") : []), [reader, ids]);
  useEffect(() => {
    reader?.connect(online);
    return () => reader?.connect(false);
  }, [reader, online]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each finished sync is the signal
  useEffect(() => reader?.check(), [reader, syncedAt]);
  useEffect(() => {
    let away = false;
    const moved = AppState.addEventListener("change", (now) => {
      if (now === "background") away = true;
      else if (now === "active" && away) {
        away = false;
        reader?.resume();
      }
    });
    return () => moved.remove();
  }, [reader]);
  return reader?.shown() ?? {};
}
