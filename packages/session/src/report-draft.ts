import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import { bool, isObject, str } from "./parse.ts";
import { quoteStands } from "./pm-ai-draft.ts";
import { PM_COMPLIANCE_DAYS } from "./pm-compliance.ts";
import {
  filterReportChart,
  groupReportChart,
  newReportChart,
  parseReportDefinition,
  REPORT_MEASURES,
  type ReportChart,
  type ReportDates,
  type ReportGroup,
  type ReportMeasure,
  type ReportPresentation,
  reportRecordFilters,
  showReportChartAs,
} from "./report-builder.ts";
import {
  parseReportCalculation,
  type ReportCalculation,
  reportFormulaInputs,
} from "./report-chart-calculation.ts";
import { formulaExpressionText } from "./report-formula-text.ts";
import {
  exactly,
  listOf,
  oneOf,
  ReportProblem,
  uuidOf,
  uuidOrNull,
} from "./report-parse.ts";
import {
  type ReportCalendarUnit,
  type ReportClock,
  reportCalendarUnits,
  resolveReportDates,
} from "./report-period.ts";
import { dayWithYear } from "./schedule.ts";

export const MAX_DRAFT_REQUEST = 1000;
export const MAX_DRAFT_TURNS = 20;

/** What the author chose when Hum asked. */
export interface ReportDraftPick {
  readonly measure: ReportMeasure | null;
  readonly asset_type: string | null;
}

export interface ReportDraftAsk {
  /** The author's own words now, and what they said earlier about this chart. */
  readonly request: string;
  readonly earlier: readonly string[];
  /** The chart to refine, as it stands; null for a new one. */
  readonly chart: ReportChart | null;
  readonly picked: ReportDraftPick;
}

export interface ReportEquipmentType {
  readonly id: string;
  readonly name: string;
}

export type ReportDraftAssumption =
  | { readonly kind: "measure"; readonly measure: ReportMeasure }
  | { readonly kind: "dates"; readonly from: string; readonly to: string }
  /** `chosen` is false when the author named no dates and Hum used its usual ones. */
  | { readonly kind: "days"; readonly days: number; readonly chosen: boolean }
  | { readonly kind: "now" }
  | { readonly kind: "equipment"; readonly name: string }
  | { readonly kind: "order"; readonly most_first: boolean }
  | { readonly kind: "dropped" };

export type ReportDraftNone =
  | "ai_off"
  | "unavailable"
  /** No measure keeps every filter and date asked for. */
  | "unsupported"
  | "no_formula";

export interface ReportFormulaProposal {
  readonly kind: "formula";
  readonly chart: string;
  readonly measure: ReportMeasure;
  readonly calculation: ReportCalculation;
}

/** A proposal for the author's screen. Hum keeps none of it. */
export type ReportDraftReply =
  | {
      readonly kind: "draft";
      readonly chart: ReportChart;
      readonly assumptions: readonly ReportDraftAssumption[];
    }
  | {
      readonly kind: "ask";
      readonly about: "measure";
      readonly choices: readonly ReportMeasure[];
    }
  | {
      readonly kind: "ask";
      readonly about: "equipment";
      readonly choices: readonly ReportEquipmentType[];
    }
  | ReportFormulaProposal
  | { readonly kind: "none"; readonly reason: ReportDraftNone };

const measures = Object.keys(REPORT_MEASURES) as ReportMeasure[];
const groups = [
  ...new Set(
    measures.flatMap(
      (measure): readonly ReportGroup[] => REPORT_MEASURES[measure].groups,
    ),
  ),
];

