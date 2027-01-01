import {
  type BacklogAnswer,
  type BacklogOrder,
  backlogAssetText,
  backlogPriorityText,
} from "./backlog.ts";
import {
  type BacklogTarget,
  backlogJudgement,
  backlogLimitSentences,
} from "./backlog-limits.ts";
import { labourTotal } from "./labour-estimate.ts";
import { bool, isObject, SessionViewError, str } from "./parse.ts";
import type { PmComplianceCycle } from "./pm-compliance.ts";
import { pmComplianceChange } from "./pm-compliance-comparison.ts";
import {
  judgePmCompliance,
  type PmComplianceAnswer,
  pmComplianceScopeCycles,
} from "./pm-compliance-view.ts";
import {
  type MaintenanceCost,
  maintenanceCostEvidence,
  type OtherCurrency,
  otherCurrenciesBeforeText,
  otherCurrenciesText,
  parseOtherCurrencies,
  projectMaintenanceCost,
} from "./report-cost.ts";
import {
  projectReliabilityChart,
  RELIABILITY_MEASURES,
  type ReliabilityAnswer,
  type ReliabilityMeasure,
  reliabilityEvidence,
} from "./report-reliability.ts";
import { type TitleBy, titleByOf } from "./words-by.ts";

/** The six site measures, in the order that breaks a tie (Metric target rules). */
export const SITE_MEASURES = [
  "pm_compliance",
  "time_to_repair",
  "time_between_stops",
  "backlog",
  "downtime",
  "cost",
] as const;
export type SiteMeasure = (typeof SITE_MEASURES)[number];

export const isSiteMeasure = (value: unknown): value is SiteMeasure =>
  SITE_MEASURES.some((measure) => measure === value);

interface FigureRule {
  measure: SiteMeasure;
  unit: "percent" | "count" | "hours" | "money";
  direction: "at_least" | "at_most";
}

/** Every figure in tie order: Backlog has two, its count before its hours. */
export const SITE_FIGURES = {
  pm_compliance: {
    measure: "pm_compliance",
    unit: "percent",
    direction: "at_least",
  },
  time_to_repair: {
    measure: "time_to_repair",
    unit: "hours",
    direction: RELIABILITY_MEASURES.time_to_repair.target,
  },
  time_between_stops: {
    measure: "time_between_stops",
    unit: "hours",
    direction: RELIABILITY_MEASURES.time_between_stops.target,
  },
  backlog_count: { measure: "backlog", unit: "count", direction: "at_most" },
  backlog_hours: { measure: "backlog", unit: "hours", direction: "at_most" },
  downtime: {
    measure: "downtime",
    unit: "hours",
    direction: RELIABILITY_MEASURES.downtime.target,
  },
  cost: { measure: "cost", unit: "money", direction: "at_most" },
} as const satisfies Record<string, FigureRule>;

export type SiteFigureId = keyof typeof SITE_FIGURES;
export const SITE_FIGURE_IDS = Object.keys(
  SITE_FIGURES,
) as readonly SiteFigureId[];

export const siteFigureIdsOf = (measure: SiteMeasure): SiteFigureId[] =>
  SITE_FIGURE_IDS.filter((id) => SITE_FIGURES[id].measure === measure);

export type SiteFigureTarget =
  | { state: "no_target_set" }
  | {
      state: "no_data" | "on_target" | "off_target";
      /** Scaled to the period shown. */
      applied: number;
      /** As the Admin entered it. */
      entered: number;
    };

export type SiteChange =
  | {
      state: "changed";
      before: number;
      amount: number;
      before_left_out: number;
    }
  /** The period before isn't wholly recorded, which is not "no change". */
  | { state: "missing_history"; recorded_from: string | null }
  /**
   * `before_other_currencies`: there is no change because either period's cost
   * leaves out money in another currency. It holds what the earlier one does,
   * which may be nothing; `money` holds the same for this one.
   */
  | { state: "no_data"; before_other_currencies?: OtherCurrency[] };

