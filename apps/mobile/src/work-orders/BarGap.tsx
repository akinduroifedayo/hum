import { iconSize, phoneSizes, spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { Icon } from "../shell/icons";
import { recordTextMaxScale } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { Lane } from "./step-blocks";

/**
 * What still stops Complete. The whole row opens it. It stands in the bar, or
 * on Close out's page at large text; its words stop at 2× as the bar's do.
 */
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
  const { colors, type, platform, fontScale } = useShell();
  const row = [styles.gap, { minHeight: phoneSizes.target[platform] }];
  const words = (
    <>
      <Lane
        icon="warning"
        color={colors.amberText}
        line={
          type.status.lineHeight * Math.min(1, recordTextMaxScale / fontScale)
        }
      />
      <View style={styles.words}>
        <HumText
          type="body"
          text={type.status}
          maxScale={recordTextMaxScale}
          tabular
          color={colors.textPrimary}
        >
          {title}
        </HumText>
        {body ? (
          <HumText
            type="meta"
            text={type.checkReason}
            maxScale={recordTextMaxScale}
            color={colors.textSecondary}
          >
            {body}
          </HumText>
        ) : null}
        {action && onPress ? (
          <HumText
            type="body"
            text={type.status}
            maxScale={recordTextMaxScale}
            color={colors.link}
          >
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
    borderRadius: phoneSizes.check.buttonRadius,
  },
  words: { flex: 1, gap: 2 },
});
