import type { SavedReport } from "@hum/session";
import { useEffect } from "react";
import { createReportBuilderApi } from "../../report-builder-api.ts";
import { ReportBuilderView } from "../builder/ReportBuilder.tsx";
import { useReportAuthor } from "../builder/useReportAuthor.ts";
import { type AuthoringTarget, hasUnsavedWork } from "./authoring-model.ts";
import "../../pm-compliance.css";
import "./report-viewer.css";

const reports = createReportBuilderApi();

/** The builder as a page. Its draft saves itself; `onDirty` tells when it can't. */
export function ReportAuthoringPage({
  site,
  timeZone,
  target,
  onDirty,
  onClose,
  onOpenReport,
}: {
  site: string;
  timeZone: string;
  target: AuthoringTarget;
  onDirty: (dirty: boolean) => void;
  onClose: () => void;
  onOpenReport: (report: SavedReport) => void;
}) {
  const view = useReportAuthor({ site, target, api: reports });
  const dirty = view?.state === "open" && hasUnsavedWork(view.now);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  return (
    <main className="shell-sheet pmc-sheet is-washed rvw-builder">
      {view ? (
        <ReportBuilderView
          view={view}
          api={reports}
          site={site}
          timeZone={timeZone}
          onClose={onClose}
          onOpenReport={onOpenReport}
        />
      ) : null}
    </main>
  );
}
