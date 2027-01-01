import { partsBarBlocked } from "@hum/session";
import type { MouseEvent, TouchEvent } from "react";

// A rejected touch can produce pointerdown, touchstart, then compatibility
// mouse events after release. More acts on down, other tabs on click.
const rejected = new WeakMap<
  HTMLElement,
  "touchPointer" | "touch" | "pointer" | "mouse"
>();

export function guardBarTap(
  event: MouseEvent<HTMLElement> | TouchEvent<HTMLElement>,
) {
  const bar = event.currentTarget;
  if (!bar.contains(event.target as Node)) return;
  const { type } = event;
  if (type === "click" && !event.detail) return; // Keyboard or assistive activation.
  const held = rejected.get(bar);
  rejected.delete(bar);
  if (type === "pointercancel" || type === "touchcancel") return;

  const native = event.nativeEvent as Event & {
    pointerType?: string;
    sourceCapabilities?: { firesTouchEvents: boolean } | null;
  };
  const compatibility =
    type === "mousedown" &&
    (held === "pointer" ||
      ((held === "touch" || held === "touchPointer") &&
        native?.sourceCapabilities?.firesTouchEvents !== false));
  const continuation =
    compatibility ||
    (type === "touchstart" && held === "touchPointer") ||
    (type === "click" && held !== undefined);
  // A busy main thread may deliver a down after the guard has elapsed.
  // React substitutes wall time for a zero timestamp, so prefer the native one.
  if (!continuation && !partsBarBlocked(native?.timeStamp ?? event.timeStamp))
    return;

  if (type === "pointerdown")
    rejected.set(
      bar,
      native?.pointerType === "touch" ? "touchPointer" : "pointer",
    );
  if (type === "touchstart") rejected.set(bar, "touch");
  if (type === "mousedown") rejected.set(bar, "mouse");
  // React registers touchstart as passive. Capture still stops the press.
  if (type !== "touchstart") event.preventDefault();
  event.stopPropagation();
}

export const barTapHandlers = {
  onPointerDownCapture: guardBarTap,
  onMouseDownCapture: guardBarTap,
  onTouchStartCapture: guardBarTap,
  onPointerCancelCapture: guardBarTap,
  onTouchCancelCapture: guardBarTap,
  onClickCapture: guardBarTap,
};
