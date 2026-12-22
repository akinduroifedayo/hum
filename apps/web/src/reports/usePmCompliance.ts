import {
  openingPmComplianceView,
  type PmComplianceAnswer,
  type PmComplianceCyclesAnswer,
  type PmComplianceFilterField,
  type PmCompliancePresentation,
  type PmComplianceViewSettings,
  pmComplianceFiltersQuery,
} from "@hum/session";
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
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
  pmComplianceRangeKey,
  pmComplianceRefused,
  pmComplianceScopeKey,
  pmComplianceSheetNext,
} from "../pm-compliance-model.ts";
import { usePmRead } from "../pms/usePms.ts";

interface Shown extends PmComplianceAsk {
  site: string;
  value: PmComplianceAnswer;
  at: string;
}

/**
 * The report's state. It lives in the shell so the range, the filters and the
 * numbers survive a trip to a PM page and back.
 */
export function usePmCompliance({
  may,
  siteId,
  active,
  online,
  onSignedOut,
}: {
  /** Whoever can read PMs here can read their compliance. */
  may: boolean;
  siteId: string;
  active: boolean;
  online: boolean;
  onSignedOut: () => void;
}) {
  const api = useMemo(() => createPmComplianceApi(), []);
  const [view, setView] = useState({
    site: siteId,
    settings: openingPmComplianceView,
  });
  // A filter names one site's records, so it never follows someone to another.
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
  const [opened, sheetTo] = useReducer(pmComplianceSheetNext, null);
  const scope = opened?.cycles?.scope ?? null;

  const loadSummary = useCallback(
    () => api.summary(siteId, range, filters),
    [api, siteId, range, filters],
  );
  const summary = usePmRead(
    `${siteId}/${askKey}`,
    active && may,
    online,
    loadSummary,
    onSignedOut,
  );
  // A filtered answer lists only its own part, so the choices need the whole.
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
  const saved = summary.saved;
  useEffect(() => {
    if (!saved) return;
    setShown({
      site: siteId,
      range,
      filters,
      value: saved.value,
      at: saved.at,
    });
    if (lastAnnounced.current !== null && lastAnnounced.current !== askKey)
      setAnnounced(
        pmComplianceAnnounce(
          range,
          saved.value.site.rate,
          saved.value.scope === "subset",
        ),
      );
    lastAnnounced.current = askKey;
  }, [saved, siteId, range, filters, askKey]);

  const wholeSaved = filtered ? wholeRead.saved : saved;
  useEffect(() => {
    if (wholeSaved) setWhole({ site: siteId, value: wholeSaved.value });
  }, [wholeSaved, siteId]);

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
  useEffect(() => {
    if (!refused) return;
    setShown(null);
    setWhole(null);
    setAskFailed(null);
    sheetTo({ kind: "close" });
  }, [refused]);

  // A failed change of range or filters keeps the last ones and their numbers.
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
  // A failed refresh of the same numbers keeps them, no longer fresh.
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

  const choicesFrom =
    !refused && whole?.site === siteId ? whole.value : (report?.value ?? null);
  const choices = useMemo(
    () => pmComplianceFilterChoices(choicesFrom, filters),
    [choicesFrom, filters],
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
  const cycles = usePmRead<PmComplianceCyclesAnswer>(
    scope
      ? `${siteId}/${pmComplianceRangeKey(sheetRange)}/${pmComplianceFiltersQuery(sheetFilters)}/${pmComplianceScopeKey(scope)}`
      : "",
    active && may && scope !== null,
    online,
    loadCycles,
    onSignedOut,
  );

  return {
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
    clearFilters: useCallback(() => {
      change({ filters: noPmComplianceFilters });
      setFilterResets((n) => n + 1);
    }, [change]),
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
        setFilterResets((n) => n + 1);
        sheetTo({ kind: "close" });
      },
      [change],
    ),
    retry,
    sheet: opened
      ? {
          list: opened.list,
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
      [],
    ),
    openList: useCallback(
      (group: PmComplianceGroup) => sheetTo({ kind: "list", group }),
      [],
    ),
    sheetBack: useCallback(() => sheetTo({ kind: "back" }), []),
    closeSheet: useCallback(() => sheetTo({ kind: "close" }), []),
  };
}

export type PmCompliance = ReturnType<typeof usePmCompliance>;
