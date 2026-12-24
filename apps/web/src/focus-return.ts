type Focusable = { isConnected: boolean; focus?: () => void };

/**
 * Gives focus back to what opened a dialog once the dialog has gone (#679).
 *
 * A `<dialog>` that unmounts without `close()` leaves focus on the page body,
 * so a keyboard user starts again from the top. Focus goes back only when it
 * fell to the page: a dialog that moved focus on purpose (to a new row, a
 * field, another dialog) keeps that choice. When the opener left the page
 * (its row was removed, the button is hidden), focus goes to `fallback`, the
 * page's main heading (DESIGN.md › Dialogs (web) › Close and focus return).
 */
export function restoreFocus(
  opener: Focusable | null,
  doc: { activeElement: { isConnected: boolean } | null; body: unknown },
  fallback?: () => Focusable | null,
): boolean {
  const active = doc.activeElement;
  if (active && active !== doc.body && active.isConnected) return false;
  const target = opener?.isConnected ? opener : (fallback?.() ?? null);
  if (!target?.isConnected || typeof target.focus !== "function") return false;
  target.focus();
  return true;
}

export type Returnable = Focusable & {
  disabled?: boolean;
  getClientRects?: () => { length: number };
};

/**
 * Where focus goes back to when a menu closes that the page stayed under
 * (#871): `opener` while it is on the page, shown and enabled, else
 * `fallback`, the page's main heading. A hidden button (the narrow search
 * once the window widens) is still connected, so `restoreFocus` alone would
 * leave focus on the body.
 */
export function returnTarget<T extends Returnable>(
  opener: T | null,
  fallback: () => T | null,
): T | null {
  const usable =
    opener?.isConnected &&
    !opener.disabled &&
    (opener.getClientRects?.().length ?? 1) > 0;
  return usable ? opener : fallback();
}

/**
 * The main heading of the page in front, made focusable by script only. A page
 * waiting `hidden` under a record opened from it (Parts) can't take focus.
 */
export function pageHeading(doc: Document = document): HTMLElement | null {
  const shown = (headings: string) =>
    [...doc.querySelectorAll<HTMLElement>(headings)].find(
      (heading) => !heading.closest("[hidden]"),
    );
  const heading = shown("main h1") ?? shown("h1") ?? null;
  if (heading && !heading.hasAttribute("tabindex")) heading.tabIndex = -1;
  return heading;
}
