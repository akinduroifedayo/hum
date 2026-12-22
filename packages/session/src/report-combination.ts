import { t } from "@hum/i18n/session";
import {
  type AssetFieldValue,
  fieldKinds,
  formatAssetValue,
} from "./asset-types.ts";
import {
  bool,
  isObject,
  list,
  object,
  SessionViewError,
  str,
  strOrNull,
} from "./parse.ts";
import { PM_COMPLIANCE_DAYS } from "./pm-compliance.ts";
import {
  type CreditMethod,
  creditMethods,
  type WorkCredit,
} from "./report-attribution.ts";
import {
  countOf,
  exactly,
  listOf,
  nameOf,
  numberOf,
  numberOrNull,
  oneOf,
  ReportProblem,
  timeOf,
  unique,
  uuidOf,
} from "./report-parse.ts";
import {
  type CombinedReport,
  type CombinedReportChart,
  type CombinedReportField,
  type CombinedReportFigure,
  type CombinedReportMeasure,
  type CombinedReportUnit,
  type ReportAnswer,
  type ReportCoverage,
  type ReportFilter,
  type ReportRow,
  reportChartChoices,
  reportGroupsOverlap,
  workOrderActivities,
} from "./report-relationships.ts";
import { addDays, daysBetween, isDay } from "./schedule.ts";

export const MAX_REPORT_COMBINATIONS = 10;
export const MAX_COMBINED_MEASURES = 6;
export const MAX_COMBINED_FILTERS = 10;
export const MAX_COMBINED_VALUES = 50;
export const MAX_COMBINED_TEXT = 200;
const MAX_PERIOD_DAYS = 366;
const MAX_GROUPS = 100;
const MAX_ROWS = 100;
const MAX_SHARE_ROWS = 25;

/** Site days, both included. */
export type ReportCombinationDates =
  | {
      readonly kind: "days";
      readonly days: (typeof PM_COMPLIANCE_DAYS)[number];
    }
  | { readonly kind: "fixed"; readonly from: string; readonly to: string };

/** One view of combined records in a report: settings only, never figures. */
export interface ReportCombination {
  readonly id: string;
  readonly title: string | null;
  readonly chart: CombinedReportChart;
  readonly dates: ReportCombinationDates;
  readonly report: CombinedReport;
  /** Who gets credit for the work orders; null leaves credit out. */
  readonly credit: CreditMethod | null;
}

function refuse(): never {
  throw new ReportProblem("combined");
}

function textOf(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_COMBINED_TEXT ||
    /[\p{Cc}\p{Cs}]/u.test(value)
  )
    return refuse();
  return value;
}

