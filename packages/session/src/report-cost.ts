import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import { COST_KINDS, type CostKindId } from "./asset-cost.ts";
import { type BacklogPlace, backlogAssetText } from "./backlog.ts";
import type { BacklogSort } from "./backlog-sort.ts";
import { dayIn, tenThousandths } from "./labour-cost.ts";
import { bool, isObject, SessionViewError, str } from "./parse.ts";
import type { ReportFigure, ReportGroupFigure } from "./report-builder.ts";
import { addDays, daysBetween, isDay } from "./schedule.ts";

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
  /** Costed at zero because Hum had no price or rate for it. */
  no_cost: boolean;
  /** The part, the service, what was bought, or who worked. */
  name: string;
  /** Null for a charge made or moved straight to an asset or cost centre. */
  work_order: { id: string; code: string } | null;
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

/** The same cost for someone who may not see labour. */
export const withoutLabourCost = ({
  monthly_target: _,
  ...cost
}: MaintenanceCost): MaintenanceCost => ({
  ...cost,
  excludes_labour: true,
  postings: cost.postings.filter(({ kind }) => kind !== "labour"),
});

/** The same cost for someone who sees labour but not which time had no rate. */
export const withoutMissingRates = (
  cost: MaintenanceCost,
): MaintenanceCost => ({
  ...cost,
  postings: cost.postings.map((posting) =>
    posting.kind === "labour" ? { ...posting, no_cost: false } : posting,
  ),
});

const under = (path: readonly BacklogPlace[], id: string | null) =>
  id === null || path.some((place) => place.id === id);

function selected(
  cost: MaintenanceCost,
  { measure, filters }: Pick<MaintenanceCostChart, "measure" | "filters">,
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

const places: Record<
  MaintenanceCostGroup,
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
  chart: MaintenanceCostChart,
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

const sumOf = (postings: readonly MaintenanceCostPosting[], unit: bigint) =>
  rounded(
    postings.reduce((sum, { amount }) => sum + tenThousandths(amount), 0n),
    1n,
    unit,
  );

const asNumber = (units: bigint) => Number(units) / 10_000;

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

export interface MaintenanceCostProjection {
  unit: "money";
  currency: string;
  calculation: string;
  scope: "site" | "subset";
  /** The range includes today or later days. */
  so_far: boolean;
  /** Label the figures "excluding labour"; labour's own measure is withheld. */
  excludes_labour: boolean;
  /** Null values are withheld, never zero. */
  total: ReportFigure;
  groups: ReportGroupFigure[];
  gaps: { kind: "no_cost"; count: number }[];
  /** Null wherever this reader or this measure has no target to know about. */
  target: MaintenanceCostTarget | null;
}

/**
 * A chart's figures, all from the answer's own postings. `monthlyTarget` is
 * the site's cost target as its Admin entered it, or null when none is set.
 */
export function projectMaintenanceCost(
  cost: MaintenanceCost,
  chart: MaintenanceCostChart,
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
      gaps: [],
      target: null,
    };

  const unpriced = (of: readonly MaintenanceCostPosting[]) =>
    of.filter(({ no_cost }) => no_cost).length;
  const figure = (of: readonly MaintenanceCostPosting[]): ReportFigure => ({
    value: asNumber(sumOf(of, unit)),
    records: of.length,
    counted: of.length - unpriced(of),
  });
  const judged = (): MaintenanceCostTarget | null => {
    if (kind !== null || cost.excludes_labour) return null;
    if (scope === "subset") return { state: "whole_site_only" };
    if (monthlyTarget === null) return { state: "no_target_set" };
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
  const no_cost = unpriced(rows);
  return {
    ...head,
    total: figure(rows),
    groups: [...found.values()]
      .sort(
        (a, b) =>
          compareRanks(a.place.rank, b.place.rank) ||
          compareRanks(a.place.key, b.place.key),
      )
      .map(({ place: { key, label }, rows: own }) => ({
        key,
        label,
        ...figure(own),
      })),
    gaps: no_cost > 0 ? [{ kind: "no_cost", count: no_cost }] : [],
    target: judged(),
  };
}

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
  };
}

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
    no_cost: bool(value.no_cost, "posting.no_cost"),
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
  const currency = str(body.currency, "currency");
  if (!/^[A-Z]{3}$/.test(currency)) return bad("currency");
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
    postings,
  };
}
