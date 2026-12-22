import {
  openingReportOverviewSettings,
  REPORT_OVERVIEW_LAYOUT,
  type ReportOverviewSettings,
  type SavedReportOverviewView,
} from "@hum/session";
import { useCallback, useMemo, useRef } from "react";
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
  // Kept across tries, so a first save whose answer was lost isn't made twice.
  const fresh = useRef<{ siteId: string; id: string } | null>(null);
  const { put, reload } = read;
  const save = useCallback(
    async (settings: ReportOverviewSettings): Promise<OverviewLayoutSave> => {
      if (!value) return { state: "failed", error: "not_loaded" };
      if (fresh.current?.siteId !== siteId)
        fresh.current = { siteId, id: crypto.randomUUID() };
      const result = await saveOverviewLayout(
        api,
        siteId,
        value,
        fresh.current.id,
        settings,
      );
      if (result.state === "saved") put({ saved: result.view });
      if (result.state === "changed") {
        fresh.current = null;
        reload();
      }
      if (result.state === "failed" && SIGNED_OUT.includes(result.error))
        onSignedOut();
      return result;
    },
    [api, onSignedOut, put, reload, siteId, value],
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
  };
}
