import { t } from "@hum/i18n/web";
import {
  type CombinedRecordList,
  type CombinedReportField,
  type CombinedReportFigure,
  dayWithYear,
  type ReportCombination,
  type ReportCombinationAnswer,
  type ReportCombinationWords,
  reportFieldChoices,
  reportFieldProblemText,
  uncreditedText,
  workOrderActivityText,
} from "@hum/session";
import { momentText } from "../../audit-model.ts";
import { amountText } from "../builder/builder-words.ts";
import type { Choice } from "../builder/fields.tsx";
import type { Plot } from "../builder/plot-model.ts";

type Available = Extract<
  ReportCombinationAnswer["figures"],
  { state: "available" }
>;

/** The author's title, or what it measures and by what. */
export function combinationName(
  { title }: Pick<ReportCombination, "title">,
  words: ReportCombinationWords | null,
): string {
  if (title !== null) return title;
  if (!words) return t("web.report-combined.untitled");
  const measures = words.measures.join(", ");
  return words.group === null
    ? measures
    : t("web.report-combined.byGroup", { measures, group: words.group });
}

/** Null is unknown, never zero. */
export function figureText({
  value,
  unit,
  missing,
}: CombinedReportFigure): string {
  if (value === null)
    return unit.kind === "quantity" && missing === 0
      ? t("web.report-combined.mixedUnits")
      : t("web.report-combined.notRecorded");
  switch (unit.kind) {
    case "count":
      return value.toLocaleString();
    case "hours":
      return amountText(value, "hours", { currency: null });
    case "money":
      return amountText(value / 100, "money", { currency: unit.currency });
    case "quantity":
      return amountText(value, "stock_units", {
        currency: null,
        stock: unit.unit,
      });
  }
}

/** A figure in a group, with how many records it lacks a value for. */
export const groupFigureText = (figure: CombinedReportFigure): string =>
  figure.value !== null && figure.missing > 0
    ? t("web.report-combined.withMissing", {
        amount: figureText(figure),
        count: figure.missing,
      })
    : figureText(figure);

export const missingText = ({
  unit,
  missing,
}: CombinedReportFigure): string | null =>
  missing === 0
    ? null
    : unit.kind === "hours"
      ? t("web.report-combined.missingHours", { count: missing })
      : t("web.report-combined.missingValues", { count: missing });

export const creditText = (credit: number): string =>
  credit.toLocaleString(undefined, { maximumFractionDigits: 2 });

/** What the figures cover: the dates, what narrows them, then when Hum read them. */
export const scopeTexts = (
  { report }: ReportCombination,
  { as_of, period, words }: ReportCombinationAnswer,
  timeZone: string,
): string[] => [
  t("web.report-combined.raised", {
    from: dayWithYear(period.from),
    to: dayWithYear(period.to),
  }),
  ...(report.activity === "all"
    ? []
    : [
        t("web.report-combined.onlyAssets", {
          activity: workOrderActivityText(report.activity),
        }),
      ]),
  ...words.filters,
  ...(report.activity === "all" && words.filters.length === 0
    ? [t("web.report-combined.noFilters")]
    : []),
  t("web.report-combined.readAt", { time: momentText(as_of, timeZone) }),
];

/** What a reader must know so the figures don't mislead. */
export function cautionTexts(
  words: ReportCombinationWords,
  { overlaps, left_out, groups, groups_count }: Available,
): string[] {
  const overlapping = words.measures.filter((_, at) => overlaps[at]);
  const hidden = groups_count - groups.length;
  return [
    ...(overlapping.length > 0
      ? [
          t("web.report-combined.overlap", {
            measures: overlapping.join(", "),
          }),
        ]
      : []),
    ...(hidden > 0
      ? [t("web.report-combined.moreGroups", { count: hidden })]
      : []),
    ...(left_out.labour > 0
      ? [t("web.report-combined.leftLabour", { count: left_out.labour })]
      : []),
    ...(left_out.parts > 0
      ? [t("web.report-combined.leftParts", { count: left_out.parts })]
      : []),
  ];
}

