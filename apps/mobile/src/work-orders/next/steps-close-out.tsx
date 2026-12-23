import { iconSize, nextPhoneSizes, spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { Icon } from "../../shell/icons";
import { HumText, Press, useNextShell } from "../../shell/ui";
import { Lane } from "./steps-kit";

/** What still stops Complete, named in the bar. The whole row opens it. */
export function BarGap({
  title,
  body,
  action,
  onPress,
}: {
  title: string;
  /** Everything missing, when `action` names only the first. */
  body?: string | null;
  action?: string | null;
  onPress?: () => void;
}) {
  const { colors, type, platform } = useNextShell();
  const row = [styles.gap, { minHeight: nextPhoneSizes.target[platform] }];
  const words = (
    <>
      <Lane
        icon="warning"
        color={colors.amberText}
        line={type.status.lineHeight}
      />
      <View style={styles.words}>
        <HumText
          type="body"
          text={type.status}
          tabular
          color={colors.textPrimary}
        >
          {title}
        </HumText>
        {body ? (
          <HumText
            type="meta"
            text={type.checkReason}
            color={colors.textSecondary}
          >
            {body}
          </HumText>
        ) : null}
        {action && onPress ? (
          <HumText type="body" text={type.status} color={colors.link}>
            {action}
          </HumText>
        ) : null}
      </View>
    </>
  );
  if (!action || !onPress) return <View style={row}>{words}</View>;
  return (
    <Press
      label={[title, body, action].filter(Boolean).join(". ")}
      onPress={onPress}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
      style={row}
    >
      {words}
      <Icon
        name="chevron-right"
        size={iconSize.small}
        color={colors.textSecondary}
      />
    </Press>
  );
}

const styles = StyleSheet.create({
  gap: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.unit,
    borderRadius: nextPhoneSizes.check.buttonRadius,
  },
  words: { flex: 1, gap: 2 },
});
