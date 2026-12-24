import { t } from "@hum/i18n/mobile";
import {
  type BacklogMeasure,
  type BacklogOrder,
  type BacklogSort,
  backlogColumnText,
  backlogCopy,
  backlogReportCopy,
  type HomePin,
  type HomeReportPin,
  homeReportPinName,
  labourTotal,
  type PmComplianceAnswer,
  pmComplianceChange,
} from "@hum/session";
import { dayText, rangeText } from "../pm-compliance/copy.ts";
import type { ExportStep } from "./export-report.ts";
import type { ExportState } from "./export-store.ts";
import {
  measuredValue,
  type OverviewSection,
  type OverviewWeeks,
  type Reading,
  type TrendPoint,
} from "./overview-model.ts";
import type { ViewRow } from "./views-model.ts";

export const overviewCopy = {
  name: t("mobile.reportsOverview.name"),
  views: t("mobile.reportsOverview.views"),
  exportCsv: t("mobile.reportsOverview.exportCsv"),
  edit: t("mobile.reportsOverview.edit"),
  period: t("mobile.reportsOverview.period"),
  openBacklog: t("mobile.reportsOverview.openBacklog"),
  topPriority: t("mobile.reportsOverview.topPriority"),
  labour: t("mobile.reportsOverview.labour"),
  pmIgnores: t("mobile.reportsOverview.pmIgnores"),
  pmFailed: t("mobile.reportsOverview.pmFailed"),
  loading: t("mobile.reportsOverview.loading"),
  now: t("mobile.reportsOverview.now"),
  current: t("mobile.reportsOverview.current"),
  previous: t("mobile.reportsOverview.previous"),
  noReading: t("mobile.reportsOverview.noReading"),
  earlier: t("mobile.reportsOverview.earlier"),
  later: t("mobile.reportsOverview.later"),
  trendBasis: t("mobile.reportsOverview.trendBasis"),
  trendGaps: t("mobile.reportsOverview.trendGaps"),
  trendFailed: t("mobile.reportsOverview.trendFailed"),
  openThen: t("mobile.reportsOverview.openThen"),
  openWork: t("mobile.reportsOverview.openWork"),
  pmsDue: t("mobile.reportsOverview.pmsDue"),
  sort: t("mobile.reportsOverview.sort"),
  showFewer: t("mobile.reportsOverview.showFewer"),
  fullBacklog: t("mobile.reportsOverview.fullBacklog"),
  fullPms: t("mobile.reportsOverview.fullPms"),
  exportTitle: t("mobile.reportsOverview.export.title"),
  exportCancel: t("mobile.reportsOverview.export.cancel"),
  exportDismiss: t("mobile.reportsOverview.export.dismiss"),
  exportReady: t("mobile.reportsOverview.export.ready"),
  exportShare: t("mobile.reportsOverview.export.share"),
  exportOpen: t("mobile.reportsOverview.export.open"),
};

export const sectionNames: Record<OverviewSection, string> = {
  measures: t("mobile.reportsOverview.measures"),
  trend: t("mobile.reportsOverview.trend"),
  priority: t("mobile.reportsOverview.byPriority"),
  records: t("mobile.reportsOverview.records"),
};

export const weeksText = (weeks: OverviewWeeks): string =>
  t("mobile.reportsOverview.weeks", { count: Number(weeks) });

export const compareText = (weeks: OverviewWeeks): string =>
  t("mobile.reportsOverview.compare", { count: Number(weeks) });

export const previousText = (weeks: OverviewWeeks): string =>
  t("mobile.reportsOverview.previousWeeks", { count: Number(weeks) });

export const comparedText = (day: string): string =>
  t("mobile.reportsOverview.compared", { date: dayText(day) });

export const trendRangeText = (from: string, to: string): string =>
  t("mobile.reportsOverview.trendRange", {
    from: dayText(from, false),
    to: dayText(to, false),
  });

/** Null when no work order has an estimate to add up. */
export function labourText(hours: number | null): string | null {
  return hours === null
    ? null
    : t("mobile.reportsOverview.labourOf", { hours: hours.toFixed(1) });
}

export const filterText = (field: string, value: string): string =>
  t("mobile.reportsOverview.filter", { field, value });

export const removeText = (name: string): string =>
  t("mobile.reportsOverview.removeFilter", { name });

export const ofOpenText = (total: number): string =>
  t("mobile.reportsOverview.ofOpen", { total });

export const showAllText = (total: number): string =>
  t("mobile.reportsOverview.showAll", { total });

export const daysOpenText = (count: number): string =>
  count === 0
    ? t("mobile.reportsOverview.openedToday")
    : t("mobile.reportsOverview.daysOpen", { count });

export const sinceText = (day: string): string =>
  t("mobile.reportsOverview.since", { date: dayText(day) });

export function measureText(
  value: number | null,
  measure: BacklogMeasure,
): string {
  if (value === null) return overviewCopy.noReading;
  return measure === "count"
    ? String(value)
    : t("mobile.reportsOverview.hours", { hours: value.toFixed(1) });
}

