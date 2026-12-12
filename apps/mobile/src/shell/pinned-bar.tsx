import { spacing } from "@hum/tokens";
import { BlurTargetView, BlurView } from "expo-blur";
import {
  type ComponentRef,
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Keyboard,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useBottomInset } from "./frame";
import { pinnedBar, pinnedBarSurface } from "./pinned-bar-surface.ts";
import { useShell } from "./ui";

/**
 * The one owner of expo-blur (biome.json): every phone pinned action bar is a
 * PinnedActionBar inside a PinnedBarScope, so the bar floats over the work
 * and scrolled rows pass under its fade and blur (DESIGN.md *Phone pinned
 * action bar*, #382).
 */
type Target = RefObject<ComponentRef<typeof View> | null>;
const BarScope = createContext<{ target: Target | null; keyboard: boolean }>({
  target: null,
  keyboard: false,
});

export function useKeyboardShown(): boolean {
  const { platform } = useShell();
  const ios = platform === "ios";
  const [shown, setShown] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const show = Keyboard.addListener(
      ios ? "keyboardWillShow" : "keyboardDidShow",
      () => setShown(true),
    );
    const hide = Keyboard.addListener(
      ios ? "keyboardWillHide" : "keyboardDidHide",
      () => setShown(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, [ios]);
  return shown;
}

/** Follows iOS Reduce Transparency; Android has no such setting. */
function useReduceTransparency(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceTransparencyEnabled().then((value) => {
      if (live) setEnabled(value);
    });
    const sub = AccessibilityInfo.addEventListener(
      "reduceTransparencyChanged",
      setEnabled,
    );
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return enabled;
}

/**
 * A screen's scrolling content with its pinned bar over the bottom. The
 * content sits in the blur target Android needs; `children` gets the
 * clearance its scroll end pads. With a keyboard, the dock takes up layout
 * space so native scroll-to-focus sees the actual unobstructed viewport.
 */
export function PinnedBarScope({
  bar,
  style,
  onBarHeight,
  children,
}: {
  /** A PinnedActionBar, or null when the screen has none right now. */
  bar: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Told the bar's height as it lays out: a sheet's first field (#824 G1). */
  onBarHeight?: (height: number) => void;
  children: (clearance: number | null) => ReactNode;
}) {
  const target: Target = useRef<ComponentRef<typeof View>>(null);
  const [height, setHeight] = useState(0);
  const keyboard = useKeyboardShown();
  const shown = bar !== null && bar !== undefined && bar !== false;
  // With no bar there's no layout to tell a sheet's first field the height.
  useEffect(() => {
    if (!shown) onBarHeight?.(0);
  }, [shown, onBarHeight]);
  return (
    <View style={[styles.fill, style]}>
      <BlurTargetView ref={target} style={styles.fill}>
        {children(shown && !keyboard ? height + pinnedBar.fade : null)}
      </BlurTargetView>
      {shown ? (
        <View
          style={keyboard ? undefined : styles.dock}
          onLayout={(e) => {
            setHeight(e.nativeEvent.layout.height);
            onBarHeight?.(e.nativeEvent.layout.height);
          }}
        >
          <BarScope.Provider value={{ target, keyboard }}>
            {bar}
          </BarScope.Provider>
        </View>
      ) : null}
    </View>
  );
}

/**
 * The bar itself: blur under the canvas at 88%, opaque with a hairline under
 * Reduced Transparency, the 36px fade above, padding 10px 16px plus the home
 * indicator. `background` is the page's own ground when it isn't the canvas.
 */
export function PinnedActionBar({
  background,
  style,
  children,
}: {
  background?: string;
  /** The content's layout: a column with an 8pt gap unless set. */
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const { colors, platform, scheme } = useShell();
  const bottomInset = useBottomInset();
  const { target, keyboard } = useContext(BarScope);
  const reduceTransparency = useReduceTransparency();
  const surface = pinnedBarSurface({
    platform,
    reduceTransparency,
    hasTarget: target !== null,
  });
  const ground = background ?? colors.canvas;
  const blur = !keyboard && surface === "blur";
  const top = blur ? pinnedBar.canvasOpacity : 1;
  return (
    <View
      style={[
        styles.bar,
        {
          paddingBottom: (keyboard ? 0 : bottomInset) + pinnedBar.paddingBottom,
        },
        blur
          ? null
          : {
              backgroundColor: ground,
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: colors.hairline,
            },
      ]}
    >
      {reduceTransparency || keyboard ? null : (
        <View
          pointerEvents="none"
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          style={styles.fade}
        >
          <Svg width="100%" height="100%">
            <Defs>
              <LinearGradient id="pinned-bar-fade" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={ground} stopOpacity="0" />
                <Stop offset="1" stopColor={ground} stopOpacity={top} />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#pinned-bar-fade)" />
          </Svg>
        </View>
      )}
      {blur ? (
        <>
          <BlurView
            pointerEvents="none"
            intensity={
              platform === "android"
                ? pinnedBar.androidBlurIntensity
                : pinnedBar.iosBlurIntensity
            }
            tint={scheme === "dark" ? "dark" : "light"}
            blurMethod="dimezisBlurView"
            blurTarget={target ?? undefined}
            style={StyleSheet.absoluteFill}
          />
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: ground, opacity: pinnedBar.canvasOpacity },
            ]}
          />
        </>
      ) : null}
      <View style={[styles.content, style]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  dock: { position: "absolute", left: 0, right: 0, bottom: 0 },
  bar: {
    paddingTop: pinnedBar.paddingTop,
    paddingHorizontal: pinnedBar.paddingHorizontal,
  },
  fade: {
    position: "absolute",
    left: 0,
    right: 0,
    top: -pinnedBar.fade,
    height: pinnedBar.fade,
  },
  content: { gap: spacing.sm },
});
