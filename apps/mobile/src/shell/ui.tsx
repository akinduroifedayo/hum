import { spokenText } from "@hum/session";
import {
  type HumColors,
  type NativePlatform,
  type NativeTypeRole,
  nativeFontFamilies,
  nativeMonoFallback,
  nativeTextStyle,
  nativeTitleMaxScale,
  type PhoneTextStyle,
  type PhoneTypeRole,
  phoneType,
  type Scheme,
  spacing,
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
import { spokenLabel } from "./spoken.ts";
import type { ShellStatus } from "./sync.ts";
import { TextScaleCap, TextScaleOverride } from "./textScale.ts";

export interface Shell extends HumAppearance {
  platform: NativePlatform;
  fontScale: number;
  /** This platform's text styles (DESIGN.md *Phones*). */
  type: Readonly<Record<PhoneTypeRole, PhoneTextStyle>>;
}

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
        type: phoneType[platform],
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
  /** A phone text style, in place of the role's size and weight. */
  text?: PhoneTextStyle;
  color: string;
  /** The mono face, for a code or an ID only. */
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
  const { platform, fontScale } = useShell();
  const override = useContext(TextScaleOverride);
  const around = useContext(TextScaleCap);
  const base = text ?? nativeTextStyle(platform, type);
  const { accessibilityLabel, ...props } = rest;
  const limit = capScale(
    capScale(maxScale, around),
    nativeTitleMaxScale(platform, type),
  );
  const scale = override === null ? 1 : Math.min(override, limit ?? override);
  return (
    <Text
      // Android goes on speaking a label that is taken away, so a text that
      // loses its label is drawn as a new one.
      key={
        spokenLabel(accessibilityLabel, children) === undefined
          ? "plain"
          : "spoken"
      }
      allowFontScaling={override === null}
      maxFontSizeMultiplier={limit}
      style={[
        base,
        mono
          ? {
              fontFamily: nativeMonoFallback[platform],
              fontVariant: ["tabular-nums"],
            }
          : { fontFamily: nativeFontFamilies.sans },
        tabular && { fontVariant: ["tabular-nums"] },
        { color, fontSize: base.fontSize * scale },
        text && { lineHeight: text.lineHeight * scale },
        style,
      ]}
      {...props}
      accessibilityLabel={spokenLabel(accessibilityLabel, children)}
      numberOfLines={linesAt(lines, fontScale)}
    >
      {mono && typeof children === "string" ? unbroken(children) : children}
    </Text>
  );
}

/**
 * A file's own words, shown and read out exactly as written. HumText would
 * reword its arrows, dashes and line breaks for a screen reader (#1484).
 */
export function VerbatimText({
  color,
  zoom,
  style,
  onLayout,
  children,
}: {
  color: string;
  zoom: number;
  style?: StyleProp<TextStyle>;
  onLayout: () => void;
  children: string;
}) {
  const { platform } = useShell();
  const override = useContext(TextScaleOverride);
  const base = nativeTextStyle(platform, "body");
  return (
    <Text
      selectable
      onLayout={onLayout}
      allowFontScaling={override === null}
      style={[
        base,
        { color, fontSize: base.fontSize * (override ?? 1) * zoom },
        style,
      ]}
    >
      {/* Native tabs can have zero width. Spaces scale with the font and
          keep values separate in selections and screen-reader text too. */}
      {children.replaceAll("\t", "    ")}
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
  text?: PhoneTextStyle;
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
 * `root` on a main tab's root, `record` on a pushed page or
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
  const { colors, fontScale, type: roles } = useShell();
  const width = useSafeWidth() - margin * 2;
  const type = titleType(kind);
  const title = roles[kind === "root" ? "listTitle" : "recordTitle"];
  if (fontScale < largeTextScale)
    return (
      <HumText
        ref={ref}
        type={type}
        text={title}
        color={colors.textPrimary}
        accessibilityRole="header"
        textBreakStrategy="balanced"
        lineBreakStrategyIOS="standard"
        maxScale={maxScale}
        style={style}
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
          text={title}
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
  text,
  style,
  onWidth,
}: {
  words: readonly string[];
  type: NativeTypeRole;
  text?: PhoneTextStyle;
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
          text={text}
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
  text,
  style,
  stacks,
}: {
  labels: readonly string[];
  type: NativeTypeRole;
  text?: PhoneTextStyle;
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
        text={text}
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
  const { colors } = useShell();
  return (
    <HumText
      type="meta"
      mono
      color={colors.textSecondary}
      maxScale={recordTextMaxScale}
    >
      {code}
    </HumText>
  );
}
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
  onFocusChange,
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
  onFocusChange?: (focused: boolean) => void;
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
  const { motion, colors, reduceMotion } = useShell();
  // A row tints and a button scales, never both.
  const scales = !reduceMotion && !pressedStyle;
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
      onFocus={() => {
        setFocused(true);
        onFocusChange?.(true);
      }}
      onBlur={() => {
        setFocused(false);
        onFocusChange?.(false);
      }}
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
