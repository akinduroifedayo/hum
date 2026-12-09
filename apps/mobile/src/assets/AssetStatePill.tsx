import { type AssetState, assetStateLabels } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { Icon, type IconName } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";

/**
 * The asset state pill (DESIGN.md › Asset state pill): 26pt on phones, the
 * status radius, tray fill with a hairline, a 13px icon and the word. Every
 * state carries its own icon so the state never rests on the word alone.
 */
const stateIcon: Record<AssetState, IconName> = {
  in_service: "power",
  out_of_service: "pause-circle",
  in_storage: "cube",
  retired: "archive",
};

export function AssetStatePill({ state }: { state: AssetState }) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: colors.surfaceSubtle,
          borderColor: colors.hairline,
        },
      ]}
    >
      <Icon
        name={stateIcon[state]}
        size={13}
        strokeWidth={1.75}
        color={colors.textMuted}
      />
      <HumText
        type="meta"
        color={state === "retired" ? colors.textSecondary : colors.textPrimary}
      >
        {assetStateLabels[state]}
      </HumText>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    minHeight: 26,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
