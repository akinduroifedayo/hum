import {
  isLocked,
  isWorkOrderStatus,
  type PartKitCommand,
  parsePartKitCommand,
} from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";

type KitStore = Pick<DeviceStore, "record" | "commandsShown" | "command">;

export function hasQueuedKit(store: KitStore, id: string) {
  return store
    .commandsShown("work_order")
    .some(
      (change) =>
        change.record_id === id && parsePartKitCommand(change.fields) !== null,
    );
}

export function queuePartKit(
  store: KitStore,
  id: string,
  command: PartKitCommand,
) {
  const record = store.record("work_order", id);
  const status = record?.data.status;
  const fields = parsePartKitCommand(command);
  if (
    !fields ||
    !record?.version ||
    !isWorkOrderStatus(status) ||
    isLocked(status) ||
    hasQueuedKit(store, id)
  )
    return false;
  store.command("work_order", id, fields);
  return true;
}
