import { radius, spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { WideButton } from "../asset-types/ui";
import { Icon } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import { inboxCopy, reviewTitle, settleInInbox } from "./copy.ts";

export interface LateOnRecord {
  open: number;
  itemId: string | null;
  rejected: string | null;
}

/**
 * A record's crimson `<Field> needs review` banner (DESIGN.md, On a record).
 * `Settle in Conflict Inbox` shows only for a person who may settle it.
 */
export function ReviewBanner({
  table,
  review,
  late = null,
  onSettle,
}: {
  table: string;
  review: { fields: string[]; itemId: string | null } | null;
  late?: LateOnRecord | null;
  onSettle?: (itemId: string) => void;
}) {
  return (
    <>
      {review ? (
        <ClashBanner table={table} review={review} onSettle={onSettle} />
      ) : null}
      {late ? <LateBanner late={late} onOpen={onSettle} /> : null}
    </>
  );
}

function LateBanner({
  late,
  onOpen,
}: {
  late: LateOnRecord;
  onOpen?: (itemId: string) => void;
}) {
  const { colors } = useShell();
  const { itemId } = late;
  const lines = [
    late.open === 0
      ? null
      : late.open === 1
        ? inboxCopy.lateWaiting
        : inboxCopy.lateWaitingMany(late.open),
    late.rejected ? inboxCopy.yourLateRejected(late.rejected) : null,
  ].filter((line): line is string => line !== null);
  return (
    <View
      accessibilityRole="alert"
      style={[styles.banner, { backgroundColor: colors.amberBg }]}
    >
      {lines.map((line) => (
        <View key={line} style={styles.line}>
          <Icon name="alert" size={18} color={colors.amberText} />
          <HumText type="body" color={colors.amberText} style={styles.title}>
            {line}
          </HumText>
        </View>
      ))}
      {itemId !== null && onOpen ? (
        <WideButton
          tone="text"
          label={inboxCopy.openInReviewQueue}
          onPress={() => onOpen(itemId)}
        />
      ) : null}
    </View>
  );
}

function ClashBanner({
  table,
  review,
  onSettle,
}: {
  table: string;
  review: { fields: string[]; itemId: string | null };
  onSettle?: (itemId: string) => void;
}) {
  const { colors } = useShell();
  const { itemId } = review;
  return (
    <View
      accessibilityRole="alert"
      style={[styles.banner, { backgroundColor: colors.redlineBg }]}
    >
      <View style={styles.line}>
        <Icon name="alert" size={18} color={colors.redlineText} />
        <HumText type="body" color={colors.redlineText} style={styles.title}>
          {reviewTitle(table, review.fields)}
        </HumText>
      </View>
      {itemId !== null && onSettle ? (
        <WideButton
          tone="text"
          label={settleInInbox}
          onPress={() => onSettle(itemId)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { borderRadius: radius.lg, padding: spacing.md, gap: spacing.unit },
  line: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  title: { flex: 1, fontWeight: "600" },
});
