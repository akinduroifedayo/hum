import type { WorkOrder } from "@hum/session";
import { useRef, useState } from "react";
import type { WorkOrdersResult } from "../work-orders-api.ts";
import { workOrdersCopy as words } from "../work-orders-copy.ts";
import { codeOf, refusalReloads, refusalText } from "../work-orders-model.ts";
import type { WorkOrders } from "./useWorkOrders.ts";

export interface Shared {
  works: WorkOrders;
  online: boolean;
  notify: (text: string, done?: boolean) => void;
  onClose: () => void;
  onRefused: () => void;
  /** The viewer may add a checklist (`buildChecklists`), for Hum's no-checklist refusal (#400). */
  mayBuildChecklists: boolean;
}

export function useSend(shared: Shared, order: WorkOrder | null) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const sending = useRef(false);
  const send = async (
    call: () => Promise<WorkOrdersResult<{ work_order: WorkOrder }>>,
    done: (order: WorkOrder) => string,
  ): Promise<WorkOrder | null> => {
    if (sending.current) return null;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    const result = await call();
    sending.current = false;
    setBusy(false);
    if (result.ok) {
      shared.onClose();
      shared.notify(done(result.value.work_order), true);
      return result.value.work_order;
    }
    setProblem(
      refusalText(
        result.error,
        order ? codeOf(order) : words.thisWorkOrder,
        null,
        order
          ? {
              workType: order.work_type,
              mayAuthor: shared.mayBuildChecklists,
            }
          : undefined,
      ),
    );
    if (refusalReloads(result.error)) shared.onRefused();
    return null;
  };
  return { busy, problem, send };
}
