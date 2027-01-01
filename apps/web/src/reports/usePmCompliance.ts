import {
  openingPmComplianceView,
  type PmComplianceAnswer,
  type PmComplianceBreakdownKind,
  type PmComplianceCycle,
  type PmComplianceCyclesAnswer,
  type PmComplianceFilterField,
  type PmCompliancePresentation,
  type PmComplianceViewSettings,
  type PmCycleOutcome,
  pmComplianceFiltersQuery,
} from "@hum/session";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPmComplianceApi } from "../pm-compliance-api.ts";
import { pmComplianceAnnounce } from "../pm-compliance-copy.ts";
import {
  noPmComplianceFilters,
  type PmComplianceAsk,
  pmComplianceAskKey,
  pmComplianceFilterChoices,
  pmComplianceFiltered,
} from "../pm-compliance-filters.ts";
import {
  type PmComplianceGroup,
  type PmComplianceRange,
  type PmComplianceScope,
  type PmComplianceSheetAction,
  type PmComplianceSheetState,
  pmComplianceRangeKey,
  pmComplianceRefused,
  pmComplianceScopeKey,
  pmComplianceSheetNext,
} from "../pm-compliance-model.ts";
import { openingPmPage, type PmPage, pmCycleKey } from "../pm-page-model.ts";
import { usePmRead } from "../pms/usePms.ts";
import type { OpenerPlace, RecordPlace } from "./record-place.ts";
import { usePmCoverage } from "./usePmCoverage.ts";

interface Shown extends PmComplianceAsk {
  site: string;
  value: PmComplianceAnswer;
  /** Every cycle behind those numbers, so a count is always its rows. */
  work: PmComplianceCyclesAnswer;
  at: string;
}

export type PmTableSort = {
  metric: "due" | "rate" | PmCycleOutcome;
  descending: boolean;
};

/** One of the page's tables, as a person set it. */
export interface PmTable {
  sort: PmTableSort | null;
  all: boolean;
  query: string;
}

export type PmTables = Partial<
  Record<
    "timeline" | "comparison" | "crew" | PmComplianceBreakdownKind,
    PmTable
  >
>;

/** The cycle list a record opened from. */
export interface PmSheetPlace {
  state: PmComplianceSheetState;
  opener: OpenerPlace | null;
  cycle: RecordPlace | null;
}

/** How one report was left, for the return from a record. */
export interface PmCompliancePlace {
  /** The site, range and filters of the report all of this is for. */
  ask: string;
  tables: PmTables;
  /** The period picked on the timeline. */
  day: string | null;
  /** How far down the page was when a record opened from it. */
  top: number | null;
  sheet: PmSheetPlace | null;
  /** The row a machine or a work order opened from. */
  row: RecordPlace | null;
}

/** The report a place belongs to: its site, range and filters. */
export const placeAsk = (
  report: (PmComplianceAsk & { site: string }) | null,
): string => (report ? `${report.site}/${pmComplianceAskKey(report)}` : "");

/** With no outcome asked for, Hum sends the left-out cycles too. */
const ALL_CYCLES: PmComplianceScope = {
  number: "due",
  group: { kind: "site" },
};

const freshPlace = (ask: string): PmCompliancePlace => ({
  ask,
  tables: {},
  day: null,
  top: null,
  sheet: null,
  row: null,
});

/** The kept place if it is this report's, or a fresh one: reports share nothing. */
export const placeFor = (
  kept: PmCompliancePlace,
  ask: string,
): PmCompliancePlace => (kept.ask === ask ? kept : freshPlace(ask));

/**
 * The report's state. It lives in the shell so the range, the filters and the
 * numbers survive a trip to a PM page and back.
 */