export interface RecordScope {
  label: string;
  /** Null where only work orders apply, as for one person's credit. */
  assets: CombinedRecordList | null;
  work_orders: CombinedRecordList;
}

/** Each figure a reader can open the records behind; everything comes first. */
export function recordScopes({
  figures,
  credit,
}: ReportCombinationAnswer): RecordScope[] {
  if (figures.state === "unavailable") return [];
  return [
    {
      label: t("web.report-combined.records.all"),
      assets: figures.assets,
      work_orders: figures.work_orders,
    },
    ...figures.groups,
    ...(credit?.people ?? []).map(({ name, work_orders }) => ({
      label: t("web.report-combined.records.credited", { person: name }),
      assets: null,
      work_orders,
    })),
    ...(credit && credit.uncredited.count > 0
      ? [
          {
            label: uncreditedText(credit.method),
            assets: null,
            work_orders: credit.uncredited,
          },
        ]
      : []),
  ];
}

const plotUnits = {
  count: "work_orders",
  hours: "hours",
  money: "money",
  quantity: "stock_units",
} as const;

/** One measure's bars, by group. Measures never share a scale. */
export function measurePlot(
  label: string,
  at: number,
  groups: Available["groups"],
): Plot {
  const figures = groups.map((group) => group.figures[at] ?? null);
  const unit = figures[0]?.unit.kind ?? "count";
  return {
    kind: "plot",
    places: groups.map((group) => group.label),
    series: [
      {
        key: "s0",
        label,
        mark: "bar",
        unit: plotUnits[unit],
        color: "iris",
        values: figures.map((figure) =>
          figure === null || figure.value === null
            ? null
            : figure.unit.kind === "money"
              ? figure.value / 100
              : figure.value,
        ),
        trend: null,
      },
    ],
    references: [],
    axes: { x: null, y: null, bars: null, min: null, max: null },
    stacked: false,
    donut: false,
    legend: "none",
    values: true,
    text: (_, place) => {
      const figure = figures[place];
      return figure
        ? groupFigureText(figure)
        : t("web.report-combined.notRecorded");
    },
  };
}

export const fieldName = ({
  label,
  record,
}: Pick<CombinedReportField, "label" | "record">): string =>
  record === "asset"
    ? t("web.report-combined.field.asset", { field: label })
    : t("web.report-combined.field.workOrder", { field: label });

/** Every field, with the reason beside each one that can't be used this way. */
export const fieldChoices = (
  fields: readonly CombinedReportField[],
  use: "filter" | "group",
): Choice<string>[] =>
  reportFieldChoices(fields, use).map(({ field, problem }) => ({
    value: field.id,
    label: problem
      ? t("web.report-combined.field.refused", {
          field: fieldName(field),
          reason: reportFieldProblemText(problem),
        })
      : fieldName(field),
    disabled: problem !== null,
  }));

/** The calculations the site's number fields allow, then why others can't. */
export const calculationChoices = (
  fields: readonly CombinedReportField[],
): Choice<string>[] => {
  const all = reportFieldChoices(fields, "calculate");
  return [
    ...all.flatMap(({ field, problem }) =>
      problem
        ? []
        : [
            {
              value: `sum:${field.id}`,
              label: t("web.report-combined.measure.sum", {
                field: fieldName(field),
              }),
            },
            {
              value: `average:${field.id}`,
              label: t("web.report-combined.measure.average", {
                field: fieldName(field),
              }),
            },
          ],
    ),
    ...all.flatMap(({ field, problem }) =>
      problem
        ? [
            {
              value: field.id,
              label: t("web.report-combined.field.refused", {
                field: fieldName(field),
                reason: reportFieldProblemText(problem),
              }),
              disabled: true,
            },
          ]
        : [],
    ),
  ];
};
