import {
  type RequestSuggestion,
  type SiteRequest,
  suggestionReader,
} from "@hum/session";
import { useEffect, useMemo, useState } from "react";
import type { TriageApi } from "../triage-api.ts";

/**
 * Suggestions arrive independently of the manual workbench. `list` is its
 * latest answer: with each new one, Hum is asked whether it still gives them.
 */
export function useSuggestions(
  api: TriageApi,
  siteId: string,
  requests: readonly SiteRequest[],
  online: boolean,
  list: unknown,
): {
  suggestions: Readonly<Record<string, RequestSuggestion>>;
  /** Hum refused one: shows none until it has said again that it gives them. */
  doubt: () => void;
} {
  const [, changed] = useState({});
  const reader = useMemo(() => {
    const suggest = api.suggest;
    return suggest
      ? suggestionReader(
          (id) =>
            suggest(siteId, id).then(
              (result) =>
                result.ok
                  ? { suggestion: result.value }
                  : result.error.error === "not_found"
                    ? { suggestion: null }
                    : "failed",
              () => "failed",
            ),
          () => changed({}),
        )
      : null;
  }, [api, siteId]);
  const ids = requests
    .filter((r) => r.state === "sent")
    .map((r) => r.id)
    .join(",");
  useEffect(() => reader?.want(ids ? ids.split(",") : []), [reader, ids]);
  useEffect(() => {
    reader?.connect(online);
    return () => reader?.connect(false);
  }, [reader, online]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each answer is the signal
  useEffect(() => reader?.check(), [reader, list]);
  useEffect(() => {
    // A browser slows a hidden page's timers, and the list's with them.
    const back = () => {
      if (document.visibilityState === "visible") reader?.check();
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [reader]);
  return {
    suggestions: reader?.shown() ?? {},
    doubt: () => reader?.resume(),
  };
}
