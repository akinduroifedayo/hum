import {
  type PmComplianceScope,
  type ReportOverviewSettings,
  siteToday,
} from "@hum/session";
import {
  overviewPmComparison,
  overviewPmFilters,
  reportOverviewDates,
  reportOverviewInstants,
} from "@hum/session/report-overview-dates";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createBacklogApi } from "../../backlog-api.ts";
import { createPmComplianceApi } from "../../pm-compliance-api.ts";
import {
  pmComplianceRangeKey,
  pmComplianceRefused,
} from "../../pm-compliance-model.ts";
import { usePmRead } from "../../pms/usePms.ts";
import type { RecordPlace } from "../record-place.ts";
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
  overviewOpened,
  overviewPeriodRead,
} from "./overview-model.ts";
import { useOverviewDates } from "./useOverviewDates.ts";
import { useOverviewLayout } from "./useOverviewLayout.ts";

const SIGNED_OUT = ["signed_out", "session_ended", "access_ended"];
const NO_RANGE = { kind: "dates", from: "", to: "" } as const;
const DUE: PmComplianceScope = { number: "due", group: { kind: "site" } };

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

  const chosenDates = useOverviewDates({ siteId, online, layout });
  const { choose } = chosenDates;
  // The inspector's draft, so its preview has something to compare with.
  const [previewed, preview] = useState<boolean | null>(null);
  // A choice says the same once it is saved, so nothing is drawn again for it.
  const settings = useSame<ReportOverviewSettings>({
    ...layout.settings,
    period: chosenDates.period,
    compare: chosenDates.compare,
  });
  const { period } = settings;
  const comparing = previewed ?? settings.compare;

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
  // Read before the saved dates are in, the wrong days would load first.
  const dated = reading && !layout.waiting;
  const at = anchor ?? backlog?.as_of ?? null;
  const dates = useMemo(
    () =>
      at === null
        ? null
        : reportOverviewDates(period, comparing, {
            time_zone: timeZone,
            now: new Date(at),
          }),
    [at, period, comparing, timeZone],
  );

  const history = useOverviewHistory({
    siteId,
    instants: useMemo(
      () => (anchor && dates ? reportOverviewInstants(dates) : []),
      [anchor, dates],
    ),
    active: dated,
    online,
    onSignedOut,
  });

  const pmApi = useMemo(() => createPmComplianceApi(), []);
  const { asset, location } = view.backlog.filters;
  const pmFilters = useMemo(
    () =>
      overviewPmFilters({ priority: null, assignee: null, asset, location }),
    [asset, location],
  );
  const from = dates?.current.from;
  const to = dates?.current.to;
  const range = useMemo(
    () => (from && to ? ({ kind: "dates", from, to } as const) : NO_RANGE),
    [from, to],
  );
  const keyOf = (days: typeof range) =>
    `${siteId}/${pmComplianceRangeKey(days)}/${asset ?? ""}/${location ?? ""}`;
  const rangeKey = keyOf(range);
  const loadPm = useCallback(
    () => pmApi.summary(siteId, range, pmFilters),
    [pmApi, siteId, range, pmFilters],
  );
  const pm = usePmRead(
    rangeKey,
    dated && range !== NO_RANGE,
    online,
    loadPm,
    onSignedOut,
  );
  const loadCycles = useCallback(
    () => pmApi.cycles(siteId, range, DUE, pmFilters),
    [pmApi, siteId, range, pmFilters],
  );
  const cycles = usePmRead(
    `${rangeKey}/due`,
    dated && range !== NO_RANGE && view.records === "pm",
    online,
    loadCycles,
    onSignedOut,
  );

  // Hum compares with the days just before; dates so far compare further back.
  const before = dates?.previous ?? null;
  const own = pm.saved?.value.comparison?.previous;
  const apart =
    before !== null &&
    own !== undefined &&
    (own.from !== before.from || own.to !== before.to);
  const earlierFrom = apart ? before.from : null;
  const earlierTo = apart ? before.to : null;
  const earlierRange = useMemo(
    () =>
      earlierFrom && earlierTo
        ? ({ kind: "dates", from: earlierFrom, to: earlierTo } as const)
        : NO_RANGE,
    [earlierFrom, earlierTo],
  );
  const loadEarlier = useCallback(
    () => pmApi.summary(siteId, earlierRange, pmFilters),
    [pmApi, siteId, earlierRange, pmFilters],
  );
  const earlierPm = usePmRead(
    keyOf(earlierRange),
    dated && earlierRange !== NO_RANGE,
    online,
    loadEarlier,
    onSignedOut,
  );

  const pmShown = useHeldRead(siteId, pm, reading && online);
  const cyclesShown = useHeldRead(
    siteId,
    cycles,
    reading && online && view.records === "pm",
  );

  const place = useRef<RecordPlace | null>(null);
  const reloadCurrent = current.reload;
  const reloadHistory = history.reload;
  const reloadPm = pm.reload;
  const reloadCycles = cycles.reload;
  const reloadEarlier = earlierPm.reload;
  const retry = useCallback(() => {
    reloadCurrent();
    reloadHistory();
    reloadPm();
    reloadCycles();
    reloadEarlier();
  }, [reloadCurrent, reloadHistory, reloadPm, reloadCycles, reloadEarlier]);

  // Dates already read ask for nothing but the save, so a refused save is the
  // first sign of lost access. The reads then say so.
  const { refused } = chosenDates;
  useEffect(() => {
    if (refused) retry();
  }, [refused, retry]);

  const chooseDates = useCallback(
    (next: Pick<ReportOverviewSettings, "period" | "compare">) => {
      choose(next);
      show({ ...view, openedBy: null });
    },
    [choose, show, view],
  );

  return {
    may:
      may &&
      ![
        current.failed,
        history.failed,
        pm.failed,
        cycles.failed,
        earlierPm.failed,
      ].some(pmComplianceRefused),
    online,
    view,
    show,
    backlog,
    failed: current.failed,
    loading: current.busy,
    dates,
    history,
    layout,
    settings,
    chooseDates,
    preview,
    settleDates: chosenDates.settle,
    datesUnsaved: chosenDates.unsaved,
    retryDates: chosenDates.retry,
    opened,
    pmFilters,
    pm: {
      ...pmShown,
      failed: pm.failed,
      busy: pm.busy,
      /** Null with comparison off, or until the earlier period is in. */
      comparison:
        dates && pmShown.value && !pmShown.stale
          ? overviewPmComparison(
              pmShown.value,
              dates,
              earlierPm.saved?.value ?? null,
            )
          : null,
    },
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

/** The same object for as long as plain data says the same. */
function useSame<T>(value: T): T {
  const said = JSON.stringify(value);
  return useMemo(() => JSON.parse(said) as T, [said]);
}

function useHeldRead<T>(
  siteId: string,
  { saved, failed }: { saved: { value: T } | undefined; failed: string | null },
  active: boolean,
) {
  // A ref, because keeping an answer already on screen changes nothing to draw.
  const held = useRef<HeldOverviewRead<T> | null>(null);
  const value = saved?.value ?? null;
  useEffect(() => {
    if (failed !== null) held.current = null;
    else if (value !== null) held.current = { siteId, value };
  }, [failed, siteId, value]);
  return overviewPeriodRead(
    value,
    active && failed === null,
    siteId,
    held.current,
  );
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
