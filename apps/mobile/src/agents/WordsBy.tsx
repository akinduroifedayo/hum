import { type WordsBy as Program, spokenText, wordsByText } from "@hum/session";
import { iconSize, spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { Icon } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import { programIcon } from "./model.ts";

/**
 * After words a program wrote (#1475): its glyph and name, the kind read out.
 * Nothing after a person's words. It wraps and is never cut, so draw it
 * beside a clamped title, not inside it.
 */
export function WordsBy({
  by,
  color,
}: {
  by: Program | undefined;
  /** Quiet text's colour, where the ground isn't the usual one. */
  color?: string;
}) {
  const { colors, type } = useShell();
  if (!by) return null;
  const ink = color ?? colors.textSecondary;
  return (
    <View
      accessible
      accessibilityLabel={spokenText(wordsByText(by))}
      style={styles.wordsBy}
    >
      <Icon name={programIcon(by.kind)} size={iconSize.compact} color={ink} />
      <HumText type="body" text={type.rowMeta} color={ink} style={styles.name}>
        {by.agent_name}
      </HumText>
    </View>
  );
}

const styles = StyleSheet.create({
  wordsBy: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
  },
  name: { flexShrink: 1 },
});
