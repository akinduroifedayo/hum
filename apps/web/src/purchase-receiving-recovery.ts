import type { PurchaseReceiving, purchaseReceiptInput } from "@hum/session";

type ReceiptInput = ReturnType<typeof purchaseReceiptInput>;

export function recoverPurchaseReceipt(
  input: ReceiptInput,
  fresh: PurchaseReceiving | undefined,
) {
  if (fresh?.history.some((row) => row.operation_id === input.operation_id))
    return { state: "recorded" } as const;
  if (!fresh?.enabled) return { state: "unconfirmed" } as const;
  return { state: "retry", input } as const;
}
