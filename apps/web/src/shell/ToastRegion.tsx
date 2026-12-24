import { type ReactNode, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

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

/** Shows the region, and lifts it again over any popover opened later. */
function show(region: HTMLDivElement | null) {
  if (!region) return;
  if (!region.matches(":popover-open")) region.showPopover();
  const lift = ({ target, newState }: ToggleEvent) => {
    if (newState !== "open" || !(target instanceof HTMLElement)) return;
    // i18n-ignore: a CSS selector
    if (target.matches(".shell-toast-region, dialog")) return;
    if (region.contains(document.activeElement)) return;
    region.hidePopover();
    region.showPopover();
  };
  document.addEventListener("toggle", lift, true);
  return () => document.removeEventListener("toggle", lift, true);
}

/**
 * Where a toast shows: lower left, above every layer, so its `Undo` is never
 * hidden. It is a manual popover, which the browser draws over any z-index. An
 * open modal dialog makes everything outside itself inert, so the region moves
 * into the dialog: the toast stays on top and its buttons still work. React
 * Aria's dialogs leave `data-react-aria-top-layer` alone.
 */
export function ToastRegion({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const dialog = useSyncExternalStore(watchDialogs, openDialog, () => null);
  const region = (
    <div
      ref={show}
      popover="manual"
      data-react-aria-top-layer="true"
      className={`shell-toast-region${className ? ` ${className}` : ""}`}
      role="status"
      aria-live="polite"
    >
      {children}
    </div>
  );
  return dialog ? createPortal(region, dialog) : region;
}
