import { useCallback, useEffect, useRef, useState } from "react";
import type { ChecklistRecord } from "../checklist-model.ts";
import type { WorkOrdersApi, WorkOrdersResult } from "../work-orders-api.ts";

/** The open work order's checklist as the sheet has it (kept in memory only). */
export type ChecklistLoad =
  | { kind: "loading" }
  | { kind: "loaded"; record: ChecklistRecord }
  | {
      kind: "failed";
      record: ChecklistRecord | null;
    };

export interface ChecklistHandle {
  load: ChecklistLoad;
  reload: () => void;
  /** Takes Hum's checklist record when a write succeeds. */
  settle: (result: WorkOrdersResult<ChecklistRecord>) => void;
}

export function useChecklist(
  api: WorkOrdersApi,
  id: string | null,
  online: boolean,
): ChecklistHandle {
  const [entry, setEntry] = useState<{ id: string; load: ChecklistLoad }>();
  const current = useRef(id);
  current.current = id;
  const request = useRef(0);

  const reload = useCallback(() => {
    if (id === null) return;
    const asking = ++request.current;
    setEntry((was) =>
      was?.id === id && was.load.kind !== "loading" && was.load.record !== null
        ? was
        : { id, load: { kind: "loading" } },
    );
    void api.checklist(id).then((result) => {
      if (current.current !== id || request.current !== asking) return;
      setEntry((was) => ({
        id,
        load: result.ok
          ? { kind: "loaded", record: result.value }
          : {
              kind: "failed",
              record:
                was?.id === id && was.load.kind !== "loading"
                  ? was.load.record
                  : null,
            },
      }));
    });
  }, [api, id]);

  useEffect(() => {
    if (online) reload();
    return () => {
      request.current++;
    };
  }, [online, reload]);

  const settle = useCallback(
    (result: WorkOrdersResult<ChecklistRecord>) => {
      if (id === null || current.current !== id || !result.ok) return;
      request.current++;
      setEntry({ id, load: { kind: "loaded", record: result.value } });
    },
    [id],
  );

  const load =
    entry && entry.id === id ? entry.load : { kind: "loading" as const };
  return { load, reload, settle };
}
