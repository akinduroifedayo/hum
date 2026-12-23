import { iconSize, nextPhoneSizes, spacing } from "@hum/tokens";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Icon, type IconName } from "../../shell/icons";
import { largeTextScale } from "../../shell/layout.ts";
import type { Tone } from "../../shell/sync.ts";
import { HumText, Press, useNextShell } from "../../shell/ui";
import { StatusLine } from "./kit";

// The activity timeline and the file states in the new look. Use them only
// inside NextLook.

/**
 * One thing that happened. A change's icon and a person's circle share a
 * column, the words start on one line down the page, and the time ends on
 * another. At large text sizes the time goes under the name.
 */
export function TimelineRow({
  mark,
  icon,
  title,
  quiet,
  time,
  spoken,
  onPress,
  children,
}: {
  /** Drawn in place of `icon`; with neither, the words start at the edge. */
  mark?: ReactNode;
  icon?: IconName;
  title: string;
  /** Beside the title: the person's role. */
  quiet?: string | null;
  time: string;
  /** What a screen reader says for the whole row. Needed with `onPress`. */
  spoken?: string;
  onPress?: () => void;
  children?: ReactNode;
}) {
  const { colors, type, fontScale } = useNextShell();
  const large = fontScale >= largeTextScale;
  const content = (
    <>
      {mark || icon ? (
        <View
          style={[
            styles.mark,
            icon && !mark
              ? { height: type.rowTitle.lineHeight * fontScale }
              : null,
          ]}
        >
          {mark ?? (
            <Icon
              name={icon ?? "history"}
              size={iconSize.prominent}
              color={colors.textSecondary}
            />
          )}
        </View>
      ) : null}
      <View style={styles.words}>
        <View style={[styles.head, large && styles.headLarge]}>
          <HumText
            type="body-large"
            text={type.rowTitle}
            color={colors.textPrimary}
            style={large ? null : styles.fill}
          >
            {title}
            {quiet ? (
              <HumText
                type="body"
                text={type.rowMeta}
                color={colors.textSecondary}
              >
                {`  ${quiet}`}
              </HumText>
            ) : null}
          </HumText>
          <HumText
            type="body"
            text={type.rowMeta}
            tabular
            color={colors.textSecondary}
          >
            {time}
          </HumText>
        </View>
        {children}
      </View>
    </>
  );
  return onPress && spoken !== undefined ? (
    <Press
      label={spoken}
      onPress={onPress}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
      style={styles.row}
    >
      {content}
    </Press>
  ) : (
    <View style={styles.row}>{content}</View>
  );
}

const toneIcons: Record<Tone, IconName> = {
  amber: "clock",
  focus: "clock",
  clear: "check",
  redline: "alert",
  slate: "image-off",
};

/** A sync state in words with its icon, opening its reason when it has one. */
export function SyncState({
  label,
  tone,
  icon = toneIcons[tone],
  onPress,
}: {
  label: string;
  tone: Tone;
  icon?: IconName;
  onPress?: () => void;
}) {
  const { colors, platform } = useNextShell();
  const line = (
    <StatusLine
      size="row"
      icon={icon}
      label={label}
      color={
        {
          amber: colors.amberText,
          focus: colors.link,
          clear: colors.clearText,
          redline: colors.redlineText,
          slate: colors.textSecondary,
        }[tone]
      }
    />
  );
  if (!onPress) return line;
  return (
    <Press
      label={label}
      onPress={onPress}
      style={[styles.reason, { minHeight: nextPhoneSizes.target[platform] }]}
    >
      {line}
    </Press>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingHorizontal: nextPhoneSizes.panel.padding,
    paddingVertical: nextPhoneSizes.row.paddingVertical,
  },
  // As wide as the person's circle, so both marks share one column.
  mark: { width: 36, alignItems: "center", justifyContent: "center" },
  words: { flex: 1, gap: spacing.unit },
  head: { flexDirection: "row", alignItems: "baseline", gap: spacing.sm },
  headLarge: { flexDirection: "column", alignItems: "flex-start", gap: 2 },
  reason: { justifyContent: "center", alignSelf: "flex-start" },
});
