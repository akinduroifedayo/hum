/** Ref for the minimized Ask Hum bar. It floats over the lower right, so a page
    with a bar of its own down there keeps this much of it free. */
export function askRoom(pill: HTMLElement | null) {
  const shell = pill?.closest<HTMLElement>(".shell");
  if (!pill || !shell) return;
  const measure = () => {
    shell.style.setProperty("--ask-pill-width", `${pill.offsetWidth}px`);
    shell.style.setProperty("--ask-pill-height", `${pill.offsetHeight}px`);
  };
  const resize = new ResizeObserver(measure);
  resize.observe(pill);
  measure();
  return () => {
    resize.disconnect();
    shell.style.removeProperty("--ask-pill-width");
    shell.style.removeProperty("--ask-pill-height");
  };
}
