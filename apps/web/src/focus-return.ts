/**
 * Gives focus back to what opened a dialog once the dialog has gone (#679).
 *
 * A `<dialog>` that unmounts without `close()` leaves focus on the page body,
 * so a keyboard user starts again from the top. Focus goes back only when it
 * fell to the page: a dialog that moved focus on purpose (to a new row, a
 * field, another dialog) keeps that choice, and an opener that left the page
 * is not focused.
 */
export function restoreFocus(
  opener: { isConnected: boolean; focus?: () => void } | null,
  doc: { activeElement: { isConnected: boolean } | null; body: unknown },
): boolean {
  if (!opener?.isConnected || typeof opener.focus !== "function") return false;
  const active = doc.activeElement;
  if (active && active !== doc.body && active.isConnected) return false;
  opener.focus();
  return true;
}
