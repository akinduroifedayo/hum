import { spacing } from "@hum/tokens";
import { BlurView } from "expo-blur";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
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
import {
  pinnedBar,
  pinnedBarClearance,
  pinnedBarSurface,
} from "./pinned-bar-surface.ts";
import { useShell } from "./ui";

/**
 * The one owner of expo-blur (biome.json): every phone pinned action bar is a
 * PinnedActionBar inside a PinnedBarScope, so the bar floats over the work
 * and scrolled rows pass under its fade and blur (DESIGN.md *Phone pinned
 * action bar*, #382).
 */
const BarScope = createContext({ keyboard: false });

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
 * A screen's scrolling content with its pinned bar over the bottom.
 * `children` gets the clearance its scroll end pads. With a keyboard, the dock
 * takes up layout space so native scroll-to-focus sees the actual unobstructed
 * viewport.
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
  /** Told the docked bar's height as it lays out, not the shorter one it has
   * over a keyboard: a sheet's first field (#824 G1). */
  onBarHeight?: (height: number) => void;
  children: (clearance: number | null) => ReactNode;
}) {
  const { look } = useShell();
  const [height, setHeight] = useState(0);
  const keyboard = useKeyboardShown();
  const shown = bar !== null && bar !== undefined && bar !== false;
  // With no bar there's no layout to tell a sheet's first field the height.
  useEffect(() => {
    if (!shown) onBarHeight?.(0);
  }, [shown, onBarHeight]);
  return (
    <View style={[styles.fill, style]}>
      <View style={styles.fill}>
        {children(shown && !keyboard ? pinnedBarClearance(height, look) : null)}
      </View>
      {shown ? (
        <View
          style={keyboard ? undefined : styles.dock}
          onLayout={(e) => {
            setHeight(e.nativeEvent.layout.height);
            if (!keyboard) onBarHeight?.(e.nativeEvent.layout.height);
          }}
        >
          <BarScope.Provider value={{ keyboard }}>{bar}</BarScope.Provider>
        </View>
      ) : null}
    </View>
  );
}

/**
 * The bar itself: blur under the canvas at 88%, opaque on Android, the 36px
 * fade above, padding 10px 16px plus the home indicator. Under Reduced
 * Transparency or over a keyboard it's opaque with a hairline for the fade.
 * `background` is the page's own ground when it isn't the canvas. The new look
 * is a solid sheet with a 1px line above, whatever the ground.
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
  const { colors, platform, scheme, look } = useShell();
  const next = look === "next";
  const bottomInset = useBottomInset();
  const { keyboard } = useContext(BarScope);
  const reduceTransparency = useReduceTransparency();
  const surface = pinnedBarSurface({ platform, reduceTransparency, look });
  const ground = next ? colors.surface : (background ?? colors.canvas);
  const blur = !keyboard && surface === "blur";
  const fades = !reduceTransparency && !keyboard && !next;
  const top = blur ? pinnedBar.canvasOpacity : 1;
  return (
    <View
      style={[
        styles.bar,
        {
          paddingBottom: (keyboard ? 0 : bottomInset) + pinnedBar.paddingBottom,
        },
        blur ? null : { backgroundColor: ground },
        fades
          ? null
          : {
              borderTopWidth: next ? 1 : StyleSheet.hairlineWidth,
              borderTopColor: colors.hairline,
            },
      ]}
    >
      {fades ? (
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
      ) : null}
      {blur ? (
        <>
          <BlurView
            pointerEvents="none"
            intensity={pinnedBar.blurIntensity}
            tint={scheme === "dark" ? "dark" : "light"}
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
