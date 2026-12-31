import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";
import { type ModalProps, Modal as NativeModal } from "react-native";
import {
  initialWindowMetrics,
  SafeAreaProvider,
} from "react-native-safe-area-context";
import { useShell } from "./ui";
import { type OpenWindow, windowsOver } from "./window-leave.ts";

/** A record page watches for any native window above it, including a child's sheet. */
const Cover = createContext<(child: OpenWindow, up: boolean) => void>(() => {});
/** The window what is drawn here stands in, null for the app's own. */
const InWindow = createContext<OpenWindow | null>(null);

/**
 * React Native's window, for every window in the app. On an iPhone it says
 * when it stands over another one: told to close the one below, the iPhone
 * closes this one instead, and leaves the other up with nothing in it. One
 * over the whole display measures its own status bar: a sheet or a `Screen` it
 * was opened from would hand it theirs, with no bar to keep clear of.
 */
export function Modal({
  window,
  measured = false,
  untilGone = false,
  children,
  ...props
}: ModalProps & {
  /**
   * It measures its own edges on Android too, for a task opened from a sheet:
   * Android draws it under the status bar, and the sheet hands it no top.
   */
  measured?: boolean;
  /** It is drawn until it has gone, and over the one below for as long. */
  untilGone?: boolean;
  /** Who it is, for a window that can be asked to leave (`useWindowLeave`). */
  window?: OpenWindow;
}) {
  const ios = useShell().platform === "ios";
  const [own] = useState<OpenWindow>(() => ({}));
  const self = window ?? own;
  const below = useContext(InWindow);
  const parent = useContext(Cover);

  const visible = props.visible !== false;
  useLayoutEffect(() => {
    if (!visible) return;
    parent(self, true);
    return () => {
      parent(self, false);
    };
  }, [parent, visible, self]);
  const over = ios && (visible || untilGone) ? below : null;
  useEffect(() => {
    if (!over) return;
    windowsOver.set(self, over);
    return () => {
      windowsOver.delete(self);
    };
  }, [self, over]);
  const whole =
    measured || (ios && /fullScreen/i.test(props.presentationStyle ?? ""));
  return (
    <NativeModal {...props}>
      <InWindow.Provider value={self}>
        {whole ? (
          <SafeAreaProvider initialMetrics={initialWindowMetrics}>
            {children}
          </SafeAreaProvider>
        ) : (
          children
        )}
      </InWindow.Provider>
    </NativeModal>
  );
}

/**
 * For a page drawn in the app's own window that was a window of its own: what
 * opens over it counts as over another one all the same.
 */
export function LayerWindow({ children }: { children: React.ReactNode }) {
  const [self] = useState<OpenWindow>(() => ({}));
  return <InWindow.Provider value={self}>{children}</InWindow.Provider>;
}

export function WindowCoverage({
  children,
  onCovered,
}: {
  children: React.ReactNode;
  onCovered: (up: boolean) => void;
}) {
  const [childrenUp] = useState(() => new Set<OpenWindow>());
  const cover = useCallback(
    (child: OpenWindow, up: boolean) => {
      if (up) childrenUp.add(child);
      else childrenUp.delete(child);
      onCovered(childrenUp.size > 0);
    },
    [childrenUp, onCovered],
  );

  return <Cover.Provider value={cover}>{children}</Cover.Provider>;
}