/** Each measure's name, and the words that name it in a request. */
const measureWords: Record<ReportMeasure, { label: string; words: string }> =
  perLanguage(() => ({
    backlog_count: {
      label: t("session.report-draft.measure.backlog_count"),
      words: t("session.report-draft.words.backlog_count"),
    },
    backlog_hours: {
      label: t("session.report-draft.measure.backlog_hours"),
      words: t("session.report-draft.words.backlog_hours"),
    },
    downtime: {
      label: t("session.report-draft.measure.downtime"),
      words: t("session.report-draft.words.downtime"),
    },
    time_to_repair: {
      label: t("session.report-draft.measure.time_to_repair"),
      words: t("session.report-draft.words.time_to_repair"),
    },
    time_between_stops: {
      label: t("session.report-draft.measure.time_between_stops"),
      words: t("session.report-draft.words.time_between_stops"),
    },
    cost_total: {
      label: t("session.report-draft.measure.cost_total"),
      words: t("session.report-draft.words.cost_total"),
    },
    cost_labour: {
      label: t("session.report-draft.measure.cost_labour"),
      words: t("session.report-draft.words.cost_labour"),
    },
    cost_parts: {
      label: t("session.report-draft.measure.cost_parts"),
      words: t("session.report-draft.words.cost_parts"),
    },
    cost_services: {
      label: t("session.report-draft.measure.cost_services"),
      words: t("session.report-draft.words.cost_services"),
    },
    cost_other: {
      label: t("session.report-draft.measure.cost_other"),
      words: t("session.report-draft.words.cost_other"),
    },
    parts_issued: {
      label: t("session.report-draft.measure.parts_issued"),
      words: t("session.report-draft.words.parts_issued"),
    },
    parts_returned: {
      label: t("session.report-draft.measure.parts_returned"),
      words: t("session.report-draft.words.parts_returned"),
    },
    parts_net_used: {
      label: t("session.report-draft.measure.parts_net_used"),
      words: t("session.report-draft.words.parts_net_used"),
    },
    pm_compliance: {
      label: t("session.report-draft.measure.pm_compliance"),
      words: t("session.report-draft.words.pm_compliance"),
    },
  }));

export const reportMeasureLabel = (measure: ReportMeasure): string =>
  measureWords[measure].label;

/** Whether the author named the measure: "worst" names none, so Hum asks. */
const namesMeasure = (measure: ReportMeasure, said: readonly string[]) =>
  measureWords[measure].words
    .split(",")
    .some((word) => said.some((text) => quoteStands(word, text)));

const namesEquipment = ({ name }: ReportEquipmentType, text: string) =>
  quoteStands(name, text) || quoteStands(`${name}s`, text);

const sameName = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

function wordsOf(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (
    text.length === 0 ||
    text.length > MAX_DRAFT_REQUEST ||
    /[\p{Cc}\p{Cs}]/u.test(text.replace(/[\n\t]/g, ""))
  )
    throw new ReportProblem("request");
  return text;
}

function chartOf(value: unknown): ReportChart {
  const [chart] = parseReportDefinition({ charts: [value] }).charts;
  if (!chart) throw new ReportProblem("charts");
  return chart;
}

const measureOrNull = (value: unknown) =>
  value === null ? null : oneOf(value, measures, "measure");

export function parseReportDraftAsk(body: unknown): ReportDraftAsk {
  const given = exactly(
    body,
    ["request", "earlier", "chart", "picked"],
    "request",
  );
  const picked = exactly(given.picked, ["measure", "asset_type"], "request");
  const earlier = listOf(given.earlier, wordsOf, "request");
  if (earlier.length > MAX_DRAFT_TURNS) throw new ReportProblem("request");
  return {
    request: wordsOf(given.request),
    earlier,
    chart: given.chart === null ? null : chartOf(given.chart),
    picked: {
      measure: measureOrNull(picked.measure),
      asset_type: uuidOrNull(picked.asset_type, "request"),
    },
  };
}

const equipmentOf = (chart: ReportChart | null): string | null =>
  (chart &&
    reportRecordFilters(chart).find(({ field }) => field === "asset_type")
      ?.id) ??
  null;

/**
 * What the provider reads: the author's words, the chart's settings and the
 * names it can choose from. Never a record, a figure, an id or a title.
 */
