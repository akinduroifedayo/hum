import { type AssetState, isLocked, type WorkOrder } from "@hum/session";
import type { AssetNode } from "./store.ts";

export type EquipmentFilter =
  | "all"
  | "stopped"
  | "work"
  | "review"
  | AssetState;

type Summary = Pick<
  AssetNode,
  "id" | "code" | "name" | "state" | "sync" | "downtime"
>;

const natural = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

export function equipmentIndex<A extends Summary>(
  assets: readonly A[],
  orders: readonly Pick<WorkOrder, "status" | "asset_id">[] | undefined,
) {
  const open = new Map<string, number>();
  for (const order of orders ?? []) {
    if (order.asset_id && !isLocked(order.status)) {
      open.set(order.asset_id, (open.get(order.asset_id) ?? 0) + 1);
    }
  }
  const groups: Record<EquipmentFilter, A[]> = {
    all: [...assets].sort(
      (a, b) =>
        Number(a.code === null) - Number(b.code === null) ||
        natural.compare(a.code ?? "", b.code ?? "") ||
        natural.compare(a.name, b.name),
    ),
    stopped: [],
    work: [],
    review: [],
    in_service: [],
    out_of_service: [],
    in_storage: [],
    retired: [],
  };
  for (const row of groups.all) {
    groups[row.state].push(row);
    if (row.downtime?.restarted_at === null) groups.stopped.push(row);
    if (open.has(row.id)) groups.work.push(row);
    if (row.sync === "needs_review") groups.review.push(row);
  }
  return { groups, open };
}
