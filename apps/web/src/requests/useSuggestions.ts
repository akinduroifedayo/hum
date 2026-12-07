import type { RequestSuggestion, SiteRequest } from "@hum/session";
import { useEffect, useRef, useState } from "react";
import type { TriageApi } from "../triage-api.ts";

/** Suggestions arrive independently of the manual workbench and its poll.
 * Limit concurrent generations and keep the same rows across list refreshes. */
export function useSuggestions(
  api: TriageApi,
  siteId: string,
  requests: readonly SiteRequest[],
  online: boolean,
) {
  const [shown, setShown] = useState<Record<string, RequestSuggestion | null>>(
    {},
  );
  const cache = useRef(new Map<string, Promise<RequestSuggestion | null>>());
  const ids = requests
    .filter((r) => r.state === "sent")
    .map((r) => r.id)
    .join(",");
  useEffect(() => {
    if (!online || !api.suggest || !ids) return;
    const suggest = api.suggest;
    let live = true;
    const missing = ids.split(",");
    const work = async () => {
      while (live) {
        const id = missing.shift();
        if (!id) return;
        const key = `${siteId}/${id}`;
        let reading = cache.current.get(key);
        if (!reading) {
          reading = suggest(siteId, id).then(
            (result) => (result.ok ? result.value : null),
            () => null,
          );
          cache.current.set(key, reading);
        }
        const suggestion = await reading;
        if (live) setShown((was) => ({ ...was, [key]: suggestion }));
      }
    };
    void Promise.allSettled([work(), work(), work()]);
    return () => {
      live = false;
    };
  }, [api, ids, online, siteId]);
  return Object.fromEntries(
    ids
      ? ids.split(",").map((id) => [id, shown[`${siteId}/${id}`] ?? null])
      : [],
  );
}
