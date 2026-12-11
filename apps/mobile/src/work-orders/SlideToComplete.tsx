import { spokenText } from "@hum/session";
import { disabledOpacity, radius, spacing } from "@hum/tokens";
import { ImpactFeedbackStyle, impactAsync } from "expo-haptics";
import { useEffect, useState } from "react";
import { Keyboard, StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { landingOf } from "../shell/gestures.ts";
import { Icon } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { PinnedActionBar } from "../shell/pinned-bar";
import { HumText, Press, useShell } from "../shell/ui";
import { useTapGuard } from "../shell/use-tap-guard.ts";
import {
  type SlideState,
  slideOnThumb,
  slideProgressOf,
  slideReleaseOf,
  slideSizeOf,
  slideStateOf,
} from "./close-out-model.ts";
import { closeOutCopy as words } from "./copy.ts";

/**
 * The close-out sheet's pinned bar: slide to complete with `Complete with a
 * button` always under it (WCAG 2.5.7). `onComplete` answers whether it
 * completed; when it didn't, the thumb goes back. `missing` locks the slide
 * while a required field or step is missing; the button still runs and says
 * what's missing.
 */
export function CompleteBar({
  code,
  disabled,
  missing,
  onComplete,
  onButton,
}: {
  code: string;
  disabled: boolean;
  missing: boolean;
  onComplete: () => boolean;
  onButton: () => void;
}) {
  const { colors } = useShell();
  const keyboardUp = useKeyboardUp();
  const state = slideStateOf({ busy: disabled, missing, keyboardUp });
  // #824 G3: taps are ignored for 500ms after the slide's state changes.
  const guarded = useTapGuard(state);
  return (
    <PinnedActionBar style={styles.bar}>
      <SlideTrack
        code={code}
        state={state}
        guarded={guarded}
        onComplete={onComplete}
      />
      <Press
        label={words.completeButton}
        hint={words.completeA11y(code)}
        onPress={disabled || guarded ? undefined : onButton}
        state={{ disabled }}
        style={[styles.button, disabled && styles.disabled]}
      >
        <HumText
          type="body"
          color={colors.textPrimary}
          style={styles.underline}
        >
          {words.completeButton}
        </HumText>
      </Press>
    </PinnedActionBar>
  );
}

function useKeyboardUp(): boolean {
  const [up, setUp] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", () => setUp(true));
    const hidden = Keyboard.addListener("keyboardDidHide", () => setUp(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return up;
}

/**
 * #824 G3 (DESIGN.md › Phone gestures): the drag starts on the thumb and
 * moves only sideways, 1:1. Released past 82% it commits with one Medium
 * haptic; shorter, it springs back over 300ms with no bounce. Under Reduce
 * Motion the thumb still tracks 1:1 and both land with a 150ms fade.
 */
function SlideTrack({
  code,
  state,
  guarded,
  onComplete,
}: {
  code: string;
  state: SlideState;
  guarded: boolean;
  onComplete: () => boolean;
}) {
  const { colors, fontScale, reduceMotion } = useShell();
  const size = slideSizeOf(fontScale >= largeTextScale);
  const [width, setWidth] = useState(0);
  const travel = Math.max(0, width - size.thumbWidth - 2 * size.inset);
  const ready = state === "ready" && !guarded;
  const x = useSharedValue(0);
  const shown = useSharedValue(1);
  const start = useSharedValue(0);
  const onThumb = useSharedValue(false);

  const land = (to: number) => {
    "worklet";
    const landing = landingOf("snapBack", reduceMotion);
    if (landing.kind === "fade") {
      x.set(to);
      shown.set(0);
      shown.set(withTiming(1, { duration: landing.duration }));
    } else
      x.set(
        withSpring(to, {
          duration: landing.duration,
          dampingRatio: landing.dampingRatio,
          overshootClamping: landing.overshootClamping,
        }),
      );
  };
  const commit = () => {
    void impactAsync(ImpactFeedbackStyle.Medium).catch(() => {});
    if (!onComplete()) land(0);
  };

  const pan = usePanGesture({
    enabled: ready,
    // Sideways only: a vertical drag fails it and the sheet scrolls.
    activeOffsetX: [-spacing.sm, spacing.sm],
    failOffsetY: [-spacing.sm, spacing.sm],
    onBegin: (e) => {
      start.set(x.get());
      onThumb.set(slideOnThumb(e.x, x.get(), size));
    },
    onUpdate: (e) => {
      if (!onThumb.get()) return;
      x.set(
        slideProgressOf(start.get() + e.translationX, width, size) * travel,
      );
    },
    onDeactivate: (e) => {
      if (!onThumb.get()) return;
      onThumb.set(false);
      const release = e.canceled
        ? "back"
        : slideReleaseOf({
            onThumb: true,
            dx: start.get() + e.translationX,
            trackWidth: width,
            size,
          });
      if (release === "commit") {
        land(travel);
        scheduleOnRN(commit);
      } else land(0);
    },
  });
  const thumb = useAnimatedStyle(() => ({
    opacity: shown.get(),
    transform: [{ translateX: x.get() }],
  }));

  return (
    <GestureDetector gesture={pan}>
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={spokenText(words.completeA11y(code))}
        accessibilityHint={words.slideHint}
        accessibilityState={{ disabled: state !== "ready" }}
        accessibilityActions={[{ name: "activate" }]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === "activate" && ready) commit();
        }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={[
          styles.track,
          {
            minHeight: size.height,
            backgroundColor: colors.surfaceElevated,
            borderColor: colors.hairlineStrong,
          },
          state === "busy" && styles.disabled,
        ]}
      >
        {/* In the flow, so at 200% text the label wraps and the track grows
            rather than clipping it (#824 G3). */}
        <View
          style={[styles.label, { paddingLeft: size.thumbWidth + spacing.lg }]}
          pointerEvents="none"
        >
          <HumText
            type="body-large"
            color={colors.textSecondary}
            style={styles.strong}
          >
            {words.slide}
          </HumText>
        </View>
        <View
          pointerEvents="none"
          style={[
            styles.lane,
            { left: size.inset - 1 },
            state === "locked" && { opacity: disabledOpacity },
          ]}
        >
          <Animated.View
            style={[
              styles.thumb,
              {
                width: size.thumbWidth,
                height: size.thumbHeight,
                backgroundColor: colors.ctaPrimaryBg,
              },
              thumb,
            ]}
          >
            <View style={styles.arrow}>
              <Icon name="arrow-left" size={22} color={colors.ctaPrimaryFg} />
            </View>
          </Animated.View>
        </View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  bar: { gap: spacing.unit },
  track: {
    borderWidth: 1,
    borderRadius: radius.action,
    justifyContent: "center",
    overflow: "hidden",
  },
  label: {
    alignItems: "center",
    justifyContent: "center",
    paddingRight: spacing.lg,
    paddingVertical: spacing.sm,
  },
  // The thumb stays centred as the track grows with its label.
  lane: {
    position: "absolute",
    top: 0,
    bottom: 0,
    justifyContent: "center",
  },
  thumb: {
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  // The arrow is the glyph set's left arrow turned to point the way the thumb goes.
  arrow: { transform: [{ rotate: "180deg" }] },
  button: {
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  underline: { textDecorationLine: "underline", fontWeight: "500" },
  strong: { fontWeight: "600", textAlign: "center" },
  disabled: { opacity: 0.4 },
});
