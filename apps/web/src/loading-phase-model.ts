// The shared first-load timing (DESIGN.md › Empty, Loading, Error and
// Offline › Loading): the frame at once, static skeleton bars from 300ms, the
// long-wait loader over the still skeleton from 2s.
import { SKELETON_DELAY_MS } from "./notifications-model.ts";

/** A first load longer than this hands the skeleton over to the long-wait loader. */
export const LONG_WAIT_MS = 2000;

export type LoadingPhase = "frame" | "skeleton" | "long-wait";

/** What a first load shows `elapsedMs` after it started. */
export function loadingPhase(elapsedMs: number): LoadingPhase {
  if (elapsedMs >= LONG_WAIT_MS) return "long-wait";
  if (elapsedMs >= SKELETON_DELAY_MS) return "skeleton";
  return "frame";
}
