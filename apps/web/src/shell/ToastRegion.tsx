import {
  type ReactNode,
  type Ref,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { createPortal, flushSync } from "react-dom";

/** The open modal dialog, the last one in the page when one sits in another. */
const openDialog = () =>
  [...document.querySelectorAll<HTMLDialogElement>("dialog:modal")].at(-1) ??
  null;

/** Watches `open` on every dialog, and a dialog that leaves while open. */
function watchDialogs(changed: () => void) {
  let dialog = openDialog();
  const watch = new MutationObserver((records) => {
    if (
      records.some((record) => record.type === "attributes") ||
      dialog?.isConnected === false
    ) {
      dialog = openDialog();
      changed();
    }
  });
  watch.observe(document, {
    subtree: true,
    childList: true,
    attributeFilter: ["open"],
  });
  return () => watch.disconnect();
}

const watchNothing = () => () => {};
const none = () => null;
/** The open modal dialog, for a caller that needs one. */
export const useOpenDialog = (needed = true) =>
  useSyncExternalStore(
    needed ? watchDialogs : watchNothing,
    needed ? openDialog : none,
    none,
  );

/** The region toasts go in now. None for a moment after a dialog opens or closes. */
let region: HTMLElement | null = null;
/** The dialog that region is in, if any. */
let regionOver: HTMLElement | null = null;
const toasts = new Set<() => void>();
function takeToasts(next: HTMLElement | null, over: HTMLElement | null = null) {
  region = next;
  regionOver = over;
  // One at a time, so they stack in the order they appeared.
  for (const moved of toasts)
    if (next) flushSync(moved);
    else moved();
}
function watchRegion(moved: () => void) {
  toasts.add(moved);
  return () => {
    toasts.delete(moved);
  };
}

/** A screen reader speaks only words added to a region it already knows, so a
 *  region is in the page this long before it takes a toast. */
const knownMs = 100;

/** Shows the region over everything, and again over any popover opened later. */
function show(element: HTMLElement) {
  const lift = () => {
    if (element.matches(":popover-open")) element.hidePopover();
    element.showPopover();
  };
  const opened = ({ target, newState }: ToggleEvent) => {
    if (newState !== "open" || !(target instanceof HTMLElement)) return;
    // i18n-ignore: a CSS selector
    if (target.matches(".shell-toast-region, dialog")) return;
    if (element.contains(document.activeElement)) return;
    lift();
    // Shown again, a toast would play its entry again.
    for (const entry of element.getAnimations({ subtree: true }))
      entry.finish();
  };
  lift();
  document.addEventListener("toggle", opened, true);
  return () => document.removeEventListener("toggle", opened, true);
}

/**
 * Where every toast shows: lower left, above every layer, so its `Undo` is
 * never hidden. Each page root has one. It is a manual popover, which the
 * browser draws over any z-index. An open modal dialog makes everything outside
 * itself inert, so the dialog gets a region of its own while it is open. React
 * Aria's dialogs leave `data-react-aria-top-layer` alone.
 */
export function ToastRegion({ inFlow = false }: { inFlow?: boolean }) {
  const dialog = useOpenDialog();
  const inPage = useRef<HTMLDivElement>(null);
  const inDialog = useRef<HTMLDivElement>(null);
  // A guest reconnect notice has its own row outside the scrolling sheet.
  // Keep the same live region and message clock when switching placement.
  useEffect(() => {
    const element = (dialog ? inDialog : inPage).current;
    if (element && (dialog || !inFlow)) return show(element);
  }, [dialog, inFlow]);
  useEffect(() => {
    const element = (dialog ? inDialog : inPage).current;
    if (!element) return;
    const known = setTimeout(() => takeToasts(element, dialog), knownMs);
    return () => {
      clearTimeout(known);
      takeToasts(null);
    };
  }, [dialog]);
  const place = {
    popover: "manual",
    "data-react-aria-top-layer": "true",
    className: "shell-toast-region",
    role: "status",
    "aria-live": "polite",
    // A second toast is read alone, not with the one before it.
    "aria-atomic": false,
  } as const;
  return (
    <>
      <div ref={inPage} {...place} popover={inFlow ? undefined : "manual"} />
      {dialog ? createPortal(<div ref={inDialog} {...place} />, dialog) : null}
    </>
  );
}

/**
 * Puts one toast in the region. It moves along when a dialog opens or closes.
 * `over` is the dialog open now, for a toast that must not show for a moment in
 * the region of the one before. `bottom` is how far up the window's end the
 * region sits for it, where that isn't its ordinary place.
 */
export function InToastRegion({
  over,
  bottom,
  children,
}: {
  over?: HTMLElement | null;
  bottom?: number;
  children: ReactNode;
}) {
  const place = useSyncExternalStore(
    watchRegion,
    () => (over === undefined || over === regionOver ? region : null),
    () => null,
  );
  useLayoutEffect(() => {
    if (!place || bottom === undefined) return;
    place.style.bottom = `${bottom}px`;
    return () => place.removeAttribute("style");
  }, [place, bottom]);
  return place ? createPortal(children, place) : null;
}

/**
 * A toast in its ordinary place that nobody sees or hears. It says how much room
 * the real one needs, before that is in the page to be read out.
 */
export function ToastSize({
  ref,
  children,
}: {
  ref: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  return (
    <div ref={ref} className="shell-toast-region is-size" aria-hidden inert>
      {children}
    </div>
  );
}
