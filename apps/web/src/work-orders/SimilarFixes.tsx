import type { SimilarFix } from "@hum/session";
import { useEffect, useState } from "react";
import type { SimilarScope } from "../similar-fixes-model.ts";
import type { WorkOrdersApi } from "../work-orders-api.ts";
import { SimilarFixesPanel } from "./SimilarFixesPanel.tsx";

/** Similar past fixes (#1470). Key it by what the work is on, so another work order's list never shows. */
export function SimilarFixes({
  api,
  workOrderId,
  siteId,
  scope,
  timeZone,
  online,
  onOpen,
}: {
  api: Pick<WorkOrdersApi, "similarFixes">;
  workOrderId: string;
  siteId: string;
  scope: SimilarScope;
  timeZone: string;
  online: boolean;
  onOpen: (id: string) => void;
}) {
  const [load, setLoad] = useState<"loading" | "failed" | SimilarFix[]>(
    "loading",
  );
  const [tries, setTries] = useState(0);
  useEffect(() => {
    void tries;
    let live = true;
    void api.similarFixes(workOrderId).then((result) => {
      if (live) setLoad(result.ok ? result.value : "failed");
    });
    return () => {
      live = false;
    };
  }, [api, workOrderId, tries]);
  return (
    <SimilarFixesPanel
      level={2}
      load={load}
      siteId={siteId}
      scope={scope}
      timeZone={timeZone}
      online={online}
      onOpen={onOpen}
      onRetry={() => {
        setLoad("loading");
        setTries((n) => n + 1);
      }}
    />
  );
}
