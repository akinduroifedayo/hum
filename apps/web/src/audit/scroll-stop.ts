/**
 * Whether a scroll area needs to be a Tab stop itself, so the keyboard can
 * scroll it. Chromium and Firefox do this on their own; WebKit doesn't. It
 * stays one while it holds focus: taking it away would drop focus to the page.
 */
export function needsScrollStop(area: {
  scrollHeight: number;
  clientHeight: number;
  /** Something inside takes focus, and scrolls the area from there. */
  hasControl: boolean;
  focused: boolean;
}): boolean {
  return (
    area.focused || (area.scrollHeight > area.clientHeight && !area.hasControl)
  );
}
