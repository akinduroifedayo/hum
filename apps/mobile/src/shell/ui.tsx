import { spokenText } from "@hum/session";
import {
  type HumColors,
  type NativePlatform,
  type NativeTypeRole,
  type NextPhoneColors,
  type NextPhoneTextStyle,
  type NextPhoneTypeRole,
  nativeFontFamilies,
  nativeMonoFallback,
  nativeTextStyle,
  nativeTitleMaxScale,
  nextPhoneColors,
  nextPhoneType,
  type Scheme,
  spacing,
  themeForScheme,
} from "@hum/tokens";
import {
  createContext,
  type ReactNode,
  type Ref,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  type AccessibilityRole,
  type AccessibilityState,
  Animated,
  Easing,
  type HostInstance,
  Pressable,
  type StyleProp,
  StyleSheet,
  Text,
  type TextStyle,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import { type HumAppearance, useHumAppearance } from "../appearance";
import { labelWords, unbroken } from "../primitives.ts";
import { useSafeWidth } from "./frame";
import {
  capScale,
  type Lines,
  largeTextScale,
  linesAt,
  recordTextMaxScale,
  screenMargin,
  type TitleKind,
  titleType,
  titleWordFloor,
  titleWordMinScale,
} from "./layout.ts";
import { nextLookOn } from "./next-look.ts";
import { spokenLabel } from "./spoken.ts";
import type { ShellStatus } from "./sync.ts";
import { TextScaleOverride } from "./textScale.ts";

interface ShellBase extends HumAppearance {
  platform: NativePlatform;
  fontScale: number;
}

export interface TodayShell extends ShellBase {
  look: "today";
}

export interface NextShell extends ShellBase {
  look: "next";
  colors: NextPhoneColors;
}

/** Checking `look` for "next" also types `colors` as the wider set. */
export type Shell = TodayShell | NextShell;

export const ShellContext = createContext<Shell | null>(null);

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
      value={{
        ...appearance,
        platform,
        fontScale: override ?? fontScale,
        look: "today",
      }}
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

/**
 * The new look for what is inside it, or no change when this build leaves it
 * off. Where one place shows both looks in turn, change `on` and keep the
 * provider: adding or removing it would remount the screen and lose its state.
 */
export function NextLook({
  on = true,
  children,
}: {
  on?: boolean;
  children: ReactNode;
}) {
  const shell = useShell();
  if (!nextLookOn) return children;
  return (
    <ShellContext.Provider
      value={
        on
          ? { ...shell, look: "next", colors: nextPhoneColors(shell.scheme) }
          : shell
      }
    >
      {children}
    </ShellContext.Provider>
  );
}

/** Today's look again, for a screen opened from inside the new one. */
export function TodayLook({ children }: { children: ReactNode }) {
  const shell = useShell();
  if (!nextLookOn) return children;
  return (
    <ShellContext.Provider
      value={{
        ...shell,
        look: "today",
        colors: themeForScheme(shell.scheme),
      }}
    >
      {children}
    </ShellContext.Provider>
  );
}

/**
 * The shell for a screen that only the new look draws, with this platform's
 * text styles as `type`.
 */
export function useNextShell(): NextShell & {
  type: Readonly<Record<NextPhoneTypeRole, NextPhoneTextStyle>>;
} {
  const shell = useShell();
  if (shell.look !== "next") throw new Error("useNextShell outside NextLook");
  return { ...shell, type: nextPhoneType[shell.platform] };
}

const ShellStatusContext = createContext<ShellStatus | null>(null);

/**
 * The one sync status for the shell and every screen over it. SignedIn
 * supplies it once; bars read it, so no screen is handed a status to forget.
 */
export function ShellStatusProvider({
  status,
  children,
}: {
  status: ShellStatus;
  children: ReactNode;
}) {
  return (
    <ShellStatusContext.Provider value={status}>
      {children}
    </ShellStatusContext.Provider>
  );
}

export function useShellStatus(): ShellStatus {
  const status = useContext(ShellStatusContext);
  if (!status) throw new Error("useShellStatus outside ShellStatusProvider");
  return status;
}

export function inverse(colors: HumColors, scheme: Scheme) {
  return scheme === "dark"
    ? { bg: colors.textPrimary, fg: colors.canvas }
    : { bg: colors.inverseBg, fg: colors.textOnFill };
}

/**
 * A site code tile's fill and text. The current or last-opened site's tile is
 * obsidian in both themes, with a strong hairline in dark so it
 * holds on the sheet; any other sits one step above its surface (the tray in
 * light, a hairline-white tint with a hairline edge in dark).
 */
export function codeTile(colors: HumColors, scheme: Scheme, inverted: boolean) {
  const dark = scheme === "dark";
  if (inverted)
    return {
      style: {
        backgroundColor: colors.inverseBg,
        borderColor: dark ? colors.hairlineStrong : colors.inverseBg,
        borderWidth: StyleSheet.hairlineWidth,
      },
      fg: colors.textOnFill,
    };
  return {
    style: {
      backgroundColor: dark ? colors.hairline : colors.surfaceSubtle,
      borderColor: dark ? colors.hairline : "transparent",
      borderWidth: StyleSheet.hairlineWidth,
    },
    fg: colors.textPrimary,
  };
}

export function HumText({
  type,
  text,
  color,
  mono = false,
  tabular = false,
  maxScale,
  lines,
  style,
  children,
  ...rest
}: {
  type: NativeTypeRole;
  /** The new look's size and weight, in place of the role's. */
  text?: NextPhoneTextStyle;
  color: string;
  /** The mono face. In the new look only a code or an ID takes it. */
  mono?: boolean;
  /** Digits of one width, for figures that change in place. */
  tabular?: boolean;
  maxScale?: number;
  /** Omitted, the text wraps at every size. */
  lines?: Lines;
  style?: StyleProp<TextStyle>;
  children: ReactNode;
  numberOfLines?: "Use lines={{ normal, large }}: say what the clamp does at large text sizes (Lines in shell/layout.ts)";
} & Omit<
  React.ComponentProps<typeof Text>,
  "style" | "children" | "numberOfLines"
>) {
  const { platform, fontScale, look } = useShell();
  const next = look === "next";
  const override = useContext(TextScaleOverride);
  const base = text ?? nativeTextStyle(platform, type);
  const { accessibilityLabel, ...props } = rest;
  const limit = capScale(maxScale, nativeTitleMaxScale(platform, type));
  const scale = override === null ? 1 : Math.min(override, limit ?? override);
  return (
    <Text
      allowFontScaling={override === null}
      maxFontSizeMultiplier={limit}
      style={[
        base,
        mono && {
          fontFamily: nativeMonoFallback[platform],
          fontVariant: ["tabular-nums"],
        },
        next && !mono && { fontFamily: nativeFontFamilies.sans },
        tabular && { fontVariant: ["tabular-nums"] },
        { color, fontSize: base.fontSize * scale },
        text && { lineHeight: text.lineHeight * scale },
        style,
      ]}
      {...props}
      accessibilityLabel={spokenLabel(accessibilityLabel, children)}
      numberOfLines={linesAt(lines, fontScale)}
    >
      {next && mono && typeof children === "string"
        ? unbroken(children)
        : children}
    </Text>
  );
}

function TitleWord({
  word,
  type,
  text,
  width,
  maxScale,
}: {
  word: string;
  type: ReturnType<typeof titleType>;
  text?: NextPhoneTextStyle;
  width: number;
  maxScale: number;
}) {
  const { colors, fontScale } = useShell();
  const [needsWrap, setNeedsWrap] = useState(false);
  const floor = titleWordFloor(fontScale, maxScale);
  const oneLine = { normal: 1, large: 1 } as const;
  return (
    <View style={styles.titleWord}>
      <HumText
        type={type}
        text={text}
        color={colors.textPrimary}
        maxScale={floor}
        accessible={false}
        importantForAccessibility="no"
        style={[styles.titleMeasure, { width }]}
        onTextLayout={({ nativeEvent }) =>
          setNeedsWrap(nativeEvent.lines.length > 1)
        }
      >
        {word}
      </HumText>
      {needsWrap ? (
        <HumText
          type={type}
          text={text}
          color={colors.textPrimary}
          maxScale={floor}
          style={{ width }}
        >
          {word}
        </HumText>
      ) : (
        <HumText
          type={type}
          text={text}
          color={colors.textPrimary}
          maxScale={maxScale}
          lines={oneLine}
          adjustsFontSizeToFit
          minimumFontScale={titleWordMinScale}
        >
          {word}
        </HumText>
      )}
    </View>
  );
}

/**
 * A page's display title (#676, #821): its one header. `kind` sets its size:
 * `root` on a main tab's root over the wash, `record` on a pushed page or
 * record. Below `largeTextScale` it is one header text; from it each word is
 * its own unit that shrinks to fit (to `titleWordMinScale`) and wraps
 * mid-word only when even that overflows. `margin` is the title's inset from
 * each screen edge.
 */
export function LargeTitle({
  text,
  kind,
  maxScale = recordTextMaxScale,
  margin = screenMargin,
  style,
  ref,
}: {
  text: string;
  kind: TitleKind;
  maxScale?: number;
  margin?: number;
  style?: StyleProp<TextStyle>;
  /** The heading, for TalkBack's arrival focus (useArrivalFocus, #754). */
  ref?: Ref<HostInstance>;
}) {
  const { colors, fontScale, platform, look } = useShell();
  const width = useSafeWidth() - margin * 2;
  const type = titleType(kind);
  const next =
    look === "next"
      ? nextPhoneType[platform][kind === "root" ? "listTitle" : "recordTitle"]
      : undefined;
  if (fontScale < largeTextScale)
    return (
      <HumText
        ref={ref}
        type={type}
        text={next}
        color={colors.textPrimary}
        accessibilityRole="header"
        textBreakStrategy="balanced"
        lineBreakStrategyIOS="standard"
        maxScale={maxScale}
        style={[
          next
            ? undefined
            : kind === "root"
              ? platform === "ios"
                ? { fontSize: 34, lineHeight: 42, letterSpacing: -1.1 }
                : { fontSize: 26, lineHeight: 34, letterSpacing: -0.55 }
              : { letterSpacing: -0.6 },
          style,
        ]}
      >
        {text}
      </HumText>
    );
  return (
    <View
      ref={ref}
      accessible
      accessibilityRole="header"
      accessibilityLabel={spokenText(text)}
      style={[styles.titleWords, style]}
    >
      {[...text.matchAll(/\S+/g)].map(({ 0: word, index }) => (
        <TitleWord
          key={index}
          word={word}
          type={type}
          text={next}
          width={width}
          maxScale={maxScale}
        />
      ))}
    </View>
  );
}

/**
 * Each word in `words` drawn on one line out of sight, its width reported
 * once laid out (#803). The widest is what a segment must fit before its
 * label wraps mid-word. Hidden from screen readers and touches.
 */
export function WordWidths({
  words,
  type,
  style,
  onWidth,
}: {
  words: readonly string[];
  type: NativeTypeRole;
  style?: StyleProp<TextStyle>;
  onWidth: (word: string, width: number) => void;
}) {
  const { colors } = useShell();
  return (
    <View
      style={styles.wordsMeasure}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {words.map((word) => (
        <HumText
          key={word}
          type={type}
          color={colors.textPrimary}
          accessible={false}
          style={style}
          onLayout={({ nativeEvent }) =>
            onWidth(word, nativeEvent.layout.width)
          }
        >
          {word}
        </HumText>
      ))}
    </View>
  );
}

/**
 * Whether a row of segments labelled `labels` must stack so no word splits
 * (#803). Put `onTrackLayout` on the track and draw `measure` inside it.
 * Until both are measured the row shows as it is.
 */
export function useSegmentStack({
  labels,
  type,
  style,
  stacks,
}: {
  labels: readonly string[];
  type: NativeTypeRole;
  style?: StyleProp<TextStyle>;
  stacks: (track: number, widest: number) => boolean;
}) {
  const [track, setTrack] = useState(0);
  const [widths, setWidths] = useState<Readonly<Record<string, number>>>({});
  const words = [...new Set(labels.flatMap(labelWords))];
  const measured = words.every((word) => word in widths);
  const widest = measured
    ? Math.max(0, ...words.map((word) => widths[word] ?? 0))
    : 0;
  return {
    stacked: measured && stacks(track, widest),
    onTrackLayout: ({
      nativeEvent,
    }: {
      nativeEvent: { layout: { width: number } };
    }) => setTrack(nativeEvent.layout.width),
    measure: (
      <WordWidths
        words={words}
        type={type}
        style={style}
        onWidth={(word, width) =>
          setWidths((had) =>
            had[word] === width ? had : { ...had, [word]: width },
          )
        }
      />
    ),
  };
}

const styles = StyleSheet.create({
  wordsMeasure: {
    position: "absolute",
    left: 0,
    top: 0,
    // Wide enough that no measured word wraps.
    width: 10000,
    flexDirection: "row",
    alignItems: "flex-start",
    opacity: 0,
    pointerEvents: "none",
  },
  titleWords: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing.md },
  titleWord: { flexShrink: 1, maxWidth: "100%" },
  titleMeasure: { position: "absolute", opacity: 0, pointerEvents: "none" },
});

