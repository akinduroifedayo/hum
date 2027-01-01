import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import { COST_KINDS, type CostKindId } from "./asset-cost.ts";
import { type BacklogPlace, backlogAssetText } from "./backlog.ts";
import type { BacklogSort } from "./backlog-sort.ts";
import { dayIn, tenThousandths } from "./labour-cost.ts";
import { bool, isObject, SessionViewError, str } from "./parse.ts";
import { movementMoney } from "./part-issue.ts";
import type { ReportFigure, ReportGroupFigure } from "./report-builder.ts";
import { addDays, daysBetween, isDay } from "./schedule.ts";
import { workTypeLabels } from "./work-orders.ts";
import { isWorkType, type WorkType, workTypes } from "./work-types.ts";

const capability = {
  source: "maintenance_cost",
  dated: true,
  groups: ["kind", "asset", "location", "cost_centre", "month"],
  filters: ["asset", "location"],
  records: ["asset", "location"],
  columns: [
    "date",
    "kind",
    "item",
    "workOrder",
    "asset",
    "location",
    "costCentre",
    "amount",
  ],
  sorts: ["date", "kind", "asset", "location", "amount"],
  unit: "money",
} as const;

/** The cost measures, shaped as `REPORT_MEASURES` entries; a null kind is all four. */
export const MAINTENANCE_COST_MEASURES = {
  cost_total: { ...capability, kind: null },
  cost_labour: { ...capability, kind: "labour" },
  cost_parts: { ...capability, kind: "parts" },
  cost_services: { ...capability, kind: "services" },
  cost_other: { ...capability, kind: "other" },
} as const;

export type MaintenanceCostMeasure = keyof typeof MAINTENANCE_COST_MEASURES;
export type MaintenanceCostGroup = (typeof capability)["groups"][number];
/**
 * Every way a cost can be grouped. Work type stays out of `capability` until
 * the report builder offers it: that list is what the builder shows.
 */
export type MaintenanceCostGrouping = MaintenanceCostGroup | "work_type";

/** What each kind of source record may cost. */
const SOURCE_KINDS = {
  time: ["labour"],
  stock: ["parts"],
  purchase: ["parts", "services"],
  other_cost: ["other"],
} as const satisfies Record<string, readonly CostKindId[]>;
export type MaintenanceCostSource = keyof typeof SOURCE_KINDS;

/** One source record's charge, placed where it counts now. */
export interface MaintenanceCostPosting {
  /** The source record's own id. */
  id: string;
  source: MaintenanceCostSource;
  kind: CostKindId;
  at: string;
  /** Signed decimal text, four places at most; a return is negative. */
  amount: string;
  /**
   * Only on a charge made in another currency than the answer's, from before
   * the site changed its own. Amounts in different currencies never add up.
   */
  currency?: string;
  /** Costed at zero because Hum had no price or rate for it. */
  no_cost: boolean;
  /**
   * How long the work took. Only on labour, only when the Cost page asks, and
   * only for a reader who may know which time had no rate.
   */
  worked_ms?: number;
  /** The part, the service, what was bought, or who worked. */
  name: string;
  /** Null for a charge made or moved straight to an asset or cost centre. */
  work_order: {
    id: string;
    code: string;
    /** The job's type when this was read; left out of answers kept before #1730. */
    work_type?: WorkType;
  } | null;
  /** The topmost asset it rolls up to first, the one charged last. */
  assets: BacklogPlace[];
  /** The top location first, down to where it counts. */
  locations: BacklogPlace[];
  cost_centre: string | null;
}

/** Tells charges apart: ids are unique only within one kind of source record. */
export const maintenanceCostPostingId = ({
  source,
  id,
}: Pick<MaintenanceCostPosting, "source" | "id">): string => `${source}:${id}`;

/** A site's charges in a range. Every figure comes from `postings`. */
export interface MaintenanceCost {
  site_id: string;
  as_of: string;
  definition: string;
  currency: string;
  time_zone: string;
  /** Site days, both ends included. */
  range: { from: string; to: string; today: string };
  /** This reader may not see labour cost, so no posting is labour (cost rule 7). */
  excludes_labour: boolean;
  /**
   * The site's monthly cost target when this was read, null when none is set.
   * Left out for a reader who may not see labour cost (target rule 12).
   */
  monthly_target?: string | null;
  /**
   * This reader may know which time had no rate, so the answer flags all of
   * it. Left out for anyone else, and in answers kept before #1730: no figure
   * with labour in it is then called complete.
   */
  states_missing_rates?: true;
  postings: MaintenanceCostPosting[];
}

