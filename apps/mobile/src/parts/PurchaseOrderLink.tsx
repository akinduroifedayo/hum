import { purchaseCopy } from "@hum/session";
import { createContext, useContext } from "react";
import { TextButton } from "../auth/ui";

export const PurchaseOrderLinkContext = createContext<
  ((id: string, allocated: boolean) => void) | null
>(null);

export function PurchaseOrderLink({
  id,
  allocated,
}: {
  id: string;
  allocated: boolean;
}) {
  const open = useContext(PurchaseOrderLinkContext);
  return open ? (
    <TextButton
      align="start"
      label={`${purchaseCopy.orders} · ${id}`}
      onPress={() => open(id, allocated)}
    />
  ) : null;
}
