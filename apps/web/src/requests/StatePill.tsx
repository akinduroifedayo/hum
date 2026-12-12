import type { RequestState } from "@hum/session";
import { Badge, type BadgeColor } from "@/badge.tsx";
import type { IconId } from "../shell-model.ts";

export const STATE_ICON: Record<RequestState, IconId> = {
  sent: "status-requested",
  approved: "status-approved",
  merged: "link",
  rejected: "close",
};

const STATE_COLOR: Record<RequestState, BadgeColor> = {
  sent: "focus",
  merged: "focus",
  approved: "clear",
  rejected: "neutral",
};

export function RequestStatePill({
  state,
  label,
}: {
  state: RequestState;
  label: string;
}) {
  return (
    <Badge
      color={STATE_COLOR[state]}
      icon={STATE_ICON[state]}
      className="pill-start"
    >
      {label}
    </Badge>
  );
}