/** Money in the site's own currency, and what it leaves out. */
export interface SiteMoney {
  currency: string;
  excludes_labour: boolean;
  /** Left out when every charge is in `currency`. */
  other_currencies?: OtherCurrency[];
}

export interface ReadSiteFigure {
  id: SiteFigureId;
  state: "read";
  value: number | null;
  /** Null when this reader may not know about a target. */
  target: SiteFigureTarget | null;
  change: SiteChange;
  /** Records the value could not count. */
  left_out: number;
  definition: string[];
  /** On cost only. */
  money: SiteMoney | null;
}

export type SiteFigure = ReadSiteFigure | { id: SiteFigureId; state: "failed" };

export interface SiteGroup {
  key: string | null;
  label: string | null;
  values: Partial<Record<SiteFigureId, number | null>>;
  /** On cost only: charges here in other currencies, which no value counts. */
  other_currencies?: OtherCurrency[];
}

export interface SiteJob extends TitleBy {
  id: string;
  code: string | null;
  title: string;
}

interface SiteDays {
  from: string;
  to: string;
}

interface SiteScope {
  site_id: string;
  as_of: string;
  range: SiteDays;
  comparison: SiteDays;
}

export interface SitePerformance extends SiteScope {
  /** One of each, in `SITE_FIGURE_IDS` order. */
  figures: SiteFigure[];
}

export interface SiteBreakdown extends SiteScope {
  measure: SiteMeasure;
  figures: ReadSiteFigure[];
  groups: SiteGroup[];
  jobs: SiteJob[];
}

/** One source's figures, their parts, and the work orders behind them. */
export interface SiteReading {
  figures: ReadSiteFigure[];
  groups: SiteGroup[];
  orders: string[];
}

/** What a displayed figure of each unit is a whole number of. */
const SCALE = { percent: 1, count: 1, hours: 10, money: 10_000 } as const;
const scaleOf = (id: SiteFigureId) => SCALE[SITE_FIGURES[id].unit];
const wholeOf = (id: SiteFigureId, value: number) =>
  BigInt(Math.round(value * scaleOf(id)));

function changeOf(
  id: SiteFigureId,
  value: number | null,
  before: number | null,
  before_left_out: number,
): SiteChange {
  if (value === null || before === null) return { state: "no_data" };
  const scale = scaleOf(id);
  return {
    state: "changed",
    before,
    amount: Math.round((value - before) * scale) / scale,
    before_left_out,
  };
}

const sentences = (...parts: (string | null)[]) =>
  parts.filter((part): part is string => part !== null);
const once = (ids: readonly (string | undefined)[]) => [
  ...new Set(ids.filter((id): id is string => id !== undefined)),
];

function pmChange({ site, comparison }: PmComplianceAnswer): SiteChange {
  if (!comparison) return { state: "missing_history", recorded_from: null };
  const change = pmComplianceChange(site, comparison);
  switch (change.kind) {
    case "points":
      return changeOf(
        "pm_compliance",
        site.rate,
        site.rate === null ? null : site.rate - change.points,
        comparison.previous.left_out,
      );
    case "no_history":
    case "partial_history":
      return { state: "missing_history", recorded_from: change.recorded_from };
    case "nothing_due_now":
    case "nothing_due_before":
      return { state: "no_data" };
  }
}

function pmTarget(answer: PmComplianceAnswer): SiteFigureTarget | null {
  const judged = judgePmCompliance(answer);
  if (!judged) return null;
  const { target, state } = judged;
  if (target === null || state === "no_target_set")
    return { state: "no_target_set" };
  return {
    state: state === "below_target" ? "off_target" : state,
    applied: target,
    entered: target,
  };
}

