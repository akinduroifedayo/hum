import {
  createElement,
  type JSX,
  type RefObject,
  useEffect,
  useRef,
} from "react";

/**
 * The render function for React Aria's Dialog that marks it busy. Dialog
 * keeps only a fixed list of attributes and drops `aria-busy`, so a prop on it
 * never reaches the page (#942). This draws the same `<section>` with
 * everything Dialog passes (its ref included), plus `aria-busy` while busy.
 */
export function busyDialog(isBusy: boolean) {
  return (props: JSX.IntrinsicElements["section"]) =>
    createElement("section", { ...props, "aria-busy": isBusy || undefined });
}

/**
 * Keeps keyboard focus inside a dialog while it is busy (#956). Busy disables
 * the ×; if focus was on it, the browser drops focus onto the page, and React
 * Aria's trap tries to put it back on that same disabled ×, so Tab reaches the
 * page behind. While busy, lost focus goes to the dialog itself (it takes focus
 * with tabIndex -1, and React Aria then holds Tab inside even when no control
 * is enabled). When busy ends after a failure, focus goes back to the control
 * it left, so the person can retry from there.
 *
 * The × is disabled in the same render that turns busy on, so focus can be
 * gone before the hold starts: the dialog remembers the last control focused
 * inside it all along.
 */
export function useBusyFocus(
  dialogRef: RefObject<HTMLElement | null>,
  isBusy: boolean,
) {
  const last = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const remember = (target: EventTarget | null) => {
      const element = target as HTMLElement | null;
      if (element && element !== dialog && dialog.contains(element))
        last.current = element;
    };
    // The first field or × was focused by a child before this listener.
    remember(dialog.ownerDocument.activeElement);
    const onFocusIn = (event: FocusEvent) => remember(event.target);
    dialog.addEventListener("focusin", onFocusIn);
    return () => dialog.removeEventListener("focusin", onFocusIn);
  }, [dialogRef]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isBusy || !dialog) return;
    return holdBusyFocus(dialog, last.current);
  }, [dialogRef, isBusy]);
}

/**
 * Holds focus inside a busy dialog; `left` is the control focus was last on.
 * Returns the release for when busy ends.
 */
export function holdBusyFocus(
  dialog: HTMLElement,
  left: HTMLElement | null,
): () => void {
  const doc = dialog.ownerDocument;
  const hold = () => {
    if (focusLeftDialog(dialog)) dialog.focus({ preventScroll: true });
  };
  // Only a control that was disabled or removed: on any other blur (a click
  // outside, say) React Aria puts focus back on that control itself.
  const onFocusOut = (event: FocusEvent) => {
    const from = event.target as HTMLElement;
    if (
      event.relatedTarget == null &&
      (!from.isConnected || from.matches(":disabled"))
    )
      queueMicrotask(hold);
  };
  hold();
  dialog.addEventListener("focusout", onFocusOut);
  const view = doc.defaultView;
  const frame = view?.requestAnimationFrame(hold);
  return () => {
    dialog.removeEventListener("focusout", onFocusOut);
    if (frame !== undefined) view?.cancelAnimationFrame(frame);
    if (
      left?.isConnected &&
      !left.matches(":disabled") &&
      doc.activeElement === dialog
    )
      left.focus({ preventScroll: true });
  };
}

/**
 * Whether focus has dropped out of the dialog onto nothing: the page body,
 * or a control inside that is now disabled. Focus on something else outside
 * (a popover the dialog opened, say) is left alone.
 */
function focusLeftDialog(dialog: HTMLElement): boolean {
  const doc = dialog.ownerDocument;
  const active = doc.activeElement;
  if (!active || active === doc.body) return true;
  return (
    active !== dialog && dialog.contains(active) && active.matches(":disabled")
  );
}
