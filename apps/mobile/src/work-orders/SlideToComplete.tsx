import { radius, spacing } from "@hum/tokens";
import { NotificationFeedbackType, notificationAsync } from "expo-haptics";
import { useRef, useState } from "react";
import { Animated, Easing, PanResponder, StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import {
  slideCompletes,
  slideProgressOf,
  slideSizeOf,
} from "./close-out-model.ts";
import { closeOutCopy as words } from "./copy.ts";

/** DESIGN.md *Phone pinned action bar*: the fade above the opaque bar. */
const FADE = 36;
const SPRING_BACK_MS = 220;

/**
 * The close-out sheet's pinned bar: slide to complete with `Complete with a
 * button` always under it (WCAG 2.5.7), on an opaque canvas with a 36px
 * fade so scrolled rows never show through. `onComplete` answers whether it
 * completed; when it didn't, the thumb goes back.
 */
export function CompleteBar({
  code,
  disabled,
  onComplete,
  onButton,
}: {
  code: string;
  disabled: boolean;
  onComplete: () => boolean;
  onButton: () => void;
}) {
  const { colors, platform } = useShell();
  const bottomInset = useBottomInset();
  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: colors.canvas,
          paddingBottom: bottomInset + spacing.sm,
        },
      ]}
    >
      <View
        pointerEvents="none"
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        style={styles.fade}
      >
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id="close-out-fade" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.canvas} stopOpacity="0" />
              <Stop offset="1" stopColor={colors.canvas} stopOpacity="1" />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#close-out-fade)" />
        </Svg>
      </View>
      <SlideTrack code={code} disabled={disabled} onComplete={onComplete} />
      <Press
        label={
          platform === "android"
            ? `${words.completeButton}. ${words.completeA11y(code)}`
            : words.completeButton
        }
        onPress={disabled ? undefined : onButton}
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
    </View>
  );
}

function SlideTrack({
  code,
  disabled,
  onComplete,
}: {
  code: string;
  disabled: boolean;
  onComplete: () => boolean;
}) {
  const { colors, fontScale, reduceMotion } = useShell();
  const size = slideSizeOf(fontScale >= largeTextScale);
  const [width, setWidth] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  // The responder is made once; these keep what it reads current.
  const live = useRef({ width, size, disabled, reduceMotion, onComplete });
  live.current = { width, size, disabled, reduceMotion, onComplete };

  const back = () => {
    if (live.current.reduceMotion) x.setValue(0);
    else
      Animated.timing(x, {
        toValue: 0,
        duration: SPRING_BACK_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
  };
  const finish = () => {
    void notificationAsync(NotificationFeedbackType.Success).catch(() => {});
    if (!live.current.onComplete()) back();
  };
  const travel = Math.max(0, width - size.thumbWidth - 2 * size.inset);

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !live.current.disabled,
      onMoveShouldSetPanResponder: (_, g) =>
        !live.current.disabled && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => {
        const { width: w, size: s } = live.current;
        x.setValue(
          slideProgressOf(g.dx, w, s) * (w - s.thumbWidth - 2 * s.inset),
        );
      },
      onPanResponderRelease: (_, g) => {
        const { width: w, size: s } = live.current;
        const progress = slideProgressOf(g.dx, w, s);
        if (slideCompletes(progress)) {
          x.setValue(w - s.thumbWidth - 2 * s.inset);
          finish();
        } else back();
      },
      onPanResponderTerminate: () => back(),
    }),
  ).current;

  return (
    <View
      accessible
      accessibilityRole="button"
      accessibilityLabel={words.completeA11y(code)}
      accessibilityHint={words.slideHint}
      accessibilityState={{ disabled }}
      accessibilityActions={[{ name: "activate" }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === "activate" && !disabled) finish();
      }}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[
        styles.track,
        {
          height: size.height,
          backgroundColor: colors.surfaceElevated,
          borderColor: colors.hairlineStrong,
        },
        disabled && styles.disabled,
      ]}
      {...pan.panHandlers}
    >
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
      <Animated.View
        pointerEvents="none"
        style={[
          styles.thumb,
          {
            top: size.inset - 1,
            left: size.inset - 1,
            width: size.thumbWidth,
            height: size.thumbHeight,
            backgroundColor: colors.ctaPrimaryBg,
            transform: [
              {
                translateX: x.interpolate({
                  inputRange: [0, Math.max(1, travel)],
                  outputRange: [0, Math.max(1, travel)],
                  extrapolate: "clamp",
                }),
              },
            ],
          },
        ]}
      >
        <View style={styles.arrow}>
          <Icon name="arrow-left" size={22} color={colors.ctaPrimaryFg} />
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    paddingHorizontal: spacing.lg,
    paddingTop: 10,
    gap: spacing.unit,
  },
  fade: {
    position: "absolute",
    left: 0,
    right: 0,
    top: -FADE,
    height: FADE,
  },
  track: {
    borderWidth: 1,
    borderRadius: radius.action,
    justifyContent: "center",
    overflow: "hidden",
  },
  label: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    paddingRight: spacing.lg,
  },
  thumb: {
    position: "absolute",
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
  strong: { fontWeight: "600" },
  disabled: { opacity: 0.4 },
});