export function pmSiteReading(
  answer: PmComplianceAnswer,
  cycles: readonly PmComplianceCycle[] = [],
): SiteReading {
  const { site, assets, definition } = answer;
  return {
    figures: [
      {
        id: "pm_compliance",
        state: "read",
        value: site.rate,
        target: pmTarget(answer),
        change: pmChange(answer),
        left_out: site.left_out,
        definition: sentences(
          definition.metric,
          definition.target,
          definition.route,
        ),
        money: null,
      },
    ],
    groups: assets.map(({ asset, rate }) => ({
      key: asset.id,
      label: backlogAssetText(asset),
      values: { pm_compliance: rate },
    })),
    orders: once(
      pmComplianceScopeCycles(cycles, "due").map(
        ({ work_order }) => work_order?.id,
      ),
    ),
  };
}

/** Known hours, or null when no work order there has an estimate. */
function backlogHours(orders: readonly BacklogOrder[]) {
  const { hours, missing } = labourTotal(orders);
  return {
    value: missing > 0 && missing === orders.length ? null : hours,
    missing,
  };
}

const backlogTarget = (target: BacklogTarget): SiteFigureTarget =>
  target.state === "no_target_set"
    ? target
    : { state: target.state, applied: target.limit, entered: target.limit };

/** Throws when Backlog can't be read now, so it never shows as zero. */
export function backlogSiteReading(
  now: BacklogAnswer,
  before: BacklogAnswer | null,
): SiteReading {
  if (now.state !== "available")
    throw new SessionViewError("backlog is not available");
  const { orders, limits, definition } = now;
  const judged = backlogJudgement(orders, limits, "whole_site");
  const hours = backlogHours(orders);
  const earlier =
    before?.state === "available"
      ? { count: before.orders.length, hours: backlogHours(before.orders) }
      : null;
  const missing: SiteChange = {
    state: "missing_history",
    recorded_from:
      before?.state === "unavailable" ? before.recorded_from : null,
  };
  const levels = [...new Set(orders.map(({ priority }) => priority))].sort();
  return {
    figures: [
      {
        id: "backlog_count",
        state: "read",
        value: orders.length,
        target: backlogTarget(judged.count),
        change: earlier
          ? changeOf("backlog_count", orders.length, earlier.count, 0)
          : missing,
        left_out: 0,
        definition: [
          definition,
          ...backlogLimitSentences({ ...limits, hours: null }),
        ],
        money: null,
      },
      {
        id: "backlog_hours",
        state: "read",
        value: hours.value,
        target: backlogTarget(judged.hours),
        change: earlier
          ? changeOf(
              "backlog_hours",
              hours.value,
              earlier.hours.value,
              earlier.hours.missing,
            )
          : missing,
        left_out: hours.missing,
        definition: [
          definition,
          ...backlogLimitSentences({ ...limits, count: null }),
        ],
        money: null,
      },
    ],
    groups: levels.map((level) => {
      const own = orders.filter(({ priority }) => priority === level);
      return {
        key: String(level),
        label: backlogPriorityText(level),
        values: {
          backlog_count: own.length,
          backlog_hours: backlogHours(own).value,
        },
      };
    }),
    orders: orders.map(({ id }) => id),
  };
}

export function reliabilitySiteReading(
  answer: ReliabilityAnswer,
  measure: ReliabilityMeasure,
): SiteReading {
  const chart = { measure, filters: { asset: null }, group: "asset" } as const;
  const shown = projectReliabilityChart(answer, chart);
  const { total, target, comparison } = shown;
  const uncounted = ({ records, counted }: typeof total) =>
    (records ?? 0) - (counted ?? 0);
  return {
    figures: [
      {
        id: measure,
        state: "read",
        value: total.value,
        target:
          target.state === "whole_site_only"
            ? null
            : target.state === "no_target_set"
              ? target
              : {
                  state: target.state,
                  applied: target.applied,
                  entered: target.entered,
                },
        change: comparison.missing_history
          ? { state: "missing_history", recorded_from: answer.recorded_from }
          : changeOf(
              measure,
              total.value,
              comparison.previous.value,
              uncounted(comparison.previous),
            ),
        left_out: uncounted(total),
        definition: sentences(
          answer.definition[measure].metric,
          answer.definition[measure].target,
        ),
        money: null,
      },
    ],
    groups: shown.groups.map(({ key, label, value }) => ({
      key,
      label,
      values: { [measure]: value },
    })),
    orders: once(
      reliabilityEvidence(answer, chart).flatMap(({ stops }) =>
        stops.map(({ work_order }) => work_order?.id),
      ),
    ),
  };
}