export interface MaintenanceCostChart {
  readonly measure: MaintenanceCostMeasure;
  readonly group: MaintenanceCostGroup | null;
  /** An asset with its children, and a location with the ones under it. */
  readonly filters: {
    readonly asset: string | null;
    readonly location: string | null;
  };
  readonly sort: {
    readonly field: (typeof capability)["sorts"][number];
    readonly direction: BacklogSort["direction"];
  };
}

/** A chart's settings, or the same with a grouping the builder doesn't offer. */
export interface MaintenanceCostView
  extends Omit<MaintenanceCostChart, "group"> {
  readonly group: MaintenanceCostGrouping | null;
}

const withoutHours = ({
  worked_ms: _,
  ...posting
}: MaintenanceCostPosting): MaintenanceCostPosting => posting;

/** The same cost for someone who may not see labour. */
export const withoutLabourCost = ({
  monthly_target: _,
  states_missing_rates: __,
  ...cost
}: MaintenanceCost): MaintenanceCost => ({
  ...cost,
  excludes_labour: true,
  postings: cost.postings
    .filter(({ kind }) => kind !== "labour")
    .map(withoutHours),
});

/** The same cost for someone who sees labour but not which time had no rate. */
export const withoutMissingRates = ({
  states_missing_rates: _,
  ...cost
}: MaintenanceCost): MaintenanceCost => ({
  ...cost,
  postings: cost.postings.map((posting) =>
    posting.kind === "labour"
      ? { ...withoutHours(posting), no_cost: false }
      : posting,
  ),
});

const under = (path: readonly BacklogPlace[], id: string | null) =>
  id === null || path.some((place) => place.id === id);

function selected(
  cost: MaintenanceCost,
  { measure, filters }: Pick<MaintenanceCostView, "measure" | "filters">,
): MaintenanceCostPosting[] {
  const { kind } = MAINTENANCE_COST_MEASURES[measure];
  const { postings } = cost.excludes_labour ? withoutLabourCost(cost) : cost;
  return postings.filter(
    (posting) =>
      (kind === null || posting.kind === kind) &&
      under(posting.assets, filters.asset) &&
      under(posting.locations, filters.location),
  );
}

type Rank = string | number | null;

/** A missing value comes last either way. */
function compareRanks(a: Rank, b: Rank, sign: 1 | -1 = 1): number {
  if (a === null || b === null) return Number(a === null) - Number(b === null);
  return (
    sign *
    (typeof a === "number" && typeof b === "number"
      ? a - b
      : String(a).localeCompare(String(b)))
  );
}

interface Place {
  key: string | null;
  label: string | null;
  rank: Rank;
}
const NO_PLACE: Place = { key: null, label: null, rank: null };

const kindLabels: Record<CostKindId, string> = perLanguage(() => ({
  labour: t("session.report-cost.kind.labour"),
  parts: t("session.report-cost.kind.parts"),
  services: t("session.report-cost.kind.services"),
  other: t("session.report-cost.kind.other"),
}));

/** A cost kind in the reader's language; null for anything else. */
export function maintenanceCostKindLabel(key: string | null): string | null {
  const kind = COST_KINDS.find((known) => known === key);
  return kind === undefined ? null : kindLabels[kind];
}

/** Groups beside the job types, in the order they follow them. */
const noJobType = { direct: "direct", unknown: "unknown" } as const;
const workTypeGroups = [...workTypes, ...Object.values(noJobType)];
const workTypeGroupLabels: Record<(typeof workTypeGroups)[number], string> =
  perLanguage(() => ({
    ...workTypeLabels,
    direct: t("session.report-cost.workType.direct"),
    unknown: t("session.report-cost.workType.unknown"),
  }));

/** A work type group in the reader's language; null for anything else. */
export function maintenanceCostWorkTypeLabel(
  key: string | null,
): string | null {
  const group = workTypeGroups.find((known) => known === key);
  return group === undefined ? null : workTypeGroupLabels[group];
}

const places: Record<
  MaintenanceCostGrouping,
  (posting: MaintenanceCostPosting, timeZone: string) => Place
