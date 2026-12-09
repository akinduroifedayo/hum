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

/** The page's main heading, made focusable by script only. */
export function pageHeading(doc: Document = document): HTMLElement | null {
  const heading =
    doc.querySelector<HTMLElement>("main h1") ??
    doc.querySelector<HTMLElement>("h1");
  if (heading && !heading.hasAttribute("tabindex")) heading.tabIndex = -1;
  return heading;
}
