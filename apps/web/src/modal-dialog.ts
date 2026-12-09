import { type RefObject, useEffect, useRef } from "react";
import { pageHeading, restoreFocus } from "./focus-return.ts";

/**
 * Remembers the control that had focus when `ref` mounted and, when it
 * unmounts, gives focus back to it if focus fell to the page (DESIGN.md:
 * Esc or close returns focus to the button that opened it; #679).
 */
export function useReturnFocus(ref: RefObject<HTMLElement | null>) {
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const active = document.activeElement;
    // A second mount (React's StrictMode) finds focus inside already; the
    // opener from the first mount still holds.
    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      !ref.current?.contains(active)
    )
      opener.current = active;
    return () => {
      restoreFocus(opener.current, document, () => pageHeading());
    };
  }, [ref]);
}

/**
 * Opens a `<dialog>` as modal when it mounts and gives focus back to its
 * opener when it unmounts. Every dialog that lives only while open uses this,
 * so none drops focus on the page body.
 */
export function useModalDialog(ref: RefObject<HTMLDialogElement | null>) {
  useReturnFocus(ref);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    const onKeyDown = (event: KeyboardEvent) => wrapTab(dialog, event);
    dialog.addEventListener("keydown", onKeyDown);
    return () => dialog.removeEventListener("keydown", onKeyDown);
  }, [ref]);
}

const TABBABLE =
  'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';

type TabStop = {
  tabIndex: number;
  disabled?: boolean;
  focus(): void;
  getClientRects(): { length: number };
};

type TabDialog = {
  contains(node: unknown): boolean;
  querySelectorAll(selector: string): ArrayLike<TabStop>;
  ownerDocument: { activeElement: unknown };
};

type TabKey = {
  key: string;
  shiftKey: boolean;
  defaultPrevented: boolean;
  target: unknown;
  preventDefault(): void;
};

/**
 * Keeps Tab and Shift+Tab inside an open modal dialog: past the last control
 * focus wraps to the first, and back past the first it wraps to the last.
 * A native modal `<dialog>` otherwise lets one keystroke fall out to the page
 * body (DESIGN.md Dialogs (web), Focus: "While open, `Tab` and `Shift+Tab`
 * stay inside the dialog").
 */
export function wrapTab(dialog: TabDialog, event: TabKey) {
  if (event.key !== "Tab" || event.defaultPrevented) return;
  // A dialog opened inside this one wraps its own keys.
  const target = event.target as { closest?: (s: string) => unknown } | null;
  if (target?.closest && target.closest("dialog") !== dialog) return;
  const stops = Array.from(dialog.querySelectorAll(TABBABLE)).filter(
    (el) => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length > 0,
  );
  const first = stops[0];
  const last = stops[stops.length - 1];
  const active = dialog.ownerDocument.activeElement;
  const outside = !dialog.contains(active);
  if (!first || !last) {
    event.preventDefault();
    return;
  }
  if (event.shiftKey && (active === first || outside)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (active === last || outside)) {
    event.preventDefault();
    first.focus();
  }
}
