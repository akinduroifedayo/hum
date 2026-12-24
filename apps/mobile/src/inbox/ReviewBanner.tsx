import { radius, spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { timeText } from "../audit/model.ts";
import { TextButton } from "../auth/ui";
import { Icon } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import {
  inboxCopy,
  lateReasonWords,
  reviewTitle,
  settleInInbox,
} from "./copy.ts";
import type { LateCard } from "./model.ts";

export interface LateOnRecord {
  open: number;
  itemId: string | null;
  rejected: string | null;
  /** The open entries this person may read (#153); absent on records that list none. */
  cards?: LateCard[];
  /** How many of the open entries are counts awaiting approval, so not late. */
  held?: number;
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
  timeZone,
}: {
  table: string;
  review: { fields: string[]; itemId: string | null } | null;
  late?: LateOnRecord | null;
  onSettle?: (itemId: string) => void;
  /** The site's: with it, each open late entry shows as a card (#153). */
  timeZone?: string;
}) {
  return (
    <>
      {review ? (
        <ClashBanner table={table} review={review} onSettle={onSettle} />
      ) : null}
      {late && late.open > 0 ? (
        <LateBanner late={late} onOpen={onSettle} timeZone={timeZone} />
      ) : null}
      {late?.rejected ? <RejectedEntry reason={late.rejected} /> : null}
    </>
  );
}

function RejectedEntry({ reason }: { reason: string }) {
  const { colors } = useShell();
  return (
    <View
      accessibilityRole="alert"
      style={[styles.banner, { backgroundColor: colors.redlineBg }]}
    >
      <View style={styles.line}>
        <Icon name="alert" size={18} color={colors.redlineText} />
        <HumText type="body" color={colors.redlineText} style={styles.title}>
          {inboxCopy.needsReview}
        </HumText>
      </View>
      <HumText type="body" color={colors.textPrimary}>
        {inboxCopy.yourLateRejected(reason)}
      </HumText>
    </View>
  );
}

function LateBanner({
  late,
  onOpen,
  timeZone,
}: {
  late: LateOnRecord;
  onOpen?: (itemId: string) => void;
  timeZone?: string;
}) {
  const { colors } = useShell();
  const { itemId, held = 0 } = late;
  const lateOpen = late.open - held;
  const lines = [
    lateOpen === 0
      ? null
      : lateOpen === 1
        ? inboxCopy.lateWaiting
        : inboxCopy.lateWaitingMany(lateOpen),
    held > 0 ? inboxCopy.awaitingApproval : null,
  ].filter((line): line is string => line !== null);
  return (
    <View
      accessibilityRole="alert"
      style={[styles.banner, { backgroundColor: colors.amberBg }]}
    >
      {lines.map((line) => (
        <View key={line} style={styles.line}>
          <Icon name="timer" size={18} color={colors.amberText} />
          <HumText type="body" color={colors.amberText} style={styles.title}>
            {line}
          </HumText>
        </View>
      ))}
      {timeZone
        ? (late.cards ?? []).map((card) => (
            <LateEntryCard key={card.id} card={card} timeZone={timeZone} />
          ))
        : null}
      {itemId !== null && onOpen ? (
        <TextButton
          align="stretch"
          label={inboxCopy.openInReviewQueue}
          onPress={() => onOpen(itemId)}
        />
      ) : null}
    </View>
  );
}

const shownValue = (value: unknown): string =>
  value === null || value === undefined || value === ""
    ? inboxCopy.none
    : typeof value === "object"
      ? "text" in value
        ? String((value as { text: unknown }).text)
        : inboxCopy.none
      : String(value);

/**
 * One late entry under the work order's status (#153): why it waits, what
 * was entered, and the device's time apart from Hum's receipt.
 */
function LateEntryCard({
  card,
  timeZone,
}: {
  card: LateCard;
  timeZone: string;
}) {
  const { colors } = useShell();
  const at = (iso: string) => timeText(iso, new Date(), timeZone);
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      <HumText type="meta" color={colors.textSecondary}>
        {lateReasonWords(card.why)}
      </HumText>
      {card.rows.map((row) => (
        <HumText
          key={row.field}
          type="body"
          color={colors.textPrimary}
          // A field and its value wrap at any size; nothing is cut off.
          lines={{ normal: "wrap", large: "wrap" }}
        >
          {`${row.field}: ${shownValue(row.now)}`}
        </HumText>
      ))}
      <HumText type="meta" color={colors.textMuted}>
        {inboxCopy.lateBody(
          card.name ?? inboxCopy.someone,
          `${at(card.made.at)}${card.made.clockAhead ? ` · ${inboxCopy.clockAhead}` : ""}`,
          at(card.received),
          false,
        )}
      </HumText>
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
        <TextButton
          align="stretch"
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
  card: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.sm,
    gap: spacing.unit,
  },
});
