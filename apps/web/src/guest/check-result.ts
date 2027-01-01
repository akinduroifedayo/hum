import { scrollParent } from "../activity-return-dom.ts";

/** Earlier sections (including Similar past fixes) may finish loading after
 * the check. Reveal only a clipped result, and only while it owns focus. */
export function watchCheckResult(result: HTMLElement, proposalTop?: number) {
  if (typeof ResizeObserver === "undefined") return;
  const pane = scrollParent(result);
  // The proposal itself disappears on confirmation. Align the focused
  // answer in the available viewport without creating any page space.
  if (proposalTop !== undefined) {
    const top =
      pane === document.scrollingElement ? 0 : pane.getBoundingClientRect().top;
    result.style.scrollMarginBlockStart = `${Math.max(0, proposalTop - top)}px`;
    result.scrollIntoView({ block: "start" });
    result.style.scrollMarginBlockStart = "";
  }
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