> = {
  kind: ({ kind }) => ({
    key: kind,
    label: kindLabels[kind],
    rank: COST_KINDS.indexOf(kind),
  }),
  asset: ({ assets }) => {
    const asset = assets.at(-1);
    return asset
      ? { key: asset.id, label: backlogAssetText(asset), rank: asset.name }
      : NO_PLACE;
  },
  location: ({ locations }) => {
    const location = locations.at(-1);
    return location
      ? { key: location.id, label: location.name, rank: location.name }
      : NO_PLACE;
  },
  cost_centre: ({ cost_centre: name }) => ({
    key: name,
    label: name,
    rank: name,
  }),
  month: ({ at }, timeZone) => {
    const month = dayIn(timeZone, new Date(at)).slice(0, 7);
    return { key: month, label: month, rank: month };
  },
  work_type: ({ work_order }) => {
    const key =
      work_order === null
        ? noJobType.direct
        : (work_order.work_type ?? noJobType.unknown);
    return {
      key,
      label: workTypeGroupLabels[key],
      rank: workTypeGroups.indexOf(key),
    };
  },
};

const sortKeys: Record<
  MaintenanceCostChart["sort"]["field"],
  (posting: MaintenanceCostPosting) => Rank
> = {
  date: ({ at }) => Date.parse(at),
  kind: ({ kind }) => COST_KINDS.indexOf(kind),
  asset: ({ assets }) => assets.at(-1)?.name ?? null,
  location: ({ locations }) => locations.at(-1)?.name ?? null,
  amount: ({ amount }) => Number(amount),
};

/** The postings behind the whole chart, or behind one of its groups. */
export function maintenanceCostEvidence(
  cost: MaintenanceCost,
  chart: MaintenanceCostView,
  of?: { key: string | null },
): MaintenanceCostPosting[] {
  const { group, sort } = chart;
  const rows = selected(cost, chart);
  const kept =
    of === undefined
      ? rows
      : group === null
        ? []
        : rows.filter(
            (row) => places[group](row, cost.time_zone).key === of.key,
          );
  const key = sortKeys[sort.field];
  const sign = sort.direction === "asc" ? 1 : -1;
  return kept.sort(
    (a, b) =>
      compareRanks(key(a), key(b), sign) ||
      Date.parse(b.at) - Date.parse(a.at) ||
      a.id.localeCompare(b.id),
  );
}

/** The decimals a currency shows, four at most: charges are kept to four. */
export function currencyDecimals(currency: string): number {
  const { maximumFractionDigits: digits = 2 } = new Intl.NumberFormat("en", {
    style: "currency",
    currency,
  }).resolvedOptions();
  return Math.min(4, digits);
}

/** A currency's smallest unit, in the ten-thousandths charges are kept in. */
const minorUnit = (currency: string): bigint =>
  BigInt(10 ** (4 - currencyDecimals(currency)));

/** `amount / parts` to the nearest whole `unit`, halves away from zero. */
function rounded(amount: bigint, parts: bigint, unit: bigint): bigint {
  const sign = amount < 0n ? -1n : 1n;
  const step = parts * unit;
  return sign * ((2n * sign * amount + step) / (2n * step)) * unit;
}

/**
 * Whether a charge is in another currency, so no figure in the answer's own
 * counts it. Nothing in another currency is nothing left out, and saying
 * otherwise would tell a reader which time had no rate.
 */
export const isOtherCurrency = ({
  currency,
  amount,
}: Pick<MaintenanceCostPosting, "currency" | "amount">): boolean =>
  currency !== undefined && tenThousandths(amount) !== 0n;

/** Whether a charge is in its figure's value. */
export const isCounted = (posting: MaintenanceCostPosting): boolean =>
  !posting.no_cost && !isOtherCurrency(posting);

/** A charge's amount in the currency it was made in. */
export const chargeMoney = (
  { currency, amount }: Pick<MaintenanceCostPosting, "currency" | "amount">,
  own: string,
  locale?: string,
): string => movementMoney(currency ?? own, amount, locale);

const sumOf = (postings: readonly MaintenanceCostPosting[], unit: bigint) =>
  rounded(
    postings.reduce((sum, { amount }) => sum + tenThousandths(amount), 0n),
    1n,
    unit,
  );

