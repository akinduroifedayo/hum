import type { LabelRecord } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { ActionButton } from "../shell/action-button";
import { Icon, type IconName } from "../shell/icons";
import { screenMargin } from "../shell/layout.ts";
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
  if (!labels) return null;
  const { print, editCode } = labels;
  const record = records?.[0];
  const button = (label: string, icon: IconName, onPress: () => void) => (
    <ActionButton
      key={label}
      tone="secondary"
      size="list"
      label={label}
      icon={icon}
      onPress={onPress}
      style={styles.fit}
    />
  );
  return (
    <View style={[styles.row, styles.actions]}>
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
  fit: { maxWidth: "100%" },
});
