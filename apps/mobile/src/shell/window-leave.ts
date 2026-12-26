import { type RefObject, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { leaveOpenForms, lostInForms } from "../sites/leave-form.ts";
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
 * For windows stacked on each other that all have to close. An iPhone told to
 * close several in one step takes down one too many and stops answering, so
 * each leaves once the one above has gone and `leaving` turns true. Spread the
 * answer on the window's `Modal`.
 */
export function useWindowExit(leaving: boolean, onGone: () => void) {
  const { modal, leave } = useWindowLeave(onGone);
  useEffect(() => {
    // A sheet or the phone's own window still over it goes along with it.
    if (leaving && !leave(() => {})) onGone();
  }, [leaving]);
  return leaving ? { ...modal, animationType: "none" as const } : modal;
}

/**
 * A pressed notification, once the window over the shell has made way for it.
 * A window that has to stay keeps its place, and `onStays` drops the press. So
 * does any window with another over it, or one of the phone's own: an iPhone
 * can't close both at once. A form asks before it drops what was typed, and
 * `Keep editing` drops the press instead.
 */
export function useTapInTheClear<Tap>(
  tap: Tap | null,
  over: RefObject<WindowHandle | null>,
  onStays: () => void,
): Tap | null {
  const [clear, setClear] = useState<Tap | null>(null);
  const [left, setLeft] = useState(0);
  const asking = useRef(false);
  /** Discard was chosen, and the window over the shell is on its way out. */
  const agreed = useRef(false);
  /** The last one pressed: another may come while a form asks. */
  const latest = useRef(tap);
  latest.current = tap;
  useEffect(() => {
    if (asking.current && lostInForms() !== null) return;
    if (!tap) {
      agreed.current = false;
      return setClear(null);
    }
    if (windowsOver.size + systemWindows.size > 0) return onStays();
    const go = () => {
      asking.current = false;
      if (!latest.current) return;
      agreed.current = true;
      if (!over.current) setClear(latest.current);
      else if (!over.current.dismiss(() => setLeft((n) => n + 1))) onStays();
    };
    if (agreed.current) return go();
    // Android shows no question while Hum is still coming to the front.
    if (lostInForms() !== null && AppState.currentState === "background") {
      const front = AppState.addEventListener("change", (now) => {
        if (now === "active") setLeft((n) => n + 1);
      });
      return () => front.remove();
    }
    asking.current = true;
    leaveOpenForms(go, () => {
      asking.current = false;
      onStays();
    });
  }, [tap, left]);
  return clear;
}
