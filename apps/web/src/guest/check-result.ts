import { scrollParent } from "../activity-return-dom.ts";

/** Earlier sections (including Similar past fixes) may finish loading after
 * the check. Reveal only a clipped result, and only while it owns focus. */
export function watchCheckResult(result: HTMLElement) {
  if (typeof ResizeObserver === "undefined") return;
  const pane = scrollParent(result);
  const reveal = () => {
    if (document.activeElement !== result) return;
    const area = pane.getBoundingClientRect();
    const top = pane === document.scrollingElement ? 0 : area.top;
    const bottom = top + pane.clientHeight;
    const box = result.getBoundingClientRect();
    if (box.top < top + 4 || box.bottom > bottom - 4)
      result.scrollIntoView({ block: "nearest" });
  };
  const observer = new ResizeObserver(reveal);
  for (
    let node: Element | null = result;
    node && node !== pane;
    node = node.parentElement
  )
    observer.observe(node);
  reveal();
  return () => observer.disconnect();
}
