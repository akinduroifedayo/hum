import type { ComponentProps, ReactNode } from "react";
import { useWindowDimensions, View, type ViewProps } from "react-native";
import {
  SafeAreaInsetsContext,
  SafeAreaProvider,
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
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
  modal,
  children,
}: {
  animationType?: "slide" | "fade" | "none";
  /** From `useWindowLeave`, for one that makes way for another. */
  modal?: Partial<ComponentProps<typeof Modal>>;
  onRequestClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal
      animationType={animationType}
      presentationStyle="fullScreen"
      onRequestClose={onRequestClose}
      {...modal}
    >
      {children}
    </Modal>
  );
}
