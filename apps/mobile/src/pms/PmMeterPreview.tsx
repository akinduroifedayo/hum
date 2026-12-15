import { t as sessionText } from "@hum/i18n/session";
import { type PmPreview, spokenText } from "@hum/session";
import { spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { Section } from "../asset-types/ui";
import { Footnote, Note } from "../auth/ui";
import { RowPill } from "../locations/LocationRow";
import { useSafeWidth } from "../shell/frame";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import { pmCopy } from "./copy.ts";
import { previewWaitText, triggerPreviewTable } from "./meter-text.ts";

/**
 * The setup's `Schedule preview` for a meter or combined trigger: one column
 * per trigger, `Likely first` on the earlier one. A time trigger's preview
 * (`ready`) stays the #518 rows, so this draws nothing for it.
 */
export function PmMeterPreview({
  preview,
  unit,
}: {
  preview: PmPreview;
  unit: string | null;
}) {
  const { fontScale } = useShell();
  const width = useSafeWidth();
  const stackLabel = width < 400 || fontScale >= largeTextScale;
  if (preview.kind === "none")
    return (
      <Footnote>
        {preview.why ? previewWaitText(preview.why) : pmCopy.previewNone}
      </Footnote>
    );
  if (preview.kind === "failed")
    return <Note tone="redline" icon="alert" body={pmCopy.previewFailed} />;
  if (preview.kind !== "triggers" || !unit) return null;
  const table = triggerPreviewTable(preview, unit);
  const columns = [table.time, table.meter].filter((c) => c !== null);
  return (
    <View style={styles.preview}>
      <Section title={pmCopy.preview}>
        <PreviewLine
          label=""
          values={columns.map((c) => c.label)}
          likely={columns.map((c) => c.likely)}
          stackLabel={stackLabel}
          strong
        />
        {table.rows.map((row) => (
          <PreviewLine
            key={row.label}
            label={row.label}
            values={row.time === null ? [row.meter] : [row.time, row.meter]}
            stackLabel={stackLabel}
          />
        ))}
        <PreviewLine
          label={table.following.label}
          values={[table.following.value]}
          stackLabel={stackLabel}
        />
        {table.current ? (
          <PreviewLine
            label={table.current.label}
            values={table.current.values}
            stackLabel={stackLabel}
          />
        ) : null}
      </Section>
      {table.current?.caption ? (
        <Footnote>{table.current.caption}</Footnote>
      ) : null}
      {table.outlook ? <Footnote>{table.outlook.text}</Footnote> : null}
      {table.notes.map((note) => (
        <Footnote key={note}>{note}</Footnote>
      ))}
      <Footnote>{table.tolerance}</Footnote>
    </View>
  );
}

function PreviewLine({
  label,
  values,
  likely,
  stackLabel,
  strong = false,
}: {
  label: string;
  values: string[];
  likely?: boolean[];
  stackLabel: boolean;
  strong?: boolean;
}) {
  const { colors } = useShell();
  return (
    <View
      accessible
      accessibilityLabel={spokenText(
        [
          label,
          ...values.map((v, i) =>
            likely?.[i]
              ? `${v}, ${sessionText("session.pm-meter.likelyFirst")}`
              : v,
          ),
        ]
          .filter(Boolean)
          .join(", "),
      )}
      style={[styles.line, stackLabel && styles.stacked]}
    >
      {label ? (
        <View style={stackLabel ? undefined : styles.label}>
          <HumText type="meta" color={colors.textSecondary}>
            {label}
          </HumText>
        </View>
      ) : stackLabel ? null : (
        <View style={styles.label} />
      )}
      <View style={[styles.values, !stackLabel && styles.inlineValues]}>
        {values.map((value, i) => (
          <View key={`${i}-${value}`} style={styles.cell}>
            <HumText
              type={strong ? "row-title" : "body"}
              mono={!strong}
              color={colors.textPrimary}
            >
              {value}
            </HumText>
            {likely?.[i] ? (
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
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  preview: { gap: spacing.sm },
  line: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  stacked: { flexDirection: "column" },
  label: { width: 96 },
  values: { flexDirection: "row", gap: spacing.sm },
  inlineValues: { flex: 1 },
  cell: { flex: 1, minWidth: 0, gap: 4 },
});