export function reportDraftPayload(
  { request, earlier, chart, picked }: ReportDraftAsk,
  {
    equipment,
    language,
  }: { equipment: readonly ReportEquipmentType[]; language: string },
) {
  const nameOf = (id: string | null) =>
    equipment.find((each) => each.id === id)?.name ?? null;
  return {
    request,
    earlier: [...earlier],
    ...(chart && {
      chart: JSON.stringify({
        measure: chart.measure,
        group: chart.group,
        presentation: chart.presentation,
        dates: chart.dates,
        sort: chart.sort,
        equipment_type: nameOf(equipmentOf(chart)),
      }),
    }),
    ...((picked.measure || picked.asset_type) && {
      picked: JSON.stringify({
        measure: picked.measure,
        equipment_type: nameOf(picked.asset_type),
      }),
    }),
    measures: measures.map((measure) => {
      const { unit, dated, groups, sorts } = REPORT_MEASURES[measure];
      return JSON.stringify({
        measure,
        unit,
        dated,
        groups,
        sorts,
        equipment_type: takes(measure, "asset_type"),
        formula_fields:
          reportFormulaInputs(measure)?.fields.map(({ id, label, unit }) => ({
            id,
            label,
            unit,
          })) ?? null,
      });
    }),
    equipment_types: equipment.map(({ name }) => name),
    language,
  };
}

type DraftDates =
  | ReportDates
  | {
      readonly kind: "to_date" | "previous";
      readonly unit: ReportCalendarUnit;
    };

/** Only the settings the provider changes; one left out stays as it is. */
interface Changes {
  measure?: ReportMeasure;
  group?: ReportGroup | null;
  presentation?: ReportPresentation;
  dates?: DraftDates;
  sort?: { field: string; direction: "asc" | "desc" };
  equipment_type?: string | null;
}

type ProviderAnswer =
  | { kind: "clarify"; about: "measure" | "equipment" }
  | { kind: "draft"; changes: Changes }
  | { kind: "formula"; name: unknown; formula: unknown };

const changeKeys = [
  "measure",
  "group",
  "presentation",
  "dates",
  "sort",
  "equipment_type",
] as const;

function datesOf(value: unknown): DraftDates {
  if (isObject(value) && value.kind === "days") {
    const { days } = exactly(value, ["kind", "days"], "dates");
    return { kind: "days", days: oneOf(days, PM_COMPLIANCE_DAYS, "dates") };
  }
  if (isObject(value) && value.kind === "fixed") {
    const { from, to } = exactly(value, ["kind", "from", "to"], "dates");
    return {
      kind: "fixed",
      from: str(from, "dates.from"),
      to: str(to, "dates.to"),
    };
  }
  const { kind, unit } = exactly(value, ["kind", "unit"], "dates");
  return {
    kind: oneOf(kind, ["to_date", "previous"], "dates"),
    unit: oneOf(unit, reportCalendarUnits, "dates"),
  };
}

function changesOf(value: unknown): Changes {
  if (!isObject(value)) throw new ReportProblem("definition");
  const given = exactly(
    value,
    changeKeys.filter((key) => Object.hasOwn(value, key)),
    "definition",
  );
  const made: Changes = {};
  if (given.measure !== undefined)
    made.measure = oneOf(given.measure, measures, "measure");
  if (given.group !== undefined)
    made.group =
      given.group === null ? null : oneOf(given.group, groups, "group");
  if (given.presentation !== undefined)
    made.presentation = oneOf(
      given.presentation,
      ["headline", "bar", "table"],
      "presentation",
    );
  if (given.dates !== undefined) made.dates = datesOf(given.dates);
  if (given.sort !== undefined) {
    const sort = exactly(given.sort, ["field", "direction"], "sort");
    made.sort = {
      field: str(sort.field, "sort.field"),
      direction: oneOf(sort.direction, ["asc", "desc"], "sort"),
    };
  }
  if (given.equipment_type !== undefined)
    made.equipment_type =
      given.equipment_type === null
        ? null
        : str(given.equipment_type, "equipment_type");
  return made;
}

