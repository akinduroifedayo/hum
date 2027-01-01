import { scrollParent } from "../activity-return-dom.ts";

/** Keep the check's non-interactive answer at the point of activation.
 * When the comparison collapses the browser may already have clamped
 * scrollTop. Reserve only the space that scrolling alone can't recover. */
export function placeCheckResult(result: HTMLElement, button: DOMRect) {
  const pane = scrollParent(result);
  const page = pane === document.scrollingElement;
  const top = page ? 0 : pane.getBoundingClientRect().top;
  const bottom = top + (page ? window.innerHeight : pane.clientHeight);
  const box = result.getBoundingClientRect();
  const edge = 6;
  const target = Math.max(
    top + edge,
    Math.min(
      bottom - box.height - edge,
      button.top + (button.height - box.height) / 2,
    ),
  );
  const scroll = pane.scrollTop + box.top - target;
  const max = pane.scrollHeight - pane.clientHeight;
  if (scroll < 0) result.style.marginTop = `${-scroll}px`;
  if (scroll > max) result.style.marginBottom = `${scroll - max}px`;
  pane.scrollTop = Math.max(0, scroll);
  return () => {
    result.style.marginTop = "";
    result.style.marginBottom = "";
  };
}
