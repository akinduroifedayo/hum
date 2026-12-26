import type { ApprovalItem } from "@hum/session";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  createEvidenceVisit,
  type EvidenceView,
} from "../approval-evidence-model.ts";
import type { ApprovalsApi } from "../approvals-api.ts";

/**
 * The evidence and the brief for the item on screen (#1492). They are drawn
 * only under the very item and access they were read for, so nothing of
 * another one shows for even one render.
 */
export function useApprovalEvidence({
  api,
  shown,
  open,
  access,
  reread,
}: {
  api: ApprovalsApi;
  /** The item drawn, new each time it is read. */
  shown: { item: ApprovalItem; automatic: boolean } | null;
  /** That item is the one opened, not the one before still in its place. */
  open: boolean;
  /** The site, the reader and what they may see here. */
  access: string;
  reread: (approval: string, automatic: boolean) => Promise<boolean>;
}): { view: EvidenceView | null; retry: () => void } {
  const [view, setView] = useState<EvidenceView | null>(null);
  const again = useRef(reread);
  again.current = reread;
  const visit = useMemo(
    () =>
      createEvidenceVisit({
        api,
        reread: (...asked) => again.current(...asked),
        show: setView,
      }),
    [api],
  );
  const item = shown?.item;
  const key = item
    ? JSON.stringify([access, item.approval_id, item.facts_version])
    : null;
  useLayoutEffect(() => {
    if (!shown || !key) {
      visit.leave();
      setView(null);
    } else if (open)
      visit.follow(
        {
          key,
          approval: shown.item.approval_id,
          facts_version: shown.item.facts_version,
          waiting: shown.item.state === "waiting",
        },
        shown.automatic,
      );
    else visit.leave();
  }, [visit, shown, key, open]);
  useLayoutEffect(() => () => visit.leave(), [visit]);
  return {
    view: key
      ? view?.key === key
        ? view
        : { key, similar: "loading", brief: null }
      : null,
    retry: visit.retry,
  };
}
