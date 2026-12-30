import { t } from "@hum/i18n/mobile";
import { type FirstWeekSuggestion, spokenText } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useSyncExternalStore } from "react";
import { type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";
import { AiMark } from "../pms/drafts/ui";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { type FirstWeekWriting, suggestionLines } from "./suggestion.ts";

export interface Suggested {
  writing: FirstWeekWriting;
  timeZone: string;
  /** False once unsent work here can change what it says. */
  fits: (suggestion: FirstWeekSuggestion) => boolean;
  onOpen: (source: FirstWeekSuggestion["sources"][number]) => void;
}

/** Lines the words take on most phones, so the button below stays put. */
const WORD_LINES = 4;

/** The AI's words inside the next step, with links to what they count (#1522). */
export function StepSuggestion({
  suggested: { writing, timeZone, fits, onOpen },
  style,
}: {
  suggested: Suggested;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, type, fontScale, platform } = useShell();
  const shown = useSyncExternalStore(writing.subscribe, writing.current);
  if (shown === null) return null;
  const target = touchTarget[platform].size;
  const indent = fontScale >= largeTextScale ? null : styles.indent;
  if (shown === "waiting") {
    const line = type.rowMeta.lineHeight * fontScale;
    return (
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.bars,
          indent,
          { minHeight: line * (WORD_LINES + 1) + target },
          style,
        ]}
      >
        {(["95%", "60%"] as const).map((width) => (
          <View key={width} style={[styles.line, { height: line }]}>
            {/* The skeleton colour can't be seen on the next step's ground. */}
            <View
              style={[styles.bar, { width, backgroundColor: colors.surface }]}
            />
          </View>
        ))}
      </View>
    );
  }
  if (!fits(shown.suggestion)) return null;
  const label = t("mobile.firstWeek.suggestion.label");
  const { text, more, written } = suggestionLines(shown, {
    timeZone,
    now: Date.now(),
  });
  const quiet = (words: string) => (
    <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
      {words}
    </HumText>
  );
  return (
    <View style={[indent, style]}>
      <View
        accessible
        accessibilityLabel={spokenText(`${label}. ${text}`)}
        style={styles.words}
      >
        <AiMark label={label} />
        <HumText type="body" text={type.rowMeta} color={colors.textPrimary}>
          {text}
        </HumText>
      </View>
      <View style={styles.from}>
        {quiet(t("mobile.firstWeek.suggestion.from"))}
        {shown.suggestion.sources.map((source) => (
          <Press
            key={source.id}
            label={source.code}
            role="link"
            onPress={() => onOpen(source)}
            style={[styles.link, { minHeight: target, minWidth: target }]}
          >
            <HumText type="body" text={type.rowMeta} mono color={colors.link}>
              {source.code}
            </HumText>
          </Press>
        ))}
        {more ? quiet(more) : null}
      </View>
      {/* A line of its own: Android 15 cuts the time from a box sized to these
          words, as it can want a pixel more than React Native measured. */}
      {quiet(written)}
    </View>
  );
}

const styles = StyleSheet.create({
  // Under the step's words, past the 20 mark and its gap.
  indent: { marginLeft: 20 + spacing.md },
  bars: { gap: spacing.unit },
  line: { justifyContent: "center" },
  bar: { height: 12, borderRadius: radius.sm },
  words: { gap: spacing.unit },
  from: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.sm,
  },
  link: { justifyContent: "center" },
});
