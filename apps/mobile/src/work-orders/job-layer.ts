import { useEffect, useRef } from "react";
import type { WorkOrderOpen } from "./WorkOrdersScreen";

type Open = WorkOrderOpen | null;

/**
 * Whether the open job is drawn in the app's own window on an iPhone, under
 * the sheets it was opened from, which leave and show it (#1734). It waits on
 * no window event: the last one can come late or never.
 *
 * An assumption, not a proof: UIKit keeps what is leaving over the app until
 * it has gone, so a finger that reaches the job, or its Back, finds the way
 * clear for the next window. Nothing here guards against one that comes sooner.
 */
export const onJobLayer = (open: Open, ios: boolean) =>
  ios && open?.kind === "page" && open.layer === true;

/** A job stays where it was drawn while another, or its form, takes its place. */
export const sameLayer = (from: Open, to: Open): Open =>
  to && to.kind !== "week" && from && from.kind !== "week" && from.layer
    ? { ...to, layer: true }
    : to;

/**
 * Whether the open job has left this phone. An unavailable list tells us
 * nothing, as does a follow-up just saved that hasn't appeared yet.
 */
export function useJobLeft(
  id: string | null,
  here: boolean | undefined,
): boolean {
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (here || id === null) seen.current = id;
  });
  return id !== null && here === false && seen.current === id;
}
