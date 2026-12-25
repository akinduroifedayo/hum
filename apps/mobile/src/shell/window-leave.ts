import { type RefObject, useEffect, useRef, useState } from "react";
import { useShell } from "./ui";

/** A window that can make way for another, as a `DetentSheetHandle` does. */
export interface WindowHandle {
  /**
   * Closes it, then runs `then` once it has gone. False: it has to stay, and
   * `then` never runs.
   */
  dismiss(then: () => void): boolean;
}

/** The sheets open now that can stand over a window. */
const sheetsOver = new Set<object>();

/**
 * Says a sheet is open over a window. An iPhone told to close that window
 * closes the sheet instead, and leaves the window up with nothing in it.
 */
export function useSheetOver(open = true) {
  const [sheet] = useState(() => ({}));
  useEffect(() => {
    if (!open) return;
    sheetsOver.add(sheet);
    return () => {
      sheetsOver.delete(sheet);
    };
  }, [sheet, open]);
}

/**
 * Lets a window leave before another one opens: an iPhone refuses a window
 * over one that is still leaving, and never asks again. `modal` goes on the
 * window's `Modal`. Android opens another at any time. `leave` answers as
 * `dismiss` does: an iPhone's window stays while a sheet is open over it.
 */
export function useWindowLeave(onClose: () => void) {
  const ios = useShell().platform === "ios";
  const [away, setAway] = useState(false);
  const opens = useRef<(() => void) | null>(null);
  const gone = () => {
    setAway(false);
    onClose();
    opens.current?.();
  };
  return {
    modal: { visible: !away, onDismiss: gone },
    leave: (then: () => void) => {
      if (ios && sheetsOver.size > 0) return false;
      opens.current = then;
      if (ios) setAway(true);
      else gone();
      return true;
    },
  };
}

/**
 * A pressed notification, once the window over the shell has made way for it.
 * A window that has to stay keeps its place, and `onStays` drops the press.
 */
export function useTapInTheClear<Tap>(
  tap: Tap | null,
  over: RefObject<WindowHandle | null>,
  onStays: () => void,
): Tap | null {
  const [clear, setClear] = useState<Tap | null>(null);
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!tap || !over.current) setClear(tap);
    else if (!over.current.dismiss(() => setLeft((n) => n + 1))) onStays();
  }, [tap, left]);
  return clear;
}
