import {
  type StockTargetDraft,
  type SuggestedUsageScope,
  type StockTargetSuggestion as Suggestion,
  sameStockTargetProposal,
  siteDayTime,
  stockTargetWords,
  stockSuggestionWords as words,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { InfoRow, SecondaryAction } from "../asset-types/ui";
import { HumText, useShell } from "../shell/ui";
import { Panel } from "../work-orders/blocks";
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
  const { colors, type } = useShell();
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

  const quiet = (words: string) => (
    <HumText
      key={words}
      type="body"
      text={type.rowMeta}
      color={colors.textSecondary}
    >
      {words}
    </HumText>
  );
  const mayView = online && !loading && !failed;
  const mayReview = online && !loading && suggestion?.targets && onReview;

  return (
    <>
      {online && !loading && (!suggestion || failed) && (
        <SecondaryAction label={words.title()} onPress={() => void load()} />
      )}
      {loading && quiet(words.loading())}
      {failed && quiet(words.unavailable())}
      {suggestion && (
        <Panel>
          <View style={styles.evidence}>
            {quiet(words.evidence(suggestion, unit))}
            {quiet(siteDayTime(suggestion.observedAt, zone))}
            {suggestion.leadDays !== null &&
              quiet(words.leadTime(suggestion.leadDays))}
            {words.reasons(suggestion).map(quiet)}
          </View>
          {suggestion.targets && (
            <InfoRow
              plain
              label={words.minimum()}
              value={stockTargetWords.value(suggestion.targets.minimum, unit)}
            />
          )}
          {suggestion.targets && (
            <InfoRow
              plain
              label={words.maximum()}
              value={stockTargetWords.value(suggestion.targets.maximum, unit)}
            />
          )}
          {mayView && (
            <InfoRow
              label={words.viewUsage()}
              onPress={() => onView({ ...suggestion, room })}
            />
          )}
          {mayReview && (
            <InfoRow label={words.review()} onPress={() => void load(true)} />
          )}
        </Panel>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  evidence: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.unit,
  },
});
