import { t } from "@hum/i18n/web";
import type { ReportOverviewSettings } from "@hum/session";
import { useCallback, useEffect, useRef, useState } from "react";
import { saveFile } from "../../audit/useAuditExport.ts";
import { OverviewInspector } from "./OverviewInspector.tsx";
import type { OverviewProblem } from "./overview-copy.ts";
import { overviewFile } from "./overview-file.ts";
import { type OverviewExport, sameOverviewSettings } from "./overview-model.ts";
import {
  ReportsOverview,
  type ReportsOverviewProps,
} from "./ReportsOverview.tsx";
import { keptDates } from "./useOverviewLayout.ts";

export interface ReportsOverviewPageProps
  extends Omit<
    ReportsOverviewProps,
    "settings" | "inspector" | "editButton" | "onEdit" | "onExport"
  > {
  notify: (text: string, done?: boolean) => void;
  /** Whether leaving now would lose edits to the layout. */
  onDirty: (dirty: boolean) => void;
  /** Opens full report authoring; no way in shows without it. */
  onOpenCustomReport?: () => void;
}

/** The overview with its inspector and CSV file. Mount it once per site (`key={site.id}`). */
export function ReportsOverviewPage({
  notify,
  onDirty,
  onOpenCustomReport,
  ...shown
}: ReportsOverviewPageProps) {
  const { report } = shown;
  const { chooseDates, preview, settings } = report;
  const { siteName, timeZone } = shown;
  const { layout, online } = report;
  const [draft, setDraft] = useState<ReportOverviewSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<OverviewProblem | null>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const changed =
    report.may && draft !== null && !sameOverviewSettings(draft, settings);

  useEffect(() => onDirty(changed), [changed, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  const comparing = draft?.compare ?? null;
  useEffect(() => preview(comparing), [preview, comparing]);
  useEffect(() => () => preview(null), [preview]);

  const close = useCallback(() => {
    setDraft(null);
    setProblem(null);
    requestAnimationFrame(() => editButton.current?.focus());
  }, []);
  const edit = () => {
    if (draft === null) setDraft(settings);
    else if (changed) heading.current?.focus();
    else close();
  };
  const save = async () => {
    if (draft === null) return;
    setSaving(true);
    setProblem(null);
    const wanted = { ...draft, period: settings.period };
    const settle = report.settlingDates();
    const result = await layout.save(wanted);
    setSaving(false);
    if (result.state !== "saved") {
      setProblem(result.state);
      return;
    }
    if (keptDates(result.view, wanted)) settle();
    close();
    notify(t("web.reports-overview.layoutSaved"), true);
  };
  const download = (rows: OverviewExport) => {
    saveFile(overviewFile(rows, timeZone));
    const { length } = rows.records === "open" ? rows.orders : rows.cycles;
    notify(t("web.reports-overview.exported", { count: length }), true);
  };

  return (
    <ReportsOverview
      {...shown}
      report={{
        ...report,
        chooseDates: (next) => {
          chooseDates(next);
          setDraft((was) => was && { ...was, compare: next.compare });
        },
      }}
      settings={draft ? { ...draft, period: settings.period } : settings}
      editButton={editButton}
      onEdit={edit}
      onExport={download}
      inspector={
        draft === null ? undefined : (
          <OverviewInspector
            draft={draft}
            changed={changed}
            saving={saving}
            problem={problem}
            online={online}
            siteName={siteName}
            limit={report.backlog?.limits.count ?? null}
            heading={heading}
            onDraft={setDraft}
            onSave={() => void save()}
            onCancel={close}
            onOpenCustomReport={onOpenCustomReport}
          />
        )
      }
    />
  );
}