function providerAnswerOf(value: unknown): ProviderAnswer {
  const kind = oneOf(
    isObject(value) ? value.kind : null,
    ["clarify", "draft", "formula"],
    "definition",
  );
  switch (kind) {
    case "clarify": {
      const { about } = exactly(value, ["kind", "about"], "definition");
      return {
        kind,
        about: oneOf(about, ["measure", "equipment"], "definition"),
      };
    }
    case "draft": {
      const { changes } = exactly(value, ["kind", "changes"], "definition");
      return { kind, changes: changesOf(changes) };
    }
    case "formula": {
      const { name, formula } = exactly(
        value,
        ["kind", "name", "formula"],
        "definition",
      );
      return { kind, name, formula };
    }
  }
}

function takes(measure: ReportMeasure, field: string): boolean {
  const { filters, records } = REPORT_MEASURES[measure];
  return [...filters, ...records].some((known) => known === field);
}

interface Needs {
  dated: boolean;
  fields: readonly string[];
}

const keeps = (measure: ReportMeasure, { dated, fields }: Needs) =>
  (!dated || REPORT_MEASURES[measure].dated) &&
  fields.every((field) => takes(measure, field));

function askMeasure(needs: Needs): ReportDraftReply {
  const choices = measures.filter((measure) => keeps(measure, needs));
  return choices.length === 0
    ? { kind: "none", reason: "unsupported" }
    : { kind: "ask", about: "measure", choices };
}

const askEquipment = (
  choices: readonly ReportEquipmentType[],
): ReportDraftReply =>
  choices.length === 0
    ? { kind: "none", reason: "unsupported" }
    : { kind: "ask", about: "equipment", choices };

function resolvedDates(dates: DraftDates, clock: ReportClock): ReportDates {
  if (dates.kind === "days" || dates.kind === "fixed") return dates;
  const found = resolveReportDates(
    {
      period: { kind: "to_date", unit: dates.unit },
      comparison: {
        kind: dates.kind === "previous" ? "full_previous" : "none",
      },
    },
    clock,
  );
  const period =
    found.state === "dated" &&
    (dates.kind === "previous" ? found.previous : found.current);
  if (!period) throw new ReportProblem("dates");
  return { kind: "fixed", from: period.from, to: period.to };
}

const detailKeys = ["title", "options", "pivot", "calculation"] as const;

function assumptionsOf(
  chart: ReportChart,
  before: ReportChart | null,
  datesChosen: boolean,
  equipment: ReportEquipmentType | null,
): ReportDraftAssumption[] {
  const { dates, sort, group } = chart;
  const list: ReportDraftAssumption[] = [
    { kind: "measure", measure: chart.measure },
  ];
  if (!dates) list.push({ kind: "now" });
  else if (dates.kind === "fixed")
    list.push({ kind: "dates", from: dates.from, to: dates.to });
  else list.push({ kind: "days", days: dates.days, chosen: datesChosen });
  if (equipment) list.push({ kind: "equipment", name: equipment.name });
  if (group !== null && sort.field === "hours")
    list.push({ kind: "order", most_first: sort.direction === "desc" });
  if (before && detailKeys.some((key) => before[key] && !chart[key]))
    list.push({ kind: "dropped" });
  return list;
}

