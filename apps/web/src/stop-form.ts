import type { AssetRow, AssetStop } from "@hum/session";

/**
 * What a person may do with a machine's stops, whatever the connection. A
 * dropped connection hides the buttons, but it takes nobody's rights away.
 */
export function stopRights({
  state,
  stops,
  recordable,
  mayRecordHere,
}: {
  state: AssetRow["state"];
  stops: readonly AssetStop[];
  /** The unfinished work here they are assigned. */
  recordable: readonly { id: string }[];
  /** The permission to record one with no work order. */
  mayRecordHere: boolean;
}) {
  const active = state !== "retired";
  const running = stops.find((stop) => stop.restarted_at === null) ?? null;
  const may = active && !running;
  return {
    active,
    running,
    record: may && (mayRecordHere || recordable.length === 1),
    /** They record on their own work, and there is more than one to choose. */
    several: may && !mayRecordHere && recordable.length > 1,
    restart: (stop: AssetStop) =>
      active &&
      stop.restarted_at === null &&
      (mayRecordHere ||
        (stop.work_order_id
          ? recordable.some(({ id }) => id === stop.work_order_id)
          : recordable.length > 0)),
  };
}

export interface OrderChoice {
  id: string;
  label: string;
}

/**
 * The work orders a form offers. The one already chosen stays in view when
 * the list moves on without it, so nothing goes to Hum unseen. Hum still
 * refuses it if the person may no longer use it.
 */
export const offeredOrders = (
  orders: readonly OrderChoice[],
  chosen: OrderChoice | null,
): readonly OrderChoice[] =>
  chosen && !orders.some(({ id }) => id === chosen.id)
    ? [...orders, chosen]
    : orders;
