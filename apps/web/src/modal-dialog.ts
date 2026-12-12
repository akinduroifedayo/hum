import { type RefObject, useCallback, useEffect, useRef } from "react";
import { pageHeading, restoreFocus } from "./focus-return.ts";

type Opener = { current: HTMLElement | null };

type ModalTarget = {
  open: boolean;
  contains: (node: Node | null) => boolean;
  showModal: () => void;
};

/**
 * Opens a `<dialog>` as modal when it mounts and gives focus back to its
 * opener when it unmounts. Every dialog that lives only while open uses this,
 * so none drops focus on the page body.
 *
 * Initial focus (#881, DESIGN.md › Dialogs (web) › Focus): React runs a
 * control's `autoFocus` while committing, before any effect, and a closed
 * dialog is hidden, so that focus does nothing and `showModal()` later puts
 * focus on the first control, the ×. Put the returned ref on an element that
 * comes before every `autoFocus` control (the dialog's header): React attaches
 * it in the same commit, before those controls, so the dialog is already open
 * when their `autoFocus` runs. A dialog without that ref opens in an effect,
 * as before.
 */
export function useModalDialog(
  ref: RefObject<HTMLDialogElement | null>,
): (node: HTMLElement | null) => void {
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    openModal(ref.current, opener);
    return () => {
      restoreFocus(opener.current, document, () => pageHeading());
    };
  }, [ref]);
  return useCallback((node: HTMLElement | null) => {
    if (node) openModal(node.closest("dialog"), opener);
  }, []);
}

/**
 * Opens `dialog` as modal unless it is open already, first noting the control
 * that had focus (the opener) so focus can go back to it on close (#679). A
 * second call (React's StrictMode) finds the dialog open and keeps the opener.
 */
export function openModal(
  dialog: ModalTarget | null,
  opener: Opener,
  doc: { activeElement: unknown; body: unknown } = document,
): void {
  if (!dialog || dialog.open) return;
  const active = doc.activeElement as HTMLElement | null;
  if (
    active &&
    active !== doc.body &&
    typeof active.focus === "function" &&
    !dialog.contains(active)
  )
    opener.current = active;
  dialog.showModal();
}
