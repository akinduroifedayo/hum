import { t } from "@hum/i18n/session";
import type { CostKindId } from "./asset-cost.ts";
import { type BacklogPlace, backlogAssetText } from "./backlog.ts";
import { dayIn, tenThousandths } from "./labour-cost.ts";
import { isObject, SessionViewError, str } from "./parse.ts";
import { currencyLabel } from "./region-currency.ts";
import {
  compareMaintenanceCost,
  currencyDecimals,
  isOtherCurrency,
  type MaintenanceCost,
  type MaintenanceCostPosting,
  type MaintenanceCostView,
  maintenanceCostKindLabel,
  maintenanceCostPostingId,
  maintenanceCostWorkTypeLabel,
  parseMaintenanceCost,
} from "./report-cost.ts";
import { DEFAULT_OVERVIEW_PERIOD } from "./report-overview-dates.ts";
import {
  parseEffectivePeriod,
  type ReportDays,
  type ReportEffectivePeriod,
  type ReportPeriod,
} from "./report-period.ts";
import { creditedWords, type TitleBy, titleByOf } from "./words-by.ts";
import { workTypes } from "./work-types.ts";

// The Cost page's figures and words, the same on web, on phones and in its
// export (#1730). A screen draws what this returns and adds nothing up.

/** The job a charge was made on, in the reader's own words for it. */
export interface CostJob extends TitleBy {
  id: string;
  code: string;
  title: string;
}

/** One read of both periods, with everything this reader may not see left out. */
export interface CostPageAnswer {
  dates: {
    current: ReportEffectivePeriod;
    /** The earlier days asked for, whether or not they can be compared. */
    previous: ReportEffectivePeriod | null;
  };
  current: MaintenanceCost;
  /** Null when none was asked for, or `withheld` says why it isn't here. */
  previous: MaintenanceCost | null;
  /**
   * `labour`: this reader sees no labour cost, so gets no comparison.
   * `rates`: nor does one who sees it but may not know which hours have no
   * rate, whether or not any do. `records`: Hum has no record that far back.
   */
  withheld: "labour" | "rates" | "records" | null;
  /** The jobs behind the charges here, and no others. */
  jobs: CostJob[];
}

const bad = (what: string): never => {
  throw new SessionViewError(`cost page: ${what}`);
};

/**
 * An answer as its reader may use it. Who sees labour cost but may not know
 * which hours have no rate never gets a comparison, because one that came and
 * went with those hours would tell them. It goes by what they may see and by
 * nothing in the charges, so an older answer's earlier dates go too.
 */
function withoutUnsure(answer: CostPageAnswer): CostPageAnswer {
  const { current, dates } = answer;
  if (current.excludes_labour || current.states_missing_rates) return answer;
  return {
    ...answer,
    previous: null,
    withheld: dates.previous === null ? null : "rates",
  };
}

export function parseCostPageAnswer(body: unknown): CostPageAnswer {
  if (!isObject(body) || !isObject(body.dates)) return bad("answer");
  const { withheld, jobs } = body;
  if (
    withheld !== null &&
    withheld !== "labour" &&
    withheld !== "rates" &&
    withheld !== "records"
  )
    return bad("withheld");
  if (!Array.isArray(jobs)) return bad("jobs");
  const current = parseMaintenanceCost(body.current);
  const previous =
    body.previous === null ? null : parseMaintenanceCost(body.previous);
  if (previous && (current.excludes_labour || previous.excludes_labour))
    return bad("previous");
  return withoutUnsure({
    dates: {
      current: parseEffectivePeriod(body.dates.current),
      previous:
        body.dates.previous === null
          ? null
          : parseEffectivePeriod(body.dates.previous),
    },
    current,
    previous,
    withheld,
    jobs: jobs.map((job) =>
      isObject(job)
        ? {
            id: str(job.id, "jobs.id"),
            code: str(job.code, "jobs.code"),
            title: str(job.title, "jobs.title"),
            ...titleByOf(job),
          }
        : bad("jobs"),
    ),
  });
}

export type CostView = "spend" | "change";

/** What the page has open: one asset, one work type, or a set of charges. */
export type CostOpen =
  | { by: "asset"; key: string | null }
  | { by: "work_type"; key: string }
  | { by: "all" | "left_out" | "unpriced" };

/** Everything a person chose on the page. */
export interface CostPlace {
  period: ReportPeriod;
  compare: boolean;
  asset: string | null;
  location: string | null;
  view: CostView;
  open: CostOpen | null;
  /** The opened charges are the earlier period's. */
  earlier: boolean;
}

export const openingCostPlace: CostPlace = {
  period: DEFAULT_OVERVIEW_PERIOD,
  compare: true,
  asset: null,
  location: null,
  view: "spend",
  open: null,
  earlier: false,
};

export const costOpenKey = (open: CostOpen): string =>
  "key" in open ? `${open.by}:${open.key ?? "none"}` : open.by;

export const isCostOpen = (a: CostOpen | null, b: CostOpen | null): boolean =>
  a !== null && b !== null && costOpenKey(a) === costOpenKey(b);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reads `costOpenKey` back; null for anything a page can't open. */
export function costOpenOf(key: string | null): CostOpen | null {
  if (key === "all" || key === "left_out" || key === "unpriced")
    return { by: key };
  const [by, of] = (key ?? "").split(":");
  if (by === "asset" && of === "none") return { by, key: null };
  if (by === "asset" && of && UUID.test(of))
    return { by, key: of.toLowerCase() };
  return by === "work_type" && of && TYPE_ORDER.includes(of)
    ? { by, key: of }
    : null;
}

/** The dates as the server reads them. */
export function costPageQuery({
  period,
  compare,
}: Pick<CostPlace, "period" | "compare">): string {
  const dates = new URLSearchParams(
    period.kind === "rolling"
      ? { days: String(period.days) }
      : period.kind === "to_date"
        ? { unit: period.unit }
        : { from: period.from, to: period.to },
  ).toString();
  return compare ? dates : `${dates}&compare=none`;
}

const DIRECT = "direct";
const TYPE_ORDER: readonly string[] = [...workTypes, DIRECT, "unknown"];
/** The order the page lists what was paid for. */
export const COST_COLUMNS: readonly CostKindId[] = [
  "services",
  "labour",
  "parts",
  "other",
];
/** A list this long or shorter shows whole. */
export const COST_ROWS = 12;
/** Charges drawn before `Show all`. */
export const COST_CHARGES = 50;

const typeKey = ({ work_order }: MaintenanceCostPosting): string =>
  work_order === null ? DIRECT : (work_order.work_type ?? "unknown");
const typeName = (key: string): string =>
  key === DIRECT
    ? t("session.cost-page.direct")
    : (maintenanceCostWorkTypeLabel(key) ?? key);
const assetKey = ({ assets }: MaintenanceCostPosting): string | null =>
  assets.at(-1)?.id ?? null;
const assetName = (place: BacklogPlace | undefined): string =>
  place ? backlogAssetText(place) : t("session.cost-page.noAsset");

