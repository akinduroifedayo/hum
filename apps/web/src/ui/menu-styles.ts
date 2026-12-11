// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE

/**
 * The shared look of menu surfaces: Menu, Select and Combobox lists keep
 * their own React Aria semantics (action menu, single-value listbox) and
 * share the panel, motion and rows from here.
 *
 * Hum's skin (DESIGN.md › Component sources, Surfaces and copy):
 * `--bg-elevated`, the hairline and `--shadow-float` on `--radius-md`, rows
 * at `--radius-xs` so they sit concentric 4px inside. BoardUI's blur and
 * colour fades are out; the panel pops with `motion-pop` (scale 0.95 and
 * opacity from the trigger on `--duration-popover`).
 */
export const MENU_POPOVER_SURFACE = [
  // Above a Modal or Drawer, so a menu opened inside one renders over it.
  "z-110 box-border max-w-[calc(100vw-32px)] overflow-y-auto",
  "rounded-md border border-solid border-hairline bg-elevated p-1 shadow-float",
  "outline-none motion-pop",
].join(" ");

/** A menu as wide as its trigger, never narrower than 200px. */
// i18n-ignore: Tailwind classes, not words
export const MENU_POPOVER_WIDTH = "w-(--trigger-width) min-w-50";

export const MENU_ITEMS_CONTAINER =
  "m-0 flex w-full list-none flex-col gap-0.5 p-0 outline-none";

export const MENU_ITEM = [
  "box-border flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-xs px-2 py-1.5 text-start",
  "font-sans text-body text-text-primary no-underline outline-none",
  "ui-disabled",
].join(" ");

export const MENU_ITEM_ACTIVE = "bg-dropdown-item-hover-background";

/** Pointer hover and keyboard focus light the same row. */
export const MENU_ITEM_INTERACTIVE =
  "ui-hover:bg-dropdown-item-hover-background data-focused:bg-dropdown-item-hover-background";

/** A hairline between groups of rows, bleeding through the panel padding. */
export const MENU_DIVIDER = "-mx-1 my-1 h-px border-0 bg-separator-border";

export const MENU_SECTION_HEADER =
  "px-2 pt-1.5 pb-1 font-sans text-meta text-text-tertiary";
