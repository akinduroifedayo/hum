// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { useEffect, useId, useRef } from "react";
import type { MenuProps as AriaMenuProps } from "react-aria-components";
import { Popover as AriaPopover } from "react-aria-components";
import { createPortal } from "react-dom";
import { cx } from "./cx.ts";
import { useDirection } from "./direction.tsx";
import {
  MenuList,
  MenuReturnContext,
  openedByKeyboard,
  popMotion,
} from "./menu.tsx";
import { ACTION_MENU_WIDTH, MENU_POPOVER_SURFACE } from "./menu-styles.ts";

/**
 * Context menu: a row's actions opened by right-click, the ContextMenu key
 * or Shift+F10 (DESIGN.md › Menus and action pop-ups (web) › Right-click).
 *
 *   <ContextMenuTrigger onOpen={(at, target) => open(rowOf(target), at)}>
 *     <table>…</table>
 *   </ContextMenuTrigger>
 *   <ContextMenu at={menu?.at ?? null} onClose={close} aria-label="…">
 *     <MenuItem icon="pencil" onAction={…}>Rename</MenuItem>
 *   </ContextMenu>
 *
 * BoardUI's trigger owns its open state and wraps one target. Hum opens one
 * row menu from many rows, and from each row's `⋯` too, so the open state is
 * the caller's: the trigger reports where and on what, and the menu opens at
 * the point it is given. Rows are Menu's own (MenuItem, MenuSeparator), so a
 * right-click shows the same rows as the `⋯` menu.
 *
 * Taken out of BoardUI's copy: opening by a long touch press (the `⋯` button
 * is the way in on touch), submenus, the blur on open and close, the blur
 * fade over a scrolling list, the 14px radius, the accent check and the stock
 * "Actions" name: the caller names the menu.
 *
 * Built on React Aria's Menu in a non-modal popover, so arrows, Home, End,
 * typeahead, Escape and focus return come from React Aria. Like the browser's
 * own menu, it closes on a press outside, or when the page scrolls or the
 * window resizes, since it is fixed at the point where it opened.
 */

/**
 * Where a context menu opens: a point in the window, and which of the menu's
 * edges lines up with it. A `⋯` button's menu ends at its trailing edge.
 */
export interface MenuPoint {
  x: number;
  y: number;
  align?: "start" | "end";
}

/** The popover (menu) an element sits in, by its anchor's id. */
const MENU_ATTRIBUTE = "data-context-menu";

export interface ContextMenuTriggerProps {
  /**
   * A right-click (`pointer`), the ContextMenu key or Shift+F10 (`keyboard`)
   * on `target`. Return `false` to leave the browser's own menu there (no
   * row under it, or no key opening on this screen).
   */
  onOpen: (
    at: MenuPoint,
    target: Element,
    by: "pointer" | "keyboard",
  ) => boolean | undefined;
  /** Leave the browser's own menu in place. */
  isDisabled?: boolean;
  children: ReactNode;
}

/** Catches the openings inside its children; the box is `display: contents`. */
export function ContextMenuTrigger({
  onOpen,
  isDisabled = false,
  children,
}: ContextMenuTriggerProps) {
  const direction = useDirection();

  /** A keyboard opening has no pointer: just inside the target's start edge. */
  const pointFrom = (element: Element): MenuPoint => {
    const rect = element.getBoundingClientRect();
    const inset = Math.min(24, rect.width / 2);
    return {
      x: direction === "rtl" ? rect.right - inset : rect.left + inset,
      y: rect.top + Math.min(rect.height, 40),
    };
  };

  const open = (
    event: MouseEvent<HTMLDivElement> | KeyboardEvent<HTMLDivElement>,
    at: MenuPoint,
    by: "pointer" | "keyboard",
  ) => {
    if (onOpen(at, event.target as Element, by) !== false)
      event.preventDefault();
  };

  const onContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    // Events from an open menu bubble here through its portal; never show
    // the browser's menu on top of it.
    if (
      event.target instanceof Element &&
      event.target.closest(`[${MENU_ATTRIBUTE}]`)
    ) {
      event.preventDefault();
      return;
    }
    if (isDisabled || event.defaultPrevented) return;
    // The ContextMenu key's own event carries no position.
    if (event.clientX === 0 && event.clientY === 0)
      open(event, pointFrom(event.target as Element), "keyboard");
    else open(event, { x: event.clientX, y: event.clientY }, "pointer");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (isDisabled || event.defaultPrevented) return;
    if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10"))
      return;
    open(event, pointFrom(event.target as Element), "keyboard");
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a layout-free box that hears its rows' right-clicks and keys, as BoardUI's
    <div
      className="contents"
      onContextMenu={onContextMenu}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
}

export interface ContextMenuProps<T extends object>
  extends Omit<AriaMenuProps<T>, "className" | "autoFocus" | "onClose"> {
  /** Open at this point; `null` is closed. */
  at: MenuPoint | null;
  /** Escape, a row run, a press outside, a scroll or a resize. */
  onClose: () => void;
  /** Names the menu for screen readers, in the screen's own words. */
  "aria-label": string;
}

export function ContextMenu<T extends object>({
  at,
  onClose,
  ...props
}: ContextMenuProps<T>) {
  const direction = useDirection();
  const anchorRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const isOpen = at !== null;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // What had focus when it opened, for a row that opens a dialog.
  const returnRef = useRef<Element | null>(null);
  if (!isOpen) returnRef.current = null;
  else returnRef.current ??= document.activeElement;

  // React Aria leaves non-modal popovers open on outside presses, and the
  // anchor is fixed, so close on a press, a scroll or a resize outside.
  useEffect(() => {
    if (!isOpen) return;
    const onOutside = (event: Event) => {
      if (
        event.target instanceof Element &&
        event.target.closest(`[${MENU_ATTRIBUTE}="${id}"]`)
      )
        return;
      closeRef.current();
    };
    document.addEventListener("pointerdown", onOutside, true);
    document.addEventListener("scroll", onOutside, true);
    window.addEventListener("resize", onOutside);
    return () => {
      document.removeEventListener("pointerdown", onOutside, true);
      document.removeEventListener("scroll", onOutside, true);
      window.removeEventListener("resize", onOutside);
    };
  }, [isOpen]);

  return (
    <>
      {at
        ? createPortal(
            <div
              ref={anchorRef}
              aria-hidden="true"
              className="pointer-events-none fixed size-px"
              style={{ left: at.x, top: at.y }}
            />,
            document.body,
          )
        : null}
      <AriaPopover
        // Each opening mounts fresh at its own point.
        key={at ? `${at.x},${at.y}` : "closed"}
        triggerRef={anchorRef}
        isOpen={isOpen}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        isNonModal
        // i18n-ignore: React Aria placement, not words
        placement={at?.align === "end" ? "bottom end" : "bottom start"}
        offset={4}
        containerPadding={8}
        dir={direction}
        {...{ [MENU_ATTRIBUTE]: id }}
        className={() =>
          cx(MENU_POPOVER_SURFACE, ACTION_MENU_WIDTH, popMotion())
        }
      >
        <MenuReturnContext.Provider value={() => returnRef.current}>
          <MenuList
            {...props}
            // A keyboard opening lands on the first row, a pointer one on the menu.
            autoFocus={openedByKeyboard() ? "first" : true}
            onClose={onClose}
          />
        </MenuReturnContext.Provider>
      </AriaPopover>
    </>
  );
}
