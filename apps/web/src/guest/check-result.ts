import { scrollParent } from "../activity-return-dom.ts";

/** The part of the page on screen, from top to bottom. */
function viewOf(element: Element): [Element, number, number] {
  const pane = scrollParent(element);
  const top =
    pane === document.scrollingElement ? 0 : pane.getBoundingClientRect().top;
  return [pane, top, top + pane.clientHeight];
}

/** Scrolls only as far as it takes to see all of `element`. A message takes
 * the place of the button pressed for it, so this leaves the message under
 * the finger. Scrolling further would put another button there. */
export function reveal(element: Element | null | undefined) {
  if (!element?.parentElement) return;
  const [pane, top, bottom] = viewOf(element);
  const box = element.getBoundingClientRect();
  // Room for the focus ring.
  const above = box.top - 4 - top;
  const below = box.bottom + 4 - bottom;
  if (below > 0) pane.scrollTop += Math.max(0, Math.min(above, below));
  else if (above < 0) pane.scrollTop += Math.max(above, below);
}

/** Whether any of `element` is off screen. */
export function cutOff(element: Element): boolean {
  if (!element.parentElement) return false;
  const [, top, bottom] = viewOf(element);
  const box = element.getBoundingClientRect();
  return box.top < top || box.bottom > bottom;
}

/** Where a result that can't be seen has room beside the actions, while they
 * are on screen and must not move. */
export function roomFor(
  result: Element,
  action: Element | null,
): "above" | "below" | null {
  const row = action?.parentElement;
  if (!row || !result.parentElement) return null;
  const [, top, bottom] = viewOf(row);
  const buttons = [...row.querySelectorAll(":scope > button")].map((button) =>
    button.getBoundingClientRect(),
  );
  const first = Math.min(...buttons.map((box) => box.top));
  const last = Math.max(...buttons.map((box) => box.bottom));
  if (last <= top || first >= bottom || !cutOff(result)) return null;
  const box = result.getBoundingClientRect();
  const gap = Number.parseFloat(getComputedStyle(row).rowGap) || 0;
  return first - top >= box.height + gap || first - top >= bottom - last
    ? "above"
    : "below";
}

/** A reconnect can finish far away. Once any action returns, leave only
 * the inline result. Check during scroll as well as after layout changes. */
export function watchRecoveryActions(row: Element, dismiss: () => void) {
  const pane = scrollParent(row);
  const visible = () => {
    const [, top, bottom] = viewOf(row);
    const box = row.getBoundingClientRect();
    return box.bottom > top && box.top < bottom;
  };
  // The notice has its own space. Dismissal retires redundant feedback,
  // even if the browser has already painted the scroll.
  const onScroll = () => {
    if (visible()) dismiss();
  };
  const onFocus = (event: Event) => {
    if (row.contains(event.target as Node)) dismiss();
  };
  const observer =
    typeof IntersectionObserver === "undefined"
      ? null
      : new IntersectionObserver(onScroll);
  observer?.observe(row);
  const target = pane === document.scrollingElement ? document : pane;
  target.addEventListener("scroll", onScroll);
  target.addEventListener("focusin", onFocus);
  if (visible()) dismiss();
  return () => {
    target.removeEventListener("scroll", onScroll);
    target.removeEventListener("focusin", onFocus);
    observer?.disconnect();
  };
}
