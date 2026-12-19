import {
  parsePartsError,
  parseStockTargetSuggestion,
  type StockTargetDraft,
  type SuggestedUsageScope,
  type StockTargetSuggestion as Suggestion,
  sameStockTargetProposal,
  siteDayTime,
  stockTargetSuggestionPath,
  stockTargetWords,
  stockSuggestionWords as words,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { createCaller, humFetch } from "../api-call.ts";

const read = createCaller(humFetch, parsePartsError);

export function StockTargetSuggestion({
  site,
  part,
  room,
  unit,
  zone,
  online,
  onSignedOut,
  onView,
  onReview,
}: {
  site: string;
  part: string;
  room: string;
  unit: string;
  zone: string;
  online: boolean;
  onSignedOut: () => void;
  onView: (scope: SuggestedUsageScope) => void;
  onReview?: (targets: StockTargetDraft) => void;
}) {
  const [suggestion, setSuggestion] = useState<Suggestion>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  const path = stockTargetSuggestionPath(site, part, room);
  useEffect(() => () => request.current?.abort(), []);

  async function load(review = false) {
    if (!online || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setFailed(false);
    const result = await read(
      path,
      { method: "GET", signal: controller.signal },
      parseStockTargetSuggestion,
    );
    if (controller.signal.aborted) return;
    request.current = null;
    setLoading(false);
    if (!result.ok) {
      if (
        result.error.error === "signed_out" ||
        result.error.error === "session_ended"
      )
        onSignedOut();
      if (result.error.error !== "no_connection") setSuggestion(undefined);
      setFailed(true);
      return;
    }
    const next = result.value;
    setSuggestion(next);
    if (
      review &&
      next.targets &&
      suggestion &&
      sameStockTargetProposal(suggestion, next)
    )
      onReview?.(next.targets);
  }

  return (
    <div>
      {!suggestion && (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={!online || loading}
          onClick={() => void load()}
        >
          {words.title()}
        </button>
      )}
      {loading && <p role="status">{words.loading()}</p>}
      {failed && <p role="status">{words.unavailable()}</p>}
      {suggestion && (
        <>
          <p>{words.evidence(suggestion, unit)}</p>
          <p>{siteDayTime(suggestion.observedAt, zone)}</p>
          {suggestion.leadDays !== null && (
            <p>{words.leadTime(suggestion.leadDays)}</p>
          )}
          {words.reasons(suggestion).map((reason) => (
            <p key={reason}>{reason}</p>
          ))}
          {suggestion.targets && (
            <p>
              {words.minimum()}{" "}
              {stockTargetWords.value(suggestion.targets.minimum, unit)}
              {" · "}
              {words.maximum()}{" "}
              {stockTargetWords.value(suggestion.targets.maximum, unit)}
            </p>
          )}
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={!online || loading || failed}
            onClick={() => onView({ ...suggestion, room })}
          >
            {words.viewUsage()}
          </button>
          {suggestion.targets && onReview && (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online || loading}
              onClick={() => void load(true)}
            >
              {words.review()}
            </button>
          )}
          {failed && (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online || loading}
              onClick={() => void load()}
            >
              {words.title()}
            </button>
          )}
        </>
      )}
    </div>
  );
}
