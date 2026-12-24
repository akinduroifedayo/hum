// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE

/**
 * The shared look of menu surfaces: Menu, Select and Combobox lists keep
 * their own React Aria semantics (action menu, single-value listbox) and
 * share the panel, motion and rows from here.
 *
 * Hum's skin (DESIGN.md › Component sources, Surfaces and copy):
 * `--bg-elevated`, the hairline and `--shadow-float` on `--radius-lg`, rows
 * at `--radius-sm` so they sit concentric 4px inside. BoardUI's blur and
 * colour fades are out; the panel pops with `motion-pop` (scale 0.95 and
 * opacity from the trigger on `--duration-popover`).
 */
export const MENU_POPOVER_SURFACE = [
  // Above a Modal or Drawer, so a menu opened inside one renders over it.
  "z-110 box-border max-w-[calc(100vw-32px)] overflow-y-auto",
  "rounded-lg border border-solid border-hairline bg-elevated p-1 shadow-float",
  "outline-none motion-pop",
].join(" ");

/** A menu as wide as its trigger, never narrower than 200px. */
// i18n-ignore: Tailwind classes, not words
export const MENU_POPOVER_WIDTH = "w-(--trigger-width) min-w-50";

export const MENU_ITEMS_CONTAINER =
  "m-0 flex w-full list-none flex-col gap-0.5 p-0 outline-none";

export const MENU_ITEM = [
  // A list that scrolls keeps each row as tall as its words.
  "box-border flex min-h-8 w-full shrink-0 cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-start",
  "font-sans text-body text-text-primary no-underline outline-none",
  "ui-disabled",
].join(" ");

export const MENU_ITEM_ACTIVE = "bg-dropdown-item-hover-background";

/** Pointer hover and keyboard focus light the same row. */
export const MENU_ITEM_INTERACTIVE =
  "ui-hover:bg-dropdown-item-hover-background data-focused:bg-dropdown-item-hover-background";

/**
 * Action menus only (DESIGN.md › Menus and action pop-ups (web) (#870)):
 * 220px wide, growing with the labels to 320px; rows 44px tall below 768px;
 * the highlighted row on the tray fill, keyboard focus adding Hum's ring
 * inset. Select and Combobox lists keep the rows above until their ticket.
 */
export const ACTION_MENU_WIDTH =
  "w-max min-w-55 max-w-[min(320px,calc(100vw-16px))]";

export const ACTION_MENU_ITEM =
  "max-md:min-h-11 ui-hover:bg-tray data-focused:bg-tray data-focus-visible:ui-focus-ring-inset";

/** A hairline between groups of rows, across the panel's inner width. */
export const MENU_DIVIDER = "my-1 h-px border-0 bg-separator-border";

export const MENU_SECTION_HEADER =
  "px-2 pt-1.5 pb-1 font-sans text-meta text-text-tertiary";