export const limitText = (limit: number, measure: BacklogMeasure): string =>
  t("mobile.reportsOverview.limit", { value: measureText(limit, measure) });

/** Labour per work order that has an estimate, or null when none has. */
export function averageText(orders: readonly BacklogOrder[]): string | null {
  const { hours, missing } = labourTotal(orders);
  const counted = orders.length - missing;
  return counted > 0
    ? t("mobile.reportsOverview.average", {
        hours: (hours / counted).toFixed(1),
      })
    : null;
}

/** A measure's change since the compared day, which the card names once. */
export function changeText(
  orders: readonly BacklogOrder[],
  start: Reading,
  measure: BacklogMeasure,
): string {
  if (start.state === "loading") return overviewCopy.loading;
  if (start.state === "failed") return t("mobile.reportsOverview.notLoaded");
  const now = measuredValue(orders, measure);
  const then =
    start.state === "known" ? measuredValue(start.orders, measure) : null;
  if (now === null || then === null)
    return t("mobile.reportsOverview.noEarlier");
  const before = measureText(then, measure);
  if (measureText(now, measure) === before)
    return t("mobile.reportsOverview.noChange");
  return now > then
    ? t("mobile.reportsOverview.upFrom", { before })
    : t("mobile.reportsOverview.downFrom", { before });
}

export function pmCountText({ site }: PmComplianceAnswer): string {
  return t("mobile.reportsOverview.pmOnTime", {
    onTime: site.counts.on_time,
    due: site.due,
  });
}

export function pmChangeText(answer: PmComplianceAnswer): string {
  const change =
    answer.comparison && pmComplianceChange(answer.site, answer.comparison);
  if (change?.kind !== "points") return t("mobile.reportsOverview.pmNoCompare");
  const count = Math.abs(change.points);
  if (count === 0) return t("mobile.reportsOverview.pmSame");
  return change.points > 0
    ? t("mobile.reportsOverview.pmUp", { count })
    : t("mobile.reportsOverview.pmDown", { count });
}

export const pointValue = (
  { state, value }: TrendPoint,
  measure: BacklogMeasure,
) =>
  state === "loading"
    ? overviewCopy.loading
    : state === "failed"
      ? t("mobile.reportsOverview.notLoaded")
      : measureText(value, measure);

/** The last point is now, not a day's end. */
export const pointDate = ({ at, day }: TrendPoint, year = true): string =>
  at === null ? overviewCopy.now : dayText(day, year);

export const pointText = (point: TrendPoint, measure: BacklogMeasure): string =>
  t("mobile.reportsOverview.point", {
    date: pointDate(point),
    value: pointValue(point, measure),
  });

export const priorityText = (
  priority: string,
  now: string,
  before: { day: string; value: string } | null,
): string =>
  before
    ? t("mobile.reportsOverview.priorityRow", {
        priority,
        now,
        date: dayText(before.day),
        before: before.value,
      })
    : filterText(priority, now);

export const sortFieldText = (field: BacklogSort["field"]): string =>
  field === "workOrder"
    ? backlogReportCopy.workOrder
    : backlogColumnText(field);

export const sortText = ({ field, direction }: BacklogSort): string =>
  direction === "asc"
    ? t("mobile.reportsOverview.sortAsc", { field: sortFieldText(field) })
    : t("mobile.reportsOverview.sortDesc", { field: sortFieldText(field) });

export function exportOptions(pms: boolean) {
  const scope = pms
    ? t("mobile.reportsOverview.export.withPms")
    : t("mobile.reportsOverview.export.withoutPms");
  return [
    {
      id: "summary_csv" as const,
      label: t("mobile.reportsOverview.export.summary"),
      detail: [t("mobile.reportsOverview.export.summaryDetail"), scope].join(
        " ",
      ),
    },
    {
      id: "detail_csv" as const,
      label: t("mobile.reportsOverview.export.records"),
      detail: [t("mobile.reportsOverview.export.recordsDetail"), scope].join(
        " ",
      ),
    },
  ];
}

export const stepText = (step: ExportStep): string =>
  step.kind === "file"
    ? t("mobile.reportsOverview.export.file")
    : t("mobile.reportsOverview.export.running", {
        done: step.done,
        total: step.total,
      });

/** Null while there is no outcome to say. */
export function exportEndText(kind: ExportState["kind"]): string | null {
  switch (kind) {
    case "ready":
      return overviewCopy.exportReady;
    case "busy":
      return t("mobile.reportsOverview.export.busy");
    case "gone":
      return t("mobile.reportsOverview.export.gone");
    case "failed":
      return t("mobile.reportsOverview.export.failed");
    case "idle":
    case "running":
      return null;
  }
}

