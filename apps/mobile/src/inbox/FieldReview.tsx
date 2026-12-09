import { conflictFieldLabel, type FieldReview, spokenText } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, View, type ViewInstance } from "react-native";
import { timeText } from "../audit/model.ts";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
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
  const [firstLineHeight, setFirstLineHeight] = useState(16);
  return (
    <Press
      label={copy.markLabel(conflictFieldLabel(table, review.field))}
      onPress={() => onOpen(review.conflictId)}
      style={[styles.mark, { minHeight: touchTarget[platform].size }]}
    >
      <View style={styles.markLine}>
        <View
          style={[
            styles.dot,
            {
              backgroundColor: colors.redline,
              marginTop: Math.max(0, (firstLineHeight - 7) / 2),
            },
          ]}
        />
        <HumText
          type="body"
          color={colors.redlineText}
          style={styles.markText}
          onTextLayout={({ nativeEvent }) => {
            const [first] = nativeEvent.lines;
            if (first) setFirstLineHeight(first.height);
          }}
        >
          {copy.mark}
        </HumText>
      </View>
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
  const { colors, platform, scheme, reduceMotion } = useShell();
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
    <View style={styles.list}>
      {reviews.map((review) => {
        const itemId = review.inboxItemId;
        const field = conflictFieldLabel(table, review.field);
        const time = review.createdAt
          ? timeText(review.createdAt, now, timeZone)
          : null;
        return (
          <View
            key={review.conflictId}
            style={[
              styles.card,
              {
                backgroundColor:
                  scheme === "dark" ? colors.surfaceElevated : colors.surface,
                borderColor: colors.hairlineStrong,
              },
            ]}
          >
            {highlighted === review.conflictId && !reduceMotion ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.highlight,
                  { backgroundColor: colors.surfaceSubtle, opacity: highlight },
                ]}
              />
            ) : null}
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
              <View style={styles.titleRow}>
                <View
                  style={[styles.dot, { backgroundColor: colors.redline }]}
                />
                <HumText
                  type="body-large"
                  color={colors.textPrimary}
                  style={[styles.strong, styles.shrink]}
                >
                  {copy.clashed}
                </HumText>
              </View>
              <HumText type="body" color={colors.textSecondary}>
                {time ? `${field} · ${time}` : field}
              </HumText>
            </View>
            {itemId !== null && onSettle ? (
              <Press
                label={copy.review}
                onPress={() => onSettle(itemId)}
                style={[
                  styles.secondary,
                  {
                    borderColor: colors.hairlineStrong,
                    minHeight: touchTarget[platform].size,
                  },
                ]}
              >
                <HumText
                  type="body"
                  color={colors.textPrimary}
                  style={styles.strong}
                >
                  {copy.review}
                </HumText>
              </Press>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  mark: {
    maxWidth: "100%",
    alignSelf: "flex-start",
    justifyContent: "center",
  },
  markLine: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.unit,
  },
  markText: { flexShrink: 1, fontSize: 12, fontWeight: "500" },
  dot: { width: 7, height: 7, borderRadius: radius.pill },
  strong: { fontWeight: "600" },
  shrink: { flexShrink: 1 },
  list: { gap: spacing.sm, paddingBottom: spacing.md },
  card: {
    marginHorizontal: spacing.lg,
    padding: spacing.md,
    gap: spacing.unit,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  head: { gap: spacing.unit },
  highlight: { ...StyleSheet.absoluteFill, borderRadius: radius.md },
  titleRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  secondary: {
    alignSelf: "flex-start",
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    marginTop: spacing.unit,
    borderRadius: radius.md,
    borderWidth: 1,
  },
});
