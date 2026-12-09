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
    if (dialog && !dialog.open) dialog.showModal();
  }, [ref]);
}
