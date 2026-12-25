import { type RefObject, useEffect, useRef, useState } from "react";
import { systemWindows } from "./system-window.ts";
import { useShell } from "./ui";

/** A window that can make way for another, as a `DetentSheetHandle` does. */
export interface WindowHandle {
  /**
   * Closes it, then runs `then` once it has gone. False: it has to stay, and
   * `then` never runs.
   */
  dismiss(then: () => void): boolean;
}

/** A window that is up, told from the others by identity. */
export type OpenWindow = object;

/**
 * An iPhone's windows that stand over another one, each with the one below
 * it. `Modal` in shell/window.tsx keeps it; on Android it stays empty.
 */
export const windowsOver = new Map<OpenWindow, OpenWindow>();

/**
 * Lets a window leave before another one opens: an iPhone refuses a window
 * over one that is still leaving, and never asks again. `modal` goes on the
 * window's `Modal`. Android opens another at any time. `leave` answers as
 * `dismiss` does: an iPhone's window stays while another stands over it, or
 * while one of the phone's own is up.
 */
export function useWindowLeave(onClose: () => void) {
  const ios = useShell().platform === "ios";
  const [window] = useState<OpenWindow>(() => ({}));
  const [away, setAway] = useState(false);
  const opens = useRef<(() => void) | null>(null);
  const gone = () => {
    setAway(false);
    onClose();
    opens.current?.();
  };
  return {
    modal: { visible: !away, onDismiss: gone, window },
    leave: (then: () => void) => {
      if (systemWindows.size > 0 || [...windowsOver.values()].includes(window))
        return false;
      opens.current = then;
      if (ios) setAway(true);
      else gone();
      return true;
    },
  };
}

/**
 * A pressed notification, once the window over the shell has made way for it.
 * A window that has to stay keeps its place, and `onStays` drops the press. So
 * does any window with another over it, or one of the phone's own: an iPhone
 * can't close both at once.
 */
export function useTapInTheClear<Tap>(
  tap: Tap | null,
  over: RefObject<WindowHandle | null>,
  onStays: () => void,
): Tap | null {
  const [clear, setClear] = useState<Tap | null>(null);
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const stacked = windowsOver.size + systemWindows.size > 0;
    if (!tap || (!over.current && !stacked)) setClear(tap);
    else if (!over.current?.dismiss(() => setLeft((n) => n + 1))) onStays();
  }, [tap, left]);
  return clear;
}
