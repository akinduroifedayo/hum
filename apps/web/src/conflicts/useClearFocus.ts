import { type RefObject, useLayoutEffect } from "react";

/** How long one push of a wheel, a finger or a key can keep a page moving. */
const SCROLLING_MS = 250;
/** A zoomed page scrolls to fractions of a pixel, so it can stop this far out. */
const ROUNDING = 1;

/**
 * The foot, and a pushed item's head, lie over the approval, as tall as their
 * words need. This measures both for approvals.css, which stops keyboard focus
 * clear of them. When a late brief, a taller foot or a smaller window would
 * then cover that focus, it comes back into view, unless the person had
 * scrolled away from it. Focus from a pointer never scrolls. A short window lets
 * the head, the foot and Ask Hum's row scroll with the page, so focus on their
 * buttons comes back too.
 *
 * The browser also scrolls by itself, to hold the page still when what is above
 * changes. That scroll is told before the new sizes are, so one that comes with
 * sizes not measured yet isn't the person's, unless they were just scrolling.
 */
export function useClearFocus(
  sheet: RefObject<HTMLElement | null>,
  on: boolean,
  screen: string,
) {
  useLayoutEffect(() => {
    void screen;
    const main = sheet.current;
    if (!on || !main || typeof ResizeObserver === "undefined") return;
    const part = (name: string) => main.querySelector<HTMLElement>(name);
    const head = part(".inbox-pushed-head");
    const foot = part(".apv-foot");
    const nodes = [main, head, part(".inbox-work"), foot].filter(
      (node) => node !== null,
    );
    const sizes = () =>
      nodes.map((node) => `${node.offsetWidth}x${node.offsetHeight}`).join();
    let measured = "";
    let pushed = Number.NEGATIVE_INFINITY;
    const focused = () => part(":focus-visible");
    let inView: HTMLElement | null = null;
    /** How much of the page this lies over, as seen from what has the focus. */
    const over = (node: HTMLElement | null, at: HTMLElement) =>
      node && !node.contains(at) && getComputedStyle(node).position === "sticky"
        ? node.offsetHeight
        : 0;
    const look = () => {
      const at = focused();
      const box = at?.getBoundingClientRect();
      const { top, bottom } = main.getBoundingClientRect();
      const clear =
        at &&
        box &&
        box.top >= top + over(head, at) - ROUNDING &&
        box.bottom <= bottom - over(foot, at) + ROUNDING;
      inView = clear ? at : null;
    };
    const onFocus = () => {
      pushed = Number.NEGATIVE_INFINITY;
      look();
    };
    const onPush = (e: WheelEvent | TouchEvent | KeyboardEvent) => {
      // With Ctrl or ⌘ these zoom. Its timeStamp is from before a busy page
      // got to it, so it can look long over by the time the page scrolls.
      if (!e.ctrlKey && !e.metaKey) pushed = performance.now();
    };
    const onScroll = () => {
      const now = performance.now();
      if (now - pushed < SCROLLING_MS) pushed = now;
      else if (sizes() !== measured) return;
      look();
    };
    const fit = () => {
      measured = sizes();
      main.style.setProperty("--apv-head", `${head?.offsetHeight ?? 0}px`);
      main.style.setProperty("--apv-foot", `${foot?.offsetHeight ?? 0}px`);
      if (inView && inView === focused())
        inView.scrollIntoView({ block: "nearest" });
    };
    const resize = new ResizeObserver(fit);
    for (const node of nodes) resize.observe(node, { box: "border-box" });
    const listen = { passive: true };
    main.addEventListener("focusin", onFocus);
    main.addEventListener("scroll", onScroll, listen);
    main.addEventListener("wheel", onPush, listen);
    main.addEventListener("touchmove", onPush, listen);
    main.addEventListener("keydown", onPush);
    fit();
    look();
    return () => {
      resize.disconnect();
      main.removeEventListener("focusin", onFocus);
      main.removeEventListener("scroll", onScroll);
      main.removeEventListener("wheel", onPush);
      main.removeEventListener("touchmove", onPush);
      main.removeEventListener("keydown", onPush);
    };
  }, [sheet, on, screen]);
}
