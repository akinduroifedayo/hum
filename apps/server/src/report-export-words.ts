import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/server";
import {
  movementMoney,
  type PmComplianceCycle,
  type ReportChartUnit,
  type ReportFigure,
  type ReportGroup,
  type ReportHeatmapCell,
  type ReportMeasure,
  type ReportPivotField,
  type ReportResult,
} from "@hum/session";
import { noFigureText } from "@hum/session/report-cost";
import { csvCell } from "./csv.ts";

export const reportExportWords = perLanguage(() => ({
  measures: {
    backlog_count: t("server.report-export.measure.backlog_count"),
    backlog_hours: t("server.report-export.measure.backlog_hours"),
    pm_compliance: t("server.report-export.measure.pm_compliance"),
    downtime: t("server.report-export.measure.downtime"),
    time_to_repair: t("server.report-export.measure.time_to_repair"),
    time_between_stops: t("server.report-export.measure.time_between_stops"),
    cost_total: t("server.report-export.measure.cost_total"),
    cost_labour: t("server.report-export.measure.cost_labour"),
    cost_parts: t("server.report-export.measure.cost_parts"),
    cost_services: t("server.report-export.measure.cost_services"),
    cost_other: t("server.report-export.measure.cost_other"),
    parts_issued: t("server.report-export.measure.parts_issued"),
    parts_returned: t("server.report-export.measure.parts_returned"),
    parts_net_used: t("server.report-export.measure.parts_net_used"),
  } satisfies Record<ReportMeasure, string>,
  groups: {
    priority: t("server.report-export.group.priority"),
    status: t("server.report-export.group.status"),
    asset: t("server.report-export.group.asset"),
    location: t("server.report-export.group.location"),
    crew: t("server.report-export.group.crew"),
    plan: t("server.report-export.group.plan"),
    kind: t("server.report-export.group.kind"),
    cost_centre: t("server.report-export.group.cost_centre"),
    month: t("server.report-export.group.month"),
    part: t("server.report-export.group.part"),
    storeroom: t("server.report-export.group.storeroom"),
    part_storeroom: t("server.report-export.group.part_storeroom"),
  } satisfies Record<ReportGroup, string>,
  units: {
    work_orders: t("server.report-export.unit.work_orders"),
    hours: t("server.report-export.unit.hours"),
    percent: t("server.report-export.unit.percent"),
    money: t("server.report-export.unit.money"),
    stock_units: t("server.report-export.unit.stock_units"),
    cycles: t("server.report-export.unit.cycles"),
    share: t("server.report-export.unit.share"),
  } satisfies Record<ReportChartUnit, string>,
  outcomes: {
    on_time: t("server.pm.on_time"),
    early: t("server.pm.early"),
    late: t("server.pm.late"),
    overdue: t("server.pm.overdue"),
    skipped: t("server.pm.skipped"),
    paused: t("server.pm.paused"),
    switched_off: t("server.pm.switched_off"),
  } satisfies Record<PmComplianceCycle["outcome"], string>,
  emptyCells: {
    no_run_in_period: t("server.report-export.cell.no_run_in_period"),
    not_reached: t("server.report-export.cell.not_reached"),
    not_recorded: t("server.report-export.cell.not_recorded"),
  } satisfies Record<Exclude<ReportHeatmapCell["state"], "measured">, string>,
}));

/** A group's own label, or what having nothing in this grouping is called. */
export function reportGroupText(
  group: ReportPivotField | null,
  { label }: { label: string | null },
): string {
  if (label !== null) return label;
  switch (group) {
    case "cause":
      return t("server.report-export.noCause");
    case "shift":
      return t("server.report-export.noShift");
    case "crew":
      return t("server.report-export.noCrew");
    case "location":
      return t("server.report-export.noLocation");
    case "cost_centre":
      return t("server.report-export.noCostCentre");
    case "asset":
    case "day":
    case "kind":
    case "month":
    case "part":
    case "part_storeroom":
    case "plan":
    case "priority":
    case "status":
    case "storeroom":
    case null:
      return t("server.report-export.noAsset");
  }
}

/** What an export calls each shift, by its id. */
export type ReportShiftNames = ReadonlyMap<string, string>;

const nameAsRead = (name: string) =>
  csvCell(name.replace(/[\p{Cf}\p{Cs}]/gu, ""))
    .normalize("NFC")
    .replace(/[\p{Cc}\s]+/gu, " ")
    .toLowerCase();

/**
 * Numbers the shifts whose name another shift, or a label of Hum's own, also
 * has. Pass every period of a chart, so a shift keeps one name in all of them.
 */
export function reportShiftNames(
  results: readonly ReportResult[],
): ReportShiftNames {
  const shifts = new Map<string, string>();
  for (const result of results)
    if (result.source === "asset_stops")
      for (const { shift } of result.reliability.calendar?.shift_runs ?? [])
        if (!shifts.has(shift.id)) shifts.set(shift.id, shift.name);

  const uses = new Map<string, number>();
  for (const name of [
    t("server.report-export.total"),
    t("server.report-export.noShift"),
    ...shifts.values(),
  ])
    uses.set(nameAsRead(name), (uses.get(nameAsRead(name)) ?? 0) + 1);

  const taken = new Set(uses.keys());
  const numbered = (name: string) => {
    for (let number = 1; ; number += 1) {
      const text = t("server.report-export.sharedShiftName", { name, number });
      if (taken.has(nameAsRead(text))) continue;
      taken.add(nameAsRead(text));
      return text;
    }
  };
  return new Map(
    [...shifts].map(([id, name]) => [
      id,
      uses.get(nameAsRead(name)) === 1 ? name : numbered(name),
    ]),
  );
}

/** A shift's name in an export; a null key is time outside every shift. */
export const reportShiftText = (
  names: ReportShiftNames,
  key: string | null,
): string =>
  reportGroupText("shift", {
    label: key === null ? null : (names.get(key) ?? null),
  });

/** An amount in its unit. `currency` is null for anything but money. */
export function reportAmountText(
  unit: ReportChartUnit,
  {
    value,
    stock_unit,
    other_currencies,
  }: Pick<ReportFigure, "value" | "stock_unit" | "other_currencies">,
  currency: string | null = null,
): string {
  if (value === null && currency !== null && other_currencies)
    return noFigureText(currency);
  if (value === null)
    return stock_unit === null
      ? t("server.report-export.mixedUnits")
      : t("server.report-export.noData");
  switch (unit) {
    case "work_orders":
      return t("server.report-export.workOrders", { count: value });
    case "cycles":
      return t("server.report-export.cycles", { count: value });
    case "hours":
      return t("server.report-export.hours", { hours: value.toFixed(1) });
    case "percent":
    case "share":
      return t("server.pm.share_percent", { value });
    case "money":
      return currency === null ? String(value) : movementMoney(currency, value);
    case "stock_units":
      return stock_unit
        ? t("server.report-export.quantity", { value, unit: stock_unit })
        : String(value);
  }
}

/** The unit a CSV names beside a bare number. */
export const reportUnitText = (
  unit: ReportChartUnit,
  { stock_unit }: Pick<ReportFigure, "stock_unit"> = {},
  currency: string | null = null,
): string =>
  (unit === "money" ? currency : unit === "stock_units" ? stock_unit : null) ??
  reportExportWords.units[unit];
