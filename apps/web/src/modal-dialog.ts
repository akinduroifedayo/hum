import { type RefObject, useEffect, useRef } from "react";
import { restoreFocus } from "./focus-return.ts";

/**
 * Opens a `<dialog>` as modal when it mounts, and when it unmounts gives focus
 * back to the control that opened it (DESIGN.md: Esc or close returns focus to
 * the button that opened it; #679). Every dialog that lives only while open
 * uses this, so none drops focus on the page body.
 */
export function useModalDialog(ref: RefObject<HTMLDialogElement | null>) {
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const dialog = ref.current;
    const active = document.activeElement;
    // A second mount (React's StrictMode) finds focus inside the dialog
    // already; the opener from the first mount still holds.
    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      !dialog?.contains(active)
    )
      opener.current = active;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      restoreFocus(opener.current, document);
    };
  }, [ref]);
}
