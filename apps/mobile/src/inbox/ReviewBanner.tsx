import { radius, spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { WideButton } from "../asset-types/ui";
import { Icon } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import { reviewTitle, settleInInbox } from "./copy.ts";

/**
 * A record's crimson `<Field> needs review` banner (DESIGN.md, On a record).
 * `Settle in Conflict Inbox` shows only for a person who may settle it.
 */
export function ReviewBanner({
  table,
  review,
  onSettle,
}: {
  table: string;
  review: { fields: string[]; itemId: string | null } | null;
  onSettle?: (itemId: string) => void;
}) {
  const { colors } = useShell();
  if (!review) return null;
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
