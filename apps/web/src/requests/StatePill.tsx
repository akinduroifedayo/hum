import type { RequestState } from "@hum/session";
import { iconSize } from "@hum/tokens";
import { Icon } from "../shell/Icon.tsx";
import type { IconId } from "../shell-model.ts";

export const STATE_ICON: Record<RequestState, IconId> = {
  sent: "status-requested",
  approved: "status-approved",
  merged: "link",
  rejected: "close",
};

export function RequestStatePill({
  state,
  label,
}: {
  state: RequestState;
  label: string;
}) {
  return (
    <span className={`req-state is-${state}`}>
      <Icon id={STATE_ICON[state]} size={iconSize.compact} />
      {label}
    </span>
  );
}
