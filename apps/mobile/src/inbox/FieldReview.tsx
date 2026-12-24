import { conflictFieldLabel, type FieldReview, spokenText } from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, View, type ViewInstance } from "react-native";
import { timeText } from "../audit/model.ts";
import { ActionButton } from "../shell/action-button";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { Panel, PanelRow, StatusLine } from "../work-orders/blocks";
import { clashCopy as copy } from "./copy.ts";

export function FieldMark({
  table,
  review,
  onOpen,
}: {
  table: string;
  review: FieldReview;
  onOpen: (conflictId: string) => void;
}) {
  const { colors, platform } = useShell();
  return (
    <Press
      label={copy.markLabel(conflictFieldLabel(table, review.field))}
      onPress={() => onOpen(review.conflictId)}
      style={[styles.mark, { minHeight: touchTarget[platform].size }]}
    >
      <StatusLine
        icon="alert"
        label={copy.mark}
        color={colors.redlineText}
        size="row"
      />
    </Press>
  );
}

export function OpenClashes({
  table,
  reviews,
  timeZone,
  target,
  onLand,
  onSettle,
}: {
  table: string;
  reviews: readonly FieldReview[];
  timeZone: string;
  target: string | null;
  onLand: (row: ViewInstance) => void;
  onSettle?: (itemId: string) => void;
}) {
  const { colors, reduceMotion, type } = useShell();
  const rows = useRef(new Map<string, ViewInstance>());
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const highlight = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (target === null) return;
    const row = rows.current.get(target);
    if (!row) return;
    if (!reduceMotion) {
      setHighlighted(target);
      highlight.setValue(1);
      Animated.timing(highlight, {
        toValue: 0,
        duration: 1200,
        useNativeDriver: true,
      }).start();
    }
    onLand(row);
  }, [target, onLand, highlight, reduceMotion]);
  useEffect(() => () => highlight.stopAnimation(), [highlight]);
  if (reviews.length === 0) return null;
  const now = new Date();
  return (
    <Panel style={styles.list}>
      {reviews.map((review) => {
        const itemId = review.inboxItemId;
        const field = conflictFieldLabel(table, review.field);
        const time = review.createdAt
          ? timeText(review.createdAt, now, timeZone)
          : null;
        return (
          <View key={review.conflictId}>
            {highlighted === review.conflictId && !reduceMotion ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.highlight,
                  { backgroundColor: colors.surfaceSubtle, opacity: highlight },
                ]}
              />
            ) : null}
            <PanelRow style={styles.clash}>
              <View
                ref={(view) => {
                  if (view) rows.current.set(review.conflictId, view);
                  else rows.current.delete(review.conflictId);
                }}
                accessible
                accessibilityLabel={spokenText(
                  [copy.clashed, field, time].filter(Boolean).join(", "),
                )}
                style={styles.head}
              >
                <StatusLine
                  icon="alert"
                  label={copy.clashed}
                  color={colors.redlineText}
                />
                <HumText
                  type="body"
                  text={type.rowMeta}
                  color={colors.textSecondary}
                >
                  {time ? `${field} · ${time}` : field}
                </HumText>
              </View>
              {itemId !== null && onSettle ? (
                <ActionButton
                  label={copy.review}
                  tone="secondary"
                  size="list"
                  onPress={() => onSettle(itemId)}
                />
              ) : null}
            </PanelRow>
          </View>
        );
      })}
    </Panel>
  );
}

const styles = StyleSheet.create({
  mark: {
    maxWidth: "100%",
    alignSelf: "flex-start",
    justifyContent: "center",
  },
  list: { marginHorizontal: spacing.lg, marginBottom: spacing.md },
  clash: { flexDirection: "column", alignItems: "stretch" },
  head: { gap: spacing.unit },
  highlight: StyleSheet.absoluteFill,
});