function parseFieldValue(value: unknown): AssetFieldValue {
  if (typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return textOf(value);
}

function endOf(value: unknown): string | number | null {
  if (value === null) return null;
  const end = parseFieldValue(value);
  return typeof end === "boolean" ? refuse() : end;
}

function filterOf(value: unknown): ReportFilter {
  if (isObject(value) && Object.hasOwn(value, "is")) {
    const { field, is } = exactly(value, ["field", "is"], "combined");
    const values = unique(
      listOf(is, parseFieldValue, "combined"),
      (each) => each,
      "combined",
    );
    if (values.length === 0 || values.length > MAX_COMBINED_VALUES) refuse();
    return { field: textOf(field), is: values };
  }
  const given = exactly(value, ["field", "from", "to"], "combined");
  const from = endOf(given.from);
  const to = endOf(given.to);
  if (from === null && to === null) refuse();
  if (from !== null && to !== null) {
    if (typeof from !== typeof to) refuse();
    const backwards =
      typeof from === "number" && typeof to === "number"
        ? from > to
        : String(from) > String(to);
    if (backwards) refuse();
  }
  return { field: textOf(given.field), from, to };
}

const measureKinds = [
  "count",
  "hours_worked",
  "parts_cost",
  "parts_quantity",
  "sum",
  "average",
] as const satisfies readonly CombinedReportMeasure["kind"][];
const countedRecords = ["asset", "work_order", "labour", "part"] as const;

function measureOf(value: unknown): CombinedReportMeasure {
  const kind = oneOf(
    isObject(value) ? value.kind : null,
    measureKinds,
    "combined",
  );
  switch (kind) {
    case "count": {
      const { record } = exactly(value, ["kind", "record"], "combined");
      return { kind, record: oneOf(record, countedRecords, "combined") };
    }
    case "sum":
    case "average": {
      const { field } = exactly(value, ["kind", "field"], "combined");
      return { kind, field: textOf(field) };
    }
    default:
      exactly(value, ["kind"], "combined");
      return { kind };
  }
}

function reportOf(value: unknown): CombinedReport {
  const given = exactly(
    value,
    ["activity", "filters", "group", "measures"],
    "combined",
  );
  const filters = listOf(given.filters, filterOf, "combined");
  const measures = unique(
    listOf(given.measures, measureOf, "combined"),
    (measure) => JSON.stringify(measure),
    "combined",
  );
  if (
    filters.length > MAX_COMBINED_FILTERS ||
    measures.length === 0 ||
    measures.length > MAX_COMBINED_MEASURES
  )
    refuse();
  return {
    activity: oneOf(given.activity, workOrderActivities, "combined"),
    filters,
    group: given.group === null ? null : textOf(given.group),
    measures,
  };
}

function datesOf(value: unknown): ReportCombinationDates {
  if (isObject(value) && value.kind === "days") {
    const { days } = exactly(value, ["kind", "days"], "combined");
    return { kind: "days", days: oneOf(days, PM_COMPLIANCE_DAYS, "combined") };
  }
  const { kind, from, to } = exactly(value, ["kind", "from", "to"], "combined");
  if (
    kind !== "fixed" ||
    !isDay(from) ||
    !isDay(to) ||
    from > to ||
    daysBetween(from, to) > MAX_PERIOD_DAYS
  )
    return refuse();
  return { kind, from, to };
}

export function parseReportCombination(value: unknown): ReportCombination {
  const given = exactly(
    value,
    ["id", "title", "chart", "dates", "report", "credit"],
    "combined",
  );
  const report = reportOf(given.report);
  const fitting = reportChartChoices(report)
    .filter(({ problem }) => problem === null)
    .map(({ chart }) => chart);
  return {
    id: uuidOf(given.id, "combined"),
    title: given.title === null ? null : nameOf(given.title, "combined"),
    chart: oneOf(given.chart, fitting, "combined"),
    dates: datesOf(given.dates),
    report,
    credit:
      given.credit === null
        ? null
        : oneOf(given.credit, creditMethods, "combined"),
  };
}

/** A report's combined records. One without any leaves the setting out. */
export function parseReportCombinations(value: unknown): ReportCombination[] {
  const combined = unique(
    listOf(value, parseReportCombination, "combined"),
    ({ id }) => id,
    "combined",
  );
  if (combined.length === 0 || combined.length > MAX_REPORT_COMBINATIONS)
    refuse();
  return combined;
}

/** The days it covers when the site's day is `today`. */
export const reportCombinationPeriod = (
  dates: ReportCombinationDates,
  today: string,
): { from: string; to: string } =>
  dates.kind === "days"
    ? { from: addDays(today, 1 - dates.days), to: today }
    : { from: dates.from, to: dates.to };

const portableFields: readonly string[] = [
  "asset.state",
  "work_order.status",
  "work_order.priority",
  "work_order.work_type",
];

const usedFields = ({ filters, group, measures }: CombinedReport): string[] => [
  ...filters.map(({ field }) => field),
  ...(group === null ? [] : [group]),
  ...measures.flatMap((measure) => ("field" in measure ? [measure.field] : [])),
];

/** Whether it means the same at any site: it uses none of one site's own fields. */
export const isPortableCombination = ({ report }: ReportCombination): boolean =>
  usedFields(report).every((field) => portableFields.includes(field));

const fieldLabel = (
  fields: readonly CombinedReportField[],
  id: string,
): string =>
  fields.find((field) => field.id === id)?.label ??
  t("session.report.missingField");

export function combinedMeasureText(
  measure: CombinedReportMeasure,
  fields: readonly CombinedReportField[],
): string {
  switch (measure.kind) {
    case "count":
      return {
        asset: t("session.report.measure.assets"),
        work_order: t("session.report.measure.workOrders"),
        labour: t("session.report.measure.labourEntries"),
        part: t("session.report.measure.partEntries"),
      }[measure.record];
    case "hours_worked":
      return t("session.report.measure.hoursWorked");
    case "parts_cost":
      return t("session.report.measure.partsCost");
    case "parts_quantity":
      return t("session.report.measure.partsQuantity");
    case "sum":
      return t("session.report.measure.sum", {
        field: fieldLabel(fields, measure.field),
      });
    case "average":
      return t("session.report.measure.average", {
        field: fieldLabel(fields, measure.field),
      });
  }
}

export function combinedFilterText(
  filter: ReportFilter,
  fields: readonly CombinedReportField[],
): string {
  const known = fields.find(({ id }) => id === filter.field);
  const field = fieldLabel(fields, filter.field);
  const shown = (value: AssetFieldValue) =>
    known ? formatAssetValue(known, value) : String(value);
  if ("is" in filter)
    return t("session.report.filter.is", {
      field,
      values: filter.is.map(shown).join(", "),
    });
  const { from, to } = filter;
  if (from !== null && to !== null)
    return t("session.report.filter.between", {
      field,
      from: shown(from),
      to: shown(to),
    });
  return from !== null
    ? t("session.report.filter.from", { field, from: shown(from) })
    : t("session.report.filter.to", { field, to: shown(to ?? "") });
}

export interface ReportCombinationWords {
  /** In the order of the report's measures. */
  measures: string[];
  group: string | null;
  filters: string[];
}

export const reportCombinationWords = (
  { measures, group, filters }: CombinedReport,
  fields: readonly CombinedReportField[],
): ReportCombinationWords => ({
  measures: measures.map((measure) => combinedMeasureText(measure, fields)),
  group: group === null ? null : fieldLabel(fields, group),
  filters: filters.map((filter) => combinedFilterText(filter, fields)),
});

export interface CombinedRecord {
  id: string;
  code: string;
  name: string;
}

/** Records behind a figure: how many there are, and the first of them. */
export interface CombinedRecordList {
  count: number;
  rows: CombinedRecord[];
}

export interface CombinedAnswerGroup {
  label: string;
  figures: CombinedReportFigure[];
  assets: CombinedRecordList;
  work_orders: CombinedRecordList;
}

export type CombinedAnswerFigures =
  | Extract<ReportAnswer, { state: "unavailable" }>
  | {
      state: "available";
      coverage: ReportCoverage;
      /** Each record once, so groups that overlap add up to more. */
      totals: CombinedReportFigure[];
      /** By measure: whether its groups can add up to more than the total. */
      overlaps: boolean[];
      groups: CombinedAnswerGroup[];
      /** Every group there is; `groups` holds the first of them. */
      groups_count: number;
      assets: CombinedRecordList;
      work_orders: CombinedRecordList;
      left_out: { labour: number; parts: number };
    };

export interface CombinedAnswerCredit {
  method: CreditMethod;
  work_orders: number;
  credited: number;
  uncredited: CombinedRecordList;
  /** Work orders with a timer still running, whose shares can change. */
  running: number;
  overlaps: boolean;
  people: {
    id: string;
    name: string;
    /** Work orders, or shares of them by hours. Not rounded. */
    credit: number;
    work_orders: CombinedRecordList;
  }[];
}

export interface ReportCombinationAnswer {
  as_of: string;
  period: { from: string; to: string };
  words: ReportCombinationWords;
  figures: CombinedAnswerFigures;
  credit: CombinedAnswerCredit | null;
}

const recordsOf = (
  rows: readonly ReportRow[],
  most: number,
): CombinedRecordList => ({
  count: rows.length,
  rows: rows.slice(0, most).map(({ id, code, name }) => ({ id, code, name })),
});

/** What a reader needs of an answer. Totals and counts are whole; rows are the first few. */
export function reportCombinationAnswer(
  report: CombinedReport,
  fields: readonly CombinedReportField[],
  found: {
    as_of: string;
    period: { from: string; to: string };
    report: ReportAnswer;
    credit: WorkCredit | null;
    people: readonly { id: string; name: string }[];
  },
): ReportCombinationAnswer {
  const { as_of, period, credit } = found;
  const words = reportCombinationWords(report, fields);
  if (found.report.state === "unavailable")
    return { as_of, period, words, figures: found.report, credit: null };

  const { coverage, totals, groups, assets, work_orders, left_out } =
    found.report;
  const group = fields.find(({ id }) => id === report.group);
  const orders = new Map(work_orders.map((order) => [order.id, order]));
  const names = new Map(found.people.map(({ id, name }) => [id, name]));
  const ordersAt = (ids: readonly string[]) =>
    recordsOf(
      ids.flatMap((id) => orders.get(id) ?? []),
      MAX_SHARE_ROWS,
    );
  return {
    as_of,
    period,
    words,
    figures: {
      state: "available",
      coverage,
      totals,
      overlaps: report.measures.map(
        (measure) =>
          group !== undefined && reportGroupsOverlap(measure, group, fields),
      ),
      groups: groups.slice(0, MAX_GROUPS).map((each) => ({
        label: each.label,
        figures: each.figures,
        assets: recordsOf(each.assets, MAX_SHARE_ROWS),
        work_orders: recordsOf(each.work_orders, MAX_SHARE_ROWS),
      })),
      groups_count: groups.length,
      assets: recordsOf(assets, MAX_ROWS),
      work_orders: recordsOf(work_orders, MAX_ROWS),
      left_out,
    },
    credit: credit && {
      method: credit.method,
      work_orders: credit.work_orders,
      credited: credit.credited,
      uncredited: ordersAt(credit.uncredited),
      running: credit.running.length,
      overlaps: credit.overlaps,
      people: credit.people.map((person) => ({
        id: person.person_id,
        name: names.get(person.person_id) ?? "",
        credit: person.credit,
        work_orders: ordersAt(person.work_orders),
      })),
    },
  };
}

function unitOf(value: unknown): CombinedReportUnit {
  const unit = object(value, "figure.unit");
  switch (unit.kind) {
    case "count":
      return { kind: "count" };
    case "hours":
      return { kind: "hours" };
    case "money":
      return { kind: "money", currency: str(unit.currency, "unit.currency") };
    case "quantity":
      return { kind: "quantity", unit: strOrNull(unit.unit, "unit.unit") };
    default:
      throw new SessionViewError("figure.unit is not known");
  }
}

function figureOf(value: unknown): CombinedReportFigure {
  const figure = object(value, "figure");
  return {
    value: numberOrNull(figure.value, "figure.value"),
    unit: unitOf(figure.unit),
    missing: countOf(figure.missing, "figure.missing"),
  };
}

function shortCoverageOf(
  value: Record<string, unknown>,
): Extract<ReportCoverage, { complete: false }> {
  if (value.reason === "restricted")
    return { complete: false, reason: "restricted" };
  if (value.reason !== "before_history")
    throw new SessionViewError("coverage.reason is not known");
  return {
    complete: false,
    reason: "before_history",
    recorded_from: strOrNull(value.recorded_from, "coverage.recorded_from"),
  };
}

function recordListOf(value: unknown): CombinedRecordList {
  const records = object(value, "records");
  return {
    count: countOf(records.count, "records.count"),
    rows: list(records.rows, "records.rows").map((each) => {
      const row = object(each, "record");
      return {
        id: str(row.id, "record.id"),
        code: str(row.code, "record.code"),
        name: str(row.name, "record.name"),
      };
    }),
  };
}

function figuresOf(value: unknown, measures: number): CombinedAnswerFigures {
  const given = object(value, "figures");
  const coverage = object(given.coverage, "figures.coverage");
  if (given.state === "unavailable")
    return { state: "unavailable", coverage: shortCoverageOf(coverage) };
  if (given.state !== "available")
    throw new SessionViewError("figures.state is not known");
  const oneEach = <T>(from: unknown, read: (each: unknown) => T): T[] => {
    const found = list(from, "figures").map((each) => read(each));
    if (found.length !== measures)
      throw new SessionViewError("figures don't match the measures");
    return found;
  };
  const leftOut = object(given.left_out, "figures.left_out");
  return {
    state: "available",
    coverage: bool(coverage.complete, "coverage.complete")
      ? { complete: true }
      : shortCoverageOf(coverage),
    totals: oneEach(given.totals, figureOf),
    overlaps: oneEach(given.overlaps, (each) => bool(each, "overlaps")),
    groups: list(given.groups, "figures.groups").map((each) => {
      const group = object(each, "group");
      return {
        label: str(group.label, "group.label"),
        figures: oneEach(group.figures, figureOf),
        assets: recordListOf(group.assets),
        work_orders: recordListOf(group.work_orders),
      };
    }),
    groups_count: countOf(given.groups_count, "figures.groups_count"),
    assets: recordListOf(given.assets),
    work_orders: recordListOf(given.work_orders),
    left_out: {
      labour: countOf(leftOut.labour, "left_out.labour"),
      parts: countOf(leftOut.parts, "left_out.parts"),
    },
  };
}

function creditOf(value: unknown): CombinedAnswerCredit | null {
  if (value === null) return null;
  const credit = object(value, "credit");
  return {
    method: oneOf(credit.method, creditMethods, "combined"),
    work_orders: countOf(credit.work_orders, "credit.work_orders"),
    credited: countOf(credit.credited, "credit.credited"),
    uncredited: recordListOf(credit.uncredited),
    running: countOf(credit.running, "credit.running"),
    overlaps: bool(credit.overlaps, "credit.overlaps"),
    people: list(credit.people, "credit.people").map((each) => {
      const person = object(each, "person");
      return {
        id: str(person.id, "person.id"),
        name: str(person.name, "person.name"),
        credit: numberOf(person.credit, "person.credit"),
        work_orders: recordListOf(person.work_orders),
      };
    }),
  };
}

const textsOf = (value: unknown, path: string): string[] =>
  list(value, path).map((each) => str(each, path));

export function parseReportCombinationAnswer(
  body: unknown,
): ReportCombinationAnswer {
  const answer = object(body, "answer");
  const period = object(answer.period, "period");
  const words = object(answer.words, "words");
  const measures = textsOf(words.measures, "words.measures");
  return {
    as_of: timeOf(answer.as_of, "as_of"),
    period: {
      from: str(period.from, "period.from"),
      to: str(period.to, "period.to"),
    },
    words: {
      measures,
      group: strOrNull(words.group, "words.group"),
      filters: textsOf(words.filters, "words.filters"),
    },
    figures: figuresOf(answer.figures, measures.length),
    credit: creditOf(answer.credit),
  };
}

/** The fields a site's combined records can use. */
export function parseCombinedReportFields(
  body: unknown,
): CombinedReportField[] {
  return list(object(body, "fields").fields, "fields").map((each) => {
    const field = object(each, "field");
    return {
      id: str(field.id, "field.id"),
      record: oneOf(field.record, ["asset", "work_order"] as const, "combined"),
      source: oneOf(
        field.source,
        ["hum", "asset_type", "custom"] as const,
        "combined",
      ),
      kind: oneOf(field.kind, fieldKinds, "combined"),
      label: str(field.label, "field.label"),
      ...(field.unit !== undefined && { unit: str(field.unit, "field.unit") }),
      ...(field.options !== undefined && {
        options: list(field.options, "field.options").map((option) => {
          const given = object(option, "option");
          return {
            id: str(given.id, "option.id"),
            label: str(given.label, "option.label"),
            removed: bool(given.removed, "option.removed"),
          };
        }),
      }),
    };
  });
}
