import {
  type ApprovalPastWork,
  hundredths,
  labourAccess,
  otherCostKind,
  otherCostLines,
  sumDirectPurchaseCosts,
  sumPartsCost,
  timeSheet,
  workOrderCost,
  workOrderLabour,
} from "@hum/session";
import type { PoolClient } from "pg";
import { heldList } from "./access.ts";
import { directPurchaseCostRows } from "./direct-purchases.ts";
import { byOrder, costRows, readLabourSetting } from "./labour.ts";
import { otherCostRows } from "./other-cost.ts";
import { workOrderStockPartRows } from "./part-cost.ts";
import { readSimilarFixes } from "./similar-fixes.ts";
import type { ApprovalReader } from "./work-order-approval-reads.ts";
import { holdsOf, timeOf } from "./work-order-time.ts";

/**
 * Similar past fixes for an approver (#1492), with what each took and cost.
 * Someone who may not see labour cost gets each one's parts alone, and Hum
 * doesn't read the labour cost for them at all (Labour and other cost rule 7).
 * The caller has checked that the person may read the approval.
 */
export async function readPastWork(
  db: PoolClient,
  reader: ApprovalReader,
  workOrderId: string,
  now: number,
): Promise<ApprovalPastWork> {
  const { rows } = await db.query<{
    site_id: string;
    currency: string;
    asset_type: string | null;
  }>(
    `SELECT w.site_id, s.currency, t.name AS asset_type
     FROM work_order w JOIN site s ON s.id = w.site_id
     LEFT JOIN asset a ON a.id = w.asset_id
     LEFT JOIN asset_type t ON t.id = a.asset_type_id
     WHERE w.id = $1`,
    [workOrderId],
  );
  const order = rows[0];
  if (!order) throw new Error("the approval's work order does not read");
  const { currency, asset_type } = order;
  const setting = await readLabourSetting(db, order.site_id);
  const guest = reader.held.guest === true;
  const access = labourAccess(
    { roles: heldList(reader.held), guest },
    setting.labour_cost_open,
  );
  const fixes = await readSimilarFixes(db, reader.id, workOrderId, {
    guest,
    now,
  });
  const ids = fixes.map(({ id }) => id);
  const purchases = byOrder(await directPurchaseCostRows(db, ids));
  const stock = byOrder(await workOrderStockPartRows(db, ids));
  const partsOf = (id: string) =>
    sumPartsCost(purchases.get(id) ?? [], stock.get(id) ?? []);
  let amountOf = (id: string) => partsOf(id).amount;
  if (access.cost) {
    const times = byOrder(await timeOf(db, ids));
    const holds = byOrder(await holdsOf(db, ids));
    const costs = byOrder(await costRows(db, ids));
    const other = byOrder(await otherCostRows(db, ids));
    const at = new Date(now).toISOString();
    amountOf = (id) =>
      workOrderCost(
        workOrderLabour({
          sheet: timeSheet(times.get(id) ?? [], holds.get(id) ?? [], at),
          costs: costs.get(id) ?? [],
          names: new Map(),
          categories: setting.categories,
          currency,
          access,
        }),
        {
          parts: partsOf(id),
          services: sumDirectPurchaseCosts(purchases.get(id) ?? [], "services"),
          other: otherCostKind(otherCostLines(other.get(id) ?? [])),
        },
      ).total;
  }
  return {
    currency,
    excludes_labour: !access.cost,
    asset_type,
    fixes: fixes.map((fix) => {
      const cost = amountOf(fix.id);
      return { ...fix, cost: hundredths(cost) > 0n ? cost : null };
    }),
  };
}
