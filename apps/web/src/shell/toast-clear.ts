import { flushSync } from "react-dom";

/** The gap a toast keeps above a dialog, and from the window's edge there. */
const GAP = 8;

/**
 * Where a toast goes while a dialog is open: `rest` is its ordinary place, when
 * no part of that is on the dialog. A number is above the dialog, up from the
 * window's end, when all of it fits there. `null` is nowhere: it has to wait.
 * Every number is in the window.
 */
export function clearPlace(
  toast: {
    top: number;
    bottom: number;
    left: number;
    right: number;
    height: number;
  },
  dialog: { top: number; left: number; width: number; height: number },
  windowHeight: number,
): "rest" | number | null {
  const { top, left, width, height } = dialog;
  if (
    toast.bottom <= top ||
    toast.top >= top + height ||
    toast.right <= left ||
    toast.left >= left + width
  )
    return "rest";
  return top >= toast.height + 2 * GAP ? windowHeight - top + GAP : null;
}

/**
 * Tells where `toast` goes by `dialog`, now and each time either changes size,
 * until the returned release runs. `toast` is a hidden one in its ordinary place.
 */
export function watchPlace(
  toast: HTMLElement,
  dialog: HTMLElement,
  tell: (place: ReturnType<typeof clearPlace>) => void,
  warning?: HTMLElement | null,
) {
  const look = () => {
    if (warning) {
      // Only the part of the warning showing inside the scrolling body counts.
      const bounds = toast.getBoundingClientRect();
      const clip = warning
        .closest?.(".at-dialog-body")
        ?.getBoundingClientRect();
      const lines = warning.getClientRects?.() ?? [
        warning.getBoundingClientRect(),
      ];
      const covered = Array.from(lines).some(
        (line) =>
          Math.max(bounds.top, line.top, clip?.top ?? -Infinity) <
            Math.min(bounds.bottom, line.bottom, clip?.bottom ?? Infinity) &&
          Math.max(bounds.left, line.left, clip?.left ?? -Infinity) <
            Math.min(bounds.right, line.right, clip?.right ?? Infinity),
      );
      tell(covered ? null : "rest");
      return;
    }
    tell(
      clearPlace(
        toast.getBoundingClientRect(),
        // It may still be sliding in, so its own offsets say where it will be.
        {
          top: dialog.offsetTop,
          left: dialog.offsetLeft,
          width: dialog.offsetWidth,
          height: dialog.offsetHeight,
        },
        innerHeight,
      ),
    );
  };
  look();
  // Drawn before this frame is painted, so it never lies on a dialog that grew.
  const beforePaint = () => flushSync(look);
  const resize = new ResizeObserver(beforePaint);
  resize.observe(dialog);
  resize.observe(toast);
  if (warning) {
    resize.observe(warning);
    dialog.addEventListener("scroll", beforePaint, true);
    dialog.addEventListener("animationend", look);
  }
  window.addEventListener("resize", look);
  return () => {
    resize.disconnect();
    if (warning) {
      dialog.removeEventListener("scroll", beforePaint, true);
      dialog.removeEventListener("animationend", look);
    }
    window.removeEventListener("resize", look);
  };
}
