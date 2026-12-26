import type { ReactNode } from "react";
import { Badge, type BadgeColor } from "@/badge.tsx";
import type { IconId } from "./shell-model.ts";

const LOOK: Record<string, { color: BadgeColor; icon: IconId }> = {
  pending: { color: "amber", icon: "clock" },
  rejected: { color: "redline", icon: "ban" },
};

/** A quote's or an order's state. */
export function PurchaseBadge({
  state,
  children,
}: {
  state: string;
  children: ReactNode;
}) {
  return (
    <Badge {...(LOOK[state] ?? { color: "clear", icon: "check-circle" })}>
      {children}
    </Badge>
  );
}
