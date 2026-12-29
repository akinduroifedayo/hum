import { type RefObject, useLayoutEffect } from "react";

/**
 * The foot, and a pushed item's head, lie over the approval, as tall as their
 * words need. This measures both for approvals.css, which stops keyboard focus
 * clear of them. When a late brief, a taller foot or a smaller window would
 * then cover that focus, it comes back into view, unless the person had
 * scrolled away from it. Focus from a pointer never scrolls.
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
    const focused = () => part(".apv-item :focus-visible");
    let inView: HTMLElement | null = null;
    const look = () => {
      const at = focused();
      const box = at?.getBoundingClientRect();
      const { top, bottom } = main.getBoundingClientRect();
      const clear =
        box &&
        box.top >= top + (head?.offsetHeight ?? 0) &&
        box.bottom <= bottom - (foot?.offsetHeight ?? 0);
      inView = clear ? at : null;
    };
    const fit = () => {
      main.style.setProperty("--apv-head", `${head?.offsetHeight ?? 0}px`);
      main.style.setProperty("--apv-foot", `${foot?.offsetHeight ?? 0}px`);
      if (inView && inView === focused())
        inView.scrollIntoView({ block: "nearest" });
    };
    const resize = new ResizeObserver(fit);
    for (const node of [main, head, part(".inbox-work"), foot])
      if (node) resize.observe(node, { box: "border-box" });
    main.addEventListener("focusin", look);
    main.addEventListener("scroll", look, { passive: true });
    fit();
    look();
    return () => {
      resize.disconnect();
      main.removeEventListener("focusin", look);
      main.removeEventListener("scroll", look);
    };
  }, [sheet, on, screen]);
}