function draftOf(
  { request, earlier, chart: before, picked }: ReportDraftAsk,
  changes: Changes,
  about: "measure" | "equipment" | null,
  {
    equipment,
    clock,
    newId,
  }: {
    equipment: readonly ReportEquipmentType[];
    clock: ReportClock;
    newId: () => string;
  },
): ReportDraftReply {
  // Before there is a chart, no filter holds what earlier words named.
  const open = before ? [request] : [...earlier, request];
  const named = equipment.filter((each) =>
    open.some((text) => namesEquipment(each, text)),
  );
  const current = equipmentOf(before);
  const wanted = changes.equipment_type;
  const type =
    picked.asset_type !== null
      ? equipment.find(({ id }) => id === picked.asset_type)
      : wanted
        ? equipment.find(({ name }) => sameName(name, wanted))
        : wanted === null
          ? null
          : named.length === 0 || named.some(({ id }) => id === current)
            ? (equipment.find(({ id }) => id === current) ?? null)
            : undefined;

  const needs: Needs = {
    dated: changes.dates !== undefined || before?.dates?.kind === "fixed",
    fields: [
      ...Object.entries(before?.filters ?? {}).flatMap(([field, value]) =>
        value === null || field === "asset_type" ? [] : [field],
      ),
      ...(type || (type === undefined && named.length > 0)
        ? ["asset_type"]
        : []),
    ],
  };
  const measure = picked.measure ?? changes.measure ?? before?.measure;
  if (
    (about === "measure" && picked.measure === null) ||
    !measure ||
    !keeps(measure, needs) ||
    !(
      measure === picked.measure ||
      measure === before?.measure ||
      namesMeasure(measure, [...earlier, request])
    )
  )
    return askMeasure(needs);
  if (
    type === undefined ||
    (about === "equipment" && picked.asset_type === null)
  )
    return askEquipment(named.length > 0 && !wanted ? named : equipment);

  const offered: {
    readonly groups: readonly ReportGroup[];
    readonly sorts: readonly string[];
  } = REPORT_MEASURES[measure];
  let chart: ReportChart =
    before && before.measure === measure
      ? before
      : newReportChart(before?.id ?? newId(), measure);
  if (before && chart !== before) {
    chart = filterReportChart(chart, before.filters);
    if (before.group !== null && offered.groups.includes(before.group))
      chart = groupReportChart(chart, before.group);
  }
  const sort =
    before && offered.sorts.includes(before.sort.field)
      ? before.sort
      : chart.sort;
  if (changes.group !== undefined && changes.group !== chart.group)
    chart = groupReportChart(chart, changes.group);
  if (changes.presentation)
    chart = showReportChartAs(chart, changes.presentation);
  if ((type?.id ?? null) !== equipmentOf(chart))
    chart = filterReportChart(chart, { asset_type: type?.id ?? null });
  const dates = changes.dates
    ? resolvedDates(changes.dates, clock)
    : ((chart.dates && before?.dates) ?? chart.dates);
  const made = chartOf({ ...chart, dates, sort: changes.sort ?? sort });
  return {
    kind: "draft",
    chart: made,
    assumptions: assumptionsOf(
      made,
      before,
      Boolean(changes.dates || before?.dates),
      type,
    ),
  };
}

function formulaOf(
  { chart }: ReportDraftAsk,
  name: unknown,
  formula: unknown,
): ReportDraftReply {
  if (!chart || !reportFormulaInputs(chart.measure))
    return { kind: "none", reason: "no_formula" };
  return {
    kind: "formula",
    chart: chart.id,
    measure: chart.measure,
    calculation: parseReportCalculation(
      {
        name,
        description: null,
        formula,
        comparison: chart.calculation?.comparison ?? { kind: "none" },
      },
      chart.measure,
    ),
  };
}

/**
 * Turns the provider's answer into a chart that could be saved, a question or
 * a formula. Throws on an answer Hum can't read whole: nothing is repaired.
 * A setting the author asked for is asked about again, never dropped.
 */
export function reportDraftReply(
  ask: ReportDraftAsk,
  answer: unknown,
  context: {
    equipment: readonly ReportEquipmentType[];
    clock: ReportClock;
    newId: () => string;
  },
): ReportDraftReply {
  const read = providerAnswerOf(answer);
  switch (read.kind) {
    case "clarify":
      return draftOf(ask, {}, read.about, context);
    case "draft":
      return draftOf(ask, read.changes, null, context);
    case "formula":
      return formulaOf(ask, read.name, read.formula);
  }
}

const isoDay = (value: unknown) => {
  const day = str(value, "assumption.day");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new ReportProblem("dates");
  return day;
};

