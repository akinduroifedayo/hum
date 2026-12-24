import { t as sessionText } from "@hum/i18n/session";
import type { PmDueView, PmMeterNote } from "@hum/session";
import { spacing } from "@hum/tokens";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Section } from "../asset-types/ui";
import { Footnote, Note } from "../auth/ui";
import { pmCopy } from "./copy.ts";
import {
  checkText,
  heldText,
  meterNoteText,
  nextDueFooter,
  nextDueRows,
} from "./meter-text.ts";
import { PmFact } from "./PmFacts";

/**
 * A PM's facts in one card (DESIGN.md, Phones, A PM): `Next due` with a row
 * each for a date and a meter, in `pmDueView`'s order, then the page's
 * `Open work order` and `Last outcome` as `children`; the lines under it, and
 * the meter note.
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
          title={shown.title}
          body={shown.body}
        />
      ) : null}
      <Section>
        {rows.length > 0
          ? rows.map((row) => (
              <PmFact
                key={row.key}
                icon={row.icon}
                label={pmCopy.nextDue}
                value={row.point}
                quiet={
                  row.likely
                    ? sessionText("session.pm-meter.likelyFirst")
                    : null
                }
                lines={[row.sub, row.caption, row.help]}
                spoken={[pmCopy.nextDue, row.spoken].join(", ")}
              />
            ))
          : noPoint}
        {children}
      </Section>
      {footer ? <Footnote align="start">{footer}</Footnote> : null}
      {held ? <Footnote align="start">{held}</Footnote> : null}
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

const styles = StyleSheet.create({ next: { gap: spacing.sm } });
