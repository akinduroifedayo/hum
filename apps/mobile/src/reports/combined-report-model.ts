import { t } from "@hum/i18n/mobile";
import {
  type CombinedAnswerCredit,
  type CombinedAnswerFigures,
  type CombinedRecordList,
  type CombinedReportFigure,
  dayWithYear,
  type ReportCombination,
  type ReportCombinationAnswer,
  type ReportCombinationWords,
  sitePhotoTime,
  uncreditedText,
  workOrderActivityText,
} from "@hum/session";
import type { CombinedReply } from "./combined-report-api.ts";
import { amountText, factText } from "./custom-report-model.ts";

type Available = Extract<CombinedAnswerFigures, { state: "available" }>;

export type CombinedProblem = "gone" | "period" | "field" | "failed";

export function combinedProblem(
  reply: Exclude<CombinedReply, { kind: "ok" }>,
): CombinedProblem {
  if (reply.kind === "unreachable") return "failed";
  const { error, field } = reply.error;
  switch (error) {
    case "bad_request":
      return field === "period" ? "period" : "field";
    case "not_found":
    case "access_refused":
    case "role_refused":
    case "signed_out":
    case "session_ended":
      return "gone";
    default:
      return "failed";
  }
}

/** The author's title, or what it measures and by what. */
export function combinedName(
  { title }: Pick<ReportCombination, "title">,
  words: ReportCombinationWords | null,
): string {
  if (title !== null) return title;
  if (!words) return t("mobile.customReport.combined.title");
  const measures = words.measures.join(", ");
  return words.group === null
    ? measures
    : t("mobile.customReport.combined.byGroup", {
        measures,
        group: words.group,
      });
}

/** A figure with its unit. Null is unknown, never zero. */
export function combinedFigureText({
  value,
  unit,
  missing,
}: CombinedReportFigure): string {
  if (value === null)
    return unit.kind === "quantity" && missing === 0
      ? t("mobile.customReport.combined.mixedUnits")
      : t("mobile.customReport.combined.notRecorded");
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

export const missingText = ({
  unit,
  missing,
}: CombinedReportFigure): string | null =>
  missing === 0
    ? null
    : unit.kind === "hours"
      ? t("mobile.customReport.combined.missingHours", { count: missing })
      : t("mobile.customReport.combined.missingValues", { count: missing });

const groupFigureText = (figure: CombinedReportFigure): string =>
  figure.value !== null && figure.missing > 0
    ? t("mobile.customReport.combined.withMissing", {
        amount: combinedFigureText(figure),
        count: figure.missing,
      })
    : combinedFigureText(figure);

export const creditText = (credit: number): string =>
  credit.toLocaleString(undefined, { maximumFractionDigits: 2 });

/** What the figures cover: their own dates and filters, then when Hum read them. */
export const combinedScopeTexts = (
  { report }: ReportCombination,
  { as_of, period, words }: ReportCombinationAnswer,
  timeZone: string,
): string[] => [
  t("mobile.customReport.combined.raised", {
    from: dayWithYear(period.from),
    to: dayWithYear(period.to),
  }),
  ...(report.activity === "all"
    ? []
    : [
        t("mobile.customReport.combined.onlyAssets", {
          activity: workOrderActivityText(report.activity),
        }),
      ]),
  ...words.filters,
  t("mobile.customReport.combined.asOf", {
    time: sitePhotoTime(as_of, timeZone),
  }),
];

/** What a reader must know so the figures don't mislead. */
export function combinedCautions(
  { measures }: ReportCombinationWords,
  { overlaps, left_out, groups, groups_count }: Available,
): string[] {
  const overlapping = measures.filter((_, at) => overlaps[at]);
  const hidden = groups_count - groups.length;
  return [
    ...(overlapping.length > 0
      ? [
          t("mobile.customReport.combined.overlap", {
            measures: overlapping.join(", "),
          }),
        ]
      : []),
    ...(hidden > 0
      ? [t("mobile.customReport.combined.moreGroups", { count: hidden })]
      : []),
    ...(left_out.labour > 0
      ? [
          t("mobile.customReport.combined.leftLabour", {
            count: left_out.labour,
          }),
        ]
      : []),
    ...(left_out.parts > 0
      ? [t("mobile.customReport.combined.leftParts", { count: left_out.parts })]
      : []),
  ];
}

export function creditNotes(credit: CombinedAnswerCredit): string[] {
  return [
    ...(credit.overlaps
      ? [t("mobile.customReport.combined.credit.overlap")]
      : []),
    ...(credit.running > 0
      ? [
          t("mobile.customReport.combined.credit.running", {
            count: credit.running,
          }),
        ]
      : []),
  ];
}

/** One row of figures, and the records behind it. */
export interface CombinedScope {
  key: string;
  label: string;
  detail: string;
  /** Names the records when they open. */
  title: string;
  /** Null where only work orders apply, as for one person's credit. */
  assets: CombinedRecordList | null;
  work_orders: CombinedRecordList;
}

export interface CombinedScopes {
  all: CombinedScope;
  groups: CombinedScope[];
  credit: CombinedScope[];
}

const recordsFor = (name: string) =>
  t("mobile.customReport.combined.records.for", { name });

/** Each figure whose records a reader can open; null when there are no figures. */
export function combinedScopes({
  figures,
  words,
  credit,
}: ReportCombinationAnswer): CombinedScopes | null {
  if (figures.state === "unavailable") return null;
  const facts = (
    each: readonly CombinedReportFigure[],
    read: (figure: CombinedReportFigure) => string,
  ) =>
    each
      .map((figure, at) => factText(words.measures[at] ?? "", read(figure)))
      .join(" · ");
  return {
    all: {
      key: "all",
      label: t("mobile.customReport.records.show"),
      detail: facts(figures.totals, combinedFigureText),
      title: t("mobile.customReport.records.title"),
      assets: figures.assets,
      work_orders: figures.work_orders,
    },
    groups: figures.groups.map((group, at) => ({
      key: `group/${at}/${group.label}`,
      label: group.label,
      detail: facts(group.figures, groupFigureText),
      title: recordsFor(group.label),
      assets: group.assets,
      work_orders: group.work_orders,
    })),
    credit: credit
      ? [
          ...credit.people.map((person) => ({
            key: `person/${person.id}`,
            label: person.name,
            detail: t("mobile.customReport.combined.credit.credited", {
              credit: creditText(person.credit),
            }),
            title: recordsFor(person.name),
            assets: null,
            work_orders: person.work_orders,
          })),
          ...(credit.uncredited.count > 0
            ? [
                {
                  key: "uncredited",
                  label: uncreditedText(credit.method),
                  detail: t("mobile.customReport.combined.credit.uncredited", {
                    count: credit.uncredited.count,
                  }),
                  title: recordsFor(uncreditedText(credit.method)),
                  assets: null,
                  work_orders: credit.uncredited,
                },
              ]
            : []),
        ]
      : [],
  };
}