const asNumber = (units: bigint) => Number(units) / 10_000;
/** A figure back to ten-thousandths, so adding figures stays exact. */
const asUnits = (value: number | null) =>
  BigInt(Math.round((value ?? 0) * 10_000));

/** Divisible by the length of every month, so days add up exactly. */
const MONTH_PARTS = 28n * 29n * 30n * 31n;

/** The monthly target over the range, by each month's covered share (target rule 3). */
function scaledTarget(
  monthly: string,
  { from, to }: MaintenanceCost["range"],
  unit: bigint,
): bigint {
  let parts = 0n;
  for (let day = from; day <= to; ) {
    const first = `${day.slice(0, 7)}-01`;
    const next = `${addDays(first, 31).slice(0, 7)}-01`;
    const end = next <= to ? next : addDays(to, 1);
    parts +=
      (BigInt(daysBetween(day, end)) * MONTH_PARTS) /
      BigInt(daysBetween(first, next));
    day = next;
  }
  return rounded(tenThousandths(monthly) * parts, MONTH_PARTS, unit);
}

export type MaintenanceCostTarget =
  | { state: "no_target_set" }
  /** The chart covers part of the site, so nothing judges it (target rule 18). */
  | { state: "whole_site_only" }
  | { state: "on_target" | "off_target"; monthly: number; scaled: number };

/**
 * `subtotal`: some charges here have no rate or price, or are in another
 * currency. `not_stated`: labour counts, or is left out, and this reader may
 * not know whether any is missing. It never depends on whether some is.
 */
export type MaintenanceCostCompleteness =
  | "complete"
  | "subtotal"
  | "not_stated";

/** Charges a figure leaves out because they are in another currency. */
export interface OtherCurrency {
  currency: string;
  value: number;
  records: number;
}

/** What a figure leaves out. */
export interface MaintenanceCostLeftOut {
  /** Charges with no rate or price, as far as this reader may know. */
  unpriced: number;
  /** Charges in other currencies, each totalled by itself. */
  other_currencies: OtherCurrency[];
}
/** What a figure leaves out, and how complete it may be called. */
export interface MaintenanceCostCoverage extends MaintenanceCostLeftOut {
  completeness: MaintenanceCostCompleteness;
}
export interface MaintenanceCostGroupCoverage extends MaintenanceCostCoverage {
  key: ReportGroupFigure["key"];
}

export interface MaintenanceCostProjection extends MaintenanceCostCoverage {
  unit: "money";
  currency: string;
  calculation: string;
  scope: "site" | "subset";
  /** The range includes today or later days. */
  so_far: boolean;
  /** Label the figures "excluding labour"; labour's own measure is withheld. */
  excludes_labour: boolean;
  /**
   * In `currency` alone. Null values are withheld, or have charges only in
   * other currencies; never zero.
   */
  total: ReportFigure;
  groups: ReportGroupFigure[];
  /**
   * One for each of `groups`, in the same order. Apart from them because the
   * report builder sends `groups` on as they are.
   */
  group_coverage: MaintenanceCostGroupCoverage[];
  /** Add this to the groups' rounded values to get the rounded total. */
  rounding: number;
  gaps: { kind: "no_cost"; count: number }[];
  /**
   * Null wherever this reader or this measure has no target to know about, and
   * where one is set but the total leaves out money in another currency.
   */
  target: MaintenanceCostTarget | null;
}

/**
 * A chart's figures, all from the answer's own postings. `monthlyTarget` is
 * the site's cost target as its Admin entered it, or null when none is set.
 */
