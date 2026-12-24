import { t } from "@hum/i18n/web";
import {
  type BacklogMeasure,
  type BacklogOrder,
  type BacklogTarget,
  backlogChoices,
  backlogHoursText,
  backlogMissingText,
  backlogPriorityText,
  backlogReportCopy,
  backlogTargetLine,
  backlogTargetText,
  filterBacklog,
  judgePmCompliance,
  labourTotal,
  type PmComplianceAnswer,
  type PmComplianceCycle,
  type Priority,
  pmComplianceCycleLine,
  type ReportOverviewBreakdown,
  type ReportOverviewSettings,
} from "@hum/session";
import { pmComplianceJudgement } from "../../pm-compliance-copy.ts";
import { pmDayText } from "../../pms-model.ts";
import {
  type OverviewDay,
  type OverviewGroup,
  type OverviewOpenedOn,
  type OverviewReading,
  type OverviewView,
  overviewAges,
} from "./overview-model.ts";

export function overviewReadingText(reading: OverviewReading): string {
  switch (reading.kind) {
    case "count":
      return String(reading.count);
    case "unrecorded":
      return t("web.reports-overview.pointUnrecorded");
    case "unread":
      return t("web.reports-overview.pointUnread");
  }
}

/** Beside the count; null until the earlier reading is in. */
export function overviewChangeText(
  now: number,
  { day, reading }: OverviewDay,
): string | null {
  const date = pmDayText(day);
  if (reading.kind === "unread") return null;
  if (reading.kind === "unrecorded")
    return t("web.reports-overview.backlogUnrecorded", { date });
  const { count } = reading;
  if (count === now) return t("web.reports-overview.backlogSame", { date });
  return now > count
    ? t("web.reports-overview.backlogUp", { count, date })
    : t("web.reports-overview.backlogDown", { count, date });
}

const measured = (measure: BacklogMeasure, value: number): string =>
  measure === "count"
    ? String(value)
    : t("web.reports-overview.hours", { hours: value.toFixed(1) });

/** A site limit's words; part of the site has none. */
export function overviewLimitText(
  measure: BacklogMeasure,
  orders: readonly BacklogOrder[],
  target: BacklogTarget | undefined,
): string {
  if (!target) return backlogReportCopy.targetSubset;
  if (target.state === "no_target_set" || target.state === "no_data")
    return backlogTargetText(backlogTargetLine(measure, target));
  const limit = measured(measure, target.limit);
  const shown = measure === "count" ? orders.length : labourTotal(orders).hours;
  switch (target.state) {
    case "off_target":
      return t("web.reports-overview.overLimit", {
        over: measured(measure, shown - target.limit),
        limit,
      });
    case "on_target":
      return t("web.reports-overview.withinLimit", { limit });
  }
}

export function overviewLabourText(orders: readonly BacklogOrder[]): string {
  const { hours, missing } = labourTotal(orders);
  return missing > 0 || orders.length === 0
    ? backlogMissingText(orders)
    : t("web.reports-overview.labourAverage", {
        hours: (hours / orders.length).toFixed(1),
      });
}

export function overviewPmText(
  answer: Pick<PmComplianceAnswer, "scope" | "site">,
): string {
  const judged = judgePmCompliance(answer);
  if (!judged) return backlogReportCopy.targetSubset;
  const { target, state } = pmComplianceJudgement(judged.target, judged.state);
  return [state, target].filter(Boolean).join(", ");
}

/** What every figure's target line says, when they all say the same. */
export function overviewSharedTarget(
  notes: readonly (string | null)[],
): string | null {
  const [first = null] = notes;
  if (first === null || notes.some((note) => note !== first)) return null;
  return first === backlogReportCopy.targetSubset
    ? first
    : t("web.reports-overview.noTargets");
}

export interface OverviewFilterChip {
  key: string;
  text: string;
  /** The view without this one filter. */
  without: OverviewView;
}

// i18n-ignore: filter fields, not words
const CHIP_FIELDS = ["assignee", "asset", "location"] as const;

/** The filters that have no control of their own in the row. */
export function overviewFilterChips(
  view: OverviewView,
  orders: readonly BacklogOrder[],
): OverviewFilterChip[] {
  const { filters } = view.backlog;
  const choices = backlogChoices(orders, filters);
  const chips = CHIP_FIELDS.flatMap((field) => {
    const chosen = choices[field].find(({ id }) => id === filters[field]);
    return chosen
      ? {
          key: field,
          text: chosen.name,
          without: {
            ...view,
            backlog: filterBacklog(view.backlog, field, null),
          },
        }
      : [];
  });
  return view.age === null
    ? chips
    : [
        {
          // i18n-ignore: a key, not words
          key: "age",
          text: overviewAgeText(view.age),
          without: { ...view, age: null },
        },
        ...chips,
      ];
}

