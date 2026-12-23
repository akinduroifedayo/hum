import type { ReactNode } from "react";
import { Badge } from "@/badge.tsx";
import { lookIsNext } from "./look.ts";

/** A quote's or an order's state. */
export function PurchaseBadge({
  state,
  children,
}: {
  state: string;
  children: ReactNode;
}) {
  if (!lookIsNext())
    return (
      <span className="purchase-badge" data-state={state}>
        {children}
      </span>
    );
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