function assumptionOf(value: unknown): ReportDraftAssumption {
  const kind = oneOf(
    isObject(value) ? value.kind : null,
    ["measure", "dates", "days", "now", "equipment", "order", "dropped"],
    "definition",
  );
  switch (kind) {
    case "measure": {
      const { measure } = exactly(value, ["kind", "measure"], "definition");
      return { kind, measure: oneOf(measure, measures, "measure") };
    }
    case "dates": {
      const { from, to } = exactly(value, ["kind", "from", "to"], "dates");
      return { kind, from: isoDay(from), to: isoDay(to) };
    }
    case "days": {
      const given = exactly(value, ["kind", "days", "chosen"], "dates");
      return {
        kind,
        days: oneOf(given.days, PM_COMPLIANCE_DAYS, "dates"),
        chosen: bool(given.chosen, "assumption.chosen"),
      };
    }
    case "equipment": {
      const { name } = exactly(value, ["kind", "name"], "definition");
      return { kind, name: str(name, "assumption.name") };
    }
    case "order": {
      const given = exactly(value, ["kind", "most_first"], "sort");
      return {
        kind,
        most_first: bool(given.most_first, "assumption.most_first"),
      };
    }
    case "now":
    case "dropped":
      exactly(value, ["kind"], "definition");
      return { kind };
  }
}

export function parseReportDraftReply(body: unknown): ReportDraftReply {
  const kind = oneOf(
    isObject(body) ? body.kind : null,
    ["draft", "ask", "formula", "none"],
    "definition",
  );
  switch (kind) {
    case "draft": {
      const given = exactly(
        body,
        ["kind", "chart", "assumptions"],
        "definition",
      );
      return {
        kind,
        chart: chartOf(given.chart),
        assumptions: listOf(given.assumptions, assumptionOf, "definition"),
      };
    }
    case "ask": {
      const given = exactly(body, ["kind", "about", "choices"], "choose");
      const about = oneOf(given.about, ["measure", "equipment"], "choose");
      return about === "measure"
        ? {
            kind,
            about,
            choices: listOf(
              given.choices,
              (each) => oneOf(each, measures, "choose"),
              "choose",
            ),
          }
        : {
            kind,
            about,
            choices: listOf(
              given.choices,
              (each) => {
                const { id, name } = exactly(each, ["id", "name"], "choose");
                return {
                  id: uuidOf(id, "choose"),
                  name: str(name, "equipment.name"),
                };
              },
              "choose",
            ),
          };
    }
    case "formula": {
      const given = exactly(
        body,
        ["kind", "chart", "measure", "calculation"],
        "calculation",
      );
      const measure = oneOf(given.measure, measures, "measure");
      return {
        kind,
        chart: uuidOf(given.chart, "charts"),
        measure,
        calculation: parseReportCalculation(given.calculation, measure),
      };
    }
    case "none": {
      const { reason } = exactly(body, ["kind", "reason"], "definition");
      return {
        kind,
        reason: oneOf(
          reason,
          ["ai_off", "unavailable", "unsupported", "no_formula"],
          "definition",
        ),
      };
    }
  }
}

export function reportDraftAssumptionText(
  assumption: ReportDraftAssumption,
): string {
  switch (assumption.kind) {
    case "measure":
      return t("session.report-draft.assumed.measure", {
        measure: reportMeasureLabel(assumption.measure),
      });
    case "dates":
      return t("session.report-draft.assumed.dates", {
        from: dayWithYear(assumption.from),
        to: dayWithYear(assumption.to),
      });
    case "days":
      return assumption.chosen
        ? t("session.report-draft.assumed.days", { count: assumption.days })
        : t("session.report-draft.assumed.usualDays", {
            count: assumption.days,
          });
    case "now":
      return t("session.report-draft.assumed.now");
    case "equipment":
      return t("session.report-draft.assumed.equipment", {
        name: assumption.name,
      });
    case "order":
      return assumption.most_first
        ? t("session.report-draft.assumed.mostFirst")
        : t("session.report-draft.assumed.leastFirst");
    case "dropped":
      return t("session.report-draft.assumed.dropped");
  }
}

/** The proposed formula in Hum's own words, never the provider's. */
export const reportDraftFormulaText = (
  {
    measure,
    calculation,
  }: Pick<ReportFormulaProposal, "measure" | "calculation">,
  locale?: string,
): string =>
  formulaExpressionText(
    calculation.formula.expression,
    { fields: reportFormulaInputs(measure)?.fields ?? [] },
    locale,
  );
