import { type BacklogView, openingBacklogView } from "@hum/session";
import { useCallback, useMemo, useRef, useState } from "react";
import { createBacklogApi } from "../backlog-api.ts";
import { pmComplianceRefused } from "../pm-compliance-model.ts";
import { usePmRead } from "../pms/usePms.ts";
import type { RecordPlace } from "./record-place.ts";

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
  const [chosen, setChosen] = useState({ siteId, view: openingBacklogView });
  const place = useRef<RecordPlace | null>(null);
  return {
    place,
    view: chosen.siteId === siteId ? chosen.view : openingBacklogView,
    show: (view: BacklogView) => setChosen({ siteId, view }),
    may: may && !pmComplianceRefused(read.failed),
    online,
    backlog: read.saved?.value ?? null,
    loading: read.busy,
    failed: read.failed,
    retry: read.reload,
  };
}

export type BacklogRead = ReturnType<typeof useBacklog>;
