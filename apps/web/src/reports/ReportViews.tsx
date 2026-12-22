import { t } from "@hum/i18n/web";
import { backlogCopy } from "@hum/session";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { onChoice } from "../segments.ts";

export type ReportView = "pm-compliance" | "backlog";

export function ReportViews({
  view,
  onView,
}: {
  view: ReportView;
  onView: (view: ReportView) => void;
}) {
  return (
    <SegmentedControl
      className="pmc-views"
      aria-label={t("web.reports.views")}
      selectedKeys={[view]}
      onSelectionChange={onChoice(onView)}
    >
      <SegmentedControlItem id="pm-compliance" fitLabel>
        {t("web.pm-compliance.title")}
      </SegmentedControlItem>
      <SegmentedControlItem id="backlog" fitLabel>
        {backlogCopy.title}
      </SegmentedControlItem>
    </SegmentedControl>
  );
}
