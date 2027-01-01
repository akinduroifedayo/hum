type Sheet = Pick<
  HTMLDialogElement,
  | "addEventListener"
  | "removeEventListener"
  | "contains"
  | "isConnected"
  | "showModal"
>;
type Page = Pick<
  Document,
  "activeElement" | "addEventListener" | "body" | "removeEventListener"
>;

/**
 * Keeps a mounted sheet open until its owner takes it away. `preventDefault` on
 * `cancel` isn't enough: Chrome sends a repeated close request that can't be
 * refused, and closes the dialog while React still draws it.
 *
 * So Escape is taken at keydown, before it becomes a close request, and asks
 * once however long it is held. The listener is on the page because focus is on
 * the body while a save disables the pressed button, and last, so a list or
 * field that uses Escape has it first. A close that comes another way (Android
 * Back) opens the sheet again, with focus where it was.
 */
export function holdSheetOpen(
  sheet: Sheet,
  ask: (from: HTMLElement | null) => void,
  page: Page = document,
): () => void {
  let focused: HTMLElement | null = null;
  const onFocus = (event: Event) => {
    focused = event.target as HTMLElement;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing)
      return;
    const target = event.target as Node;
    if (target !== page.body && !sheet.contains(target)) return;
    event.preventDefault();
    if (event.repeat) return;
    const active = page.activeElement as HTMLElement | null;
    ask(sheet.contains(active) ? active : null);
  };
  const onClosed = () => {
    if (!sheet.isConnected) return;
    // Opening moves focus to the first control, so note the last one first.
    const last = focused;
    sheet.showModal();
    if (last?.isConnected) last.focus();
  };
  sheet.addEventListener("focusin", onFocus);
  sheet.addEventListener("close", onClosed);
  page.addEventListener("keydown", onKeyDown);
  return () => {
    sheet.removeEventListener("focusin", onFocus);
    sheet.removeEventListener("close", onClosed);
    page.removeEventListener("keydown", onKeyDown);
  };
}
