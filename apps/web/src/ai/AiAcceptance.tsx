import {
  type AiAcceptanceRow,
  type AiFeature,
  aiAcceptanceRows,
  pmDraftReviewCopy,
} from "@hum/session";
import { useCallback, useEffect, useState } from "react";
import { aiCopy } from "../ai-copy.ts";
import {
  type PmDraftsApi,
  pmDraftsApi,
} from "../pms/pm-drafts/pm-drafts-api.ts";
import { pmDraftFailure } from "../pms/pm-drafts/pm-drafts-model.ts";
import { LoadFailed } from "../shell/States.tsx";
import { statesCopy } from "../states-copy.ts";
import { loadFailureBody } from "../states-model.ts";

export type AiAcceptanceLoad = AiAcceptanceRow[] | "loading" | "failed";

/**
 * How often each feature's drafts were kept (AI rule 6), read by Managers and
 * Admins. Managers can call only this route; `/ai` answers them 403.
 */
export function useAiAcceptance({
  siteId,
  onSignedOut,
  onRefused,
  api = pmDraftsApi,
}: {
  siteId: string;
  onSignedOut: () => void;
  onRefused: () => void;
  api?: Pick<PmDraftsApi, "acceptance">;
}) {
  const [load, setLoad] = useState<AiAcceptanceLoad>("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    void api.acceptance(siteId).then((result) => {
      if (!live) return;
      if (result.ok) return setLoad(aiAcceptanceRows(result.value));
      const answer = pmDraftFailure(result.error);
      if (answer.kind === "signed_out") onSignedOut();
      else if (
        answer.kind === "refused" &&
        answer.error.error === "role_refused"
      )
        onRefused();
      setLoad((was) => (Array.isArray(was) ? was : "failed"));
    });
    return () => {
      live = false;
    };
  }, [api, siteId, onSignedOut, onRefused, attempt]);
  const retry = useCallback(() => {
    setLoad("loading");
    setAttempt((n) => n + 1);
  }, []);
  return { load, retry };
}

/** A feature's kept line under its label, or nothing while none is known. */
export function KeptLines({ row }: { row: AiAcceptanceRow | undefined }) {
  if (!row?.kept) return null;
  return (
    <>
      <span className="ai-row-detail ai-kept">{row.kept.line}</span>
      {row.kept.detail ? (
        <span className="ai-row-detail">{row.kept.detail}</span>
      ) : null}
    </>
  );
}

export const keptRow = (load: AiAcceptanceLoad, feature: AiFeature) =>
  Array.isArray(load) ? load.find((r) => r.feature === feature) : undefined;

/**
 * A Manager's `AI settings`: only the `Features` list, each feature `On` or
 * `Off` as text with no switch, and how often its drafts were kept.
 */
export function AiFeaturesReadOnly({
  siteName,
  online,
  load,
  onRetry,
}: {
  siteName: string;
  online: boolean;
  load: AiAcceptanceLoad;
  onRetry: () => void;
}) {
  return (
    <>
      <div className="sites-title">
        <h1 className="hum-type-title-page">{aiCopy.ai}</h1>
      </div>
      <div className="settings-page">
        <section
          className="form-panel"
          aria-busy={load === "loading"}
          aria-label={load === "loading" ? aiCopy.loading : undefined}
        >
          <h2>{aiCopy.features}</h2>
          <p className="ai-row-detail">
            {pmDraftReviewCopy.acceptanceNote(siteName)} · {aiCopy.onlyAdmin}
          </p>
          {load === "failed" ? (
            <LoadFailed
              title={aiCopy.loadFailed}
              body={
                loadFailureBody(online) === "server"
                  ? statesCopy.serverBody
                  : aiCopy.loadOfflineBody
              }
              offline={!online}
              onRetry={onRetry}
            />
          ) : (
            <ul className="ai-features">
              {load === "loading"
                ? [0, 1, 2].map((i) => (
                    <li
                      key={i}
                      className="ai-row is-skeleton"
                      aria-hidden="true"
                    >
                      <span className="ai-row-text">
                        <span className="hum-skeleton" style={{ width: 140 }} />
                        <span className="hum-skeleton" style={{ width: 210 }} />
                      </span>
                      <span className="hum-skeleton" style={{ width: 24 }} />
                    </li>
                  ))
                : load.map((row) => (
                    <li key={row.feature} className="ai-row">
                      <span className="ai-row-text">
                        <span className="ai-row-label">{row.label}</span>
                        {row.where ? (
                          <span className="ai-row-detail">{row.where}</span>
                        ) : null}
                        <KeptLines row={row} />
                      </span>
                      <span className="ai-lane ai-provider-value">
                        {row.state}
                      </span>
                    </li>
                  ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