const otherCurrenciesIn = (
  other_currencies: OtherCurrency[] | undefined,
): { other_currencies?: OtherCurrency[] } =>
  other_currencies && other_currencies.length > 0 ? { other_currencies } : {};

const costChart = {
  measure: "cost_total",
  group: "kind",
  filters: { asset: null, location: null },
  sort: { field: "date", direction: "desc" },
} as const;

/**
 * `cost` covers both periods in one read, so the change never compares a
 * figure with labour to one without it.
 */
export function costSiteReading({
  cost,
  periods: { period, previous },
  recorded_from,
  monthlyTarget,
  targetDefinition = null,
}: {
  cost: MaintenanceCost;
  periods: Pick<ReliabilityAnswer, "period" | "previous">;
  recorded_from: string | null;
  monthlyTarget: string | null;
  /** The target in words; left out wherever this reader has no target. */
  targetDefinition?: string | null;
}): SiteReading {
  const within = (
    { from, to }: SiteDays,
    start: string,
    end: string | null,
  ): MaintenanceCost => ({
    ...cost,
    range: { from, to, today: cost.range.today },
    postings: cost.postings.filter(
      ({ at }) =>
        Date.parse(at) >= Date.parse(start) &&
        (end === null || Date.parse(at) < Date.parse(end)),
    ),
  });
  const now = within(period, period.starts_at, null);
  const shown = projectMaintenanceCost(now, costChart, monthlyTarget);
  const before = projectMaintenanceCost(
    within(previous, previous.starts_at, previous.ends_at),
    costChart,
    null,
  );
  const { target } = shown;
  const others =
    shown.other_currencies.length > 0 || before.other_currencies.length > 0;
  const leftOut = ({ unpriced, other_currencies }: typeof shown) =>
    other_currencies.reduce((sum, { records }) => sum + records, unpriced);
  return {
    figures: [
      {
        id: "cost",
        state: "read",
        value: shown.total.value,
        target:
          target === null || target.state === "whole_site_only"
            ? null
            : target.state === "no_target_set"
              ? target
              : {
                  state: target.state,
                  applied: target.scaled,
                  entered: target.monthly,
                },
        change:
          recorded_from === null ||
          Date.parse(recorded_from) > Date.parse(previous.starts_at)
            ? { state: "missing_history", recorded_from }
            : others
              ? {
                  state: "no_data",
                  before_other_currencies: before.other_currencies,
                }
              : changeOf(
                  "cost",
                  shown.total.value,
                  before.total.value,
                  leftOut(before),
                ),
        left_out: leftOut(shown),
        definition: sentences(
          shown.calculation,
          target === null ? null : targetDefinition,
        ),
        money: {
          currency: shown.currency,
          excludes_labour: shown.excludes_labour,
          ...otherCurrenciesIn(shown.other_currencies),
        },
      },
    ],
    groups: shown.groups.map(({ key, label, value }, index) => ({
      key,
      label,
      values: { cost: value },
      ...otherCurrenciesIn(shown.group_coverage[index]?.other_currencies),
    })),
    orders: once(
      maintenanceCostEvidence(now, costChart).map(
        ({ work_order }) => work_order?.id,
      ),
    ),
  };
}

/** What a figure leaves out, in the money it is in. */
export function siteCurrencyNotes({ money, change }: ReadSiteFigure): string[] {
  const before =
    change.state === "no_data" ? (change.before_other_currencies ?? []) : [];
  return [
    ...(money?.other_currencies
      ? [otherCurrenciesText(money.other_currencies)]
      : []),
    ...(before.length > 0 ? [otherCurrenciesBeforeText(before)] : []),
  ];
}

