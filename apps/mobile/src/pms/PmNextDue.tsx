import { t as sessionText } from "@hum/i18n/session";
import { type PmDueView, type PmMeterNote, spokenText } from "@hum/session";
import { spacing } from "@hum/tokens";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Section } from "../asset-types/ui";
import { Footnote, Note } from "../auth/ui";
import { RowPill } from "../locations/LocationRow";
import { Icon } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import { pmCopy } from "./copy.ts";
import {
  checkText,
  type DueRowText,
  heldText,
  meterNoteText,
  nextDueFooter,
  nextDueRows,
} from "./meter-text.ts";

/**
 * `Next due` on a meter or combined PM's page (DESIGN.md, Next due on the PM
 * page): a row per trigger in `pmDueView`'s order, the line under them, and
 * the meter note. `children` is the page's `Open work order` row.
 */
export function PmNextDue({
  view,
  timeZone,
  openCode,
  note,
  noPoint,
  children,
}: {
  view: PmDueView;
  timeZone: string;
  /** The open work order's code, for `held` and the time-only footer. */
  openCode: string | null;
  /** The detail's `meter_note`, with the names it needs. */
  note: {
    note: PmMeterNote;
    meter: string;
    unit: string;
    pm: string;
  } | null;
  /** The row to show when there is no next due point: `After completion`, or why it ended. */
  noPoint: ReactNode;
  children?: ReactNode;
}) {
  const rows = nextDueRows(view, { timeZone });
  const footer = nextDueFooter(view, openCode);
  const held = heldText(view, openCode);
  const check = checkText(view);
  const shown = note && meterNoteText(note.note, { ...note, timeZone });
  return (
    <View style={styles.next}>
      {shown ? (
        <Note
          tone="neutral"
          icon="information"
          {...(shown.title ? { title: shown.title } : {})}
          body={shown.body}
        />
      ) : null}
      <Section {...(rows.length > 0 ? { title: pmCopy.nextDue } : {})}>
        {rows.length > 0
          ? rows.map((row) => <DueRow key={row.key} row={row} />)
          : noPoint}
        {children}
      </Section>
      {footer ? <Footnote>{footer}</Footnote> : null}
      {held ? <Footnote>{held}</Footnote> : null}
      {check ? (
        <Note
          tone="amber"
          icon="warning"
          title={check.title}
          body={check.body}
        />
      ) : null}
    </View>
  );
}

function DueRow({ row }: { row: DueRowText }) {
  const { colors } = useShell();
  return (
    <View
      accessible
      accessibilityLabel={spokenText(row.spoken)}
      style={styles.row}
    >
      <View style={styles.lane}>
        <Icon name={row.icon} size={20} color={colors.textSecondary} />
      </View>
      <View style={styles.fill}>
        <View style={styles.head}>
          <HumText type="body-large" mono color={colors.textPrimary}>
            {row.point}
          </HumText>
          {row.likely ? (
            <RowPill
              pill={{
                label: sessionText("session.pm-meter.likelyFirst"),
                tone: "slate",
                reason: null,
              }}
              fit
            />
          ) : null}
        </View>
        <HumText type="meta" color={colors.textSecondary}>
          {row.sub}
        </HumText>
        {row.bar ? <Bar used={row.bar.used} lead={row.bar.lead} /> : null}
        {row.caption ? (
          <HumText type="meta" color={colors.textSecondary}>
            {row.caption}
          </HumText>
        ) : null}
        {row.help ? (
          <HumText type="meta" color={colors.textMuted}>
            {row.help}
          </HumText>
        ) : null}
      </View>
    </View>
  );
}

/** Use since the cycle's start, with an ink tick at the lead point: a threshold, not a signal. */
function Bar({ used, lead }: { used: number; lead: number }) {
  const { colors } = useShell();
  return (
    <View style={[styles.track, { backgroundColor: colors.hairline }]}>
      <View
        style={[
          styles.used,
          {
            width: `${Math.round(used * 100)}%`,
            backgroundColor: colors.textSecondary,
          },
        ]}
      />
      <View style={styles.ticks}>
        <View style={{ width: `${Math.round(lead * 100)}%` }} />
        <View style={[styles.tick, { backgroundColor: colors.textPrimary }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  next: { gap: spacing.sm },
  row: {
    flexDirection: "row",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  lane: { paddingTop: 2 },
  fill: { flex: 1, gap: 4 },
  head: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  track: { height: 4, borderRadius: 2, marginVertical: 4 },
  used: { height: 4, borderRadius: 2 },
  ticks: {
    position: "absolute",
    left: 0,
    right: 0,
    top: -3,
    flexDirection: "row",
  },
  tick: { width: 2, height: 10 },
});
