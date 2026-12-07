import { type RequestSuggestion, requestSuggestionOf } from "@hum/session";
import { useEffect, useMemo, useState } from "react";
import { apiCaller } from "../auth/api.ts";
import type { RequestsInbox } from "./model.ts";

export function useSuggestions(
  server: string,
  token: string | null,
  siteId: string | null,
  inbox: RequestsInbox | null,
  online: boolean,
) {
  const mayRead = inbox !== null;
  const call = useMemo(() => apiCaller(server, () => null), [server]);
  const context = useMemo(
    () => ({ call, token, siteId }),
    [call, token, siteId],
  );
  const cache = useMemo(
    () =>
      mayRead && context.siteId && context.token
        ? new Map<string, Promise<RequestSuggestion | null>>()
        : null,
    [context, mayRead],
  );
  const [loaded, setLoaded] = useState<{
    cache: typeof cache;
    rows: Record<string, RequestSuggestion>;
  } | null>(null);
  const ids = inbox?.rows
    .filter(({ queued }) => !queued)
    .map(({ request }) => request.id)
    .join(",");
  useEffect(() => {
    if (!online || !cache || !siteId || !token || !ids) return;
    let current = true;
    const pending = ids.split(",");
    const read = async () => {
      while (current) {
        const id = pending.shift();
        if (!id) return;
        let answer = cache.get(id);
        if (!answer) {
          answer = call(
            `/api/sites/${encodeURIComponent(siteId)}/requests/${encodeURIComponent(id)}/suggestion`,
            { method: "POST", secret: true, token },
            (body) => {
              if (
                typeof body !== "object" ||
                body === null ||
                !("suggestion" in body)
              )
                return null;
              return requestSuggestionOf(body.suggestion);
            },
          ).then((result) => {
            if (result.kind === "ok") return result.value;
            cache.delete(id);
            return null;
          });
          cache.set(id, answer);
        }
        const suggestion = await answer;
        if (current && suggestion?.request_id === id)
          setLoaded((previous) => ({
            cache,
            rows: {
              ...(previous?.cache === cache ? previous.rows : {}),
              [id]: suggestion,
            },
          }));
      }
    };
    void Promise.allSettled([read(), read(), read()]);
    return () => {
      current = false;
    };
  }, [cache, call, ids, online, siteId, token]);
  return loaded && loaded.cache === cache ? loaded.rows : {};
}
