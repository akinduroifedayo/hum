/** What the purchases window opens at. */
export type PurchaseTarget = {
  kind: "request" | "order" | "allocation" | "stockAlert" | "suggestion";
  id: string;
  commentId?: string;
};

const kinds = new Map<string, PurchaseTarget["kind"]>([
  ["purchase_request", "request"],
  ["purchase_order", "order"],
  ["purchase_allocated_order", "allocation"],
  ["part_stock_alert", "stockAlert"],
  // A rule's run opens only as the purchase it suggested (#1502).
  ["automation_rule_run", "suggestion"],
]);

/** Where an Inbox record opens in the purchases window; null when it isn't a purchase's. */
export function purchaseTargetOf(record: {
  table: string;
  id: string;
  commentId?: string | undefined;
}): PurchaseTarget | null {
  const kind = kinds.get(record.table);
  return kind
    ? {
        kind,
        id: record.id,
        ...(record.commentId && { commentId: record.commentId }),
      }
    : null;
}