const amountOf = ({ amount }: MaintenanceCostPosting) => tenThousandths(amount);
const sum = (rows: readonly MaintenanceCostPosting[]): bigint =>
  rows.reduce((all, row) => all + amountOf(row), 0n);
const numberOf = (units: bigint) => Number(units) / 10_000;
const sizeOf = (units: bigint) => (units < 0n ? -units : units);

const dayFormats = new Map<boolean, Intl.DateTimeFormat>();
/** `8 Dec`, in the words the other reports use. */
function dayText(day: string, year = false): string {
  let format = dayFormats.get(year);
  if (!format) {
    format = new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      // i18n-ignore: an Intl option
      ...(year && { year: "numeric" }),
      timeZone: "UTC",
    });
    dayFormats.set(year, format);
  }
  return format.format(new Date(`${day}T00:00:00Z`));
}

/** `1 to 28 Dec`; a year only where the two days, or today, are in others. */
export function costDatesText({ from, to }: ReportDays, today: string): string {
  const year =
    from.slice(0, 4) !== to.slice(0, 4) || to.slice(0, 4) !== today.slice(0, 4);
  if (from === to) return dayText(to, year);
  return t("session.cost-page.dates", {
    from:
      from.slice(0, 7) === to.slice(0, 7)
        ? String(Number(from.slice(8)))
        : dayText(from, from.slice(0, 4) !== to.slice(0, 4)),
    to: dayText(to, year),
  });
}

/**
 * Both periods, with a year only where it isn't `day`'s. The page names its
 * year once, in full dates, and everything under that leaves it out.
 */
const datesAgainst = ({ dates }: CostPageAnswer, day: string) => ({
  dates: costDatesText(dates.current, day),
  compared: dates.previous && costDatesText(dates.previous, day),
});

/** `US dollars`, or the code where this engine has no name for it. */
export function costCurrencyName(currency: string): string {
  try {
    const name = new Intl.NumberFormat("en", {
      style: "currency",
      currency,
      currencyDisplay: "name",
      maximumFractionDigits: 0,
    })
      .formatToParts(2)
      .filter(({ type }) => type === "currency")
      .map(({ value }) => value)
      .join("")
      .trim();
    if (!name || name === currency) return currency;
    // Hermes writes every word with a capital; `currencyLabel` knows the case.
    const one = currencyLabel(currency, "en").replace(/ \([A-Z]{3}\)$/, "");
    if (!name.toLowerCase().startsWith(one.toLowerCase())) return name;
    const known = one + name.slice(one.length).toLowerCase();
    // Only a country's adjective keeps its capital inside a sentence.
    return known.includes(" ") ? known : known.toLowerCase();
  } catch {
    return currency;
  }
}

const MINUS = "\u2212";

/** Writes amounts one way over the whole page, so digits line up. */
function moneyWriter(digits: number) {
  const made = new Map<string, Intl.NumberFormat>();
  const write = (units: bigint, options: Intl.NumberFormatOptions) => {
    const key = `${options.currency}`;
    let format = made.get(key);
    if (!format) {
      format = new Intl.NumberFormat(undefined, options);
      made.set(key, format);
    }
    return format.format(numberOf(sizeOf(units)));
  };
  const fixed = (to: number) => ({
    minimumFractionDigits: to,
    maximumFractionDigits: to,
  });
  const signed = (units: bigint, text: string, plus: boolean) =>
    units < 0n && /[1-9]/.test(text)
      ? `${MINUS}${text}`
      : plus && units > 0n
        ? `+${text}`
        : text;
  return {
    /** `1,000`, without a currency sign. */
    plain: (units: bigint, plus = false) =>
      signed(units, write(units, fixed(digits)), plus),
    /** `$5,400`, in the page's own currency. */
    own: (units: bigint, currency: string, plus = false) =>
      signed(
        units,
        write(units, { style: "currency", currency, ...fixed(digits) }),
        plus,
      ),
    /** `€260`, in a currency the page doesn't add up. */
    other: (units: bigint, currency: string) => {
      const places = units % 10_000n === 0n ? 0 : currencyDecimals(currency);
      const text = new Intl.NumberFormat(undefined, {
        style: "currency",
        currency,
        ...fixed(places),
      }).format(numberOf(sizeOf(units)));
      return signed(units, text, false);
    },
  };
}
type Money = ReturnType<typeof moneyWriter>;

const HOUR_MS = 3_600_000;
const hoursNumber = (ms: number) => Number((ms / HOUR_MS).toFixed(1));
/** `38 h`. Time too short for a tenth of an hour is in minutes, never zero. */
const hoursText = (ms: number): string =>
  hoursNumber(ms) === 0 && ms > 0
    ? t("session.cost-page.minutes", {
        minutes: Math.max(1, Math.round(ms / 60_000)),
      })
    : t("session.cost-page.hours", { hours: hoursNumber(ms) });
const worked = (rows: readonly MaintenanceCostPosting[]) =>
  rows.reduce((all, { worked_ms = 0 }) => all + worked_ms, 0);

export interface CostFigure {
  text: string;
  value: number | null;
}

/** One line of `By asset` or `By work type`, or of the total. */
export interface CostRow {
  key: string;
  open: CostOpen | null;
  name: string;
  /** What the money was for, from the jobs and charges themselves. */
  detail: string | null;
  cells: Record<CostKindId, CostFigure>;
  total: CostFigure;
  share: string | null;
  earlier: string | null;
  /** What has no rate or price here; null unless the page has that column. */
  gap: string | null;
}

/** A link beside a note: to one record, or to the charges it counts. */
export interface CostLink {
  label: string;
  to: CostTarget | { open: CostOpen; earlier: boolean };
}
export type CostTarget =
  | { record: "work_order"; id: string }
  | { record: "asset"; id: string };

export interface CostNote {
  text: string;
  link: CostLink | null;
}

/** Evenly spaced gridlines from `bottom` to `top`, both on a line. */
export interface CostScale {
  top: number;
  bottom: number;
  lines: { value: number; text: string }[];
}

export interface CostColumn {
  kind: CostKindId;
  name: string;
  /** Null for a kind this reader may not see: nothing is drawn. */
  parts: { lead: number; rest: number } | null;
}

/** One bar of `What changed`. Totals stand on zero; the others start where the last one ended. */
export interface CostStep {
  key: string;
  open: CostOpen | null;
  kind: "total" | "more" | "less" | "same";
  name: string;
  amount: string;
  between: string | null;
  from: number;
  to: number;
  spoken: string;
}

export interface CostMove {
  key: string;
  open: CostOpen;
  name: string;
  earlier: string;
  now: string;
  between: string;
  change: string;
  value: number;
  spoken: string;
}