export const overviewTrendTitle = ({
  title,
}: Pick<ReportOverviewSettings, "title">): string =>
  title.trim() || t("web.reports-overview.trend");

export function overviewBreakdownTitle(by: ReportOverviewBreakdown): string {
  switch (by) {
    case "priority":
      return t("web.reports-overview.byPriority");
    case "assignee":
      return t("web.reports-overview.byAssignee");
    case "age":
      return t("web.reports-overview.byAge");
  }
}

export function overviewBreakdownName(by: ReportOverviewBreakdown): string {
  switch (by) {
    case "priority":
      return backlogReportCopy.fields.priority;
    case "assignee":
      return backlogReportCopy.fields.assignee;
    case "age":
      return t("web.reports-overview.age");
  }
}

/** Why a layout wasn't saved. */
export type OverviewProblem = "changed" | "failed";

export const overviewProblemText = (problem: OverviewProblem): string =>
  problem === "changed"
    ? t("web.reports-overview.layoutChanged")
    : t("web.reports-overview.layoutNotSaved");

export function overviewAgeText(id: string | null): string {
  const age = overviewAges.find((each) => each.id === id);
  if (!age || age.from === null) return t("web.reports-overview.ageUnknown");
  return age.to === null
    ? t("web.reports-overview.ageOver", { days: age.from - 1 })
    : t("web.reports-overview.ageDays", { from: age.from, to: age.to });
}

export function overviewGroupName(
  by: ReportOverviewBreakdown,
  { id, name }: Pick<OverviewGroup, "id" | "name">,
): string {
  if (by === "age") return overviewAgeText(id);
  if (by === "priority" && id !== null)
    return backlogPriorityText(Number(id) as Priority);
  return name ?? t("web.reports-overview.unassigned");
}

/** A group's name under its bar, where there is little room. */
export function overviewGroupMark(
  by: ReportOverviewBreakdown,
  group: Pick<OverviewGroup, "id" | "name">,
): string {
  const name = overviewGroupName(by, group);
  if (by === "assignee") return name.split(" ")[0] ?? name;
  const age =
    by === "age" ? overviewAges.find(({ id }) => id === group.id) : undefined;
  if (!age || age.from === null) return name;
  return age.to === null
    ? t("web.reports-overview.ageMarkOver", { from: age.from })
    : t("web.reports-overview.ageMark", { from: age.from, to: age.to });
}

export const overviewOpenedDayText = (opened: OverviewOpenedOn | null) =>
  opened
    ? pmDayText(opened.day, undefined, true)
    : t("web.reports-overview.openedUnknown");

export const overviewDaysOpenText = ({ days }: OverviewOpenedOn): string =>
  t("web.reports-overview.daysOpen", { count: days });

/** When a work order was opened, where no column heading says so. */
export const overviewOpenedLineText = (opened: OverviewOpenedOn | null) =>
  opened
    ? `${t("web.reports-overview.openedOn", { date: overviewOpenedDayText(opened) })}, ${overviewDaysOpenText(opened)}`
    : t("web.reports-overview.openedOnUnknown");

export function overviewDueText(cycle: PmComplianceCycle): string {
  const { due } = pmComplianceCycleLine(cycle);
  if (due && "reading" in due)
    return t("web.reports-overview.dueReading", { reading: due.reading });
  return pmDayText(due ? due.day : cycle.on, undefined, true);
}

export const overviewGroupSpoken = (
  name: string,
  { orders, before }: Pick<OverviewGroup, "orders" | "before">,
  day: string,
): string =>
  [
    t("web.reports-overview.groupSpoken", {
      name,
      count: orders.length,
      hours: backlogHoursText(orders),
    }),
    before === null
      ? null
      : t("web.reports-overview.groupBefore", {
          count: before,
          date: pmDayText(day),
        }),
  ]
    .filter((part): part is string => part !== null)
    .join(", ");

export function overviewPointLimitText(count: number, limit: number): string {
  const over = count - limit;
  if (over === 0) return t("web.reports-overview.pointAt");
  return over > 0
    ? t("web.reports-overview.pointAbove", { count: over })
    : t("web.reports-overview.pointBelow", { count: -over });
}
