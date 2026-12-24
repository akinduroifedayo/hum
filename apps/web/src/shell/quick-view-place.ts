type Box = Pick<DOMRect, "top" | "bottom" | "left" | "right">;

const EDGE = 12;
const GAP = 6;
/** Enough of a shift to read before the panel scrolls. */
const READABLE = 340;

const inside = (at: number, size: number, window: number) =>
  Math.max(EDGE, Math.min(at, window - size - EDGE));

/**
 * Where a quick view opens: under its button, or over it when that side has more
 * room. A button taller than either side, as a full shift can be, gets it beside.
 */
export function quickViewPlace(
  button: Box,
  window: { width: number; height: number },
) {
  const width = Math.min(340, window.width - 2 * EDGE);
  const under = window.height - button.bottom;
  const over = button.top > under;
  const room = Math.max(button.top, under) - EDGE - GAP;
  if (button.bottom - button.top > room) {
    const right = button.right + GAP + width + EDGE <= window.width;
    const top = inside(button.top, READABLE, window.height);
    return {
      left: `${inside(right ? button.right + GAP : button.left - GAP - width, width, window.width)}px`,
      width: `${width}px`,
      top: `${top}px`,
      bottom: "auto",
      maxHeight: `${window.height - top - EDGE}px`,
      transformOrigin: right ? "left top" : "right top",
    };
  }
  const left = inside(button.left, width, window.width);
  const middle = (button.left + button.right) / 2 - left;
  return {
    left: `${left}px`,
    width: `${width}px`,
    top: over ? "auto" : `${button.bottom + GAP}px`,
    bottom: over ? `${window.height - button.top + GAP}px` : "auto",
    maxHeight: `${Math.max(140, room)}px`,
    transformOrigin: `${Math.max(EDGE, Math.min(width - EDGE, middle))}px ${over ? "bottom" : "top"}`,
  };
}
