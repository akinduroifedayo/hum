// The shared first-load timing (DESIGN.md › Empty, Loading, Error and
// Offline › Loading): the frame at once, then static skeleton bars from 300ms
// for as long as the wait lasts.
import { SKELETON_DELAY_MS } from "./notifications-model.ts";

export type LoadingPhase = "frame" | "skeleton";

export function loadingPhase(elapsedMs: number): LoadingPhase {
  return elapsedMs >= SKELETON_DELAY_MS ? "skeleton" : "frame";
}
