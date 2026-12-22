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
import { automaticFetch } from "../api-call.ts";
import { createPmComplianceApi } from "../pm-compliance-api.ts";

/** One read kept fresh as Home's other widgets are. Its state is null once access is lost. */
export function createHomeRead<T>({
  read,
  again,
  dataChanged,
}: {
  read: (signal: AbortSignal) => Promise<MonitorRead<T>>;
  /** The same read as the timer asks for it, which isn't the person's activity. */
  again: (signal: AbortSignal) => Promise<MonitorRead<T>>;
  dataChanged?: (listener: () => void) => () => void;
}) {
  const listeners = new Set<() => void>();
  let lost = false;
  let closed = false;
  const slot = createMonitorSlot<T>({
    read,
    again,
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

  const timer = setInterval(() => void slot.refresh(true), MONITOR_REFRESH_MS);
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

type PmSettings = Pick<PmComplianceViewSettings, "range" | "filters">;

const createPmRead =
  (
    site: string,
    { range, filters }: PmSettings,
    api: Pick<ReturnType<typeof createPmComplianceApi>, "summary">,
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

/** The same summary Reports shows for these settings, for a person and for a timer. */
export const createPmReads = (site: string, settings: PmSettings) => ({
  read: createPmRead(site, settings, createPmComplianceApi()),
  again: createPmRead(site, settings, createPmComplianceApi(automaticFetch)),
});
