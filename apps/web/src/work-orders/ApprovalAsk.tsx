import type {
  ApprovalAsksOn,
  ApprovalRulesView,
  WorkOrder,
} from "@hum/session";
import { useEffect, useMemo, useState } from "react";
import { Icon } from "../shell/Icon.tsx";
import {
  type AskedWork,
  approvalAskLine,
  placesAbove,
} from "../work-order-approval-model.ts";
import type { WorkOrdersApi } from "../work-orders-api.ts";

/** What a form needs to say whom its save will ask. */
export interface ApprovalAsker {
  siteId: string;
  viewerId: string;
  readRules: WorkOrdersApi["approvalRules"];
  assets: Parameters<typeof placesAbove>[0];
  places: Parameters<typeof placesAbove>[1];
}

/** Whom this save will ask to approve the work, or null for nobody (#1460). */
export function useApprovalAsk({
  asker,
  order,
  asksOn,
  started,
  work,
  emergency,
}: {
  asker: ApprovalAsker;
  /** The work order as it was before the edit, or null for a new one. */
  order: WorkOrder | null;
  /** What its detail says of which edits ask. */
  asksOn?: ApprovalAsksOn;
  started: boolean;
  work: AskedWork;
  emergency: boolean;
}): string | null {
  const { siteId, viewerId, readRules, assets, places } = asker;
  const [view, setView] = useState<ApprovalRulesView | null>(null);
  useEffect(() => {
    let live = true;
    void readRules(siteId).then((result) => {
      if (live && result.ok) setView(result.value);
    });
    return () => {
      live = false;
    };
  }, [readRules, siteId]);
  const within = useMemo(() => placesAbove(assets, places), [assets, places]);
  const read = (at: AskedWork) => ({
    work_type: at.work_type,
    estimated_cost: at.estimated_cost ?? null,
    within: within(at),
  });
  const approval = order?.approval;
  return approvalAskLine({
    view,
    work: read(work),
    before: order && read(order),
    asksOn,
    waitingRule: approval?.state === "waiting" ? approval.rule.id : null,
    raisedBy: order?.created_by ?? viewerId,
    started,
    emergency,
  });
}

/** The line itself. It informs, and never blocks the save. */
export function ApprovalAskLine({ line }: { line: string }) {
  return (
    <span className="wo-asks">
      <Icon id="approval" size={16} />
      <span>{line}</span>
    </span>
  );
}
