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
