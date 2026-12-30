import {
  openingReportOverviewSettings,
  REPORT_OVERVIEW_LAYOUT,
  type ReportOverviewSettings,
  type SavedReportOverviewView,
} from "@hum/session";
import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { usePmRead } from "../../pms/usePms.ts";
import {
  createReportOverviewViewsApi,
  type ReportOverviewViewsApi,
} from "../../report-overview-views-api.ts";

/** The person's layout at the site; `saved` is null until they save one. */
export interface OverviewLayout {
  saved: SavedReportOverviewView | null;
}

/** `changed` means another tab or device saved first, so the draft is kept to check again. */
export type OverviewLayoutSave =
  | { state: "saved"; view: SavedReportOverviewView }
  | { state: "changed" }
  | { state: "failed"; error: string };

/** Hum saved the layout but answered without the dates, as one before them does. */
const DATES_NOT_KEPT = "dates_not_kept";

export const keptDates = (
  { settings }: SavedReportOverviewView,
  { period, compare }: OverviewChosenDates,
): boolean =>
  settings.compare === compare &&
  JSON.stringify(settings.period) === JSON.stringify(period);

const MOVED = [
  "report_overview_view_changed",
  "report_overview_view_name_taken",
  "not_found",
];
const SIGNED_OUT = ["signed_out", "session_ended", "access_ended"];

export async function readOverviewLayout(
  api: Pick<ReportOverviewViewsApi, "list">,
  siteId: string,
) {
  const answer = await api.list(siteId);
  if (!answer.ok) return answer;
  const saved =
    answer.value.find(({ name }) => name === REPORT_OVERVIEW_LAYOUT) ?? null;
  return { ok: true as const, value: { saved } };
}

/** Saves over the layout last read; `freshId` names a first one. */
export async function saveOverviewLayout(
  api: Pick<ReportOverviewViewsApi, "save">,
  siteId: string,
  { saved }: OverviewLayout,
  freshId: string,
  settings: ReportOverviewSettings,
): Promise<OverviewLayoutSave> {
  const answer = await api.save(siteId, saved?.id ?? freshId, {
    name: REPORT_OVERVIEW_LAYOUT,
    revision: saved?.revision ?? 0,
    settings: { ...settings, title: settings.title.trim() },
  });
  if (answer.ok) return { state: "saved", view: answer.value };
  const { error } = answer.error;
  return MOVED.includes(error)
    ? { state: "changed" }
    : { state: "failed", error };
}

/** The dates a person chose, kept in their layout. */
export type OverviewChosenDates = Pick<
  ReportOverviewSettings,
  "period" | "compare"
>;

/**
 * Keeps the chosen dates and nothing else: a layout saved meanwhile on another
 * device is read again and takes them.
 */
export async function saveOverviewDates(
  api: Pick<ReportOverviewViewsApi, "list" | "save">,
  siteId: string,
  layout: OverviewLayout,
  freshId: () => string,
  { period, compare }: OverviewChosenDates,
): Promise<OverviewLayoutSave> {
  const over = (last: OverviewLayout) =>
    saveOverviewLayout(api, siteId, last, freshId(), {
      ...(last.saved?.settings ?? openingReportOverviewSettings),
      period,
      compare,
    });
  const checked = (result: OverviewLayoutSave): OverviewLayoutSave =>
    result.state !== "saved" || keptDates(result.view, { period, compare })
      ? result
      : { state: "failed", error: DATES_NOT_KEPT };
  const first = await over(layout);
  if (first.state !== "changed") return checked(first);
  const read = await readOverviewLayout(api, siteId);
  return read.ok
    ? checked(await over(read.value))
    : { state: "failed", error: read.error.error };
}

export function useOverviewLayout({
  siteId,
  active,
  online,
  onSignedOut,
}: {
  siteId: string;
  active: boolean;
  online: boolean;
  onSignedOut: () => void;
}) {
  const api = useMemo(() => createReportOverviewViewsApi(), []);
  const load = useCallback(
    () => readOverviewLayout(api, siteId),
    [api, siteId],
  );
  const read = usePmRead<OverviewLayout>(
    siteId,
    active,
    online,
    load,
    onSignedOut,
  );
  const value = read.saved?.value ?? null;
  const { put, reload } = read;
  const last = useRef({ siteId, value, put });
  useLayoutEffect(() => {
    last.current = { siteId, value, put };
  }, [siteId, value, put]);
  const firstSaveId = useRef<{ siteId: string; id: string } | null>(null);
  const turn = useRef<Promise<unknown>>(Promise.resolve());

  /** One save at a time, each over what the one before it left. */
  const saveInTurn = useCallback(
    (
      send: (
        layout: OverviewLayout,
        freshId: string,
      ) => Promise<OverviewLayoutSave>,
    ): Promise<OverviewLayoutSave> => {
      const run = async (): Promise<OverviewLayoutSave> => {
        const layout = last.current;
        if (layout.siteId !== siteId || !layout.value)
          return { state: "failed", error: "not_loaded" };
        if (firstSaveId.current?.siteId !== siteId)
          firstSaveId.current = { siteId, id: crypto.randomUUID() };
        const result = await send(layout.value, firstSaveId.current.id);
        if (result.state === "saved") {
          const value = { saved: result.view };
          if (last.current.siteId === siteId) {
            last.current.put(value);
            last.current = { ...last.current, value };
          }
        }
        if (result.state === "changed") firstSaveId.current = null;
        if (result.state === "failed" && SIGNED_OUT.includes(result.error))
          onSignedOut();
        return result;
      };
      const next = turn.current.then(run, run);
      turn.current = next;
      return next;
    },
    [onSignedOut, siteId],
  );
  const save = useCallback(
    async (settings: ReportOverviewSettings) => {
      const result = await saveInTurn((layout, freshId) =>
        saveOverviewLayout(api, siteId, layout, freshId, settings),
      );
      if (result.state === "changed") reload();
      return result;
    },
    [api, reload, saveInTurn, siteId],
  );
  const saveDates = useCallback(
    (dates: OverviewChosenDates) =>
      saveInTurn((layout, freshId) => {
        const ids = [freshId];
        return saveOverviewDates(
          api,
          siteId,
          layout,
          () => ids.pop() ?? crypto.randomUUID(),
          dates,
        );
      }),
    [api, saveInTurn, siteId],
  );
  return {
    /** What the report shows: the saved layout, or Hum's own when there is none. */
    settings: value?.saved?.settings ?? openingReportOverviewSettings,
    loaded: value !== null,
    /** No answer yet, and one is still coming. */
    waiting: active && online && value === null && read.failed === null,
    failed: read.failed,
    busy: read.busy,
    reload,
    save,
    saveDates,
  };
}
