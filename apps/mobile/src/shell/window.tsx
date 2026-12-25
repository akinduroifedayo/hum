import { createContext, useContext, useEffect, useState } from "react";
import { type ModalProps, Modal as NativeModal } from "react-native";
import { useShell } from "./ui";
import { type OpenWindow, windowsOver } from "./window-leave.ts";

/** The window what is drawn here stands in, null for the app's own. */
const InWindow = createContext<OpenWindow | null>(null);

/**
 * React Native's window, for every window in the app. On an iPhone it says
 * when it stands over another one: told to close the one below, the iPhone
 * closes this one instead, and leaves the other up with nothing in it.
 */
export function Modal({
  window,
  children,
  ...props
}: ModalProps & {
  /** Who it is, for a window that can be asked to leave (`useWindowLeave`). */
  window?: OpenWindow;
}) {
  const ios = useShell().platform === "ios";
  const [own] = useState<OpenWindow>(() => ({}));
  const self = window ?? own;
  const below = useContext(InWindow);
  const over = ios && props.visible !== false ? below : null;
  useEffect(() => {
    if (!over) return;
    windowsOver.set(self, over);
    return () => {
      windowsOver.delete(self);
    };
  }, [self, over]);
  return (
    <NativeModal {...props}>
      <InWindow.Provider value={self}>{children}</InWindow.Provider>
    </NativeModal>
  );
}