export interface CostPageView {
  empty: string | null;
  title: string;
  /** The same with the currency, where nothing under it names one. */
  titleIn: string;
  posted: string;
  /**
   * The dates chosen, with their year unless it is this one. `compared` is
   * null unless the two are compared, so the page never claims it.
   */
  asked: { dates: string; compared: string | null };
  dates: string;
  compared: string | null;
  currency: string;
  total: string;
  /** In place of a change: `Excluding labour`, or why this reader gets none where `What changed` doesn't say it. */
  change: string | null;
  known: boolean;
  excludesLabour: boolean;
  /** What has no rate or price, as far as this reader may know. */
  missing: CostNote[];
  leftOut: CostNote[];
  columns: {
    total: string;
    share: boolean;
    earlier: string | null;
    gap: string | null;
  };
  all: CostRow;
  assets: CostRow[];
  workTypes: CostRow[];
  chart: {
    columns: CostColumn[];
    scale: CostScale;
    lead: { key: string; name: string } | null;
    rest: string | null;
  };
  /** Null with `withheld` in its place. */
  moves: {
    steps: CostStep[];
    scale: CostScale;
    assets: CostMove[];
    more: string;
    less: string;
    foot: string;
  } | null;
  /** Why `What changed` has nothing to show. */
  withheld: string | null;
  foot: string;
  /** `Show 6 charges and 1 return`; null with no charge to show. */
  show: string | null;
}

const STEPS = [1, 2, 5] as const;
/** The smallest round step that needs five gridlines at most. */
function scaleOf(
  low: number,
  high: number,
  text: (value: number, top: boolean) => string,
): CostScale {
  const reach = Math.max(high - low, 0);
  if (reach === 0) return { top: 1, bottom: 0, lines: [] };
  for (let power = Math.floor(Math.log10(reach)) - 1; ; power++)
    for (const each of STEPS) {
      const at = (n: number) =>
        Number((n * each * 10 ** power).toPrecision(12));
      const top = Math.ceil(Number((high / at(1)).toPrecision(12)));
      const bottom = Math.floor(Number((low / at(1)).toPrecision(12)));
      if (top - bottom > 5) continue;
      const lines = [];
      for (let n = top; n >= bottom; n--)
        if (n !== 0) lines.push({ value: at(n), text: text(at(n), n === top) });
      return { top: at(top), bottom: at(bottom), lines };
    }
}

/** Where a value stands between a scale's ends, 0 to 1. */
export const costAt = (value: number, { top, bottom }: CostScale): number =>
  (value - bottom) / (top - bottom);

/** A column's two blocks from zero outwards: what was spent up, a credit down. */
export function costStack(
  { lead, rest }: { lead: number; rest: number },
  scale: CostScale,
): { who: "lead" | "rest"; from: number; to: number; on: boolean }[] {
  const ends = { up: 0, down: 0 };
  return (["lead", "rest"] as const).flatMap((who) => {
    const value = who === "lead" ? lead : rest;
    if (value === 0) return [];
    const way = value > 0 ? "up" : "down";
    const start = ends[way];
    ends[way] += value;
    const [low, high] = value > 0 ? [start, ends[way]] : [ends[way], start];
    return [
      {
        who,
        from: costAt(low, scale),
        to: costAt(high, scale),
        /** It stands on another block, so a gap sets them apart. */
        on: start !== 0,
      },
    ];
  });
}

interface Reading {
  /** Every charge in the filters, in the order they were made. */
  all: MaintenanceCostPosting[];
  /** Those in the page's own currency. */
  own: MaintenanceCostPosting[];
  other: MaintenanceCostPosting[];
}

const under = (path: readonly BacklogPlace[], id: string | null) =>
  id === null || path.some((place) => place.id === id);

function readingOf(
  cost: MaintenanceCost | null,
  { asset, location }: Pick<CostPlace, "asset" | "location">,
): Reading {
  const all = (cost?.postings ?? [])
    .filter((row) => under(row.assets, asset) && under(row.locations, location))
    .sort(
      (a, b) =>
        Date.parse(a.at) - Date.parse(b.at) ||
        (maintenanceCostPostingId(a) < maintenanceCostPostingId(b) ? -1 : 1),
    );
  return {
    all,
    own: all.filter((row) => !isOtherCurrency(row)),
    other: all.filter(isOtherCurrency),
  };
}

function groupBy<K>(
  rows: readonly MaintenanceCostPosting[],
  key: (row: MaintenanceCostPosting) => K,
): Map<K, MaintenanceCostPosting[]> {
  const found = new Map<K, MaintenanceCostPosting[]>();
  for (const row of rows) {
    const at = key(row);
    const known = found.get(at);
    if (known) known.push(row);
    else found.set(at, [row]);
  }
  return found;
}

const isReturn = (row: MaintenanceCostPosting) => amountOf(row) < 0n;

/** Whether two periods can be told apart for this reader, and if not, why. */
type Comparable =
  | { state: "none" }
  | { state: "withheld"; why: string }
  | { state: "given"; change: bigint; inCurrency: boolean };

interface Pages {
  answer: CostPageAnswer;
  place: CostPlace;
  now: Reading;
  before: Reading;
  money: Money;
  currency: string;
  dates: string;
  compared: string | null;
  comparable: Comparable;
  jobs: ReadonlyMap<string, CostJob>;
}

const pageView = ({
  asset,
  location,
}: Pick<CostPlace, "asset" | "location">): MaintenanceCostView => ({
  measure: "cost_total",
  group: "asset",
  filters: { asset, location },
  sort: { field: "date", direction: "asc" },
});

function comparableOf(
  { dates, current, previous, withheld }: CostPageAnswer,
  place: CostPlace,
  now: Reading,
  before: Reading,
  [nowDates, earlier]: readonly [string, string | null],
): Comparable {
  if (dates.previous === null || earlier === null) return { state: "none" };
  const why = (text: string): Comparable => ({ state: "withheld", why: text });
  // Labour and rates come first: they win over everything about currency.
  if (current.excludes_labour || withheld === "labour")
    return why(t("session.cost-page.notComparedLabour", { dates: earlier }));
  if (withheld === "rates")
    return why(t("session.cost-page.notComparedUnsure", { dates: earlier }));
  const unpriced = [...now.all, ...before.all].filter((row) => row.no_cost);
  if (unpriced.some(({ kind }) => kind === "labour"))
    return why(t("session.cost-page.notComparedRates", { dates: earlier }));
  if (unpriced.length > 0)
    return why(t("session.cost-page.notComparedPrices", { dates: earlier }));
  if (withheld === "records" || previous === null)
    return why(t("session.cost-page.notComparedRecords", { dates: earlier }));
  const { change } = compareMaintenanceCost(
    current,
    previous,
    pageView(place),
    {
      own_currency_only: true,
    },
  );
  if (change === null)
    return why(
      t("session.cost-page.notComparedCurrency", {
        dates:
          now.own.length === 0 && now.other.length > 0 ? nowDates : earlier,
        currency: costCurrencyName(current.currency),
      }),
    );
  return {
    state: "given",
    change: sum(now.own) - sum(before.own),
    inCurrency: now.other.length > 0 || before.other.length > 0,
  };
}

