import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useContext,
} from "react";
import { useWindowDimensions, View, type ViewProps } from "react-native";
import {
  type EdgeInsets,
  SafeAreaInsetsContext,
  SafeAreaProvider,
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { useShell } from "./ui";
import { Modal } from "./window";

/**
 * The one owner of the device's safe area (#234): nothing else imports
 * react-native-safe-area-context's insets (biome.json). A screen's frame pads
 * the status bar on itself, outside any scroll view, so content never scrolls
 * under an edge-to-edge status bar.
 */
export function Screen({
  style,
  children,
  ...rest
}: ViewProps & { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View {...rest} style={[style, { paddingTop: insets.top }]}>
      <SafeAreaInsetsContext.Provider value={{ ...insets, top: 0 }}>
        {children}
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

/** An iOS page sheet starts below the status bar, so bars inside it pad `top`. */
export function SheetInsets({
  top,
  children,
}: {
  top: number;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <SafeAreaInsetsContext.Provider value={{ ...insets, top }}>
      {children}
    </SafeAreaInsetsContext.Provider>
  );
}

/**
 * The status bar's height for a bar or layer pinned to the top edge outside
 * any scroll view (a bar, a toast, a menu's bounds); 0 inside `Screen`. Never
 * in a ScrollView's `contentContainerStyle` (test/safe-area.test.ts): wrap the
 * screen in `Screen` instead.
 */
export function useTopInset(): number {
  return useSafeAreaInsets().top;
}

/** The home indicator's or navigation bar's height: a scroll view's end, a footer, a FAB. */
export function useBottomInset(): number {
  return useSafeAreaInsets().bottom;
}

/** The window's width inside the side insets (a notch in landscape). */
export function useSafeWidth(): number {
  const { width } = useWindowDimensions();
  const { left, right } = useSafeAreaInsets();
  return width - left - right;
}

/** What the app's own window measures, which no frame inside it changes. */
const AppBars = createContext<EdgeInsets | null>(null);

/** Just inside the app's `SafeAreaProvider`: keeps its insets for `OwnInsets`. */
export function AppInsets({ children }: { children: ReactNode }) {
  return (
    <AppBars.Provider value={useSafeAreaInsets()}>{children}</AppBars.Provider>
  );
}

/**
 * Around a window that reads the insets it was opened with. On Android each
 * window covers both system bars, but a sheet it was opened from may have left
 * them out of what it holds (`AndroidModalFrame`), so it gets the app's. An
 * iPhone's sheets clear their own.
 */
export function OwnInsets({ children }: { children: ReactNode }) {
  const bars = useContext(AppBars);
  if (useShell().platform === "ios" || !bars) return children;
  return (
    <SafeAreaInsetsContext.Provider value={bars}>
      {children}
    </SafeAreaInsetsContext.Provider>
  );
}

/** An edge-to-edge Android modal has a window and insets of its own. */
export function AndroidModalFrame({
  children,
  style,
}: {
  children: ReactNode;
  style: ViewProps["style"];
}) {
  return (
    <SafeAreaProvider>
      <SafeAreaView style={[{ flex: 1 }, style]}>
        <SafeAreaInsetsContext.Provider
          value={{ top: 0, right: 0, bottom: 0, left: 0 }}
        >
          {children}
        </SafeAreaInsetsContext.Provider>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

/** A temporary edit or capture task can occupy the full display. */
export function FullScreenTask({
  onRequestClose,
  animationType = "slide",
  children,
  ...window
}: Pick<
  ComponentProps<typeof Modal>,
  "visible" | "onShow" | "onDismiss" | "measured" | "untilGone"
> & {
  animationType?: "slide" | "fade" | "none";
  onRequestClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal
      {...window}
      animationType={animationType}
      presentationStyle="fullScreen"
      onRequestClose={onRequestClose}
    >
      {children}
    </Modal>
  );
}