export function projectMaintenanceCost(
  cost: MaintenanceCost,
  chart: MaintenanceCostView,
  monthlyTarget: string | null,
): MaintenanceCostProjection {
  const { group, measure, filters } = chart;
  const { kind } = MAINTENANCE_COST_MEASURES[measure];
  const unit = minorUnit(cost.currency);
  const rows = selected(cost, chart);
  const scope =
    filters.asset === null && filters.location === null ? "site" : "subset";
  const excludes_labour =
    cost.excludes_labour && (kind === null || kind === "labour");
  const head = {
    unit: "money",
    currency: cost.currency,
    calculation: cost.definition,
    scope,
    so_far: cost.range.to >= cost.range.today,
    excludes_labour,
  } as const;
  if (excludes_labour && kind === "labour")
    return {
      ...head,
      total: { value: null, records: null, counted: null },
      groups: [],
      group_coverage: [],
      rounding: 0,
      completeness: "not_stated",
      unpriced: 0,
      other_currencies: [],
      gaps: [],
      target: null,
    };

  const may_miss_labour =
    (kind === null || kind === "labour") && !cost.states_missing_rates;
  const figure = (
    of: readonly MaintenanceCostPosting[],
  ): ReportFigure & MaintenanceCostCoverage => {
    const priced = of.filter(({ no_cost }) => !no_cost);
    const own: MaintenanceCostPosting[] = [];
    const foreign = new Map<string, MaintenanceCostPosting[]>();
    for (const row of priced) {
      if (row.currency === undefined || !isOtherCurrency(row)) {
        own.push(row);
        continue;
      }
      const known = foreign.get(row.currency);
      if (known) known.push(row);
      else foreign.set(row.currency, [row]);
    }
    const unpriced = of.length - priced.length;
    return {
      value:
        own.length === 0 && foreign.size > 0
          ? null
          : asNumber(sumOf(own, unit)),
      records: of.length,
      counted: own.length,
      completeness:
        unpriced > 0 || foreign.size > 0
          ? "subtotal"
          : may_miss_labour
            ? "not_stated"
            : "complete",
      unpriced,
      other_currencies: [...foreign]
        .sort(([a], [b]) => compareRanks(a, b))
        .map(([currency, rows]) => ({
          currency,
          value: asNumber(sumOf(rows, minorUnit(currency))),
          records: rows.length,
        })),
    };
  };
  const { value, records, counted, ...coverage } = figure(rows);
  const judged = (): MaintenanceCostTarget | null => {
    if (kind !== null || cost.excludes_labour) return null;
    if (scope === "subset") return { state: "whole_site_only" };
    if (monthlyTarget === null) return { state: "no_target_set" };
    if (coverage.other_currencies.length > 0) return null;
    const scaled = scaledTarget(monthlyTarget, cost.range, unit);
    return {
      state: sumOf(rows, unit) <= scaled ? "on_target" : "off_target",
      monthly: Number(monthlyTarget),
      scaled: asNumber(scaled),
    };
  };

  const found = new Map<
    string | null,
    { place: Place; rows: MaintenanceCostPosting[] }
  >();
  if (group !== null)
    for (const row of rows) {
      const place = places[group](row, cost.time_zone);
      const known = found.get(place.key);
      if (known) known.rows.push(row);
      else found.set(place.key, { place, rows: [row] });
    }
  const figures = [...found.values()]
    .sort(
      (a, b) =>
        compareRanks(a.place.rank, b.place.rank) ||
        compareRanks(a.place.key, b.place.key),
    )
    .map(({ place: { key, label }, rows: own }) => ({
      key,
      label,
      ...figure(own),
    }));
  const groups = figures.map(({ key, label, value, records, counted }) => ({
    key,
    label,
    value,
    records,
    counted,
  }));
  const { unpriced } = coverage;
  return {
    ...head,
    total: { value, records, counted },
    groups,
    group_coverage: figures.map(
      ({ key, completeness, unpriced, other_currencies }) => ({
        key,
        completeness,
        unpriced,
        other_currencies,
      }),
    ),
    rounding:
      group === null
        ? 0
        : asNumber(
            groups.reduce(
              (left, own) => left - asUnits(own.value),
              asUnits(value),
            ),
          ),
    ...coverage,
    gaps: unpriced > 0 ? [{ kind: "no_cost", count: unpriced }] : [],
    target: judged(),
  };
}

export interface MaintenanceCostChange {
  key: string | null;
  label: string | null;
  /** Zero when the period has no charge here; null as in the projection. */
  current: number | null;
  previous: number | null;
  /** Null when either side is, or leaves out money in another currency. */
  change: number | null;
  /** What each side leaves out, so an incomplete change is never shown as whole. */
  left_out: {
    current: MaintenanceCostLeftOut;
    previous: MaintenanceCostLeftOut;
  };
}

/** Two periods as one reader may compare them, and what moved between them. */
export interface MaintenanceCostComparison {
  current: MaintenanceCostProjection;
  previous: MaintenanceCostProjection;
  /**
   * Null when either figure is or leaves out money in another currency, or the
   * two are in different ones. Each side's `other_currencies` says what.
   */
  change: number | null;
  /**
   * The largest change first, up or down. One that leaves out a charge comes
   * after every whole one, and one with no change to give comes last.
   */
  groups: MaintenanceCostChange[];
}