function pagesOf(given: CostPageAnswer, place: CostPlace): Pages {
  const answer = withoutUnsure(given);
  const { current, previous } = answer;
  const now = readingOf(current, place);
  const before = readingOf(previous, place);
  const { dates, compared } = datesAgainst(answer, answer.dates.current.to);
  const whole = [...now.own, ...before.own].every(
    (row) => amountOf(row) % 10_000n === 0n,
  );
  return {
    answer,
    place,
    now,
    before,
    money: moneyWriter(whole ? 0 : currencyDecimals(current.currency)),
    currency: current.currency,
    dates,
    compared,
    comparable: comparableOf(answer, place, now, before, [dates, compared]),
    jobs: new Map(answer.jobs.map((job) => [job.id, job])),
  };
}

const jobTitle = (job: CostJob | undefined): string | null =>
  job ? creditedWords(job.title, job.title_by) : null;

const chargeTarget = ({
  work_order,
  assets,
}: MaintenanceCostPosting): CostTarget | null => {
  if (work_order) return { record: "work_order", id: work_order.id };
  const asset = assets.at(-1);
  return asset ? { record: "asset", id: asset.id } : null;
};
const targetCode = ({ work_order, assets }: MaintenanceCostPosting) =>
  work_order?.code ?? assets.at(-1)?.code ?? assets.at(-1)?.name ?? null;

/** To the one record all of these are on, or to the charges themselves. */
function linkTo(
  rows: readonly MaintenanceCostPosting[],
  open: CostOpen,
  earlier: boolean,
  words: { on: (code: string) => string; those: string },
): CostLink {
  const [first] = rows;
  const targets = new Set(rows.map((row) => JSON.stringify(chargeTarget(row))));
  const to = first ? chargeTarget(first) : null;
  const code = first ? targetCode(first) : null;
  return targets.size === 1 && to && code
    ? { label: words.on(code), to }
    : { label: words.those, to: { open, earlier } };
}

/** What a period leaves out in other currencies, one line for each. */
function leftOutNotes(
  rows: readonly MaintenanceCostPosting[],
  money: Money,
  own: string,
  earlier: boolean,
  dates: string | null,
): CostNote[] {
  return [...groupBy(rows, (row) => row.currency ?? own)]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([currency, of]) => {
      const amount = money.other(sum(of), currency);
      const [only] = of;
      const link = linkTo(of, { by: "left_out" }, earlier, {
        on: (code) => t("session.cost-page.openOn", { code }),
        those: t("session.cost-page.openThose"),
      });
      if (of.length === 1 && only) {
        const name = only.name;
        return {
          text: dates
            ? t("session.cost-page.leftOutOneIn", { amount, name, dates })
            : t("session.cost-page.leftOutOne", { amount, name }),
          link,
        };
      }
      const count = of.length;
      return {
        text: dates
          ? t("session.cost-page.leftOutManyIn", { amount, count, dates })
          : t("session.cost-page.leftOutMany", { amount, count }),
        link: {
          label: t("session.cost-page.openThose"),
          to: { open: { by: "left_out" }, earlier },
        },
      };
    });
}

function missingNotes(rows: readonly MaintenanceCostPosting[]): CostNote[] {
  const unpriced = rows.filter((row) => row.no_cost);
  const time = unpriced.filter(({ kind }) => kind === "labour");
  const parts = unpriced.filter(({ kind }) => kind !== "labour");
  const notes: CostNote[] = [];
  if (time.length > 0) {
    const ms = worked(time);
    const hours = hoursText(ms);
    notes.push({
      text: t("session.cost-page.hoursNoRate", {
        hours,
        count: hoursNumber(ms) === 1 ? 1 : 2,
      }),
      link: linkTo(time, { by: "unpriced" }, false, {
        on: (code) => t("session.cost-page.openHoursOn", { hours, code }),
        those: t("session.cost-page.openHours", { hours }),
      }),
    });
  }
  if (parts.length > 0)
    notes.push({
      text: t("session.cost-page.partsNoPrice", { count: parts.length }),
      link: linkTo(parts, { by: "unpriced" }, false, {
        on: (code) => t("session.cost-page.openOn", { code }),
        those: t("session.cost-page.openThose"),
      }),
    });
  return notes;
}

/** The biggest jobs' titles first, then what was bought without one. */
function detailOf(
  rows: readonly MaintenanceCostPosting[],
  jobs: ReadonlyMap<string, CostJob>,
): string | null {
  const named = [...groupBy(rows, (row) => row.work_order?.id ?? null)]
    .sort(
      ([a, x], [b, y]) =>
        Number(a === null) - Number(b === null) ||
        Number(sum(y) - sum(x)) ||
        String(a).localeCompare(String(b)),
    )
    .flatMap(([id, of]) =>
      id === null
        ? of.map(({ name }) => name)
        : (jobTitle(jobs.get(id)) ?? of[0]?.work_order?.code ?? []),
    );
  return [...new Set(named)].slice(0, 6).join(", ") || null;
}

function shareText(part: bigint, all: bigint): string {
  const share = (numberOf(part) / numberOf(all)) * 100;
  if (share > 0 && share < 0.5) return t("session.cost-page.shareUnder");
  if (share < 100 && share >= 99.5) return t("session.cost-page.shareOver");
  return `${Math.round(share)}%`;
}

interface Group {
  key: string;
  open: CostOpen;
  name: string;
  now: MaintenanceCostPosting[];
  before: MaintenanceCostPosting[];
}

/** Each asset and each work type with a charge in either period shown. */
function groupsOf(pages: Pages): { assets: Group[]; types: Group[] } {
  const { now, before, comparable } = pages;
  const earlier = comparable.state === "given" ? before.own : [];
  const both = [...now.own, ...earlier];
  const grouped = <K extends string | null>(
    key: (row: MaintenanceCostPosting) => K,
    made: (
      key: K,
      row: MaintenanceCostPosting,
    ) => Omit<Group, "now" | "before">,
    last: (key: K) => number,
  ): Group[] => {
    const current = groupBy(now.own, key);
    const previous = groupBy(earlier, key);
    return [...groupBy(both, key)]
      .map(([at, rows]) => ({
        at,
        group: {
          ...made(at, rows[0] as MaintenanceCostPosting),
          now: current.get(at) ?? [],
          before: previous.get(at) ?? [],
        },
      }))
      .sort(
        (a, b) =>
          last(a.at) - last(b.at) ||
          Number(sum(b.group.now) - sum(a.group.now)) ||
          Number(sum(b.group.before) - sum(a.group.before)) ||
          a.group.name.localeCompare(b.group.name),
      )
      .map(({ group }) => group);
  };
  return {
    assets: grouped(
      assetKey,
      (key, row) => ({
        key: key ?? "none",
        open: { by: "asset", key },
        name: assetName(row.assets.at(-1)),
      }),
      (key) => Number(key === null),
    ),
    types: grouped(
      typeKey,
      (key) => ({
        key,
        open: { by: "work_type", key },
        name: typeName(key),
      }),
      (key) => Math.max(0, TYPE_ORDER.indexOf(key) - workTypes.length + 1),
    ),
  };
}

const EMPTY_CELL: CostFigure = { text: "", value: null };

