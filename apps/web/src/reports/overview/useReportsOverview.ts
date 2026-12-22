import { type PmComplianceScope, siteToday } from "@hum/session";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createBacklogApi } from "../../backlog-api.ts";
import { createPmComplianceApi } from "../../pm-compliance-api.ts";
import {
  pmComplianceRangeKey,
  pmComplianceRefused,
} from "../../pm-compliance-model.ts";
import { usePmRead } from "../../pms/usePms.ts";
import {
  createWorkOrdersApi,
  type WorkOrdersApi,
} from "../../work-orders-api.ts";
import {
  createOverviewHistoryApi,
  readOverviewHistory,
} from "./overview-history-api.ts";
import {
  type OverviewReadings,
  type OverviewView,
  openingOverviewView,
  overviewInstants,
  overviewOpened,
  overviewPmRange,
} from "./overview-model.ts";
import { useOverviewLayout } from "./useOverviewLayout.ts";

const SIGNED_OUT = ["signed_out", "session_ended", "access_ended"];
const NO_READINGS: OverviewReadings = new Map();
const DUE: PmComplianceScope = { number: "due", group: { kind: "site" } };

export interface OverviewPlace {
  /** The record's own row, `data-record`. */
  record: string;
  top: number;
}

interface Reading {
  siteId: string;
  timeZone: string;
  /** Whoever can read PMs at the site can read these reports. */
  may: boolean;
  active: boolean;
  online: boolean;
  onSignedOut: () => void;
  /** Where the opened dates come from; the shell's own, if it has one. */
  workOrders?: Pick<WorkOrdersApi, "list">;
}

/**
 * The overview's state. Call it in the shell, so the view, the readings and
 * the place in the list survive a trip to a record and back.
 */
export function useReportsOverview({
  siteId,
  timeZone,
  may,
  active,
  online,
  onSignedOut,
  workOrders,
}: Reading) {
  const [chosen, setChosen] = useState({ siteId, view: openingOverviewView });
  const view = chosen.siteId === siteId ? chosen.view : openingOverviewView;
  const show = useCallback(
    (next: OverviewView) => setChosen({ siteId, view: next }),
    [siteId],
  );
  const reading = active && may;

  const backlogApi = useMemo(() => createBacklogApi(), []);
  const loadBacklog = useCallback(
    () => backlogApi.read(siteId),
    [backlogApi, siteId],
  );
  const current = usePmRead(siteId, reading, online, loadBacklog, onSignedOut);
  const backlog = current.saved?.value ?? null;
  const today = backlog ? siteToday(new Date(backlog.as_of), timeZone) : null;

  const layout = useOverviewLayout({
    siteId,
    active: reading,
    online,
    onSignedOut,
  });

  const ordersApi = useMemo(
    () => workOrders ?? createWorkOrdersApi(),
    [workOrders],
  );
  const loadOrders = useCallback(
    () => ordersApi.list(siteId),
    [ordersApi, siteId],
  );
  const dated = usePmRead(siteId, reading, online, loadOrders, onSignedOut);
  const workOrderRows = dated.saved?.value.work_orders ?? null;
  const opened = useMemo(
    () =>
      workOrderRows && backlog
        ? overviewOpened(workOrderRows, backlog.orders, timeZone)
        : null,
    [backlog, timeZone, workOrderRows],
  );

  const [kept, setKept] = useState<{
    siteId: string;
    today: string;
    at: string;
  } | null>(null);
  useEffect(() => {
    if (!backlog || today === null) return;
    setKept((was) =>
      was?.siteId === siteId && was.today === today
        ? was
        : { siteId, today, at: backlog.as_of },
    );
  }, [backlog, siteId, today]);
  const anchor =
    kept?.siteId === siteId && kept.today === today ? kept.at : null;

  const history = useOverviewHistory({
    siteId,
    instants: useMemo(
      () => (anchor === null ? [] : overviewInstants(anchor, view.weeks)),
      [anchor, view.weeks],
    ),
    active: reading,
    online,
    onSignedOut,
  });

  const pmApi = useMemo(() => createPmComplianceApi(), []);
  const range = useMemo(
    () => (today === null ? null : overviewPmRange(today, view.weeks)),
    [today, view.weeks],
  );
  const rangeKey = range ? `${siteId}/${pmComplianceRangeKey(range)}` : "";
  const loadPm = useCallback(
    () =>
      range
        ? pmApi.summary(siteId, range)
        : Promise.reject(new Error("no range")),
    [pmApi, siteId, range],
  );
  const pm = usePmRead(
    rangeKey,
    reading && range !== null,
    online,
    loadPm,
    onSignedOut,
  );
  const loadCycles = useCallback(
    () =>
      range
        ? pmApi.cycles(siteId, range, DUE)
        : Promise.reject(new Error("no range")),
    [pmApi, siteId, range],
  );
  const cycles = usePmRead(
    `${rangeKey}/due`,
    reading && range !== null && view.records === "pm",
    online,
    loadCycles,
    onSignedOut,
  );

  const place = useRef<OverviewPlace | null>(null);
  const reloadCurrent = current.reload;
  const reloadHistory = history.reload;
  const reloadPm = pm.reload;
  const reloadCycles = cycles.reload;
  const reloadOpened = dated.reload;
  const retry = useCallback(() => {
    reloadCurrent();
    reloadOpened();
    reloadHistory();
    reloadPm();
    reloadCycles();
  }, [reloadCurrent, reloadOpened, reloadHistory, reloadPm, reloadCycles]);

  return {
    may:
      may &&
      ![current.failed, history.failed, pm.failed, cycles.failed].some(
        pmComplianceRefused,
      ),
    online,
    view,
    show,
    backlog,
    failed: current.failed,
    loading: current.busy,
    anchor,
    history,
    layout,
    opened: {
      dates: opened,
      failed: dated.failed,
      busy: dated.busy,
      reload: dated.reload,
    },
    range,
    pm: { value: pm.saved?.value ?? null, failed: pm.failed, busy: pm.busy },
    cycles: {
      value: cycles.saved?.value ?? null,
      failed: cycles.failed,
      busy: cycles.busy,
      reload: cycles.reload,
    },
    retry,
    place,
  };
}