const NOTHING_LEFT_OUT: MaintenanceCostLeftOut = {
  unpriced: 0,
  other_currencies: [],
};
const leftOutOf = ({
  unpriced,
  other_currencies,
}: MaintenanceCostLeftOut): MaintenanceCostLeftOut => ({
  unpriced,
  other_currencies,
});
interface Side {
  label: string | null;
  value: number | null;
  left_out: MaintenanceCostLeftOut;
}
/** A period with no charge here. */
const NOTHING_THERE: Side = {
  label: null,
  value: 0,
  left_out: NOTHING_LEFT_OUT,
};

/**
 * What changed in a view from an earlier period. Anything one answer
 * withholds leaves both, so a difference never reveals it.
 *
 * `own_currency_only` is for the Cost page alone: it compares the money in the
 * answer's own currency even where a period leaves other money out. Whoever
 * asks must name the currency and what `left_out` holds beside the change. A
 * period with money only in other currencies still has no change; a group
 * inside one that has a total counts as zero of this currency.
 */
export function compareMaintenanceCost(
  current: MaintenanceCost,
  previous: MaintenanceCost,
  view: MaintenanceCostView,
  { own_currency_only = false }: { own_currency_only?: boolean } = {},
): MaintenanceCostComparison {
  const without = [current, previous].find((cost) => cost.excludes_labour);
  const seen = (cost: MaintenanceCost) => {
    if (without)
      return { ...withoutLabourCost(cost), definition: without.definition };
    return current.states_missing_rates && previous.states_missing_rates
      ? cost
      : withoutMissingRates(cost);
  };
  const now = projectMaintenanceCost(seen(current), view, null);
  const before = projectMaintenanceCost(seen(previous), view, null);
  const sideOf = (shown: MaintenanceCostProjection) =>
    new Map(
      shown.groups.map(
        ({ key, label, value }, index): [string | null, Side] => [
          key,
          {
            label,
            value,
            left_out: leftOutOf(
              shown.group_coverage[index] ?? NOTHING_LEFT_OUT,
            ),
          },
        ],
      ),
    );
  const changed = (to: Side, from: Side) =>
    to.value === null ||
    from.value === null ||
    now.currency !== before.currency ||
    (!own_currency_only &&
      (to.left_out.other_currencies.length > 0 ||
        from.left_out.other_currencies.length > 0))
      ? null
      : asNumber(asUnits(to.value) - asUnits(from.value));
  const ownPart = (side: Side): Side =>
    own_currency_only ? { ...side, value: side.value ?? 0 } : side;
  const current_groups = sideOf(now);
  const previous_groups = sideOf(before);
  const groups = [
    ...new Set([...current_groups.keys(), ...previous_groups.keys()]),
  ].map((key): MaintenanceCostChange => {
    const to = current_groups.get(key);
    const from = previous_groups.get(key);
    const current = to ?? NOTHING_THERE;
    const previous = from ?? NOTHING_THERE;
    return {
      key,
      label: (to ?? from ?? NOTHING_THERE).label,
      current: current.value,
      previous: previous.value,
      change: changed(ownPart(current), ownPart(previous)),
      left_out: { current: current.left_out, previous: previous.left_out },
    };
  });
  const whole = ({ left_out: { current, previous } }: MaintenanceCostChange) =>
    current.unpriced === 0 && previous.unpriced === 0;
  const size = ({ change }: MaintenanceCostChange) =>
    change === null ? null : Math.abs(change);
  return {
    current: now,
    previous: before,
    change: changed(
      { label: null, value: now.total.value, left_out: now },
      { label: null, value: before.total.value, left_out: before },
    ),
    groups: groups.sort(
      (a, b) =>
        Number(a.change === null) - Number(b.change === null) ||
        Number(whole(b)) - Number(whole(a)) ||
        compareRanks(size(a), size(b), -1) ||
        compareRanks(a.key, b.key),
    ),
  };
}

/** One currency's figures where rounding keeps them from adding up. */
export interface MaintenanceCostRounding {
  currency: string;
  /** What the charges add up to before rounding. */
  records: string;
  /** What the rounded groups add up to; null without groups. */
  groups: number | null;
}

/**
 * The currencies whose shown total isn't exactly what its charges, or its
 * rounded groups, add up to. Empty for most charts.
 */
