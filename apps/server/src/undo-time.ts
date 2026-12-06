import { UNDO_MS } from "@hum/session";

/** The time one way for an Undo to reach Hum. */
export const REVIEW_UNDO_TRIP_MS = 1000;
/**
 * Hum's Undo time for a decision (#77) and for putting on hold (#158): the
 * 10 seconds people see, plus one second in transit, on Hum's clock.
 */
export const REVIEW_UNDO_GRACE_MS = UNDO_MS + REVIEW_UNDO_TRIP_MS;
