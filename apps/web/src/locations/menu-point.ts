import type { KeyboardEvent } from "react";
import type { MenuPoint } from "@/context-menu.tsx";

/** The parts of a `DOMRect` a menu point needs. */
export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

/**
 * Under a `⋯` button: the menu ends at the button's trailing edge, just
 * below it (DESIGN.md › Menus and action pop-ups (web) › Shell). The part
 * adds the 4px gap.
 */
export function trailingEdge(box: Box, rtl: boolean): MenuPoint {
  return { x: rtl ? box.left : box.right, y: box.bottom, align: "end" };
}

/**
 * A key opening on a row that doesn't hold focus itself (the tree keeps
 * focus on its box): just inside the row's start edge, as ContextMenuTrigger
 * does for the focused element.
 */
export function rowStart(box: Box, rtl: boolean): MenuPoint {
  const inset = Math.min(24, box.width / 2);
  return {
    x: rtl ? box.right - inset : box.left + inset,
    y: box.top + Math.min(box.height, 40),
  };
}

const isRtl = (element: Element) =>
  getComputedStyle(element).direction === "rtl";

/** Where a `⋯` button's menu opens. */
export const underMore = (button: Element) =>
  trailingEdge(button.getBoundingClientRect(), isRtl(button));

/** Where a key opening on `row` puts its menu. */
export const atRow = (row: Element) =>
  rowStart(row.getBoundingClientRect(), isRtl(row));

/**
 * `↓` on a `⋯` button opens its menu, as Enter and Space do (DESIGN.md ›
 * Menus and action pop-ups (web) › Keys and focus).
 */
export const arrowDownOpens =
  (open: (at: MenuPoint) => void) => (event: KeyboardEvent<Element>) => {
    if (event.key !== "ArrowDown") return;
    event.preventDefault();
    event.stopPropagation();
    open(underMore(event.currentTarget));
  };
