/** The least a toast needs (DESIGN.md), and the gap it keeps on each side. */
const LEAST = 44;
const GAP = 8;

/**
 * Where a toast goes that would lie on a dialog: above the dialog when there is
 * room, else over what scrolls, between the dialog's head and its buttons.
 * Every number is down the window. `low` is from the window's end.
 */
export function toastPlace({
  window,
  top,
  head,
  foot,
  toast,
}: {
  window: number;
  /** Where the dialog starts, its head ends and its buttons start. */
  top: number;
  head: number;
  foot: number;
  /** The toast's own height. */
  toast: number;
}): { low: number; most: number } {
  return top >= toast + 2 * GAP
    ? { low: window - top + GAP, most: top - 2 * GAP }
    : {
        low: window - foot + GAP,
        most: Math.max(LEAST, foot - head - 2 * GAP),
      };
}

/** Keeps a toast off the buttons of this page's dialogs, for machine-feeds.css. */
export function keepToastClear(): () => void {
  let dialog: HTMLElement | undefined;
  const place = () => {
    // i18n-ignore: a CSS selector
    const open = document.querySelectorAll<HTMLElement>(
      ":is(.at-dialog, .wk-sheet):modal",
    );
    const now = [...open].at(-1);
    if (now !== dialog) {
      if (dialog) resize.unobserve(dialog);
      dialog = now;
      if (dialog) resize.observe(dialog);
    }
    const region = dialog?.querySelector<HTMLElement>(
      ":scope > .shell-toast-region",
    );
    if (!dialog || !region) return;
    delete dialog.dataset.toastClear;
    if (!region.firstElementChild) return;
    const rest = region.getBoundingClientRect();
    // It may still be sliding in, so its own offsets say where it will be.
    const top = dialog.offsetTop;
    const end = top + dialog.offsetHeight;
    const left = dialog.offsetLeft;
    if (
      rest.bottom <= top ||
      rest.top >= end ||
      rest.right <= left ||
      rest.left >= left + dialog.offsetWidth
    )
      return;
    const height = (name: string) =>
      dialog?.querySelector<HTMLElement>(name)?.offsetHeight ?? 0;
    const { low, most } = toastPlace({
      window: innerHeight,
      top,
      head: top + height("header"),
      foot: end - height("footer"),
      toast: rest.height,
    });
    dialog.style.setProperty("--toast-low", `${low}px`);
    dialog.style.setProperty("--toast-most", `${most}px`);
    dialog.dataset.toastClear = "";
  };
  const resize = new ResizeObserver(place);
  const changes = new MutationObserver(place);
  changes.observe(document.body, {
    subtree: true,
    childList: true,
    attributeFilter: ["open"],
  });
  window.addEventListener("resize", place);
  return () => {
    resize.disconnect();
    changes.disconnect();
    window.removeEventListener("resize", place);
    if (dialog) delete dialog.dataset.toastClear;
  };
}
