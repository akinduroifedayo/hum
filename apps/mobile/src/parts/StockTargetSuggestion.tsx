import {
  type StockTargetDraft,
  type SuggestedUsageScope,
  type StockTargetSuggestion as Suggestion,
  sameStockTargetProposal,
  siteDayTime,
  stockTargetWords,
  stockSuggestionWords as words,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { SecondaryAction } from "../asset-types/ui";
import { HumText, useShell } from "../shell/ui";
import type { PartsApi } from "./api.ts";

export function StockTargetSuggestion({
  site,
  part,
  room,
  unit,
  zone,
  online,
  read,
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
  read: NonNullable<PartsApi["stockTargetSuggestion"]>;
  onSignedOut: () => void;
  onView: (scope: SuggestedUsageScope) => void;
  onReview?: (targets: StockTargetDraft) => void;
}) {
  const { colors } = useShell();
  const [suggestion, setSuggestion] = useState<Suggestion>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function load(review = false) {
    if (!online || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setFailed(false);
    const result = await read(site, part, room, controller.signal);
    if (controller.signal.aborted) return;
    request.current = null;
    setLoading(false);
    if (result.kind !== "ok") {
      if (result.kind === "refused") {
        if (
          result.error.error === "signed_out" ||
          result.error.error === "session_ended"
        )
          onSignedOut();
        setSuggestion(undefined);
      }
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
    <>
      {online && !loading && (!suggestion || failed) && (
        <SecondaryAction label={words.title()} onPress={() => void load()} />
      )}
      {loading && (
        <HumText type="meta" color={colors.textSecondary}>
          {words.loading()}
        </HumText>
      )}
      {failed && (
        <HumText type="meta" color={colors.textSecondary}>
          {words.unavailable()}
        </HumText>
      )}
      {suggestion && (
        <>
          <HumText type="meta" color={colors.textSecondary}>
            {words.evidence(suggestion, unit)}
          </HumText>
          <HumText type="meta" color={colors.textSecondary}>
            {siteDayTime(suggestion.observedAt, zone)}
          </HumText>
          {suggestion.leadDays !== null && (
            <HumText type="meta" color={colors.textSecondary}>
              {words.leadTime(suggestion.leadDays)}
            </HumText>
          )}
          {words.reasons(suggestion).map((reason) => (
            <HumText key={reason} type="meta" color={colors.textSecondary}>
              {reason}
            </HumText>
          ))}
          {suggestion.targets && (
            <>
              <HumText type="body" color={colors.textPrimary}>
                {words.minimum()}{" "}
                {stockTargetWords.value(suggestion.targets.minimum, unit)}
              </HumText>
              <HumText type="body" color={colors.textPrimary}>
                {words.maximum()}{" "}
                {stockTargetWords.value(suggestion.targets.maximum, unit)}
              </HumText>
            </>
          )}
          {online && !loading && !failed && (
            <SecondaryAction
              label={words.viewUsage()}
              onPress={() => onView({ ...suggestion, room })}
            />
          )}
          {online && !loading && suggestion.targets && onReview && (
            <SecondaryAction
              label={words.review()}
              onPress={() => void load(true)}
            />
          )}
        </>
      )}
    </>
  );
}
