import type {
  PmComplianceAnswer,
  PmComplianceCyclesAnswer,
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
  PM_COMPLIANCE_START,
  type PmComplianceGroup,
  type PmComplianceRange,
  type PmComplianceScope,
  pmComplianceRangeKey,
  pmComplianceRefused,
  pmComplianceScopeKey,
  pmComplianceSheetNext,
} from "../pm-compliance-model.ts";
import { usePmRead } from "../pms/usePms.ts";

interface Shown {
  site: string;
  range: PmComplianceRange;
  value: PmComplianceAnswer;
  at: string;
}

/**
 * The report's state. It lives in the shell so the range and the numbers
 * survive a trip to a PM page and back.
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
  const [range, setRange] = useState<PmComplianceRange>(PM_COMPLIANCE_START);
  const [shown, setShown] = useState<Shown | null>(null);
  const [rangeFailed, setRangeFailed] = useState<PmComplianceRange | null>(
    null,
  );
  const [announced, setAnnounced] = useState("");
  const [opened, sheetTo] = useReducer(pmComplianceSheetNext, null);
  const scope = opened?.cycles?.scope ?? null;

  const loadSummary = useCallback(
    () => api.summary(siteId, range),
    [api, siteId, range],
  );
  const summary = usePmRead(
    `${siteId}/${pmComplianceRangeKey(range)}`,
    active && may,
    online,
    loadSummary,
    onSignedOut,
  );

  const lastAnnounced = useRef<string | null>(null);
  const saved = summary.saved;
  useEffect(() => {
    if (!saved) return;
    setShown({ site: siteId, range, value: saved.value, at: saved.at });
    const key = pmComplianceRangeKey(range);
    if (lastAnnounced.current !== null && lastAnnounced.current !== key)
      setAnnounced(pmComplianceAnnounce(range, saved.value.site.rate));
    lastAnnounced.current = key;
  }, [saved, siteId, range]);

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
    pmComplianceRefused(failed) || pmComplianceRefused(recovery.failed);
  useEffect(() => {
    if (!refused) return;
    setShown(null);
    setRangeFailed(null);
    sheetTo({ kind: "close" });
  }, [refused]);

  // A failed change of range keeps the last range and its numbers.
  useEffect(() => {
    if (!failed || refused || !shown || shown.site !== siteId) return;
    if (pmComplianceRangeKey(shown.range) === pmComplianceRangeKey(range))
      return;
    setRangeFailed(range);
    setRange(shown.range);
  }, [failed, refused, shown, siteId, range]);

  const report = !refused && shown?.site === siteId ? shown : null;
  // A failed refresh of the same range keeps its numbers, no longer fresh.
  const refreshFailed =
    report &&
    !rangeFailed &&
    pmComplianceRangeKey(report.range) === pmComplianceRangeKey(range)
      ? failed
      : null;
  const choose = useCallback((next: PmComplianceRange) => {
    setRangeFailed(null);
    setRange(next);
  }, []);
  const retry = useCallback(() => {
    if (rangeFailed) choose(rangeFailed);
    else summary.reload();
  }, [rangeFailed, choose, summary.reload]);

  const sheetRange = report?.range ?? range;
  const loadCycles = useCallback(
    () =>
      scope
        ? api.cycles(siteId, sheetRange, scope)
        : Promise.reject(new Error("no scope")),
    [api, siteId, sheetRange, scope],
  );
  const cycles = usePmRead<PmComplianceCyclesAnswer>(
    scope
      ? `${siteId}/${pmComplianceRangeKey(sheetRange)}/${pmComplianceScopeKey(scope)}`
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
    report,
    recovery,
    loading: summary.busy,
    failed: report ? null : summary.failed,
    rangeFailed,
    refreshFailed,
    announced,
    choose,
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
