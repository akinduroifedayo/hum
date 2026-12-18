import type { MovementQueue } from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";

export function transferQueue(
  store: Pick<DeviceStore, "commandsShown" | "command">,
  site: string,
  changed: () => void,
): MovementQueue {
  const table = "part_transfer_site";
  const pending = () =>
    store.commandsShown(table).some((c) => c.site_id === site);
  return {
    pending,
    enqueue(intent, row) {
      if (pending()) return false;
      const b = intent.body;
      if (row) {
        if (
          !row.sync_id ||
          row.destination.site_id !== site ||
          row.needs_rate ||
          row.status !== "in_transit" ||
          typeof b.destination_on_hand !== "number"
        )
          return false;
        store.command(
          table,
          row.sync_id,
          {
            kind: "receive_part_transfer",
            destination_on_hand: b.destination_on_hand,
          },
          site,
        );
      } else {
        if (
          typeof b.id !== "string" ||
          typeof b.source_part_bin_id !== "string" ||
          typeof b.destination_site_id !== "string" ||
          typeof b.destination_bin_id !== "string" ||
          typeof b.quantity !== "number" ||
          typeof b.source_on_hand !== "number"
        )
          return false;
        const serials = b.serial_numbers;
        if (
          serials !== undefined &&
          (!Array.isArray(serials) ||
            !serials.every((serial) => typeof serial === "string"))
        )
          return false;
        store.command(
          table,
          b.id,
          {
            kind: "dispatch_part_transfer",
            source_part_bin_id: b.source_part_bin_id,
            destination_site_id: b.destination_site_id,
            destination_bin_id: b.destination_bin_id,
            quantity: b.quantity,
            source_on_hand: b.source_on_hand,
            ...(serials && { serial_numbers: serials }),
          },
          site,
        );
      }
      changed();
      return true;
    },
  };
}
