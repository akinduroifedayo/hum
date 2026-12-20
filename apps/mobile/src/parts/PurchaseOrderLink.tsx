import { purchaseCopy } from "@hum/session";
import { createContext, useContext } from "react";
import { TextButton } from "../auth/ui";

export const PurchaseOrderLinkContext = createContext<
  ((id: string, allocated: boolean) => void) | null
>(null);

export function PurchaseOrderLink({
  id,
  code,
  allocated,
}: {
  id: string;
  code?: string | undefined;
  allocated: boolean;
}) {
  const open = useContext(PurchaseOrderLinkContext);
  return open && code ? (
    <TextButton
      align="start"
      label={`${purchaseCopy.orders} · ${code}`}
      onPress={() => open(id, allocated)}
    />
  ) : null;
}
