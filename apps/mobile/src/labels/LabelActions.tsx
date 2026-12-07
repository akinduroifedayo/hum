import type { LabelRecord } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { Icon, type IconName } from "../shell/icons";
import { screenMargin, touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { labelCopy as words } from "./copy.ts";
import { type OpenedLabel as Opened, openedLine } from "./lookup.ts";

export interface PhoneLabels {
  scan: () => void;
  editCode?: (record: LabelRecord) => void;
  opened?: Opened | null;
  dismissOpened?: () => void;
  print?: (records: readonly LabelRecord[]) => void;
}

export function LabelActions({
  labels,
  records,
  scan = true,
  mayEditCode = true,
}: {
  labels: PhoneLabels | undefined;
  records: readonly LabelRecord[] | null;
  scan?: boolean;
  mayEditCode?: boolean;
}) {
  const { colors, platform } = useShell();
  if (!labels) return null;
  const { print, editCode } = labels;
  const record = records?.[0];
  const button = (label: string, icon: IconName, onPress: () => void) => (
    <Press
      key={label}
      label={label}
      onPress={onPress}
      style={[
        styles.button,
        scan && styles.fit,
        {
          minHeight: touchTarget[platform].size,
          borderColor: colors.hairline,
          backgroundColor: colors.surface,
        },
      ]}
    >
      <Icon name={icon} color={colors.textPrimary} />
      <HumText
        type="body"
        color={colors.textPrimary}
        style={scan && styles.shrink}
      >
        {label}
      </HumText>
    </Press>
  );
  return (
    <View style={[styles.row, scan && styles.actions]}>
      {scan ? button(words.scan, "scan", labels.scan) : null}
      {mayEditCode && editCode && record && record.code !== null
        ? button(words.editCode, "pencil", () => editCode(record))
        : null}
      {print && records && records.length > 0
        ? button(
            records.length === 1 ? words.printOne : words.printMany,
            "share",
            () => print(records),
          )
        : null}
    </View>
  );
}

export function OpenedLabel({
  labels,
  kind,
  id,
}: {
  labels: PhoneLabels | undefined;
  kind: LabelRecord["kind"];
  id: string;
}) {
  const { colors } = useShell();
  const opened = labels?.opened;
  if (!opened || opened.record.kind !== kind || opened.record.id !== id)
    return null;
  return (
    <View style={[styles.banner, { backgroundColor: colors.surfaceSubtle }]}>
      <HumText type="meta" color={colors.textPrimary}>
        {openedLine(opened)}
      </HumText>
      <View style={styles.row}>
        <Press label={words.scanNext} onPress={labels.scan}>
          <HumText type="meta" color={colors.textPrimary}>
            {words.scanNext}
          </HumText>
        </Press>
        <Press label={words.dismiss} onPress={labels.dismissOpened}>
          <Icon name="close" color={colors.textSecondary} />
        </Press>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
  row: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  actions: { marginHorizontal: screenMargin },
  button: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  fit: { maxWidth: "100%" },
  shrink: { flexShrink: 1 },
});
