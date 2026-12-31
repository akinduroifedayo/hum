import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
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
 * For a window that may have to go at any moment, as when access ends. `open`
 * is what is asked for; `up` is what there is, and only this says so. One asked
 * for and refused before Hum drew it never was, and leaves nothing behind.
 *
 * An iPhone makes one change at a time: told to close a window that is still
 * coming up, or that has another over it, it closes others than the one meant.
 * So this one goes once it has shown and nothing is left `over` it, and opens
 * again only once it has gone. Draw it for as long as `up`, with `modal` on
 * it, and empty what may no longer be seen. `onGone` runs once for each one
 * that was up. Android opens and closes a window at once.
 */
export function useWindowTurn(
  open: boolean,
  { over = false, onGone }: { over?: boolean; onGone?: () => void } = {},
) {
  const ios = useShell().platform === "ios";
  const [was, setNow] = useState<"away" | "coming" | "shown" | "going">("away");
  const now =
    was === "away" && open
      ? "coming"
      : was === "shown" && !open && !over
        ? "going"
        : was;
  useLayoutEffect(() => setNow(now), [now]);
  const up = ios ? now !== "away" : open;
  const drawn = useRef(false);
  const gone = () => {
    if (!drawn.current) return;
    drawn.current = false;
    onGone?.();
  };
  useEffect(() => {
    if (up) drawn.current = true;
    else gone();
  });
  return {
    up,
    modal: {
      visible: ios ? now === "coming" || now === "shown" : open,
      /** On its way out it is still over the one below. */
      untilGone: true,
      onShow: () => setNow((is) => (is === "coming" ? "shown" : is)),
      onDismiss: () => setNow("away"),
    },
  };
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