export function maintenanceCostRounding(
  cost: MaintenanceCost,
  chart: MaintenanceCostView,
): MaintenanceCostRounding[] {
  const shown = projectMaintenanceCost(cost, chart, null);
  if (shown.total.records === null) return [];
  const exact = new Map<string, bigint>();
  for (const posting of maintenanceCostEvidence(cost, chart)) {
    if (posting.no_cost) continue;
    const currency = isOtherCurrency(posting)
      ? (posting.currency ?? cost.currency)
      : cost.currency;
    exact.set(
      currency,
      (exact.get(currency) ?? 0n) + tenThousandths(posting.amount),
    );
  }
  const inGroups = (currency: string) =>
    shown.groups.reduce(
      (sum, { value }, index) =>
        sum +
        asUnits(
          currency === cost.currency
            ? value
            : (shown.group_coverage[index]?.other_currencies.find(
                (other) => other.currency === currency,
              )?.value ?? 0),
        ),
      0n,
    );
  return [
    { currency: cost.currency, value: shown.total.value },
    ...shown.other_currencies,
  ].flatMap(({ currency, value }): MaintenanceCostRounding[] => {
    const total = asUnits(value);
    const records = exact.get(currency) ?? 0n;
    const groups = chart.group === null ? total : inGroups(currency);
    return total === records && total === groups
      ? []
      : [
          {
            currency,
            records: String(asNumber(records)),
            groups: chart.group === null ? null : asNumber(groups),
          },
        ];
  });
}

/** What a figure leaves out in other currencies, each in its own amount. */
export const otherCurrenciesText = (
  left_out: readonly OtherCurrency[],
  locale?: string,
): string =>
  t("session.report-cost.otherCurrencies", {
    amounts: otherAmounts(left_out, locale),
  });

/** The same for the earlier period a figure is compared with. */
export const otherCurrenciesBeforeText = (
  left_out: readonly OtherCurrency[],
  locale?: string,
): string =>
  t("session.report-cost.otherCurrenciesBefore", {
    amounts: otherAmounts(left_out, locale),
  });

const otherAmounts = (left_out: readonly OtherCurrency[], locale?: string) =>
  // The phone's Hermes has no Intl.ListFormat (#501).
  left_out
    .map(({ currency, value }) => movementMoney(currency, value, locale))
    .join(" · ");

/** In place of an amount when every charge is in another currency. Never zero. */
export const noFigureText = (currency: string): string =>
  t("session.report-cost.noFigure", { currency });

function bad(what: string): never {
  throw new SessionViewError(`cost: ${what}`);
}

function list<T>(
  value: unknown,
  read: (item: unknown) => T,
  path: string,
): T[] {
  return Array.isArray(value) ? value.map(read) : bad(path);
}

function time(value: unknown, path: string): string {
  const at = str(value, path);
  return Number.isNaN(Date.parse(at)) ? bad(path) : at;
}

function day(value: unknown, path: string): string {
  return isDay(value) ? value : bad(path);
}

function place(value: unknown): BacklogPlace {
  if (!isObject(value)) return bad("place");
  return {
    id: str(value.id, "place.id"),
    code: value.code === null ? null : str(value.code, "place.code"),
    name: str(value.name, "place.name"),
  };
}

function workOrder(value: unknown): MaintenanceCostPosting["work_order"] {
  if (value === null) return null;
  if (!isObject(value)) return bad("work_order");
  return {
    id: str(value.id, "work_order.id"),
    code: str(value.code, "work_order.code"),
    ...(value.work_type !== undefined && {
      work_type: isWorkType(value.work_type)
        ? value.work_type
        : bad("work_order.work_type"),
    }),
  };
}

function currencyCode(value: unknown, path: string): string {
  const currency = str(value, path);
  return /^[A-Z]{3}$/.test(currency) ? currency : bad(path);
}

export const parseOtherCurrencies = (value: unknown): OtherCurrency[] =>
  list(
    value,
    (item) => {
      if (!isObject(item)) return bad("other_currencies");
      const { value: amount, records } = item;
      return typeof amount === "number" &&
        Number.isFinite(amount) &&
        typeof records === "number" &&
        Number.isSafeInteger(records) &&
        records >= 0
        ? {
            currency: currencyCode(item.currency, "other_currencies.currency"),
            value: amount,
            records,
          }
        : bad("other_currencies");
    },
    "other_currencies",
  );