/** The records left out for want of a value; those in other currencies are named. */
export const siteFigureLeftOut = ({
  left_out,
  money,
}: ReadSiteFigure): number =>
  (money?.other_currencies ?? []).reduce(
    (left, { records }) => left - records,
    left_out,
  );

interface Miss {
  figure: ReadSiteFigure;
  gap: bigint;
  target: bigint;
}

/** The gap in displayed units, or null when the value is on the right side. */
function missOf(
  id: SiteFigureId,
  value: number | null,
  applied: number,
): Pick<Miss, "gap" | "target"> | null {
  if (value === null) return null;
  const target = wholeOf(id, applied);
  const over = wholeOf(id, value) - target;
  const gap = SITE_FIGURES[id].direction === "at_most" ? over : -over;
  return gap > 0n ? { gap, target } : null;
}

/** Largest gap as a share of its own target first; a zero target beats all. */
function compareMisses(a: Miss, b: Miss): number {
  const share =
    a.target === 0n || b.target === 0n
      ? Number(b.target === 0n) - Number(a.target === 0n)
      : Number(b.gap * a.target > a.gap * b.target) -
        Number(b.gap * a.target < a.gap * b.target);
  return (
    share ||
    SITE_FIGURE_IDS.indexOf(a.figure.id) - SITE_FIGURE_IDS.indexOf(b.figure.id)
  );
}

/** The figures that miss a target this reader may see; the first one leads. */
export const siteExceptions = (
  figures: readonly SiteFigure[],
): ReadSiteFigure[] =>
  figures
    .flatMap((figure): Miss[] => {
      if (figure.state === "failed" || figure.target?.state !== "off_target")
        return [];
      const miss = missOf(figure.id, figure.value, figure.target.applied);
      return miss ? [{ figure, ...miss }] : [];
    })
    .sort(compareMisses)
    .map(({ figure }) => figure);

function bad(path: string): never {
  throw new SessionViewError(`site performance: ${path}`);
}

function object(value: unknown, path: string): Record<string, unknown> {
  return isObject(value) ? value : bad(path);
}

function list<T>(
  value: unknown,
  read: (item: unknown) => T,
  path: string,
): T[] {
  return Array.isArray(value) ? value.map(read) : bad(path);
}

function number(value: unknown, path: string): number {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : bad(path);
}

const orNull = <T>(
  read: (value: unknown, path: string) => T,
  value: unknown,
  path: string,
): T | null => (value === null ? null : read(value, path));

function parseTarget(value: unknown): SiteFigureTarget {
  const { state, applied, entered } = object(value, "target");
  switch (state) {
    case "no_target_set":
      return { state };
    case "no_data":
    case "on_target":
    case "off_target":
      return {
        state,
        applied: number(applied, "target.applied"),
        entered: number(entered, "target.entered"),
      };
    default:
      return bad("target.state");
  }
}

function parseChange(value: unknown): SiteChange {
  const given = object(value, "change");
  switch (given.state) {
    case "changed":
      return {
        state: "changed",
        before: number(given.before, "change.before"),
        amount: number(given.amount, "change.amount"),
        before_left_out: number(given.before_left_out, "change.left_out"),
      };
    case "missing_history":
      return {
        state: "missing_history",
        recorded_from: orNull(str, given.recorded_from, "change.recorded_from"),
      };
    case "no_data":
      return {
        state: "no_data",
        ...(given.before_other_currencies !== undefined && {
          before_other_currencies: parseOtherCurrencies(
            given.before_other_currencies,
          ),
        }),
      };
    default:
      return bad("change.state");
  }
}

const parseOthers = (value: unknown) =>
  value === undefined ? {} : otherCurrenciesIn(parseOtherCurrencies(value));

function parseMoney(value: unknown): SiteMoney {
  const given = object(value, "money");
  const currency = str(given.currency, "money.currency");
  if (!/^[A-Z]{3}$/.test(currency)) return bad("money.currency");
  return {
    currency,
    excludes_labour: bool(given.excludes_labour, "money.excludes_labour"),
    ...parseOthers(given.other_currencies),
  };
}

