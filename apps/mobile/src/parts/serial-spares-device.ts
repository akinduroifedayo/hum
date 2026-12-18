import type {
  SerialRepairOrder,
  SerialSpareCommand,
  SerialSpares,
} from "@hum/session";
import type { PhoneMovementDevice } from "./part-issue-queue.ts";

const actionTable = "serial_spare_action";
const repairTable = "serial_spare_repair_cycle";

export function serialSparesDevice(device: PhoneMovementDevice | undefined) {
  const snapshots = new Map<string, SerialSpares>();
  const available = new Map<string, string[]>();
  const repairs = new Map<string, SerialRepairOrder>();
  const key = (site: string, part: string) => `${site}/${part}`;
  function pending(site: string, cycle: string) {
    return Boolean(
      device
        ?.store()
        ?.recordsWithSync(actionTable)
        .some(
          ({ record, sync }) =>
            record.site_id === site &&
            record.data.cycle_id === cycle &&
            (sync === "saved_on_device" ||
              sync === "queued" ||
              sync === "uploading"),
        ),
    );
  }
  function removals(site: string, order: string) {
    return (device?.store()?.recordsWithSync(repairTable) ?? []).filter(
      ({ record }) =>
        record.site_id === site && record.data.repair_work_order_id === order,
    );
  }
  return {
    available: (site: string, bin: string) => available.get(key(site, bin)),
    saveAvailable: (site: string, bin: string, rows: string[]) =>
      available.set(key(site, bin), rows),
    repair: (site: string, order: string) => repairs.get(key(site, order)),
    saveRepair(site: string, order: string, view: SerialRepairOrder | null) {
      if (view) repairs.set(key(site, order), view);
      else repairs.delete(key(site, order));
    },
    removalStatus(site: string, order: string, issue: string) {
      return removals(site, order).find(
        ({ record }) => record.data.original_issue_id === issue,
      )?.sync;
    },
    removalRevision(site: string, order: string) {
      return removals(site, order)
        .map(({ record, sync }) => `${record.id}/${record.version}/${sync}`)
        .join(",");
    },
    queueRemoval(site: string, order: string, issue: string, id: string) {
      const store = device?.store();
      if (
        !device ||
        !store ||
        !repairs
          .get(key(site, order))
          ?.installed.some((row) => row.id === issue) ||
        removals(site, order).some(
          ({ record }) => record.data.original_issue_id === issue,
        )
      )
        return false;
      store.create(
        repairTable,
        site,
        { original_issue_id: issue, repair_work_order_id: order },
        undefined,
        id,
      );
      device.onWrite();
      return true;
    },
    read: (site: string, part: string) =>
      snapshots.get(key(site, part)) ?? null,
    save: (site: string, part: string, value: SerialSpares | null) => {
      if (value) snapshots.set(key(site, part), value);
      else snapshots.delete(key(site, part));
    },
    canQueue: () => Boolean(device?.store()),
    refresh: () => device?.onWrite(),
    settled(site: string, part: string) {
      const cycles = new Set(
        snapshots.get(key(site, part))?.spares.map(({ cycle }) => cycle.id),
      );
      if (!cycles.size) return "";
      const actions = device?.store()?.recordsWithSync(actionTable) ?? [];
      return actions
        .filter(
          ({ record, sync }) =>
            record.site_id === site &&
            typeof record.data.cycle_id === "string" &&
            cycles.has(record.data.cycle_id) &&
            (record.version > 0 || sync === "needs_review"),
        )
        .map(({ record, sync }) => `${record.id}/${record.version}/${sync}`)
        .sort()
        .join(",");
    },
    pending,
    queue(
      site: string,
      part: string,
      cycle: string,
      command: SerialSpareCommand,
    ) {
      const store = device?.store();
      const spare = snapshots
        .get(key(site, part))
        ?.spares.find((row) => row.cycle.id === cycle);
      if (
        !device ||
        !store ||
        command.kind !== "inspect" ||
        !spare?.eligibility.inspect ||
        spare.inspection_pending ||
        pending(site, cycle) ||
        store
          .confirmedRecords(actionTable)
          .some((row) => row.site_id === site && row.data.cycle_id === cycle)
      )
        return false;
      store.create(
        actionTable,
        site,
        { cycle_id: cycle, outcome: command.outcome },
        undefined,
        command.id,
        spare.repair_order?.id,
      );
      device.onWrite();
      return true;
    },
  };
}
