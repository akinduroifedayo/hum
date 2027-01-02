// A blocked save can scroll a discard button under the next tap. Keep the
// start across renders and check it again at click, even for a held press.
export function createProposalGuard(now = () => performance.now()) {
  let until = -Infinity;
  const starts = new WeakMap<object, number>();
  return {
    block() {
      until = now() + 500;
    },
    button(act: () => void) {
      return {
        onPointerDown(event: {
          currentTarget: object;
          preventDefault(): void;
        }) {
          const start = now();
          starts.set(event.currentTarget, start);
          if (start < until) event.preventDefault();
        },
        onPointerCancel(event: { currentTarget: object }) {
          starts.delete(event.currentTarget);
        },
        onClick(event: { currentTarget: object; detail: number }) {
          const start = starts.get(event.currentTarget);
          starts.delete(event.currentTarget);
          if (event.detail && start !== undefined && start < until) return;
          act();
        },
      };
    },
  };
}

// Hit testing includes the sheet's clipping and any sticky header or dock.
function visible(element: HTMLElement) {
  const { left, width, top, bottom } = element.getBoundingClientRect();
  return [top + 1, bottom - 1].every((y) =>
    element.contains(
      element.ownerDocument.elementFromPoint(left + width / 2, y),
    ),
  );
}

export function focusProposalError(
  input: HTMLElement,
  label = input,
  error = input,
  row = input,
) {
  input.focus({ preventScroll: true });
  if ([input, label, error].every(visible)) return;
  row.scrollIntoView({ block: "center" });
  // In a short sheet, keep the error beside the input if they fit.
  if (!visible(error)) error.scrollIntoView({ block: "nearest" });
  if (!visible(input)) input.scrollIntoView({ block: "nearest" });
}