/** The page for one reader, its dates, filters and choices. */
export function costPage(read: CostPageAnswer, place: CostPlace): CostPageView {
  const pages = pagesOf(read, place);
  const { answer } = pages;
  const { now, before, money, currency, dates, compared, comparable } = pages;
  const asked = datesAgainst(answer, answer.current.range.today);
  const { excludes_labour: excludesLabour, states_missing_rates } =
    answer.current;
  const inCurrency = costCurrencyName(currency);
  const total = sum(now.own);
  const unpriced = now.own.filter((row) => row.no_cost);
  const known = unpriced.length > 0;
  // A charge with no price still has the currency it was made in.
  const noOwn =
    now.all.length > 0 && now.all.every((row) => row.currency !== undefined);
  const { assets, types } = groupsOf(pages);
  const given = comparable.state === "given" ? comparable : null;
  /** The page says why in place of the change, so the foot needn't. */
  const unsure = answer.withheld === "rates";

  const missingTime = unpriced.some(({ kind }) => kind === "labour");
  const missingParts = unpriced.some(({ kind }) => kind !== "labour");
  const gapColumn = known
    ? missingTime && missingParts
      ? t("session.cost-page.gapColumn")
      : missingTime
        ? t("session.cost-page.hoursColumn")
        : t("session.cost-page.partsColumn")
    : null;
  const gapOf = (rows: readonly MaintenanceCostPosting[], all: boolean) => {
    if (!known) return null;
    const without = rows.filter((row) => row.no_cost);
    const time = without.filter(({ kind }) => kind === "labour");
    const parts = without.length - time.length;
    const ms = worked(time);
    const words = [
      ...(time.length > 0
        ? [
            all
              ? t("session.cost-page.hoursOf", {
                  missing: hoursNumber(ms),
                  all: hoursNumber(worked(rows)),
                })
              : hoursText(ms),
          ]
        : []),
      ...(parts > 0 ? [t("session.cost-page.gapParts", { count: parts })] : []),
    ];
    return words.join(", ") || t("session.cost-page.none");
  };

  const shares =
    !known &&
    total > 0n &&
    [...assets, ...types].every((group) => sum(group.now) >= 0n);
  const showDetail = !excludesLabour && !known;
  const figure = (units: bigint, text: string): CostFigure => ({
    text,
    value: numberOf(units),
  });
  const rowOf = ({ key, open, name, now: rows, before: old }: Group) => {
    const kinds = groupBy(rows, ({ kind }) => kind);
    const own = sum(rows);
    return {
      key,
      open,
      name,
      detail: showDetail
        ? detailOf(rows.length > 0 ? rows : old, pages.jobs)
        : null,
      cells: cellsOf((kind) => {
        if (excludesLabour && kind === "labour") return EMPTY_CELL;
        const units = sum(kinds.get(kind) ?? []);
        return figure(units, money.plain(units));
      }),
      total: figure(own, money.plain(own)),
      share: shares ? shareText(own, total) : null,
      earlier: given ? money.plain(sum(old)) : null,
      gap: gapOf(rows, false),
    } satisfies CostRow;
  };
  const byKind = groupBy(now.own, ({ kind }) => kind);
  const all: CostRow = {
    key: "all",
    open: null,
    name: excludesLabour
      ? t("session.cost-page.excludingLabour")
      : known
        ? t("session.cost-page.knownSpend")
        : t("session.cost-page.allSpend"),
    detail: null,
    cells: cellsOf((kind) => {
      if (excludesLabour && kind === "labour")
        return { text: t("session.cost-page.notShown"), value: null };
      const units = sum(byKind.get(kind) ?? []);
      return figure(units, money.own(units, currency));
    }),
    total: figure(total, money.own(total, currency)),
    share: shares ? "100%" : null,
    earlier: given ? money.own(sum(before.own), currency) : null,
    gap: gapOf(now.own, true),
  };

  const gone =
    answer.previous !== null && comparable.state !== "none" ? before.other : [];
  const leftOut = [
    ...leftOutNotes(
      now.other,
      money,
      currency,
      false,
      gone.length > 0 ? dates : null,
    ),
    ...leftOutNotes(gone, money, currency, true, compared),
  ];

  return {
    empty:
      now.all.length === 0 && (given === null || before.all.length === 0)
        ? t(
            excludesLabour
              ? "session.cost-page.nothingNoLabour"
              : "session.cost-page.nothing",
            { dates },
          )
        : null,
    title: t(
      known ? "session.cost-page.titleKnown" : "session.cost-page.title",
    ),
    titleIn: t("session.cost-page.titleIn", {
      title: t(
        known ? "session.cost-page.titleKnown" : "session.cost-page.title",
      ),
      currency: inCurrency,
    }),
    posted: t("session.cost-page.posted", {
      dates: asked.dates,
      currency: inCurrency,
    }),
    asked: { ...asked, compared: given && asked.compared },
    dates,
    compared,
    currency,
    total: noOwn
      ? t("session.cost-page.noOwnCharges", { currency: inCurrency })
      : money.own(total, currency),
    change: excludesLabour
      ? t("session.cost-page.excludingLabour")
      : given && compared
        ? changeText(given, money, currency, inCurrency, compared)
        : unsure && comparable.state === "withheld" && place.view === "spend"
          ? comparable.why
          : null,
    known,
    excludesLabour,
    missing: missingNotes(now.own),
    leftOut,
    columns: {
      total: known
        ? t("session.cost-page.known")
        : t("session.cost-page.total"),
      share: !known,
      earlier: given ? compared : null,
      gap: gapColumn,
    },
    all,
    assets: assets.map(rowOf),
    workTypes: types.map(rowOf),
    chart: chartOf(pages, assets, excludesLabour),
    moves:
      given && compared
        ? movesOf(pages, given, { assets, types }, compared, inCurrency)
        : null,
    withheld:
      comparable.state === "withheld"
        ? comparable.why
        : comparable.state === "none"
          ? t("session.cost-page.noComparison")
          : null,
    foot: footOf(),
    show: showText(now.own),
  };

  function footOf(): string {
    const words: string[] = [];
    if (!noOwn && !known) {
      const returns = now.own.filter(isReturn);
      const amount = money.own(-sum(returns), currency);
      const count = returns.length;
      const sums = { total: money.own(total, currency) };
      const after = {
        ...sums,
        returns: returns.every(({ source }) => source === "stock")
          ? t("session.cost-page.partsReturns", { amount, count })
          : t("session.cost-page.credits", { amount, count }),
      };
      words.push(
        excludesLabour
          ? count > 0
            ? t("session.cost-page.addsNoLabourReturns", after)
            : t("session.cost-page.addsNoLabour", sums)
          : count > 0
            ? t("session.cost-page.addsReturns", after)
            : t("session.cost-page.adds", sums),
      );
      const ms = worked(now.own);
      if (states_missing_rates && ms > 0)
        words.push(
          t("session.cost-page.allRated", {
            hours: hoursText(ms),
            count: hoursNumber(ms) === 1 ? 1 : 2,
          }),
        );
      if (now.own.some((row) => amountOf(row) % minorUnit(currency) !== 0n))
        words.push(t("session.cost-page.rounded"));
      if (!shares && now.own.length > 0)
        words.push(t("session.cost-page.sharesWithheld"));
    }
    // `What changed` says it where the change would be drawn.
    if (
      comparable.state === "withheld" &&
      !excludesLabour &&
      !unsure &&
      place.view === "spend"
    )
      words.push(comparable.why);
    return words.join(" ");
  }
}

