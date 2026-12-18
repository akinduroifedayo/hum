import {
  issuesFromMovements,
  type PartIssueInput,
  type PartIssueScope,
  type PartMovement,
  type PartReturnInput,
  parsePartMovement,
  partsCountForCloseOut,
} from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";

type MovementStore = Pick<
  DeviceStore,
  "create" | "record" | "confirmedRecords" | "recordsWithSync" | "outbox"
>;
export type PhoneMovementIntent =
  | { kind: "issue"; input: PartIssueInput }
  | { kind: "return"; issueId: string; input: PartReturnInput };

export interface PhoneMovementDevice {
  store: () => MovementStore | null;
  onWrite: () => void;
}

const table = "part_movement";

export function queuePartMovement(
  store: MovementStore,
  site: string,
  intent: PhoneMovementIntent,
) {
  const { id, ...fields } = intent.input;
  if (store.record(table, id)) return false;
  if (intent.kind === "issue") {
    const order =
      "work_order_id" in intent.input
        ? store.record("work_order", intent.input.work_order_id)
        : undefined;
    if ("work_order_id" in intent.input && order?.site_id !== site)
      return false;
    store.create(table, site, fields, undefined, id);
  } else {
    const original = store.record(table, intent.issueId);
    if (original && original.site_id !== site) return false;
    store.create(
      table,
      site,
      { ...fields, issue_id: intent.issueId },
      undefined,
      id,
    );
  }
  return true;
}

export interface QueuedPartIssue {
  id: string;
  serial_number?: string;
  quantity: number;
  part_bin_id: string;
  work_order_id: string | null;
  asset_id: string | null;
  cost_centre: string | null;
  made_at: string | null;
  remaining_quantity: number;
  returned_quantity: number;
}

export function phoneMovementSnapshot(
  store: MovementStore,
  site: string,
  scope: PartIssueScope,
) {
  const rows: PartMovement[] = [];
  for (const record of store.confirmedRecords(table)) {
    if (record.site_id !== site) continue;
    try {
      const { quantity, unit_cost, amount, variance, receipt_unit_cost } =
        record.data;
      rows.push(
        parsePartMovement(
          {
            ...record.data,
            id: record.id,
            site_id: record.site_id,
            quantity:
              typeof quantity === "string" ? Number(quantity) : quantity,
            unit_cost:
              typeof unit_cost === "number" ? unit_cost.toFixed(4) : unit_cost,
            amount: typeof amount === "number" ? amount.toFixed(4) : amount,
            ...(typeof variance === "number"
              ? { variance: variance.toFixed(4) }
              : {}),
            ...(typeof receipt_unit_cost === "number"
              ? { receipt_unit_cost: receipt_unit_cost.toFixed(4) }
              : {}),
          },
          site,
        ),
      );
    } catch {
      // A row the phone cannot read cannot supply a quantity or credit.
    }
  }
  const issues = issuesFromMovements(rows, scope);
  const pending = store.recordsWithSync(table).flatMap(({ record, sync }) => {
    if (
      record.site_id !== site ||
      record.version > 0 ||
      (sync !== "saved_on_device" && sync !== "queued" && sync !== "uploading")
    )
      return [];
    const fields = record.data;
    const issueId =
      typeof fields.issue_id === "string" ? fields.issue_id : null;
    const belongs = issueId
      ? issues.some(({ id }) => issueId === id) ||
        (() => {
          const original = store.record(table, issueId);
          return (
            original?.site_id === site &&
            (!scope.work_order_id ||
              original.data.work_order_id === scope.work_order_id) &&
            (!scope.part_id ||
              store.record("part_bin", String(original.data.part_bin_id))?.data
                .part_id === scope.part_id)
          );
        })()
      : (!scope.work_order_id ||
          fields.work_order_id === scope.work_order_id) &&
        (!scope.part_id ||
          store.record("part_bin", String(fields.part_bin_id))?.data.part_id ===
            scope.part_id);
    if (!belongs || typeof fields.quantity !== "number") return [];
    return [
      {
        id: record.id,
        serial:
          typeof fields.serial_number === "string"
            ? fields.serial_number
            : null,
        issueId,
        quantity: fields.quantity,
        binId:
          typeof fields.part_bin_id === "string" ? fields.part_bin_id : null,
      },
    ];
  });
  const changes = store.outbox();
  const queuedIssues: QueuedPartIssue[] = pending.flatMap(
    ({ id, serial, issueId, quantity, binId }) => {
      if (issueId || !binId) return [];
      const original = store.record(table, id);
      const data = original?.data;
      if (!data) return [];
      const text = (field: string) =>
        typeof data[field] === "string" ? (data[field] as string) : null;
      return [
        {
          id,
          quantity,
          part_bin_id: binId,
          ...(serial && { serial_number: serial }),
          work_order_id: text("work_order_id"),
          asset_id: text("asset_id"),
          cost_centre: text("cost_centre"),
          made_at:
            changes.find(
              ({ change }) => change.record_id === id && change.table === table,
            )?.change.made_at ?? null,
          remaining_quantity: quantity,
          returned_quantity: 0,
        },
      ];
    },
  );
  return {
    issues,
    pending,
    queuedIssues,
    returns: rows.filter(
      (row) =>
        row.issue_id !== null && issues.some(({ id }) => id === row.issue_id),
    ),
  };
}

export function hasCatalogueParts(
  store: MovementStore,
  site: string,
  order: string,
) {
  const { issues, pending } = phoneMovementSnapshot(store, site, {
    work_order_id: order,
  });
  return (
    issues.some(partsCountForCloseOut) ||
    pending.some(({ issueId }) => issueId === null)
  );
}
