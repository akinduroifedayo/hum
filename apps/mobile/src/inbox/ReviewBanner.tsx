import { spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { timeText } from "../audit/model.ts";
import { TextButton } from "../auth/ui";
import { HumText, useShell } from "../shell/ui";
import { Notice, Panel, PanelRow, StatusLine } from "../work-orders/blocks";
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
 * A record's `<Field> needs review` notices (DESIGN.md, On a record).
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
    <Notice
      icon="alert"
      color={colors.redlineText}
      title={inboxCopy.needsReview}
      body={inboxCopy.yourLateRejected(reason)}
    />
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
    <Panel>
      <PanelRow>
        <View accessible accessibilityLiveRegion="polite" style={styles.lines}>
          {lines.map((line) => (
            <StatusLine
              key={line}
              icon="timer"
              label={line}
              color={colors.amberText}
            />
          ))}
        </View>
      </PanelRow>
      {timeZone
        ? (late.cards ?? []).map((card) => (
            <LateEntry key={card.id} card={card} timeZone={timeZone} />
          ))
        : null}
      {itemId !== null && onOpen ? (
        <TextButton
          align="stretch"
          label={inboxCopy.openInReviewQueue}
          onPress={() => onOpen(itemId)}
        />
      ) : null}
    </Panel>
  );
}

function shownValue(value: unknown): string {
  if (value === null || value === undefined || value === "")
    return inboxCopy.none;
  if (typeof value !== "object") return String(value);
  return "text" in value
    ? String((value as { text: unknown }).text)
    : inboxCopy.none;
}

/**
 * One late entry under the work order's status (#153): why it waits, what
 * was entered, and the device's time apart from Hum's receipt.
 */
function LateEntry({ card, timeZone }: { card: LateCard; timeZone: string }) {
  const { colors, type } = useShell();
  const at = (iso: string) => timeText(iso, new Date(), timeZone);
  return (
    <PanelRow>
      <View style={styles.lines}>
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {lateReasonWords(card.why)}
        </HumText>
        {card.rows.map((row) => (
          <HumText
            key={row.field}
            type="body-large"
            text={type.fact}
            color={colors.textPrimary}
            // A field and its value wrap at any size; nothing is cut off.
            lines={{ normal: "wrap", large: "wrap" }}
          >
            {`${row.field}: ${shownValue(row.now)}`}
          </HumText>
        ))}
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {inboxCopy.lateBody(
            card.name ?? inboxCopy.someone,
            `${at(card.made.at)}${card.made.clockAhead ? ` · ${inboxCopy.clockAhead}` : ""}`,
            at(card.received),
            false,
          )}
        </HumText>
      </View>
    </PanelRow>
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
    <Notice
      icon="alert"
      color={colors.redlineText}
      title={reviewTitle(table, review.fields)}
      action={
        itemId !== null && onSettle ? (
          <TextButton
            align="start"
            label={settleInInbox}
            onPress={() => onSettle(itemId)}
          />
        ) : undefined
      }
    />
  );
}

const styles = StyleSheet.create({
  lines: { flex: 1, minWidth: 0, gap: spacing.unit },
});