const minorUnit = (currency: string) =>
  BigInt(10 ** (4 - currencyDecimals(currency)));

const cellsOf = (
  of: (kind: CostKindId) => CostFigure,
): Record<CostKindId, CostFigure> => ({
  labour: of("labour"),
  parts: of("parts"),
  services: of("services"),
  other: of("other"),
});

function changeText(
  { change, inCurrency }: { change: bigint; inCurrency: boolean },
  money: Money,
  code: string,
  currency: string,
  dates: string,
): string {
  const amount = money.own(sizeOf(change), code);
  if (inCurrency)
    return change === 0n
      ? t("session.cost-page.sameIn", { currency, dates })
      : t(
          change > 0n ? "session.cost-page.moreIn" : "session.cost-page.lessIn",
          { amount, currency, dates },
        );
  return change === 0n
    ? t("session.cost-page.same", { dates })
    : t(change > 0n ? "session.cost-page.more" : "session.cost-page.less", {
        amount,
        dates,
      });
}

/** `1,000`. */
export const costCountText = (count: number) => count.toLocaleString();

export const costShowAllText = (count: number) =>
  t("session.cost-page.showAll", { many: costCountText(count) });

function showText(rows: readonly MaintenanceCostPosting[]): string | null {
  const returns = rows.filter(isReturn).length;
  const charges = rows.length - returns;
  if (rows.length === 0) return null;
  const counted = (count: number) => ({ count, many: costCountText(count) });
  const words = {
    charges: t("session.cost-page.charges", counted(charges)),
    returns: t("session.cost-page.returns", counted(returns)),
  };
  return charges > 0 && returns > 0
    ? t("session.cost-page.showBoth", words)
    : t("session.cost-page.show", {
        what: charges > 0 ? words.charges : words.returns,
      });
}

/** The asset that cost most, if any cost something. */
const leadOf = (assets: readonly Group[]): Group | null =>
  assets.find(({ key, now }) => key !== "none" && sum(now) > 0n) ?? null;

function chartOf(
  { now, currency }: Pages,
  assets: readonly Group[],
  excludesLabour: boolean,
): CostPageView["chart"] {
  const lead = leadOf(assets);
  const spent = assets.filter((group) => group.now.length > 0);
  const others = spent.filter((group) => group !== lead);
  const inLead = new Set(lead?.now ?? []);
  const columns = COST_COLUMNS.map((kind): CostColumn => {
    const rows = now.own.filter((row) => row.kind === kind);
    return {
      kind,
      name: maintenanceCostKindLabel(kind) ?? kind,
      parts:
        excludesLabour && kind === "labour"
          ? null
          : {
              lead: numberOf(sum(rows.filter((row) => inLead.has(row)))),
              rest: numberOf(sum(rows.filter((row) => !inLead.has(row)))),
            },
    };
  });
  const ends = columns.flatMap(({ parts }) =>
    parts
      ? [
          Math.max(parts.lead, 0) + Math.max(parts.rest, 0),
          Math.min(parts.lead, 0) + Math.min(parts.rest, 0),
        ]
      : [],
  );
  return {
    columns,
    scale: scaleOf(Math.min(0, ...ends), Math.max(0, ...ends), (value, top) =>
      axisText(value, top, currency),
    ),
    lead: lead && { key: lead.key, name: lead.name },
    rest:
      others.length === 0
        ? null
        : others.every(({ key }) => key === "none")
          ? t("session.cost-page.noAsset")
          : others.some(({ key }) => key === "none") || lead === null
            ? t("session.cost-page.otherSpend")
            : t("session.cost-page.otherAssets"),
  };
}

function axisText(value: number, top: boolean, currency: string) {
  const units = BigInt(Math.round(value * 10_000));
  const whole = moneyWriter(units % 10_000n === 0n ? 0 : 2);
  return top ? whole.own(units, currency) : whole.plain(units);
}

const moveKind = (change: bigint) =>
  change > 0n ? "more" : change < 0n ? "less" : "same";

function movesOf(
  { now, before, money, currency, dates }: Pages,
  { change, inCurrency }: { change: bigint; inCurrency: boolean },
  { assets, types }: { assets: readonly Group[]; types: readonly Group[] },
  compared: string,
  currencyName: string,
): NonNullable<CostPageView["moves"]> {
  const spoken = (name: string, from: bigint, to: bigint) => {
    const moved = to - from;
    const words = {
      name,
      amount: money.own(sizeOf(moved), currency),
      from: money.plain(from),
      to: money.plain(to),
    };
    if (moved === 0n)
      return t("session.cost-page.spokenSame", { name, to: words.to });
    return inCurrency
      ? t(
          moved > 0n
            ? "session.cost-page.spokenMoreIn"
            : "session.cost-page.spokenLessIn",
          { ...words, currency: currencyName },
        )
      : t(
          moved > 0n
            ? "session.cost-page.spokenMore"
            : "session.cost-page.spokenLess",
          words,
        );
  };
  const between = (from: bigint, to: bigint) =>
    t("session.cost-page.between", {
      from: money.plain(from),
      to: money.plain(to),
    });
  const totalStep = (key: string, name: string, units: bigint): CostStep => {
    const amount = money.own(units, currency);
    return {
      key,
      open: null,
      kind: "total",
      name,
      amount,
      between: null,
      from: 0,
      to: numberOf(units),
      spoken: `${name}, ${amount}`,
    };
  };
  let at = sum(before.own);
  const steps = [totalStep("before", compared, at)];
  for (const { key, open, name, now: to, before: from } of types) {
    const [was, is] = [sum(from), sum(to)];
    const start = at;
    at += is - was;
    steps.push({
      key,
      open,
      kind: moveKind(is - was),
      name,
      amount: money.own(is - was, currency, true),
      between: between(was, is),
      from: numberOf(start),
      to: numberOf(at),
      spoken: spoken(name, was, is),
    });
  }
  steps.push(totalStep("now", dates, sum(now.own)));
  const ends = steps.flatMap(({ from, to }) => [from, to]);
  const amount = money.own(sizeOf(change), currency);
  return {
    steps,
    scale: scaleOf(Math.min(0, ...ends), Math.max(0, ...ends), (value, top) =>
      axisText(value, top, currency),
    ),
    assets: assets
      .map(({ key, open, name, now: to, before: from }) => {
        const [was, is] = [sum(from), sum(to)];
        return {
          size: sizeOf(is - was),
          move: {
            key,
            open,
            name,
            earlier: money.plain(was),
            now: money.plain(is),
            between: between(was, is),
            change: money.plain(is - was, true),
            value: numberOf(is - was),
            spoken: spoken(name, was, is),
          },
        };
      })
      .sort((a, b) => Number(b.size - a.size))
      .map(({ move }) => move),
    more: inCurrency
      ? t("session.cost-page.costMoreIn", { currency: currencyName })
      : t("session.cost-page.costMore"),
    less: inCurrency
      ? t("session.cost-page.costLessIn", { currency: currencyName })
      : t("session.cost-page.costLess"),
    foot: inCurrency
      ? t("session.cost-page.explainsIn", { amount, currency: currencyName })
      : t("session.cost-page.explains", { amount }),
  };
}