function parseFigure(value: unknown): SiteFigure {
  const given = object(value, "figure");
  const id =
    SITE_FIGURE_IDS.find((known) => known === given.id) ?? bad("figure.id");
  if (given.state === "failed") return { id, state: "failed" };
  if (given.state !== "read") return bad("figure.state");
  const figure: ReadSiteFigure = {
    id,
    state: "read",
    value: orNull(number, given.value, "figure.value"),
    target: given.target === null ? null : parseTarget(given.target),
    change: parseChange(given.change),
    left_out: number(given.left_out, "figure.left_out"),
    definition: list(
      given.definition,
      (part) => str(part, "figure.definition"),
      "figure.definition",
    ),
    money: given.money === null ? null : parseMoney(given.money),
  };
  if ((figure.money !== null) !== (SITE_FIGURES[id].unit === "money"))
    return bad("figure.money");
  if (figure.money?.excludes_labour && figure.target !== null)
    return bad("figure.target");
  if (
    figure.target?.state === "off_target" &&
    !missOf(id, figure.value, figure.target.applied)
  )
    return bad("figure.target");
  return figure;
}

function inOrder<T extends { id: SiteFigureId }>(
  figures: T[],
  ids: readonly SiteFigureId[],
): T[] {
  return figures.length === ids.length &&
    figures.every(({ id }, index) => id === ids[index])
    ? figures
    : bad("figures");
}

function parseScope(given: Record<string, unknown>): SiteScope {
  const days = (value: unknown, path: string) => {
    const { from, to } = object(value, path);
    return { from: str(from, path), to: str(to, path) };
  };
  const as_of = str(given.as_of, "as_of");
  if (Number.isNaN(Date.parse(as_of))) return bad("as_of");
  return {
    site_id: str(given.site_id, "site_id"),
    as_of,
    range: days(given.range, "range"),
    comparison: days(given.comparison, "comparison"),
  };
}

/** `parse`, throwing on an answer for another site than the one asked about. */
export const forSite =
  <T extends { site_id: string }>(site: string, parse: (body: unknown) => T) =>
  (body: unknown): T => {
    const answer = parse(body);
    return answer.site_id === site ? answer : bad("site_id");
  };

/** Throws on any other shape, so a partial answer never reads as good news. */
export function parseSitePerformance(body: unknown): SitePerformance {
  const given = object(body, "answer");
  return {
    ...parseScope(given),
    figures: inOrder(
      list(given.figures, parseFigure, "figures"),
      SITE_FIGURE_IDS,
    ),
  };
}

export function parseSiteBreakdown(body: unknown): SiteBreakdown {
  const given = object(body, "answer");
  const { measure } = given;
  if (!isSiteMeasure(measure)) return bad("measure");
  const ids = siteFigureIdsOf(measure);
  const jobs = list(
    given.jobs,
    (value): SiteJob => {
      const job = object(value, "job");
      return {
        id: str(job.id, "job.id"),
        code: orNull(str, job.code, "job.code"),
        title: str(job.title, "job.title"),
        ...titleByOf(job),
      };
    },
    "jobs",
  );
  if (new Set(jobs.map(({ id }) => id)).size !== jobs.length)
    return bad("jobs.repeated");
  return {
    ...parseScope(given),
    measure,
    figures: inOrder(
      list(
        given.figures,
        (value) => {
          const figure = parseFigure(value);
          return figure.state === "read" ? figure : bad("figure.state");
        },
        "figures",
      ),
      ids,
    ),
    groups: list(
      given.groups,
      (value): SiteGroup => {
        const group = object(value, "group");
        const values = object(group.values, "group.values");
        return {
          key: orNull(str, group.key, "group.key"),
          label: orNull(str, group.label, "group.label"),
          values: Object.fromEntries(
            ids.map((id) => [id, orNull(number, values[id], "group.values")]),
          ),
          ...parseOthers(group.other_currencies),
        };
      },
      "groups",
    ),
    jobs,
  };
}
