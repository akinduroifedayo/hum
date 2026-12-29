import type { KeyboardEvent } from "react";

/** Keep Tab cycling through the open Manage drawer or entry panel. */
export function cyclePanelFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "Tab") return;
  const controls = event.currentTarget.querySelectorAll<HTMLElement>(
    'button:enabled:not([hidden]), a[href], input:enabled, [tabindex="0"]',
  );
  const first = controls[0];
  const last = controls[controls.length - 1];
  if (event.target === (event.shiftKey ? first : last)) {
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  }
}
