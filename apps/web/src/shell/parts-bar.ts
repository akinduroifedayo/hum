import { partsBarBlocked } from "@hum/session";
import type { MouseEvent, TouchEvent } from "react";

// More opens on mouse press start. A touch or a button click can finish after
// the wait, so remember a rejected start until its click or the next press.
const rejected = new WeakSet<HTMLElement>();

export function guardBarTap(
  event: MouseEvent<HTMLElement> | TouchEvent<HTMLElement>,
) {
  const bar = event.currentTarget;
  if (!bar.contains(event.target as Node)) return;
  const click = event.type === "click";
  if (click && !event.detail) return; // Keyboard or assistive activation.
  const held = rejected.delete(bar);
  if (!partsBarBlocked() && !(click && held)) return;
  if (!click) rejected.add(bar);
  // React registers touchstart as passive. Capture still stops the press.
  if (event.type !== "touchstart") event.preventDefault();
  event.stopPropagation();
}

export const barTapHandlers = {
  onPointerDownCapture: guardBarTap,
  onMouseDownCapture: guardBarTap,
  onTouchStartCapture: guardBarTap,
  onClickCapture: guardBarTap,
};
