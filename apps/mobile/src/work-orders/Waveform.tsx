import {
  playedBars,
  playedShare,
  seekPosition,
  spokenText,
  stepPosition,
  WAVEFORM_TRACK,
  waveformBars,
  waveformLabel,
  waveformValueText,
} from "@hum/session";
import { radius } from "@hum/tokens";
import { useState } from "react";
import { type GestureResponderEvent, StyleSheet, View } from "react-native";
import { useShell } from "../shell/ui";

/**
 * A recording's drawn waveform (#282, DESIGN.md › Recording waveform): its
 * 48 peaks as bars, played bars filled left to right by the audio clock,
 * or a flat track when it has none. Tap or drag anywhere to seek; VoiceOver
 * and TalkBack get an adjustable `Voice note` slider stepping 5 seconds.
 * No animation: the fill follows the clock.
 */
export function Waveform({
  peaks,
  durationMs,
  positionMs,
  loading,
  onSeek,
  onScrub,
}: {
  peaks: number[] | null;
  durationMs: number;
  positionMs: number;
  /** The audio is loading: the bars show at 45%. */
  loading: boolean;
  onSeek: (ms: number) => void;
  /** The time under the finger while dragging, then null when it lifts. */
  onScrub: (ms: number | null) => void;
}) {
  const { colors } = useShell();
  const [width, setWidth] = useState(0);
  const bars = waveformBars(peaks, width);
  const played = playedBars(bars.heights.length, positionMs, durationMs);
  const at = (e: GestureResponderEvent) =>
    seekPosition(e.nativeEvent.locationX, width, durationMs);
  const step = (direction: "forward" | "back") =>
    onSeek(stepPosition(positionMs, durationMs, direction));
  return (
    <View
      style={[styles.hit, loading && styles.loading]}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={spokenText(waveformLabel())}
      accessibilityValue={{ text: waveformValueText(positionMs, durationMs) }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === "increment") step("forward");
        if (e.nativeEvent.actionName === "decrement") step("back");
      }}
      onStartShouldSetResponder={() => !loading && durationMs > 0}
      onMoveShouldSetResponder={() => !loading && durationMs > 0}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => onScrub(at(e))}
      onResponderMove={(e) => onScrub(at(e))}
      onResponderRelease={(e) => {
        onScrub(null);
        onSeek(at(e));
      }}
      onResponderTerminate={() => onScrub(null)}
    >
      {bars.heights.length === 0 ? (
        <View
          style={[styles.flat, { backgroundColor: colors.textMuted }]}
          pointerEvents="none"
        >
          <View
            style={[
              styles.flatPlayed,
              {
                width: `${playedShare(positionMs, durationMs) * 100}%`,
                backgroundColor: colors.textPrimary,
              },
            ]}
          />
        </View>
      ) : (
        <View style={styles.track} pointerEvents="none">
          {bars.heights.map((height, i) => (
            <View
              key={i}
              style={{
                width: bars.width,
                height,
                borderRadius: radius.xs,
                backgroundColor:
                  i < played ? colors.textPrimary : colors.textMuted,
              }}
            />
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  hit: { flex: 1, minHeight: 44, justifyContent: "center" },
  loading: { opacity: 0.45 },
  track: {
    height: WAVEFORM_TRACK,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  flat: { height: 2, borderRadius: 1, overflow: "hidden" },
  flatPlayed: { height: 2 },
});
