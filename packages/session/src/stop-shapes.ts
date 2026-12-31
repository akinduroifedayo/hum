/**
 * What a client can read in a stop beyond the shape before #1734, where every
 * stop had a work order. `no_work_order`: a stop's `work_order` can be null,
 * and `start_uncertain` marks a start nobody is sure of.
 */
export const stopShapes = ["no_work_order"] as const;
export type StopShape = (typeof stopShapes)[number];

/**
 * The client's own `stopShapes`, sent on every call whose answer can hold a
 * report's stops. An older client refuses a whole report over one stop with no
 * work order, so without this the server sends the shape that client reads.
 */
export const STOP_SHAPES_HEADER = "x-hum-stop-shapes";

export function readsStopShape(
  header: string | undefined,
  shape: StopShape,
): boolean {
  return header?.split(",").some((each) => each.trim() === shape) ?? false;
}
