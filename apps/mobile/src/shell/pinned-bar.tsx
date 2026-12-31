import { spacing } from "@hum/tokens";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  Keyboard,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import { useBottomInset } from "./frame";
import { recordTextMaxScale, screenMargin } from "./layout.ts";
import { pinnedBar, pinnedBarClearance } from "./pinned-bar-surface.ts";
import { TextScaleCap } from "./textScale.ts";
import { useShell } from "./ui";

/**
 * Every phone pinned action bar is a PinnedActionBar inside a PinnedBarScope,
 * so the page scrolls under the bar and its last row still clears it
 * (DESIGN.md *Phone pinned action bar* and *Phones*, #382). Home's `Save` is
 * the one outside a scope: it is over the tabs, so the shell docks it.
 */
const BarScope = createContext({ keyboard: false });

/** Told the height of a page's own bar where it stands in place of the tabs,
 * so the shell keeps its messages above it. */
export const BarInPlaceOfTabs = createContext<(height: number) => void>(
  () => {},
);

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

/**
 * A screen's scrolling content with its pinned bar over the bottom.
 * `children` gets the clearance its scroll end pads, null where nothing docked
 * covers it. With a keyboard, the dock takes up layout space so native
 * scroll-to-focus sees the actual unobstructed viewport.
 */
export function PinnedBarScope({
  bar,
  style,
  onBarHeight,
  notice,
  children,
}: {
  /** A PinnedActionBar, or null when the screen has none right now. */
  bar: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Told the docked bar's height as it lays out, not the shorter one it has
   * over a keyboard: a sheet's first field (#824 G1). */
  onBarHeight?: (height: number) => void;
  /**
   * A message over the page, or null while there is none. It is stacked on the
   * bar rather than placed by the bar's height, which isn't known until after
   * the page is first painted: so it clears this page's own bar in every frame
   * (#1725).
   */
  notice?: ReactNode;
  children: (clearance: number | null) => ReactNode;
}) {
  // Null until a bar has laid out: the page keeps its own end till then, so a
  // bar that comes up doesn't pull a page that is read to its end back down.
  const [height, setHeight] = useState<number | null>(null);
  const keyboard = useKeyboardShown();
  const shown = bar !== null && bar !== undefined && bar !== false;
  // With no bar there's no layout to tell a sheet's first field the height.
  useEffect(() => {
    if (!shown) onBarHeight?.(0);
  }, [shown, onBarHeight]);
  const dock = keyboard ? undefined : styles.dock;
  const docked = shown ? (
    <View
      style={notice === undefined ? dock : undefined}
      onLayout={(e) => {
        setHeight(e.nativeEvent.layout.height);
        if (!keyboard) onBarHeight?.(e.nativeEvent.layout.height);
      }}
    >
      <BarScope.Provider value={{ keyboard }}>{bar}</BarScope.Provider>
    </View>
  ) : null;
  return (
    <View style={[styles.fill, style]}>
      <View style={styles.fill}>
        {children(
          shown && !keyboard && height !== null
            ? pinnedBarClearance(height)
            : null,
        )}
      </View>
      {notice === undefined ? (
        docked
      ) : docked || notice ? (
        <View pointerEvents="box-none" style={dock}>
          {notice ? (
            <NoticeOverBar overBar={shown} keyboard={keyboard}>
              {notice}
            </NoticeOverBar>
          ) : null}
          {docked}
        </View>
      ) : null}
    </View>
  );
}

/** The message, clear of the bar or, with none, of the page's end. */
function NoticeOverBar({
  overBar,
  keyboard,
  children,
}: {
  overBar: boolean;
  keyboard: boolean;
  children: ReactNode;
}) {
  const bottomInset = useBottomInset();
  const end = (keyboard ? 0 : bottomInset) + spacing.lg;
  return (
    <View
      pointerEvents="box-none"
      style={[styles.notice, { marginBottom: overBar ? pinnedBar.gap : end }]}
    >
      {children}
    </View>
  );
}

/**
 * The bar itself: a solid sheet with a 1px line above, whatever the page's
 * ground, padded by 10px 16px plus the home indicator. Its text stops at 200%,
 * so the bar leaves the page in view at the largest sizes.
 */
export function PinnedActionBar({
  style,
  inset,
  children,
}: {
  /** The content's layout: a column with an 8pt gap unless set. */
  style?: StyleProp<ViewStyle>;
  /** What the bar's end lies under, where that isn't the home indicator. */
  inset?: number | undefined;
  children: ReactNode;
}) {
  const { colors } = useShell();
  const bottomInset = useBottomInset();
  const { keyboard } = useContext(BarScope);
  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: colors.surface,
          borderTopColor: colors.hairline,
          paddingBottom:
            (keyboard ? 0 : (inset ?? bottomInset)) + pinnedBar.paddingBottom,
        },
      ]}
    >
      <TextScaleCap.Provider value={recordTextMaxScale}>
        <View style={[styles.content, style]}>{children}</View>
      </TextScaleCap.Provider>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  dock: { position: "absolute", left: 0, right: 0, bottom: 0 },
  notice: { marginHorizontal: screenMargin },
  bar: {
    paddingTop: pinnedBar.paddingTop,
    paddingHorizontal: pinnedBar.paddingHorizontal,
    borderTopWidth: 1,
  },
  content: { gap: spacing.sm },
});
