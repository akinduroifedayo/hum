/**
 * The filter chip menu's own contents rules (DESIGN.md › Menus and action
 * pop-ups (web) › Keys and focus). The shared Popover places, dismisses and
 * returns focus; these are the choices the chip menu makes on top of it, used
 * by `ChipMenu` and the Delivery log's `PersonMenu`.
 */

/** A chip that sets one value, or one that toggles several. */
export type ChipChoice = "single" | "multiple";

/**
 * A key on the chip: Enter and Space press the button, which opens a shut
 * menu; ↓ opens it too. Either way the first row is highlighted.
 */
export function chipKey(key: string): "press" | "open" | null {
  if (key === "Enter" || key === " ") return "press";
  if (key === "ArrowDown") return "open";
  return null;
}

/**
 * Whether a press on the chip leaves the menu open. `openAtPress` is whether
 * it was open when the pointer went down: by the click the menu may already
 * have shut (focus left it), and the press must not open it again. A key
 * press has no pointer down, so it toggles what is open now.
 */
export function openAfterPress(
  openAtPress: boolean | null,
  open: boolean,
): boolean {
  return !(openAtPress ?? open);
}

/** A single choice shuts the menu on pick; a multiple choice stays open. */
export function closesOnPick(choice: ChipChoice): boolean {
  return choice === "single";
}

/** Where focus lands on open: the search field if the menu has one. */
export function focusOnOpen(hasSearch: boolean): "search" | "first-row" {
  return hasSearch ? "search" : "first-row";
}

/**
 * Escape in the Delivery log Person search: the first press with words in the
 * field clears them and keeps the menu open; a later press shuts it.
 */
export function searchEscape(query: string): "clear-query" | "close" {
  return query === "" ? "close" : "clear-query";
}

/** The key of a chip's "any" or "all" row. */
export const ANY = "any";
