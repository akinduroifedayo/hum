/**
 * Scrolling never changes a number (DESIGN.md › Forms and fields › Numbers).
 * A browser steps a focused `<input type="number">` under the wheel, so the
 * field lets go of focus first and the page scrolls as it does elsewhere.
 */
export function keepNumbersFromWheel(page: Document = document): void {
  page.addEventListener(
    "wheel",
    () => {
      const field = page.activeElement;
      if (field?.matches('input[type="number"]:hover'))
        (field as HTMLInputElement).blur();
    },
    { capture: true, passive: true },
  );
}
