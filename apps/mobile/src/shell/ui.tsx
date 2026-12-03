import {
  type HumColors,
  type NativePlatform,
  type NativeTypeRole,
  nativeMonoFallback,
  nativeTextStyle,
  type Scheme,
} from "@hum/tokens";
import { createContext, type ReactNode, useContext, useRef } from "react";
import {
  type AccessibilityRole,
  type AccessibilityState,
  Animated,
  Pressable,
  type StyleProp,
  Text,
  type TextStyle,
  useWindowDimensions,
  type ViewStyle,
} from "react-native";
import { type HumAppearance, useHumAppearance } from "../appearance";
import { TextScaleOverride } from "./textScale.ts";

export interface Shell extends HumAppearance {
  platform: NativePlatform;
  fontScale: number;
}

const ShellContext = createContext<Shell | null>(null);

export function ShellProvider({
  platform,
  children,
}: {
  platform: NativePlatform;
  children: ReactNode;
}) {
  const appearance = useHumAppearance();
  const override = useContext(TextScaleOverride);
  const { fontScale } = useWindowDimensions();
  return (
    <ShellContext.Provider
      value={{ ...appearance, platform, fontScale: override ?? fontScale }}
    >
      {children}
    </ShellContext.Provider>
  );
}

export function useShell(): Shell {
  const shell = useContext(ShellContext);
  if (!shell) throw new Error("useShell outside ShellProvider");
  return shell;
}

export function inverse(colors: HumColors, scheme: Scheme) {
  return scheme === "dark"
    ? { bg: colors.textPrimary, fg: colors.canvas }
    : { bg: colors.dock, fg: colors.ctaPrimaryFg };
}

export function HumText({
  type,
  color,
  mono = false,
  maxScale,
  style,
  children,
  ...rest
}: {
  type: NativeTypeRole;
  color: string;
  mono?: boolean;
  maxScale?: number;
  style?: StyleProp<TextStyle>;
  children: ReactNode;
} & Omit<React.ComponentProps<typeof Text>, "style" | "children">) {
  const { platform } = useShell();
  const override = useContext(TextScaleOverride);
  const base = nativeTextStyle(platform, type);
  const scale =
    override === null ? 1 : Math.min(override, maxScale ?? override);
  return (
    <Text
      allowFontScaling={override === null}
      maxFontSizeMultiplier={maxScale}
      style={[
        base,
        mono && {
          fontFamily: nativeMonoFallback[platform],
          fontVariant: ["tabular-nums"],
        },
        { color, fontSize: base.fontSize * scale },
        style,
      ]}
      {...rest}
    >
      {children}
    </Text>
  );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function Press({
  label,
  hint,
  role = "button",
  state,
  onPress,
  hitSlop,
  largeContentTitle,
  style,
  children,
}: {
  label: string;
  hint?: string;
  role?: AccessibilityRole;
  state?: AccessibilityState;
  onPress?: () => void;
  hitSlop?: number;
  largeContentTitle?: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const { motion } = useShell();
  const scale = useRef(new Animated.Value(1)).current;
  const to = (value: number) =>
    Animated.timing(scale, {
      toValue: value,
      duration: motion.pressDuration,
      useNativeDriver: true,
    }).start();
  return (
    <AnimatedPressable
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={state}
      onPress={onPress}
      disabled={onPress === undefined}
      onPressIn={() => to(motion.pressScale)}
      onPressOut={() => to(1)}
      hitSlop={hitSlop}
      accessibilityShowsLargeContentViewer={largeContentTitle !== undefined}
      accessibilityLargeContentTitle={largeContentTitle}
      style={[style, { transform: [{ scale }] }]}
    >
      {children}
    </AnimatedPressable>
  );
}