export function RecordTag({ code }: { code: string }) {
  const { colors, look } = useShell();
  return (
    <HumText
      type="meta"
      mono
      color={colors.textSecondary}
      maxScale={recordTextMaxScale}
      style={look !== "next" && recordTag.code}
    >
      {code}
    </HumText>
  );
}
const recordTag = StyleSheet.create({ code: { fontWeight: "600" } });
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const InertContext = createContext(false);

/**
 * Controls drawn only to be measured (#717): every `Press` inside is
 * disabled and unfocusable, so neither a tap, a keyboard nor a screen reader
 * can reach it. Pair it with a hidden, accessibility-hidden layer.
 */
export function Inert({ children }: { children: ReactNode }) {
  return <InertContext.Provider value>{children}</InertContext.Provider>;
}

export function Press({
  label,
  hint,
  role = "button",
  state,
  onPress,
  onLongPress,
  onPressIn,
  onPressOut,
  hitSlop,
  largeContentTitle,
  actions,
  style,
  pressedStyle,
  ref,
  children,
}: {
  label: string;
  hint?: string;
  role?: AccessibilityRole;
  state?: AccessibilityState;
  onPress?: () => void;
  onLongPress?: () => void;
  onPressIn?: () => void;
  onPressOut?: () => void;
  hitSlop?: number;
  largeContentTitle?: string;
  actions?: {
    list: { name: string; label: string }[];
    on: (name: string) => void;
  };
  style?: StyleProp<ViewStyle>;
  pressedStyle?: StyleProp<ViewStyle>;
  /** For moving screen reader focus to the button. */
  ref?: Ref<HostInstance>;
  children: ReactNode;
}) {
  const { motion, colors, reduceMotion, look } = useShell();
  // In the new look a row tints and a button scales, never both.
  const scales = !reduceMotion && !(look === "next" && pressedStyle);
  const [focused, setFocused] = useState(false);
  const inert = useContext(InertContext);
  const [pressed, setPressed] = useState(false);
  const scale = useRef(new Animated.Value(1)).current;
  const inactive =
    inert || (onPress === undefined && onLongPress === undefined);
  useEffect(() => {
    if (inactive || reduceMotion) {
      scale.stopAnimation();
      scale.setValue(1);
      setPressed(false);
    }
  }, [inactive, reduceMotion, scale]);
  const to = (value: number) =>
    Animated.timing(scale, {
      toValue: value,
      duration: motion.settle.press.enter,
      easing: Easing.bezier(0.23, 1, 0.32, 1),
      useNativeDriver: true,
    }).start();
  return (
    <AnimatedPressable
      ref={ref}
      accessibilityRole={role}
      accessibilityLabel={spokenText(label)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      accessibilityHint={hint}
      accessibilityState={inactive ? { ...state, disabled: true } : state}
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={inactive}
      focusable={inert ? false : undefined}
      accessible={inert ? false : undefined}
      onPressIn={() => {
        onPressIn?.();
        if (pressedStyle || reduceMotion) setPressed(true);
        if (scales) to(motion.pressScale);
      }}
      onPressOut={() => {
        onPressOut?.();
        if (pressedStyle || reduceMotion) setPressed(false);
        if (scales) to(1);
      }}
      hitSlop={hitSlop}
      accessibilityShowsLargeContentViewer={largeContentTitle !== undefined}
      accessibilityLargeContentTitle={largeContentTitle}
      accessibilityActions={actions?.list}
      onAccessibilityAction={
        actions ? (e) => actions.on(e.nativeEvent.actionName) : undefined
      }
      style={[
        style,
        pressed && (pressedStyle ?? { opacity: 0.76 }),
        focused && {
          outlineColor: colors.focusRing,
          outlineWidth: 2,
          outlineOffset: -2,
        },
        scales && { transform: [{ scale }] },
      ]}
    >
      {children}
    </AnimatedPressable>
  );
}
