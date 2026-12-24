/** Ref for a page's action bar. On a narrow page a toast sits above the bar,
    so it never covers the buttons. */
export function liftToast(bar: HTMLElement | null) {
  const shell = bar?.closest<HTMLElement>(".shell");
  if (!bar || !shell) return;
  const measure = () =>
    shell.style.setProperty(
      "--toast-action-bar-height",
      `${bar.offsetHeight}px`,
    );
  const resize = new ResizeObserver(measure);
  resize.observe(bar);
  measure();
  return () => {
    resize.disconnect();
    shell.style.removeProperty("--toast-action-bar-height");
  };
}
