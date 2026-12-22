import type { BacklogMeasure } from "@hum/session";
import { useCallback, useMemo, useState } from "react";
import { createBacklogApi } from "../backlog-api.ts";
import { pmComplianceRefused } from "../pm-compliance-model.ts";
import { usePmRead } from "../pms/usePms.ts";

export function useBacklog({
  may,
  siteId,
  active,
  online,
  onSignedOut,
}: {
  may: boolean;
  siteId: string;
  active: boolean;
  online: boolean;
  onSignedOut: () => void;
}) {
  const api = useMemo(() => createBacklogApi(), []);
  const load = useCallback(() => api.read(siteId), [api, siteId]);
  const read = usePmRead(siteId, active && may, online, load, onSignedOut);
  const [measure, setMeasure] = useState<BacklogMeasure>("count");
  const [missingOnly, setMissingOnly] = useState(false);
  return {
    measure,
    setMeasure,
    missingOnly,
    setMissingOnly,
    may: may && !pmComplianceRefused(read.failed),
    online,
    backlog: read.saved?.value ?? null,
    loading: read.busy,
    failed: read.failed,
    retry: read.reload,
  };
}

export type BacklogRead = ReturnType<typeof useBacklog>;
