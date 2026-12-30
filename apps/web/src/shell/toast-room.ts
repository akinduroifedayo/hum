/**
 * Gives toasts a strip of their own at the top of a page's sheet, as tall as
 * they are now, so they cover nothing there. The page's CSS places them and
 * takes `--toast-room` from the sheet. A toast's words can be any length, so no
 * fixed gap would do. What the person was reading or about to press stays where
 * it is on screen, and keyboard focus comes back out if the strip takes its place.
 */
export function toastRoom(sheet: HTMLElement | null) {
  const shell = sheet?.closest<HTMLElement>(".shell");
  // A dialog has a region of its own, over what it opened on.
  const region = shell?.querySelector<HTMLElement>(
    ":scope > .shell-toast-region",
  );
  if (!sheet || !shell || !region) return;
  const measure = () => {
    const at = sheet.querySelector<HTMLElement>(":focus-visible");
    const box = at?.getBoundingClientRect();
    const { top, bottom } = sheet.getBoundingClientRect();
    const was = sheet.clientTop;
    const seen = box && box.bottom > top + was && box.top < bottom;
    shell.style.setProperty("--toast-room", `${region.offsetHeight}px`);
    // Most browsers hold a scrolled page still themselves. Twice would move it.
    if (sheet.scrollTop > 0 && !CSS.supports("overflow-anchor", "auto"))
      sheet.scrollTop += sheet.clientTop - was;
    if (seen) at?.scrollIntoView({ block: "nearest" });
  };
  const resize = new ResizeObserver(measure);
  resize.observe(region);
  measure();
  return () => {
    resize.disconnect();
    shell.style.removeProperty("--toast-room");
  };
}