/** One source record's charge, as a row. */
export interface CostCharge {
  id: string;
  date: string;
  text: string;
  kind: CostKindId;
  kindName: string;
  amount: string;
  /** `Parts, 8 Dec`, under the words where a row has no columns. */
  meta: string;
  /** Not counted, and what its total says instead. */
  note: string | null;
  excluded: boolean;
  to: CostTarget | null;
}

export interface CostChargeGroup {
  key: string;
  asset: string | null;
  workType: string;
  /** Null for charges made straight to an asset or cost centre. */
  job: { id: string; code: string; title: string | null } | null;
  subtotal: string;
  charges: CostCharge[];
}

export interface CostCharges {
  name: string;
  /** `Corrective, 1 to 28 Dec`. */
  title: string;
  dates: string;
  /** They are the earlier period's. Asking for those may still give these dates. */
  earlier: boolean;
  total: string;
  change: string | null;
  /** Shows the other period's charges; null where the two aren't compared. */
  other: { label: string; earlier: boolean } | null;
  groups: CostChargeGroup[];
  count: number;
  none: string | null;
}

/** The first charges of a long list, by group. */
export function costFirstCharges(
  groups: readonly CostChargeGroup[],
  most = COST_CHARGES,
): CostChargeGroup[] {
  let left = most;
  return groups.flatMap((group) => {
    if (left <= 0) return [];
    const charges = group.charges.slice(0, left);
    left -= charges.length;
    return [{ ...group, charges }];
  });
}

/** A group's asset and work type, without the one that was opened. */
export const costGroupText = (
  { asset, workType }: CostChargeGroup,
  by: CostOpen["by"],
): string =>
  [by === "asset" ? null : asset, by === "work_type" && asset ? null : workType]
    .filter(Boolean)
    .join(", ");

/** Why none of these has an amount. */
function noAmountText(rows: readonly MaintenanceCostPosting[]): string {
  const time = rows.filter(({ kind }) => kind === "labour").length;
  return time === 0
    ? t("session.cost-page.noPrice")
    : time === rows.length
      ? t("session.cost-page.noRate")
      : t("session.cost-page.gapColumn");
}

function chargeOf(
  row: MaintenanceCostPosting,
  { money, currency, answer }: Pages,
): CostCharge {
  const day = dayIn(answer.current.time_zone, new Date(row.at));
  const date = dayText(
    day,
    day.slice(0, 4) !== answer.dates.current.to.slice(0, 4),
  );
  const kindName = maintenanceCostKindLabel(row.kind) ?? row.kind;
  const excluded = isOtherCurrency(row);
  const unpriced = row.no_cost && !excluded;
  return {
    id: maintenanceCostPostingId(row),
    date,
    text:
      row.worked_ms !== undefined
        ? t("session.cost-page.worked", {
            name: row.name,
            hours: hoursText(row.worked_ms),
          })
        : row.source === "stock" && isReturn(row)
          ? t("session.cost-page.returned", { name: row.name })
          : row.name,
    kind: row.kind,
    kindName,
    amount: excluded
      ? money.other(amountOf(row), row.currency ?? currency)
      : unpriced
        ? ""
        : money.plain(amountOf(row)),
    meta: t(
      excluded
        ? "session.cost-page.chargeMetaOut"
        : "session.cost-page.chargeMeta",
      { kind: kindName, date },
    ),
    note: excluded
      ? t("session.cost-page.notInTotal")
      : unpriced
        ? noAmountText([row])
        : null,
    excluded,
    to: chargeTarget(row),
  };
}

const isIn = (open: CostOpen) => (row: MaintenanceCostPosting) => {
  switch (open.by) {
    case "asset":
      return assetKey(row) === open.key;
    case "work_type":
      return typeKey(row) === open.key;
    case "left_out":
      return isOtherCurrency(row);
    case "unpriced":
      return row.no_cost && !isOtherCurrency(row);
    case "all":
      return true;
  }
};

/** The charges behind what is open, by asset and job. */
export function costCharges(
  given: CostPageAnswer,
  place: CostPlace,
  open: CostOpen,
): CostCharges {
  const pages = pagesOf(given, place);
  const { answer } = pages;
  const { now, before, money, currency, jobs, comparable, compared } = pages;
  const switches = comparable.state === "given" && compared !== null;
  // What an earlier period leaves out can be opened without a comparison.
  const earlier =
    place.earlier &&
    compared !== null &&
    answer.previous !== null &&
    (switches || open.by === "left_out");
  const rows = (earlier ? before : now).all.filter(isIn(open));
  const mine = [...now.all, ...before.all].find(isIn(open));
  const name =
    open.by === "asset"
      ? open.key === null
        ? t("session.cost-page.noAsset")
        : mine
          ? assetName(mine.assets.at(-1))
          : t("session.cost-page.unknownPlace")
      : open.by === "work_type"
        ? typeName(open.key)
        : open.by === "left_out"
          ? t("session.cost-page.leftOutCharges")
          : open.by === "unpriced"
            ? answer.current.states_missing_rates
              ? t("session.cost-page.unpricedCharges")
              : t("session.cost-page.unpricedParts")
            : t("session.cost-page.allCharges");
  const dates = (earlier ? compared : null) ?? pages.dates;
  const counted = (of: readonly MaintenanceCostPosting[]) =>
    of.filter((row) => !isOtherCurrency(row));
  const own = counted(rows);
  /** What stands where there is no money to add up, rather than a zero. */
  const noSum = (of: readonly MaintenanceCostPosting[]) =>
    of.length === 0
      ? null
      : counted(of).length === 0
        ? t("session.cost-page.notInTotal")
        : counted(of).every((row) => row.no_cost)
          ? noAmountText(counted(of))
          : null;
  const groups = [
    ...groupBy(rows, (row) =>
      JSON.stringify([assetKey(row), row.work_order?.id ?? null, typeKey(row)]),
    ),
  ]
    .map(([key, of]) => ({ key, of, first: of[0] as MaintenanceCostPosting }))
    .sort(
      (a, b) =>
        Number(a.first.work_order === null) -
          Number(b.first.work_order === null) ||
        Number(sum(counted(b.of)) - sum(counted(a.of))) ||
        (a.key < b.key ? -1 : 1),
    );
  const moved =
    switches && !earlier && (open.by === "asset" || open.by === "work_type")
      ? {
          change: sum(own) - sum(counted(before.all.filter(isIn(open)))),
          inCurrency: comparable.inCurrency,
        }
      : null;
  return {
    name,
    title: t("session.cost-page.openedDates", { name, dates }),
    dates,
    earlier,
    total: noSum(rows) ?? money.own(sum(own), currency),
    change:
      moved && compared
        ? changeText(
            moved,
            money,
            currency,
            costCurrencyName(currency),
            compared,
          )
        : null,
    other:
      switches && compared
        ? {
            label: t("session.cost-page.showDates", {
              dates: earlier ? pages.dates : compared,
            }),
            earlier: !earlier,
          }
        : null,
    groups: groups.map(({ key, of, first }) => ({
      key,
      asset:
        first.assets.length > 0 || open.by !== "asset"
          ? assetName(first.assets.at(-1))
          : null,
      workType: typeName(typeKey(first)),
      job: first.work_order && {
        id: first.work_order.id,
        code: first.work_order.code,
        title: jobTitle(jobs.get(first.work_order.id)),
      },
      subtotal: noSum(of) ?? money.plain(sum(counted(of))),
      charges: of.map((row) => chargeOf(row, pages)),
    })),
    count: rows.length,
    none:
      rows.length === 0 ? t("session.cost-page.noCharges", { dates }) : null,
  };
}

