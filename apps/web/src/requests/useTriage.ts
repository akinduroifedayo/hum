import type { SiteRequest, TriageDecision } from "@hum/session";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  TriageApi,
  TriageFailure,
  TriageResult,
  TriageResultOf,
} from "../triage-api.ts";

export type TriageListState =
  | { kind: "loading" }
  | { kind: "loaded"; requests: SiteRequest[]; at: string }
  | {
      kind: "failed";
      failure: TriageFailure;
      requests: SiteRequest[] | null;
      at: string | null;
    };

/** New requests show up within seconds of being sent (`147-01`). */
const POLL_MS = 5_000;

/**
 * The site's requests for the triage workbench: loaded on open, polled while
 * online and shown, and updated in place by each decision. The web never
 * queues a decision.
 */
export function useTriage({
  api,
  siteId,
  online,
  active,
}: {
  api: TriageApi;
  siteId: string;
  online: boolean;
  active: boolean;
}): {
  list: TriageListState;
  reload: () => void;
  decide: (
    id: string,
    decision: TriageDecision,
  ) => Promise<TriageResultOf<TriageResult>>;
} {
  const [list, setList] = useState<TriageListState>({ kind: "loading" });
  const site = useRef(siteId);
  site.current = siteId;

  const reload = useCallback(() => {
    const asked = siteId;
    void api.list(asked).then((result) => {
      if (site.current !== asked) return;
      const now = new Date().toISOString();
      setList((was) =>
        result.ok
          ? { kind: "loaded", requests: result.value, at: now }
          : {
              kind: "failed",
              failure: result.error,
              requests: was.kind === "loading" ? null : was.requests,
              at: was.kind === "loading" ? null : was.at,
            },
      );
    });
  }, [api, siteId]);

  useEffect(() => {
    if (!active) return;
    reload();
    if (!online) return;
    const timer = setInterval(reload, POLL_MS);
    return () => clearInterval(timer);
  }, [active, online, reload]);

  const decide = useCallback(
    async (id: string, decision: TriageDecision) => {
      const result = await api.decide(id, decision);
      const now = result.ok
        ? result.value.request
        : result.error.error === "request_decided"
          ? (result.error.current?.request ?? null)
          : null;
      if (now)
        setList((was) =>
          was.kind === "loading" || was.requests === null
            ? was
            : {
                ...was,
                requests: was.requests.map((r) => (r.id === now.id ? now : r)),
              },
        );
      return result;
    },
    [api],
  );

  return { list, reload, decide };
}
