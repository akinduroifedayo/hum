/** Where an approval, a toast and the minimized bar can't share the window (approvals.css). */
export const SHORT_PAGE = "(max-width: 767px) and (max-height: 319px)";

let dock: HTMLElement | null = null;
const listeners = new Set<() => void>();

const setDock = (to: HTMLElement | null) => {
  if (to === dock) return;
  dock = to;
  for (const hear of listeners) hear();
};

/** The page's row for the minimized Ask Hum bar, or null while it floats. */
export const dockNow = () => dock;

export function onDock(hear: () => void) {
  listeners.add(hear);
  return () => void listeners.delete(hear);
}

/**
 * A ref for the row a page keeps for the minimized bar. The bar is there only
 * while the window is too short for it to float, and then it scrolls with the
 * page, as it does on a short import.
 */
export function askDock(row: HTMLElement | null) {
  if (!row) return;
  const short = matchMedia(SHORT_PAGE);
  const place = () => setDock(short.matches ? row : null);
  short.addEventListener("change", place);
  place();
  return () => {
    short.removeEventListener("change", place);
    if (dock === row) setDock(null);
  };
}

/**
 * The bar is drawn again wherever it moves, which drops focus on one of its
 * buttons, so the same button in the new place takes it back. Focus anywhere
 * else stays, and only keyboard focus scrolls the page.
 */
export function carryFocus(buttons: () => HTMLElement[]) {
  let had: { at: number; keys: boolean } | null = null;
  return {
    leave() {
      const on = document.activeElement as HTMLElement | null;
      const at = on ? buttons().indexOf(on) : -1;
      // One row can leave and the next come before the bar is drawn again.
      if (on && at >= 0) had = { at, keys: on.matches(":focus-visible") };
    },
    arrive() {
      const was = had;
      had = null;
      if (was && document.activeElement === document.body)
        buttons()[was.at]?.focus({ preventScroll: !was.keys });
    },
  };
}
