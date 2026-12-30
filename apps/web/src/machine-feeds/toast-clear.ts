/** The least a toast needs (DESIGN.md), and the gap it keeps on each side. */
const LEAST = 44;
const GAP = 8;

/**
 * Where a toast goes that would lie on a dialog: above the dialog, else over
 * what scrolls between its head and its buttons. It goes where it fits whole,
 * else where the least fits and its words scroll. A dialog in a short window can
 * have neither. Then the toast lies on the head, beside its Close.
 *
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
}): { low: number; most: number; onHead: boolean } {
  const spots = [
    { from: 0, to: top },
    { from: head, to: foot },
  ];
  const fits = (height: number) =>
    spots.find(({ from, to }) => to - from >= height + 2 * GAP);
  const clear = fits(toast) ?? fits(LEAST);
  const { from, to } = clear ?? { from: top, to: Math.min(head, window) };
  return {
    low: window - to + GAP,
    most: to - from - 2 * GAP,
    onHead: clear === undefined,
  };
}

/**
 * Ref for what holds this page's dialogs. Keeps a toast that shows in one off
 * its Close and its buttons. The place is on the toast's own region, so a dialog
 * is never changed.
 */
export function keepToastClear(over: HTMLElement | null) {
  if (!over) return;
  let placed: HTMLElement | undefined;
  const clear = () => {
    placed?.removeAttribute("style");
    placed = undefined;
  };
  const place = () => {
    clear();
    // The last, when a dialog opens over another.
    const region = [
      ...over.querySelectorAll<HTMLElement>(
        "dialog:modal > .shell-toast-region:not(:empty)",
      ),
    ].at(-1);
    const dialog = region?.closest("dialog");
    if (!region || !dialog) return;
    const rest = region.getBoundingClientRect();
    // It may still be sliding in, so its own offsets say where it will be.
    const { offsetTop: top, offsetLeft: left, scrollTop } = dialog;
    if (
      rest.bottom <= top ||
      rest.top >= top + dialog.offsetHeight ||
      rest.right <= left ||
      rest.left >= left + dialog.offsetWidth
    )
      return;
    const part = (name: string) => dialog.querySelector<HTMLElement>(name);
    const head = part("header");
    const starts = top - scrollTop;
    const { low, most, onHead } = toastPlace({
      window: innerHeight,
      top,
      head: starts + (head ? head.offsetTop + head.offsetHeight : 0),
      foot: starts + (part("footer")?.offsetTop ?? dialog.scrollHeight),
      toast: rest.height,
    });
    placed = region;
    region.style.bottom = `${low}px`;
    region.style.maxHeight = `${most}px`;
    const close = part(".site-form-close");
    if (!onHead || !close) return;
    region.style.left = `${left + GAP}px`;
    region.style.right = `${innerWidth - left - close.offsetLeft + GAP}px`;
    region.style.width = "auto";
    region.style.minWidth = "0";
  };
  const resize = new ResizeObserver(place);
  // A dialog or a toast that comes or goes.
  const changes = new MutationObserver(() => {
    for (const dialog of over.querySelectorAll("dialog"))
      resize.observe(dialog);
    place();
  });
  changes.observe(over, {
    subtree: true,
    childList: true,
    attributeFilter: ["open"],
  });
  window.addEventListener("resize", place);
  // A dialog taller than the window scrolls its head and its buttons.
  over.addEventListener("scroll", place, true);
  return () => {
    resize.disconnect();
    changes.disconnect();
    window.removeEventListener("resize", place);
    over.removeEventListener("scroll", place, true);
    clear();
  };
}
