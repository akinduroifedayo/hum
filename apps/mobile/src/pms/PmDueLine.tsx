import { t as sessionText } from "@hum/i18n/session";
import type { PmDueView } from "@hum/session";
import { spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { RowPill } from "../locations/LocationRow";
import { Icon } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import { dueLine } from "./meter-text.ts";

/**
 * A meter or combined PM's due point in the phone PM list (DESIGN.md, PM
 * register): the earlier point with `Likely first`, the meter's forecast date,
 * the other point on its own line, and readings to check. Null on a time-only PM: the #518 line stays.
 */
export function PmDueLine({ view }: { view: PmDueView }) {
  const { colors } = useShell();
  const line = dueLine(view);
  if (!line) return null;
  const likely = line.likely ? (
    <RowPill
      pill={{
        label: sessionText("session.pm-meter.likelyFirst"),
        tone: "slate",
        reason: null,
      }}
      fit
    />
  ) : null;
  return (
    <View style={styles.due}>
      <View style={styles.head}>
        <HumText type="body" mono color={colors.textPrimary}>
          {line.lead}
        </HumText>
        {line.about ? null : likely}
      </View>
      {line.about ? (
        <View style={styles.head}>
          {likely}
          <HumText type="meta" color={colors.textSecondary}>
            {line.about}
          </HumText>
        </View>
      ) : null}
      {line.lines.map((text) => (
        <HumText key={text} type="meta" color={colors.textSecondary}>
          {text}
        </HumText>
      ))}
      {line.check ? (
        <View style={styles.head}>
          <Icon name="warning" size={14} color={colors.amberText} />
          <HumText type="meta" color={colors.amberText} style={styles.fill}>
            {line.check}
          </HumText>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  due: { gap: 2 },
  head: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.unit,
  },
  fill: { flex: 1 },
});
