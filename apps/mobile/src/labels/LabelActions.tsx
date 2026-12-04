import type { LabelRecord } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { Icon, type IconName } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { labelCopy as words } from "./copy.ts";

export interface PhoneLabels {
  scan: () => void;
  editCode?: (record: LabelRecord) => void;
  opened?: { record: LabelRecord; offline: boolean } | null;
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
        {
          minHeight: touchTarget[platform].size,
          borderColor: colors.hairline,
          backgroundColor: colors.surface,
        },
      ]}
    >
      <Icon name={icon} color={colors.focus} />
      <HumText type="body" color={colors.focus}>
        {label}
      </HumText>
    </Press>
  );
  return (
    <View style={styles.row}>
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
        {opened.offline
          ? words.openedOffline
          : words.opened(opened.record.code)}
      </HumText>
      <View style={styles.row}>
        <Press label={words.scanNext} onPress={labels.scan}>
          <HumText type="meta" color={colors.focus}>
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
  button: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.md,
  },
});