export const arrangeCopy = {
  title: t("mobile.reportsOverview.arrange.title"),
  done: t("mobile.reportsOverview.arrange.done"),
  note: t("mobile.reportsOverview.arrange.note"),
  up: (section: string) => t("mobile.reportsOverview.arrange.up", { section }),
  down: (section: string) =>
    t("mobile.reportsOverview.arrange.down", { section }),
  show: (section: string) =>
    t("mobile.reportsOverview.arrange.show", { section }),
};

export const viewsCopy = {
  title: t("mobile.reportsOverview.views.saved"),
  pms: t("mobile.pm-compliance.title"),
  onHome: t("mobile.reportsOverview.views.onHome"),
  actions: (name: string) =>
    t("mobile.reportsOverview.views.actions", { name }),
  pin: t("mobile.reportsOverview.views.pin"),
  pinDetail: t("mobile.reportsOverview.views.pinDetail"),
  pinCopy: t("mobile.reportsOverview.views.pinCopy"),
  pinCopyDetail: t("mobile.reportsOverview.views.pinCopyDetail"),
  unpin: t("mobile.reportsOverview.views.unpin"),
  homeScope: t("mobile.reportsOverview.views.homePinsScope"),
  unpinTitle: (name: string) =>
    t("mobile.reportsOverview.views.unpinTitle", { name }),
  pinned: t("mobile.reportsOverview.views.pinned"),
  unpinned: t("mobile.reportsOverview.views.unpinned"),
  pinFailed: t("mobile.reportsOverview.views.pinFailed"),
  unpinFailed: t("mobile.reportsOverview.views.unpinFailed"),
  pmsFailed: t("mobile.reportsOverview.views.pmsFailed"),
  pinsFailed: t("mobile.reportsOverview.views.pinsFailed"),
  retry: t("mobile.reportsOverview.views.retry"),
  close: t("mobile.reportsOverview.views.close"),
  scope: t("mobile.reportsOverview.views.scope"),
  none: t("mobile.reportsOverview.views.none"),
  failed: t("mobile.reportsOverview.views.failed"),
  failedBody: t("mobile.reportsOverview.views.failedBody"),
  save: t("mobile.reportsOverview.views.saveBacklog"),
  name: t("mobile.reportsOverview.views.name"),
  saves: t("mobile.reportsOverview.views.saves"),
  nameNeeded: t("mobile.reportsOverview.views.nameNeeded"),
  nameTaken: t("mobile.reportsOverview.views.nameTaken"),
  saveFailed: t("mobile.reportsOverview.views.saveFailed"),
  deleteTitle: (name: string) =>
    t("mobile.reportsOverview.views.deleteTitle", { name }),
  deleteConfirm: t("mobile.reportsOverview.views.deleteConfirm"),
  cancel: t("mobile.reportsOverview.views.cancel"),
  deleteFailed: t("mobile.reportsOverview.views.deleteFailed"),
};

export const deleteViewText = (kind: ViewRow["kind"], pinned: boolean) =>
  pinned
    ? t("mobile.reportsOverview.views.deletePinnedBody")
    : kind === "backlog"
      ? t("mobile.reportsOverview.views.deleteBody")
      : t("mobile.reportsOverview.views.deletePmBody");

/** What a view opens with, and whether a pin on Home follows it. */
export function viewDetail(row: ViewRow, pinned: boolean): string | undefined {
  const { filters } = row.view.settings;
  const count = Object.values(filters).filter((id) => id !== null).length;
  const parts = [
    ...(row.kind === "pm_compliance"
      ? [rangeText(row.view.settings.range)]
      : []),
    ...(count > 0
      ? [t("mobile.reportsOverview.views.filters", { count })]
      : []),
    ...(pinned ? [viewsCopy.onHome] : []),
  ];
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

export function pinName(pin: HomePin | HomeReportPin): string {
  if ("chart_id" in pin)
    return pin.state === "available"
      ? homeReportPinName(pin)
      : t("mobile.reportsOverview.views.chartUnavailable");
  return pin.state === "available"
    ? pin.name
    : t("mobile.reportsOverview.views.sourceDeleted");
}

export function pinDetail(pin: HomePin | HomeReportPin): string {
  if ("chart_id" in pin)
    return pin.state === "available"
      ? t("mobile.reportsOverview.views.chartFrom", { report: pin.report_name })
      : t("mobile.reportsOverview.views.chartUnavailableDetail");
  return [
    pin.kind === "backlog" ? backlogCopy.title : viewsCopy.pms,
    pin.state === "source_removed"
      ? t("mobile.reportsOverview.views.sourceDeletedDetail")
      : pin.link === "linked"
        ? t("mobile.reportsOverview.views.linked")
        : t("mobile.reportsOverview.views.copied"),
  ].join(" · ");
}

export function unpinText(pin: HomePin | HomeReportPin): string {
  if ("chart_id" in pin) return t("mobile.reportsOverview.views.unpinChart");
  return pin.state === "source_removed"
    ? t("mobile.reportsOverview.views.sourceDeletedDetail")
    : pin.link === "linked"
      ? t("mobile.reportsOverview.views.unpinLinked")
      : t("mobile.reportsOverview.views.unpinCopy");
}
