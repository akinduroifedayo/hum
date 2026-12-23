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
  createOverviewHistoryApi,
  keepOverviewHistory,
  type OverviewHistory,
  overviewHistoryOf,
  readOverviewHistory,
} from "./overview-history-api.ts";
import {
  type HeldOverviewRead,
  type OverviewView,
  openingOverviewView,
  overviewInstants,
  overviewOpened,
  overviewPeriodRead,
  overviewPmRange,
} from "./overview-model.ts";
import { useOverviewLayout } from "./useOverviewLayout.ts";

const SIGNED_OUT = ["signed_out", "session_ended", "access_ended"];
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

  const opened = useMemo(
    () => overviewOpened(backlog?.orders ?? [], timeZone),
    [backlog, timeZone],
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

  const pmShown = useHeldRead(siteId, pm, reading && online);
  const cyclesShown = useHeldRead(
    siteId,
    cycles,
    reading && online && view.records === "pm",
  );

  const place = useRef<OverviewPlace | null>(null);
  const reloadCurrent = current.reload;
  const reloadHistory = history.reload;
  const reloadPm = pm.reload;
  const reloadCycles = cycles.reload;
  const retry = useCallback(() => {
    reloadCurrent();
    reloadHistory();
    reloadPm();
    reloadCycles();
  }, [reloadCurrent, reloadHistory, reloadPm, reloadCycles]);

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
    opened,
    range,
    pm: { ...pmShown, failed: pm.failed, busy: pm.busy },
    cycles: {
      ...cyclesShown,
      failed: cycles.failed,
      busy: cycles.busy,
      reload: cycles.reload,
    },
    retry,
    place,
  };
}

export type ReportsOverviewRead = ReturnType<typeof useReportsOverview>;

function useHeldRead<T>(
  siteId: string,
  { saved, failed }: { saved: { value: T } | undefined; failed: string | null },
  active: boolean,
) {
  const [held, setHeld] = useState<HeldOverviewRead<T> | null>(null);
  const value = saved?.value ?? null;
  useEffect(() => {
    if (failed !== null) setHeld(null);
    else if (value !== null) setHeld({ siteId, value });
  }, [failed, siteId, value]);
  return overviewPeriodRead(value, active && failed === null, siteId, held);
}

function useOverviewHistory({
  siteId,
  instants,
  active,
  online,
  onSignedOut,
}: Omit<Reading, "timeZone" | "may"> & {
  instants: readonly string[];
}) {
  const api = useMemo(() => createOverviewHistoryApi(), []);
  const [kept, setKept] = useState<OverviewHistory | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { readings, error: failed } = overviewHistoryOf(kept, siteId);
  const forgetFailure = useCallback(
    () => setKept((was) => (was?.error ? { ...was, error: null } : was)),
    [],
  );
  const refused = pmComplianceRefused(failed);
  const missing = useMemo(
    () => instants.filter((at) => !readings.has(at)),
    [instants, readings],
  );

  useEffect(() => {
    if (!active) forgetFailure();
  }, [active, forgetFailure]);

  useEffect(() => {
    void attempt;
    if (!active || !online || refused || missing.length === 0) return;
    return readOverviewHistory(api, siteId, missing, (result) => {
      if (!result.ok && SIGNED_OUT.includes(result.error.error)) onSignedOut();
      setKept((was) => keepOverviewHistory(was, siteId, result));
    });
  }, [active, api, attempt, missing, online, onSignedOut, refused, siteId]);

  return {
    readings,
    failed,
    busy: active && online && failed === null && missing.length > 0,
    reload: useCallback(() => {
      forgetFailure();
      setAttempt((n) => n + 1);
    }, [forgetFailure]),
  };
}
