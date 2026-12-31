import { partsBarBlocked } from "@hum/session";
import type { MouseEvent } from "react";

/** Only taps on the exposed bar, never keyboard activation or a portalled menu. */
export function guardBarTap(event: MouseEvent<HTMLElement>) {
  if (
    event.detail &&
    partsBarBlocked() &&
    event.currentTarget.contains(event.target as Node)
  ) {
    event.preventDefault();
    event.stopPropagation();
  }
}
