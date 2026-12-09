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
 * so none drops focus on the page body. While open, Tab and Shift+Tab stay
 * inside it (keepFocusInside).
 */
export function useModalDialog(ref: RefObject<HTMLDialogElement | null>) {
  useReturnFocus(ref);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    return keepFocusInside(dialog);
  }, [ref]);
}

/** Marks the two edge guards keepFocusInside adds to a dialog. */
export const EDGE = "data-focus-edge";

/**
 * Keeps Tab and Shift+Tab inside an open modal dialog (DESIGN.md Dialogs
 * (web), Focus: "While open, `Tab` and `Shift+Tab` stay inside the dialog").
 *
 * The browser moves focus in its own tab order; nothing here recomputes that
 * order. A focusable guard sits at each end of the dialog, so focus reaches a
 * guard exactly when it would otherwise leave. Only then does it wrap to the
 * stop at the other end (focusEdge). Returns the cleanup.
 */
export function keepFocusInside(dialog: HTMLDialogElement): () => void {
  const doc = dialog.ownerDocument;
  const view = doc.defaultView;
  const guard = () => {
    const el = doc.createElement("span");
    el.tabIndex = 0;
    el.setAttribute(EDGE, "");
    el.style.cssText =
      "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;overflow:hidden;pointer-events:none;outline:none";
    return el;
  };
  const start = guard();
  const end = guard();
  // React appends new children after the end guard; put the guards back.
  const pin = () => {
    if (dialog.firstChild !== start) dialog.prepend(start);
    if (dialog.lastChild !== end) dialog.append(end);
  };
  pin();
  const observer = new MutationObserver(pin);
  observer.observe(dialog, { childList: true });

  // Whether focus was last on a stop in this dialog (a frame inside it counts),
  // as opposed to coming back from the browser's own controls.
  let inside = dialog.contains(doc.activeElement);
  const onFocusIn = (event: FocusEvent) => {
    const target = event.target as Element | null;
    if (target && !target.hasAttribute?.(EDGE)) inside = true;
  };
  const onWindowBlur = () => {
    const active = doc.activeElement;
    inside = active?.tagName === "IFRAME" && dialog.contains(active);
  };
  const onGuardFocus = (event: FocusEvent) => {
    const from = event.relatedTarget as Node | null;
    const fromInside = from ? dialog.contains(from) : inside;
    wrapAt(dialog, event.target === start ? "start" : "end", fromInside);
  };
  dialog.addEventListener("focusin", onFocusIn);
  view?.addEventListener("blur", onWindowBlur);
  start.addEventListener("focus", onGuardFocus);
  end.addEventListener("focus", onGuardFocus);
  return () => {
    observer.disconnect();
    dialog.removeEventListener("focusin", onFocusIn);
    view?.removeEventListener("blur", onWindowBlur);
    start.remove();
    end.remove();
  };
}

type EdgeStop = {
  tabIndex: number;
  hasAttribute(name: string): boolean;
  getAttribute(name: string): string | null;
  focus(): void;
};

type EdgeDialog = {
  querySelectorAll(selector: string): ArrayLike<EdgeStop>;
  ownerDocument: { activeElement: unknown };
};

/**
 * Focus reached an edge guard. Coming from inside the dialog it wraps: the
 * start guard (Shift+Tab off the first stop) goes to the last stop, the end
 * guard (Tab off the last stop) to the first. Coming back from outside the
 * page it enters at the near end instead.
 */
export function wrapAt(
  dialog: EdgeDialog,
  guard: "start" | "end",
  fromInside: boolean,
) {
  const toFirst = guard === "end" ? fromInside : !fromInside;
  focusEdge(dialog, toFirst ? "first" : "last");
}

/**
 * Focuses the first (or last) element of the dialog that takes focus, in
 * document order, leaving out the guards and anything with a negative
 * tabindex. The browser decides what takes focus: hidden, disabled, inert
 * and closed-disclosure content refuse it, so no list of element types is
 * kept here. Returns whether anything took focus.
 */
export function focusEdge(dialog: EdgeDialog, edge: "first" | "last") {
  const all = Array.from(dialog.querySelectorAll("*"));
  if (edge === "last") all.reverse();
  for (const el of all) {
    if (el.hasAttribute(EDGE)) continue;
    const given = el.getAttribute("tabindex");
    if (given !== null && Number(given) < 0) continue;
    el.focus();
    if (dialog.ownerDocument.activeElement === el) return true;
  }
  return false;
}