export function usePmCompliance({
  may,
  siteId,
  personId,
  accessKey,
  mayExcept,
  active,
  online,
  onSignedOut,
}: {
  /** Whoever can read PMs here can read their compliance. */
  may: boolean;
  siteId: string;
  personId: string;
  accessKey: string;
  mayExcept: boolean;
  active: boolean;
  online: boolean;
  onSignedOut: () => void;
}) {
  const api = useMemo(() => createPmComplianceApi(), []);
  const [view, setView] = useState({
    site: siteId,
    settings: openingPmComplianceView,
  });
  const settings = useMemo<PmComplianceViewSettings>(
    () =>
      view.site === siteId
        ? view.settings
        : { ...view.settings, filters: noPmComplianceFilters },
    [view, siteId],
  );
  const { range, filters, presentation } = settings;
  const filtered = pmComplianceFiltered(filters);
  const askKey = pmComplianceAskKey(settings);
  const [shown, setShown] = useState<Shown | null>(null);
  const [whole, setWhole] = useState<Pick<Shown, "site" | "value"> | null>(
    null,
  );
  const [askFailed, setAskFailed] = useState<PmComplianceAsk | null>(null);
  /** Goes up when the filters change other than by typing in them. */
  const [filterResets, setFilterResets] = useState(0);
  const [announced, setAnnounced] = useState("");
  // Kept here so the page comes back as it was left from a record.
  const [pageAt, setPageAt] = useState({ site: siteId, page: openingPmPage });
  const page = pageAt.site === siteId ? pageAt.page : openingPmPage;
  const setPage = useCallback(
    (next: (was: PmPage) => PmPage) =>
      setPageAt((was) => ({
        site: siteId,
        page: next(was.site === siteId ? was.page : openingPmPage),
      })),
    [siteId],
  );

  const loadSummary = useCallback(async () => {
    const [summary, work] = await Promise.all([
      api.summary(siteId, range, filters),
      api.cycles(siteId, range, ALL_CYCLES, filters),
    ]);
    if (!summary.ok) return summary;
    if (!work.ok) return work;
    return {
      ok: true as const,
      value: { value: summary.value, work: work.value },
    };
  }, [api, siteId, range, filters]);
  const summary = usePmRead(
    `${siteId}/${askKey}`,
    active && may,
    online,
    loadSummary,
    onSignedOut,
  );
  const loadWhole = useCallback(
    () => api.summary(siteId, range),
    [api, siteId, range],
  );
  const wholeRead = usePmRead(
    `${siteId}/${pmComplianceRangeKey(range)}`,
    active && may && filtered,
    online,
    loadWhole,
    onSignedOut,
  );

  const lastAnnounced = useRef<string | null>(null);
  const place = useRef(freshPlace(""));
  const saved = summary.saved;
  useEffect(() => {
    if (!saved) return;
    setShown({
      site: siteId,
      range,
      filters,
      value: saved.value.value,
      work: saved.value.work,
      at: saved.at,
    });
    if (lastAnnounced.current !== null && lastAnnounced.current !== askKey)
      setAnnounced(
        pmComplianceAnnounce(
          range,
          saved.value.value.site.rate,
          saved.value.value.scope === "subset",
        ),
      );
    lastAnnounced.current = askKey;
  }, [saved, siteId, range, filters, askKey]);

  const wholeValue = filtered ? wholeRead.saved?.value : saved?.value.value;
  useEffect(() => {
    if (wholeValue) setWhole({ site: siteId, value: wholeValue });
  }, [wholeValue, siteId]);

  const loadRecovery = useCallback(() => api.recovery(siteId), [api, siteId]);
  const recovery = usePmRead(
    `${siteId}/recovery`,
    active && may,
    online,
    loadRecovery,
    onSignedOut,
  );

  const failed = summary.failed;
  // Numbers kept from before access ended go, and the sheet over them closes.
  const refused =
    pmComplianceRefused(failed) ||
    pmComplianceRefused(wholeRead.failed) ||
    pmComplianceRefused(recovery.failed);
  const cycleAccess = useMemo(
    () => ({ siteId, accessKey, may, refused }),
    [siteId, accessKey, may, refused],
  );
  const [openedAt, setOpenedAt] = useState<{
    access: object;
    sheet: PmComplianceSheetState | null;
  } | null>(null);
  const opened = openedAt?.access === cycleAccess ? openedAt.sheet : null;
  const cycleStep = opened?.cycles;
  const scope = cycleStep?.scope ?? null;
  const sheetTo = useCallback(
    (action: PmComplianceSheetAction) =>
      setOpenedAt((was) => ({
        access: cycleAccess,
        sheet: pmComplianceSheetNext(
          was?.access === cycleAccess ? was.sheet : null,
          action,
        ),
      })),
    [cycleAccess],
  );
  useEffect(() => {
    if (!refused) return;
    setShown(null);
    setWhole(null);
    setAskFailed(null);
  }, [refused]);

  useEffect(() => {
    if (!failed || refused || !shown || shown.site !== siteId) return;
    if (pmComplianceAskKey(shown) === askKey) return;
    setAskFailed({ range, filters });
    setView({
      site: siteId,
      settings: { range: shown.range, filters: shown.filters, presentation },
    });
    setFilterResets((n) => n + 1);
  }, [failed, refused, shown, siteId, askKey, range, filters, presentation]);

  const report = !refused && shown?.site === siteId ? shown : null;
  const refreshFailed =
    report && !askFailed && pmComplianceAskKey(report) === askKey
      ? failed
      : null;
  const change = useCallback(
    (next: Partial<PmComplianceViewSettings>) => {
      setAskFailed(null);
      setView({ site: siteId, settings: { ...settings, ...next } });
    },
    [siteId, settings],
  );
  const retry = useCallback(() => {
    if (askFailed) {
      change(askFailed);
      setFilterResets((n) => n + 1);
    } else summary.reload();
  }, [askFailed, change, summary.reload]);

  const coverage = usePmCoverage({
    may: may && !refused,
    siteId,
    personId,
    accessKey,
    mayExcept,
    active,
    online,
    onSignedOut,
  });

  const choicesFrom =
    !refused && whole?.site === siteId ? whole.value : (report?.value ?? null);
  const coverageView = coverage.view;
  const choices = useMemo(
    () => pmComplianceFilterChoices(choicesFrom, filters, coverageView),
    [choicesFrom, filters, coverageView],
  );

  const sheetRange = report?.range ?? range;
  const sheetFilters = report?.filters ?? filters;
  const loadCycles = useCallback(
    () =>
      scope
        ? api.cycles(siteId, sheetRange, scope, sheetFilters)
        : Promise.reject(new Error("no scope")),
    [api, siteId, sheetRange, sheetFilters, scope],
  );
  const cycleKey = scope
    ? `${siteId}/${pmComplianceRangeKey(sheetRange)}/${pmComplianceFiltersQuery(sheetFilters)}/${pmComplianceScopeKey(scope)}`
    : "";
  /** One cycle the page already has needs no read, so it opens offline too. */
  const one = opened?.one ?? null;
  const canReadCycles =
    active && may && !refused && scope !== null && one === null;
  const cycleOpening = useMemo(
    () => ({ cache: cycleAccess, cycleKey, cycleStep, online, canReadCycles }),
    [cycleAccess, cycleKey, cycleStep, online, canReadCycles],
  );
  const cycles = usePmRead<PmComplianceCyclesAnswer>(
    cycleKey,
    canReadCycles,
    online,
    loadCycles,
    onSignedOut,
    cycleOpening,
  );

  return {
    place,
    page,
    setPage,
    coverage,
    may: may && !refused,
    online,
    /** The range asked for; while it loads, `report` still shows the last one. */
    range,
    /** What a saved view keeps: the range, filters and what leads. */
    settings,
    filtered,
    choices,
    filterResets,
    report,
    recovery,
    loading: summary.busy,
    failed: report ? null : summary.failed,
    askFailed,
    refreshFailed,
    announced,
    choose: useCallback(
      (next: PmComplianceRange) => change({ range: next }),
      [change],
    ),
    filterBy: useCallback(
      (field: PmComplianceFilterField, id: string | null) =>
        change({ filters: { ...filters, [field]: id } }),
      [change, filters],
    ),
    clearFilters: useCallback(
      (fields: readonly PmComplianceFilterField[]) => {
        const next = { ...filters };
        for (const field of fields) next[field] = null;
        change({ filters: next });
        setFilterResets((n) => n + 1);
      },
      [change, filters],
    ),
    present: useCallback(
      (next: PmCompliancePresentation) =>
        setView({
          site: siteId,
          settings: { ...settings, presentation: next },
        }),
      [siteId, settings],
    ),
    /** Opens a saved view of this site. */
    openView: useCallback(
      (next: PmComplianceViewSettings) => {
        change(next);
        setPage(() => ({
          ...openingPmPage,
          more: next.presentation === "headline" ? null : "cycles",
        }));
        setFilterResets((n) => n + 1);
        sheetTo({ kind: "close" });
      },
      [change, setPage, sheetTo],
    ),
    retry,
    sheet:
      active && opened
        ? {
            list: opened.list,
            one: report?.work.cycles.find((c) => pmCycleKey(c) === one) ?? null,
            cycles: opened.cycles
              ? {
                  ...opened.cycles,
                  saved: cycles.saved,
                  failed: cycles.failed,
                  busy: cycles.busy,
                  reload: cycles.reload,
                }
              : null,
          }
        : null,
    openSheet: useCallback(
      (scope: PmComplianceScope, count: number) =>
        sheetTo({ kind: "cycles", scope, count }),
      [sheetTo],
    ),
    /** Opens one cycle from its row or its mark. */
    openCycle: useCallback(
      (cycle: PmComplianceCycle) =>
        sheetTo({
          kind: "one",
          one: pmCycleKey(cycle),
          number: cycle.outcome,
        }),
      [sheetTo],
    ),
    openList: useCallback(
      (group: PmComplianceGroup) => sheetTo({ kind: "list", group }),
      [sheetTo],
    ),
    /** Opens the cycle list a record was opened from, if this report has it. */
    comeBack: useCallback(() => {
      const { sheet } = placeFor(place.current, placeAsk(report));
      if (sheet) sheetTo({ kind: "again", sheet: sheet.state });
    }, [report, sheetTo]),
    sheetBack: useCallback(() => sheetTo({ kind: "back" }), [sheetTo]),
    closeSheet: useCallback(() => sheetTo({ kind: "close" }), [sheetTo]),
  };
}

export type PmCompliance = ReturnType<typeof usePmCompliance>;
