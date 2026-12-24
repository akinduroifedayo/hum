import { useCallback, useEffect, useRef, useState } from "react";
import type { ChecklistRecord } from "../checklist-model.ts";
import type { WorkOrdersApi, WorkOrdersResult } from "../work-orders-api.ts";

/** A work order's checklist as the sheet has it (kept in memory only). */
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

const waiting: ChecklistLoad = { kind: "loading" };

const recordOf = (load: ChecklistLoad | undefined): ChecklistRecord | null =>
  load && load.kind !== "loading" ? load.record : null;

const bump = (counts: Record<string, number>, order: string): number => {
  const count = (counts[order] ?? 0) + 1;
  counts[order] = count;
  return count;
};

/**
 * The open work order's checklist. The page asks for it with `read`, which can
 * run before the order opens so its checklist arrives with it.
 */
export function useChecklist(
  api: WorkOrdersApi,
  id: string | null,
  online: boolean,
): ChecklistHandle & {
  read: (order: string) => Promise<void>;
  /** Whether Hum has answered for this order. */
  has: (order: string) => boolean;
} {
  const [loads, setLoads] = useState<Readonly<Record<string, ChecklistLoad>>>(
    {},
  );
  // The last read or write per order wins, whichever answers first.
  const asked = useRef<Record<string, number>>({});

  const read = useCallback(
    async (order: string) => {
      const asking = bump(asked.current, order);
      setLoads((was) =>
        recordOf(was[order]) ? was : { ...was, [order]: waiting },
      );
      const result = await api.checklist(order);
      if (asked.current[order] !== asking) return;
      setLoads((was) => ({
        ...was,
        [order]: result.ok
          ? { kind: "loaded", record: result.value }
          : { kind: "failed", record: recordOf(was[order]) },
      }));
    },
    [api],
  );

  const reload = useCallback(() => {
    if (id !== null) void read(id);
  }, [id, read]);

  const lost = useRef(false);
  useEffect(() => {
    if (!online) {
      lost.current = true;
    } else if (lost.current) {
      lost.current = false;
      reload();
    }
  }, [online, reload]);

  const settle = useCallback(
    (result: WorkOrdersResult<ChecklistRecord>) => {
      if (id === null || !result.ok) return;
      bump(asked.current, id);
      setLoads((was) => ({
        ...was,
        [id]: { kind: "loaded", record: result.value },
      }));
    },
    [id],
  );

  return {
    load: (id !== null && loads[id]) || waiting,
    reload,
    settle,
    read,
    has: (order) => (loads[order] ?? waiting).kind !== "loading",
  };
}