export interface CostChoice {
  id: string;
  name: string;
}

/**
 * The assets and locations to narrow by: those the reader's own charges roll
 * up to, so a choice never says anything a charge here doesn't.
 */
export function costChoices(
  given: CostPageAnswer | null,
  place: Pick<CostPlace, "asset" | "location">,
): { assets: CostChoice[]; locations: CostChoice[] } {
  const answer = given && withoutUnsure(given);
  const rows = [
    ...(answer?.current.postings ?? []),
    ...(answer?.previous?.postings ?? []),
  ];
  const listed = (
    paths: readonly (readonly BacklogPlace[])[],
    chosen: string | null,
  ) => {
    const found = new Map(
      paths.flat().map((at) => [at.id, backlogAssetText(at)]),
    );
    if (chosen !== null && !found.has(chosen))
      found.set(chosen, t("session.cost-page.unknownPlace"));
    return [...found]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  };
  return {
    assets: listed(
      rows.map(({ assets }) => assets),
      place.asset,
    ),
    locations: listed(
      rows.map(({ locations }) => locations),
      place.location,
    ),
  };
}

/** The page as a file: the same figures, words and gaps, then every charge. */
export function costPageFile(
  answer: CostPageAnswer,
  place: CostPlace,
): { name: string; rows: string[][] } {
  const view = costPage(answer, place);
  const choices = costChoices(answer, place);
  const named = (list: readonly CostChoice[], id: string | null) =>
    list.find((each) => each.id === id)?.name ?? [];
  const filters = [
    named(choices.assets, place.asset),
    named(choices.locations, place.location),
  ].flat();
  const lines: string[][] = [
    [t("session.cost-page.fileFigure"), t("session.cost-page.fileValue")],
    [view.titleIn, view.total],
    [t("session.cost-page.fileDates"), view.asked.dates],
    ...(filters.length > 0
      ? [[t("session.cost-page.fileFilters"), filters.join(", ")]]
      : []),
    ...(view.change ? [[t("session.cost-page.fileChanged"), view.change]] : []),
    ...[...view.missing, ...view.leftOut].map(({ text }) => [
      t("session.cost-page.fileNote"),
      text,
    ]),
    // The foot may say it too.
    ...(view.withheld &&
    view.compared &&
    view.withheld !== view.change &&
    !view.foot.endsWith(view.withheld)
      ? [[t("session.cost-page.fileNote"), view.withheld]]
      : []),
    ...(view.foot ? [[t("session.cost-page.fileNote"), view.foot]] : []),
    [],
  ];
  const { columns } = view;
  const list = (name: string, row: CostRow) => [
    name,
    row.name,
    ...COST_COLUMNS.map((kind) => row.cells[kind].text),
    row.total.text,
    ...(columns.share ? [row.share ?? ""] : []),
    ...(columns.earlier ? [row.earlier ?? ""] : []),
    ...(columns.gap ? [row.gap ?? ""] : []),
  ];
  const byAsset = t("session.cost-page.byAsset");
  const byType = t("session.cost-page.byWorkType");
  lines.push(
    [
      t("session.cost-page.fileList"),
      t("session.cost-page.fileName"),
      ...COST_COLUMNS.map((kind) => maintenanceCostKindLabel(kind) ?? kind),
      columns.total,
      ...(columns.share ? [t("session.cost-page.share")] : []),
      ...(columns.earlier ? [columns.earlier] : []),
      ...(columns.gap ? [columns.gap] : []),
    ],
    list("", view.all),
    ...view.assets.map((row) => list(byAsset, row)),
    ...view.workTypes.map((row) => list(byType, row)),
    [],
  );
  if (view.moves) {
    const moved = view.moves;
    lines.push(
      [
        t("session.cost-page.fileList"),
        t("session.cost-page.fileName"),
        view.compared ?? "",
        view.dates,
        t("session.cost-page.fileChange"),
        t("session.cost-page.fileNote"),
      ],
      ...view.workTypes.flatMap((row) => {
        const step = moved.steps.find(({ key }) => key === row.key);
        return step
          ? [
              [
                byType,
                row.name,
                row.earlier ?? "",
                row.total.text,
                step.amount,
                step.spoken,
              ],
            ]
          : [];
      }),
      ...moved.assets.map((row) => [
        byAsset,
        row.name,
        row.earlier,
        row.now,
        row.change,
        row.spoken,
      ]),
      [],
    );
  }
  lines.push([
    t("session.cost-page.fileDates"),
    t("session.cost-page.fileDate"),
    t("session.cost-page.fileItem"),
    t("session.cost-page.fileKind"),
    t("session.cost-page.fileAmount"),
    t("session.cost-page.fileCurrency"),
    t("session.cost-page.fileNote"),
    t("session.cost-page.fileAsset"),
    t("session.cost-page.fileType"),
    t("session.cost-page.fileJob"),
  ]);
  const periods = view.moves ? [false, true] : [false];
  for (const earlier of periods) {
    const opened = costCharges(answer, { ...place, earlier }, { by: "all" });
    for (const group of opened.groups)
      for (const charge of group.charges) {
        const of = (earlier ? answer.previous : answer.current)?.postings.find(
          (row) => maintenanceCostPostingId(row) === charge.id,
        );
        lines.push([
          (earlier ? view.asked.compared : null) ?? view.asked.dates,
          charge.date,
          charge.text,
          charge.kindName,
          charge.amount,
          of?.currency ?? view.currency,
          charge.note ?? "",
          group.asset ?? "",
          group.workType,
          group.job
            ? [group.job.code, group.job.title].filter(Boolean).join(" ")
            : "",
        ]);
      }
  }
  const { from, to } = answer.dates.current;
  return { name: t("session.cost-page.file", { from, to }), rows: lines };
}
