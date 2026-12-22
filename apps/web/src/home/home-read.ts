import {
  createMonitorSlot,
  MONITOR_REFRESH_MS,
  type MonitorRead,
  type MonitorSlot,
  monitorRefusal,
  openingBacklogView,
  type PmComplianceAnswer,
  type PmComplianceViewSettings,
} from "@hum/session";
import { createPmComplianceApi } from "../pm-compliance-api.ts";

/** One read kept fresh as Home's other widgets are. Its state is null once access is lost. */
export function createHomeRead<T>({
  read,
  dataChanged,
}: {
  read: (signal: AbortSignal) => Promise<MonitorRead<T>>;
  dataChanged?: (listener: () => void) => () => void;
}) {
  const listeners = new Set<() => void>();
  let lost = false;
  let closed = false;
  const slot = createMonitorSlot<T>({
    read,
    live: () => !closed && !lost,
    changed,
    lost() {
      lost = true;
    },
  });
  let standing = slot.standing();
  let state: MonitorSlot<T> | null = slot.current();

  function show() {
    standing = slot.standing();
    state = lost ? null : slot.current();
  }

  function changed() {
    if (closed) return;
    show();
    for (const listener of listeners) listener();
  }

  const timer = setInterval(() => void slot.refresh(), MONITOR_REFRESH_MS);
  const unsubscribe = dataChanged?.(() => void slot.refresh());
  void slot.refresh();

  return {
    current(): MonitorSlot<T> | null {
      if (!lost && slot.standing() !== standing) show();
      return state;
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refresh: () => slot.refresh(),
    close() {
      closed = true;
      clearInterval(timer);
      unsubscribe?.();
      slot.clear();
      listeners.clear();
    },
  };
}

/** The same summary Reports shows for these settings. */
export const createPmRead =
  (
    site: string,
    { range, filters }: Pick<PmComplianceViewSettings, "range" | "filters">,
    api: Pick<
      ReturnType<typeof createPmComplianceApi>,
      "summary"
    > = createPmComplianceApi(),
  ) =>
  async (): Promise<MonitorRead<PmComplianceAnswer>> => {
    const res = await api.summary(site, range, filters);
    return res.ok
      ? {
          kind: "ok",
          value: {
            site_id: site,
            as_of: new Date().toISOString(),
            filters: openingBacklogView.filters,
            data: res.value,
          },
        }
      : monitorRefusal(res.error.error);
  };