export type ReportsOverviewRead = ReturnType<typeof useReportsOverview>;

function useOverviewHistory({
  siteId,
  instants,
  active,
  online,
  onSignedOut,
}: Omit<Reading, "timeZone" | "may" | "workOrders"> & {
  instants: readonly string[];
}) {
  const api = useMemo(() => createOverviewHistoryApi(), []);
  const [saved, setSaved] = useState({ siteId, readings: NO_READINGS });
  const [failure, setFailure] = useState<{
    siteId: string;
    error: string;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const readings = saved.siteId === siteId ? saved.readings : NO_READINGS;
  const failed = failure?.siteId === siteId ? failure.error : null;
  const refused = pmComplianceRefused(failed);
  const missing = useMemo(
    () => instants.filter((at) => !readings.has(at)),
    [instants, readings],
  );

  useEffect(() => {
    if (!active) setFailure(null);
  }, [active]);

  useEffect(() => {
    void attempt;
    if (!active || !online || refused || missing.length === 0) return;
    const stop = new AbortController();
    void readOverviewHistory(missing, (at) =>
      api.at(siteId, at, stop.signal),
    ).then((answer) => {
      if (stop.signal.aborted) return;
      const { error } = answer;
      setFailure(error === null ? null : { siteId, error });
      if (error !== null && SIGNED_OUT.includes(error)) onSignedOut();
      if (pmComplianceRefused(error)) {
        setSaved({ siteId, readings: NO_READINGS });
        return;
      }
      if (answer.readings.size === 0) return;
      setSaved((was) => ({
        siteId,
        readings: new Map([
          ...(was.siteId === siteId ? was.readings : NO_READINGS),
          ...answer.readings,
        ]),
      }));
    });
    return () => stop.abort();
  }, [active, api, attempt, missing, online, onSignedOut, refused, siteId]);

  return {
    readings,
    failed,
    busy: active && online && failed === null && missing.length > 0,
    reload: useCallback(() => {
      setFailure(null);
      setAttempt((n) => n + 1);
    }, []),
  };
}
