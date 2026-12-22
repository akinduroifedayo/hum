import type { SavedReport } from "@hum/session";
import { createReportBuilderApi } from "../../report-builder-api.ts";
import { ReportBuilderView } from "../builder/ReportBuilder.tsx";
import { useReportAuthor } from "../builder/useReportAuthor.ts";
import type { ReportLeaveGuard } from "../builder/useReportLeave.ts";
import type { AuthoringTarget } from "./authoring-model.ts";
import "../../pm-compliance.css";
import "./report-viewer.css";

const reports = createReportBuilderApi();

/**
 * The builder as a page. Its draft saves itself: `leaveGuard` holds the Shell's
 * moves until it has. `onClose` and `onOpenReport` run once leaving is settled.
 */
export function ReportAuthoringPage({
  site,
  timeZone,
  target,
  leaveGuard,
  onUnsaved,
  onClose,
  onOpenReport,
}: {
  site: string;
  timeZone: string;
  target: AuthoringTarget;
  leaveGuard: ReportLeaveGuard;
  /** The page went away before its last change could be saved. */
  onUnsaved: () => void;
  onClose: () => void;
  onOpenReport: (report: SavedReport) => void;
}) {
  const view = useReportAuthor({ site, target, api: reports, onUnsaved });
  return (
    <main className="shell-sheet pmc-sheet is-washed rvw-builder">
      {view ? (
        <ReportBuilderView
          view={view}
          api={reports}
          site={site}
          timeZone={timeZone}
          leaveGuard={leaveGuard}
          onClose={onClose}
          onOpenReport={onOpenReport}
        />
      ) : null}
    </main>
  );
}
