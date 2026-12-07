import { type WorkOrderStatus, workOrderStatusLabels } from "@hum/session";
import { iconSize, workOrderStatusIcon } from "@hum/tokens";
import { Icon } from "../shell/Icon.tsx";
import { statusTone } from "../work-orders-model.ts";

export function StatusPill({ status }: { status: WorkOrderStatus }) {
  return (
    <span className={`wo-pill is-${statusTone(status)}`}>
      <Icon id={workOrderStatusIcon[status]} size={iconSize.compact} />
      {workOrderStatusLabels[status]}
    </span>
  );
}
