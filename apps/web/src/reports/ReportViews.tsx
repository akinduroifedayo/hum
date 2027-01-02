import { t as sessionText } from "@hum/i18n/session";
import { t } from "@hum/i18n/web";
import { backlogCopy } from "@hum/session";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";

/** The reports the control switches between. */
type StandardReport = "overview" | "pm-compliance" | "backlog" | "cost";
/** `work` opens from the overview, with its own way back. */
export type ReportView = StandardReport | "work";

export function ReportViews({
  view,
  onView,
  onHome,
}: {
  view: ReportView;
  onView: (view: StandardReport) => void;
  /** Only when Reports was opened from Home. */
  onHome?: (() => void) | undefined;
}) {
  return (
    <>
      {onHome ? (
        <div>
          <button type="button" className="pmc-back" onClick={onHome}>
            <Icon id="chevron-right" size={16} />
            {t("web.home.back")}
          </button>
        </div>
      ) : null}
      <SegmentedControl
        className="pmc-views"
        aria-label={t("web.reports.views")}
        selectedKeys={[view]}
        onSelectionChange={onChoice(onView)}
      >
        <SegmentedControlItem id="overview" fitLabel>
          {t("web.reports-overview.tab")}
        </SegmentedControlItem>
        <SegmentedControlItem id="pm-compliance" fitLabel>
          {t("web.pm-compliance.title")}
        </SegmentedControlItem>
        <SegmentedControlItem id="backlog" fitLabel>
          {backlogCopy.title}
        </SegmentedControlItem>
        <SegmentedControlItem id="cost" fitLabel>
          {sessionText("session.cost-page.name")}
        </SegmentedControlItem>
      </SegmentedControl>
    </>
  );
}
