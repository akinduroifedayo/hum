import type { ReactNode } from "react";
import { Badge } from "@/badge.tsx";

/** A quote's or an order's state. */
export function PurchaseBadge({
  state,
  children,
}: {
  state: string;
  children: ReactNode;
}) {
  return (
    <Badge
      color={
        state === "pending"
          ? "amber"
          : state === "rejected"
            ? "redline"
            : "clear"
      }
    >
      {children}
    </Badge>
  );
}
