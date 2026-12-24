import { spokenText } from "@hum/session";
import { phoneSizes, spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { TextButton } from "../auth/ui";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import { closeOutCopy } from "./copy.ts";
import type { LivePreview } from "./live-transcript.ts";

const words = closeOutCopy.voice;

/** Body text is 15/20 here so the clip falls on whole lines. */
const LINE_HEIGHT = 20;

/**
 * The recessed live-transcript area above the time rows (#408, DESIGN.md
 * "Live transcript (#408)"). Newest words sit on the bottom line; older lines
 * leave over the top under a fade. It is not announced as words arrive (they
 * would talk over the person); a screen reader reads it when focused.
 */
export function LiveTranscript({
  preview,
  onOpenSettings,
}: {
  preview: LivePreview;
  onOpenSettings?: () => void;
}) {
  const { colors, fontScale } = useShell();
  const [, setTextHeight] = useState(0);
  if (preview.kind === "hidden") return null;
  const lines = fontScale >= largeTextScale ? 5 : 3;
  const maxHeight = lines * LINE_HEIGHT * Math.max(1, fontScale);
  const box = [
    styles.area,
    { backgroundColor: colors.surfaceSubtle, borderColor: colors.hairline },
  ];

  if (preview.kind !== "listening") {
    const line =
      preview.kind === "needs_connection"
        ? words.liveNeedsConnection
        : words.liveOff;
    return (
      <View style={box}>
        <HumText type="body" color={colors.textSecondary}>
          {line}
        </HumText>
        {preview.kind === "off" && preview.settings && onOpenSettings ? (
          <TextButton label={words.openSettings} onPress={onOpenSettings} />
        ) : null}
      </View>
    );
  }

  return (
    <View style={box}>
      <View
        accessible
        accessibilityLabel={spokenText(preview.text || words.livePreview)}
        style={[styles.words, { maxHeight }]}
      >
        <HumText
          type="body"
          color={colors.textPrimary}
          selectable={false}
          style={styles.text}
          onLayout={(e) => setTextHeight(e.nativeEvent.layout.height)}
        >
          {preview.text}
        </HumText>
      </View>
      <HumText type="meta" color={colors.textSecondary}>
        {words.livePreview}
      </HumText>
    </View>
  );
}

const styles = StyleSheet.create({
  area: {
    gap: spacing.sm,
    padding: spacing.md,
    borderWidth: 1,
    borderRadius: phoneSizes.check.buttonRadius,
  },
  // Text taller than the box is pushed up and clipped at the top, so the
  // newest line stays on the bottom; the fade shows only once it overflows.
  words: { justifyContent: "flex-end", overflow: "hidden" },
  text: { lineHeight: LINE_HEIGHT },
});