const sources = Object.keys(SOURCE_KINDS) as MaintenanceCostSource[];

export function parseMaintenanceCostPosting(
  value: unknown,
): MaintenanceCostPosting {
  if (!isObject(value)) return bad("posting");
  const source =
    sources.find((known) => known === value.source) ?? bad("posting.source");
  const kinds: readonly CostKindId[] = SOURCE_KINDS[source];
  const amount = str(value.amount, "posting.amount");
  if (!/^-?\d+(\.\d{1,4})?$/.test(amount)) return bad("posting.amount");
  return {
    id: str(value.id, "posting.id"),
    source,
    kind: kinds.find((known) => known === value.kind) ?? bad("posting.kind"),
    at: time(value.at, "posting.at"),
    amount,
    ...(value.currency !== undefined && {
      currency: currencyCode(value.currency, "posting.currency"),
    }),
    no_cost: bool(value.no_cost, "posting.no_cost"),
    ...(value.worked_ms !== undefined && {
      worked_ms:
        value.kind === "labour" &&
        typeof value.worked_ms === "number" &&
        Number.isSafeInteger(value.worked_ms) &&
        value.worked_ms >= 0
          ? value.worked_ms
          : bad("posting.worked_ms"),
    }),
    name: str(value.name, "posting.name"),
    work_order: workOrder(value.work_order),
    assets: list(value.assets, place, "posting.assets"),
    locations: list(value.locations, place, "posting.locations"),
    cost_centre:
      value.cost_centre === null
        ? null
        : str(value.cost_centre, "posting.cost_centre"),
  };
}

function monthlyTarget(
  value: unknown,
  excludes_labour: boolean,
): Pick<MaintenanceCost, "monthly_target"> {
  if (value === undefined) return {};
  if (excludes_labour) return bad("monthly_target");
  if (value === null) return { monthly_target: null };
  const amount = str(value, "monthly_target");
  return /^\d+(\.\d{1,4})?$/.test(amount) && tenThousandths(amount) > 0n
    ? { monthly_target: amount }
    : bad("monthly_target");
}

export function parseMaintenanceCostTarget(
  value: unknown,
): MaintenanceCostTarget {
  if (!isObject(value)) return bad("target");
  const { state, monthly, scaled } = value;
  switch (state) {
    case "no_target_set":
    case "whole_site_only":
      return { state };
    case "on_target":
    case "off_target":
      return typeof monthly === "number" &&
        Number.isFinite(monthly) &&
        typeof scaled === "number" &&
        Number.isFinite(scaled)
        ? { state, monthly, scaled }
        : bad("target");
    default:
      return bad("target.state");
  }
}

/** Throws on any other shape, a repeated charge, or labour in an answer that excludes it. */
export function parseMaintenanceCost(body: unknown): MaintenanceCost {
  if (!isObject(body) || !isObject(body.range)) return bad("answer");
  const currency = currencyCode(body.currency, "currency");
  const range = {
    from: day(body.range.from, "range.from"),
    to: day(body.range.to, "range.to"),
    today: day(body.range.today, "range.today"),
  };
  if (range.from > range.to) return bad("range");
  const excludes_labour = bool(body.excludes_labour, "excludes_labour");
  const postings = list(body.postings, parseMaintenanceCostPosting, "postings");
  if (excludes_labour && postings.some(({ kind }) => kind === "labour"))
    return bad("excludes_labour");
  const { states_missing_rates } = body;
  if (
    states_missing_rates !== undefined &&
    (states_missing_rates !== true || excludes_labour)
  )
    return bad("states_missing_rates");
  if (
    !states_missing_rates &&
    postings.some(({ worked_ms }) => worked_ms !== undefined)
  )
    return bad("posting.worked_ms");
  if (new Set(postings.map(maintenanceCostPostingId)).size !== postings.length)
    return bad("postings.repeated");
  return {
    site_id: str(body.site_id, "site_id"),
    as_of: time(body.as_of, "as_of"),
    definition: str(body.definition, "definition"),
    currency,
    time_zone: str(body.time_zone, "time_zone"),
    range,
    excludes_labour,
    ...monthlyTarget(body.monthly_target, excludes_labour),
    ...(states_missing_rates && { states_missing_rates }),
    postings,
  };
}
