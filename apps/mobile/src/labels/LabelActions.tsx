import type { LabelRecord } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { TextButton } from "../auth/ui";
import { ActionButton } from "../shell/action-button";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale, screenMargin, touchTarget } from "../shell/layout.ts";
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
      label={label}
      tone="secondary"
      size="list"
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
  const { colors, platform, fontScale, type } = useShell();
  const target = touchTarget[platform].size;
  const large = fontScale >= largeTextScale;
  const opened = labels?.opened;
  if (!opened || opened.record.kind !== kind || opened.record.id !== id)
    return null;
  return (
    <View
      style={[
        styles.opened,
        large && styles.openedStack,
        {
          backgroundColor: colors.surfaceElevated,
          borderColor: colors.hairline,
        },
      ]}
    >
      <HumText
        type="meta"
        text={type.rowMeta}
        color={colors.textPrimary}
        style={[styles.openedWords, large ? null : styles.fill]}
      >
        {openedLine(opened)}
      </HumText>
      <View style={styles.openedActions}>
        <TextButton label={words.scanNext} align="row" onPress={labels.scan} />
        <Press
          label={words.dismiss}
          onPress={labels.dismissOpened}
          style={[styles.dismiss, { width: target, height: target }]}
        >
          <Icon name="close" color={colors.textSecondary} />
        </Press>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  opened: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: screenMargin,
    paddingLeft: spacing.md,
    borderWidth: 1,
    borderRadius: radius.action,
  },
  openedStack: { flexDirection: "column", alignItems: "stretch" },
  openedWords: { paddingVertical: spacing.md },
  openedActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
  },
  dismiss: { alignItems: "center", justifyContent: "center" },
  fill: { flex: 1 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  actions: { marginHorizontal: screenMargin },
  fit: { maxWidth: "100%" },
});
