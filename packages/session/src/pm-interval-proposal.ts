// Hum's proposal to change a PM's interval (#526; PM rule 14, AI rules 1 to
// 11). The model chooses only numbers and the refs of the records Hum gave
// it; Hum checks the choice against those records and writes every word a
// person reads from the catalog, so nothing the model wrote reaches a reader,
// the audit trail or a PM. Shared by the server (sweep, API and audit trail),
// web and phone.

import { currentLocale, type Locale } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import { isObject } from "./parse.ts";

export type IntervalDirection = "shorter" | "longer";

/** From and to for each trigger that changes; null when it doesn't. */
export interface IntervalChange {
  from_interval_days: number | null;
  to_interval_days: number | null;
  from_meter_interval: number | null;
  to_meter_interval: number | null;
}

/** The meter a meter or combined PM runs on. */
export interface IntervalMeter {
  name: string;
  unit: string;
  kind: "hours" | "counter";
}

/**
 * The change as an answer carries it: each trigger's pair both set and
 * different, or both null, with at least one trigger changed. Null otherwise.
 */
export function readIntervalChange(
  raw: Record<string, unknown>,
): IntervalChange | null {
  const pair = (from: unknown, to: unknown, whole: boolean) => {
    if (from === null && to === null) return { from, to };
    const fits = (n: unknown): n is number =>
      typeof n === "number" &&
      (whole ? Number.isInteger(n) : Number.isFinite(n)) &&
      n > 0;
    return fits(from) && fits(to) && from !== to ? { from, to } : null;
  };
  const days = pair(raw.from_interval_days, raw.to_interval_days, true);
  const meter = pair(raw.from_meter_interval, raw.to_meter_interval, false);
  if (!days || !meter || (days.to === null && meter.to === null)) return null;
  return {
    from_interval_days: days.from,
    to_interval_days: days.to,
    from_meter_interval: meter.from,
    to_meter_interval: meter.to,
  };
}

export function readIntervalMeter(raw: unknown): IntervalMeter | null {
  if (
    !isObject(raw) ||
    typeof raw.name !== "string" ||
    typeof raw.unit !== "string" ||
    (raw.kind !== "hours" && raw.kind !== "counter")
  )
    return null;
  return { name: raw.name, unit: raw.unit, kind: raw.kind };
}

/** One work order a check or reading result came from. */
interface EvidenceResultOf {
  work_order_id: string;
  code: string | null;
  /** The work order's completion day, `YYYY-MM-DD`, at the site. */
  on: string;
}

export interface IntervalEvidenceCheck {
  title: string;
  section: string | null;
  /**
   * Cycles where the check failed, of `total` cycles it was answered in. The
   * words count failures against every cycle looked at (`cycles`).
   */
  bad: number;
  total: number;
  /** Newest first. */
  results: (EvidenceResultOf & { outcome: "pass" | "fail" })[];
}

export interface IntervalEvidenceReading {
  title: string;
  unit: string | null;
  min: number | null;
  max: number | null;
  /** Readings outside the limits shown: the newest step's. */
  bad: number;
  /** Newest first. */
  results: (Omit<EvidenceResultOf, "on"> & {
    on: string | null;
    value: number | null;
    outside: boolean;
  })[];
}

export interface IntervalEvidenceWorkOrder {
  id: string;
  code: string | null;
  title: string;
  /** The day it was reported, `YYYY-MM-DD`, at the site. */
  reported_on: string;
  /** The close-out's picked problem, when it has one. */
  problem: string | null;
}

/** What a proposal rests on, built by the server from records (`evidence`). */
export interface IntervalEvidence {
  /** Completed cycles looked at. */
  cycles: number;
  /** The first day of the period looked at, `YYYY-MM-DD`. */
  since: string;
  /** The last cycle's completion day, `YYYY-MM-DD`. */
  until: string;
  asset: { id: string; name: string; code: string | null };
  meter: IntervalMeter | null;
  check: IntervalEvidenceCheck | null;
  reading: IntervalEvidenceReading | null;
  /** The Breakdown work orders cited, of those on the asset reported in the period. */
  work_orders: IntervalEvidenceWorkOrder[];
  /** How many Breakdown work orders the asset had in the period. */
  breakdowns: number;
}

/** The records a proposal cites: each check result, reading and work order. */
export function intervalEvidenceCount(evidence: IntervalEvidence): number {
  return (
    (evidence.check?.results.length ?? 0) +
    (evidence.reading?.results.length ?? 0) +
    evidence.work_orders.length
  );
}

/** A waiting proposal as `GET …/pms/:id/interval-proposal` answers it. */
export interface IntervalProposalView extends IntervalChange {
  id: string;
  pm_id: string;
  direction: IntervalDirection;
  evidence: IntervalEvidence;
  evidence_count: number;
  visits_saved: number | null;
  /** When Hum proposed it, and the site's time zone its day is told in. */
  proposed_at: string;
  time_zone: string;
  /** The PM version it is based on, now current, and the one approving makes. */
  version: number;
  next_version: number;
  may_decide: boolean;
}

/** Most cycles Hum looks at, and fewest it needs. */
export const INTERVAL_LOOK_CYCLES = 4;
export const INTERVAL_MIN_CYCLES = 3;

/** What Hum knows about the records it sent, to test an answer against. */
export interface IntervalFacts {
  interval_days: number | null;
  lead_days: number | null;
  meter_interval: number | null;
  /** Average meter use a day, or null without a usable average. */
  average_per_day: number | null;
  /** Completed cycles looked at. */
  cycles: number;
  /**
   * Each ref sent, with how many of its results were bad, of `total` cycles
   * it has a result in.
   */
  checks: ReadonlyMap<string, { bad: number; total: number }>;
  readings: ReadonlyMap<string, { bad: number; total: number }>;
  work_orders: ReadonlySet<string>;
  /**
   * A failed step, a reading outside its limits or a Breakdown work order in
   * the cycles, safety steps included though they were never sent.
   */
  anything_bad: boolean;
}

export interface IntervalAnswer {
  interval_days: number | null;
  meter_interval: number | null;
  check: string | null;
  reading: string | null;
  work_orders: string[];
}

/** An answer that passed every test: what to save. */
export interface IntervalVerdict {
  answer: IntervalAnswer;
  change: IntervalChange;
  direction: IntervalDirection;
  visits_saved: number | null;
}

const ANSWER_KEYS = new Set([
  "interval_days",
  "meter_interval",
  "check",
  "reading",
  "work_orders",
]);

/**
 * The model's answer, parsed strictly: `{ "proposal": null }` or one
 * proposal. Null for no proposal, and for anything Hum can't use: an unknown
 * key, an unknown or repeated ref, a trigger the PM doesn't have, an
 * unchanged value, or a choice its records don't support.
 */
export function judgeIntervalAnswer(
  body: unknown,
  facts: IntervalFacts,
): IntervalVerdict | null {
  const answer = parseIntervalAnswer(body, facts);
  if (!answer) return null;
  const change: IntervalChange = {
    from_interval_days: null,
    to_interval_days: null,
    from_meter_interval: null,
    to_meter_interval: null,
  };
  const directions = new Set<IntervalDirection>();
  if (answer.interval_days !== null && facts.interval_days !== null) {
    if (!withinBounds(facts.interval_days, answer.interval_days)) return null;
    if (facts.lead_days !== null && answer.interval_days <= facts.lead_days)
      return null;
    change.from_interval_days = facts.interval_days;
    change.to_interval_days = answer.interval_days;
    directions.add(
      answer.interval_days < facts.interval_days ? "shorter" : "longer",
    );
  }
  if (answer.meter_interval !== null && facts.meter_interval !== null) {
    if (!withinBounds(facts.meter_interval, answer.meter_interval)) return null;
    change.from_meter_interval = facts.meter_interval;
    change.to_meter_interval = answer.meter_interval;
    directions.add(
      answer.meter_interval < facts.meter_interval ? "shorter" : "longer",
    );
  }
  const [direction] = directions;
  if (directions.size !== 1 || !direction) return null;

  const check = answer.check === null ? null : facts.checks.get(answer.check);
  const reading =
    answer.reading === null ? null : facts.readings.get(answer.reading);
  const cited = [check, reading].filter((ref) => ref != null);

  if (direction === "shorter") {
    const bad =
      cited.reduce((sum, ref) => sum + ref.bad, 0) + answer.work_orders.length;
    if (bad < 2 || cited.some((ref) => ref.bad === 0)) return null;
    if (facts.average_per_day !== null && facts.average_per_day > 0) {
      const now = visitsAYear(
        facts.interval_days,
        facts.meter_interval,
        facts.average_per_day,
      );
      const then = visitsAYear(
        change.to_interval_days ?? facts.interval_days,
        change.to_meter_interval ?? facts.meter_interval,
        facts.average_per_day,
      );
      if (now === null || then === null || then <= now) return null;
    }
    return { answer, change, direction, visits_saved: null };
  }

  if (answer.work_orders.length > 0 || cited.length === 0) return null;
  if (cited.some((ref) => ref.total < facts.cycles)) return null;
  if (cited.some((ref) => ref.bad > 0) || facts.anything_bad) return null;
  const saved = visitsSaved(facts, change);
  if (saved === null || saved < 1) return null;
  return { answer, change, direction, visits_saved: saved };
}

function parseIntervalAnswer(
  body: unknown,
  facts: IntervalFacts,
): IntervalAnswer | null {
  if (!isObject(body) || Object.keys(body).join() !== "proposal") return null;
  const raw = body.proposal;
  if (!isObject(raw)) return null;
  const keys = Object.keys(raw);
  if (keys.some((key) => !ANSWER_KEYS.has(key))) return null;
  if (!("check" in raw && "reading" in raw && "work_orders" in raw))
    return null;

  const days = raw.interval_days ?? null;
  const meter = raw.meter_interval ?? null;
  if (days === null && meter === null) return null;
  if (days !== null) {
    if (facts.interval_days === null) return null;
    if (typeof days !== "number" || !Number.isInteger(days) || days <= 0)
      return null;
    if (days === facts.interval_days) return null;
  }
  if (meter !== null) {
    if (facts.meter_interval === null) return null;
    if (typeof meter !== "number" || !Number.isFinite(meter) || meter <= 0)
      return null;
    if (meter === facts.meter_interval) return null;
  }

  const ref = (value: unknown, known: { has(ref: string): boolean }) =>
    value === null || (typeof value === "string" && known.has(value));
  if (!ref(raw.check, facts.checks) || !ref(raw.reading, facts.readings))
    return null;
  const orders = raw.work_orders;
  if (!Array.isArray(orders)) return null;
  if (orders.some((o) => typeof o !== "string" || !facts.work_orders.has(o)))
    return null;
  if (new Set(orders).size !== orders.length) return null;

  return {
    interval_days: days,
    meter_interval: meter,
    check: raw.check as string | null,
    reading: raw.reading as string | null,
    work_orders: orders as string[],
  };
}

/** From half to double the current interval. */
function withinBounds(from: number, to: number): boolean {
  return to >= from / 2 && to <= from * 2;
}

/** Visits a year at an interval: whichever trigger comes first. */
function visitsAYear(
  days: number | null,
  meter: number | null,
  averagePerDay: number | null,
): number | null {
  const byTime = days === null ? 0 : 365 / days;
  if (meter === null) return byTime;
  if (averagePerDay === null || averagePerDay <= 0)
    return days === null ? null : byTime;
  return Math.max(byTime, (365 * averagePerDay) / meter);
}

/**
 * Visits a longer interval saves a year, rounded; null without a usable
 * meter average when the meter trigger changes.
 */
export function visitsSaved(
  facts: Pick<
    IntervalFacts,
    "interval_days" | "meter_interval" | "average_per_day"
  >,
  change: IntervalChange,
): number | null {
  const usable = facts.average_per_day !== null && facts.average_per_day > 0;
  if (change.to_meter_interval !== null && !usable) return null;
  const before = visitsAYear(
    facts.interval_days,
    facts.meter_interval,
    facts.average_per_day,
  );
  const after = visitsAYear(
    change.to_interval_days ?? facts.interval_days,
    change.to_meter_interval ?? facts.meter_interval,
    facts.average_per_day,
  );
  if (before === null || after === null) return null;
  return Math.round(before - after);
}

const FORMAT_LOCALE: Record<Locale, string> = { en: "en-GB", pseudo: "en-GB" };

export const formatLocale = () => FORMAT_LOCALE[currentLocale()];

/** `2,000`, `1,500.5`. */
export function intervalNumber(value: number): string {
  return new Intl.NumberFormat(formatLocale(), {
    maximumFractionDigits: 2,
  }).format(value);
}

/**
 * `12 Dec 2026`, from `YYYY-MM-DD` or a timestamp, in `timeZone`; with
 * `weekday`, `Sat 12 Dec 2026`. The weekday is formatted alone because some
 * engines put a comma after it.
 */
export function intervalDay(
  day: string,
  { year = true, weekday = false, timeZone = "UTC" } = {},
): string {
  const dated = /^\d{4}-\d{2}-\d{2}$/.test(day);
  const at = dated ? new Date(`${day}T12:00:00Z`) : new Date(day);
  const format = (parts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(formatLocale(), {
      timeZone: dated ? "UTC" : timeZone,
      ...parts,
    }).format(at);
  const date = format({
    day: "numeric",
    month: "short",
    ...(year && { year: "numeric" }),
  });
  return weekday ? `${format({ weekday: "short" })} ${date}` : date;
}

/** `14:05`, from a timestamp, in `timeZone`. */
export function intervalTime(at: string, timeZone: string): string {
  return new Intl.DateTimeFormat(formatLocale(), {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(at));
}

/** `62, 58 and 55`: the catalog's list, since Hermes has no Intl.ListFormat. */
export function intervalList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2)
    return t("session.pm-interval-proposal.listTwo", {
      first: items[0] ?? "",
      second: items[1] ?? "",
    });
  return t("session.pm-interval-proposal.listMany", {
    rest: items.slice(0, -1).join(t("session.pm-interval-proposal.listJoin")),
    last: items.at(-1) ?? "",
  });
}

/** `Every 90 days`, or `every 90 days` inside a sentence. */
function everyDays(days: number, start: boolean): string {
  return start
    ? t("session.pm-interval-proposal.everyDays", { count: days })
    : t("session.pm-interval-proposal.everyDaysInside", { count: days });
}

/** `Every 2,000 run hours`, or `every 2,000 run hours` inside a sentence. */
function everyMeter(
  value: number,
  meter: IntervalMeter | null,
  start: boolean,
): string {
  const shown = intervalNumber(value);
  if (meter?.kind === "hours")
    return start
      ? t("session.pm-interval-proposal.everyRunHours", {
          count: value,
          value: shown,
        })
      : t("session.pm-interval-proposal.everyRunHoursInside", {
          count: value,
          value: shown,
        });
  const unit = meter?.unit ?? "";
  return start
    ? t("session.pm-interval-proposal.everyUnit", { value: shown, unit })
    : t("session.pm-interval-proposal.everyUnitInside", { value: shown, unit });
}

/** One side of the change: only the triggers that change, both when both do. */
function intervalSide(
  days: number | null,
  meter: number | null,
  unit: IntervalMeter | null,
  start: boolean,
): string {
  if (days !== null && meter !== null)
    return t("session.pm-interval-proposal.bothTriggers", {
      time: everyDays(days, start),
      meter: everyMeter(meter, unit, false),
    });
  if (days !== null) return everyDays(days, start);
  return everyMeter(meter ?? 0, unit, start);
}

/** Both sides in words: `Every 90 days`, or `every 90 days` inside a sentence. */
export function intervalSides(
  change: IntervalChange,
  meter: IntervalMeter | null,
  { inside }: { inside: boolean },
): { from: string; to: string } {
  return {
    from: intervalSide(
      change.from_interval_days,
      change.from_meter_interval,
      meter,
      !inside,
    ),
    to: intervalSide(
      change.to_interval_days,
      change.to_meter_interval,
      meter,
      !inside,
    ),
  };
}

/** `Every 90 days → Every 60 days`, naming only the triggers that change. */
export function intervalLine(
  change: IntervalChange,
  meter: IntervalMeter | null,
): string {
  return t(
    "session.pm-interval-proposal.intervalLine",
    intervalSides(change, meter, { inside: false }),
  );
}

/** What a screen reader hears: `Every 90 days now, every 60 days proposed`. */
export function intervalSpoken(
  change: IntervalChange,
  meter: IntervalMeter | null,
): string {
  return t("session.pm-interval-proposal.intervalSpoken", {
    from: intervalSide(
      change.from_interval_days,
      change.from_meter_interval,
      meter,
      true,
    ),
    to: intervalSide(
      change.to_interval_days,
      change.to_meter_interval,
      meter,
      false,
    ),
  });
}

/** `every 90 days → every 60 days`, inside a sentence (version history). */
export function intervalChangeInside(
  change: IntervalChange,
  meter: IntervalMeter | null,
): string {
  return t(
    "session.pm-interval-proposal.intervalLine",
    intervalSides(change, meter, { inside: true }),
  );
}

/** `Proposal from Hum · 12 Dec 2026`. */
export function intervalProposalHead(proposedAt: string, timeZone: string) {
  return t("session.pm-interval-proposal.head", {
    day: intervalDay(proposedAt, { timeZone }),
  });
}

function checkName(check: IntervalEvidenceCheck): string {
  return check.section
    ? t("session.pm-interval-proposal.sectionTitle", {
        section: check.section,
        title: check.title,
      })
    : check.title;
}

/**
 * The words quoted for the Breakdown work orders: the first one's, and
 * whether every order says the same, so a quote is never put on them all
 * when they differ.
 */
function quoteOf(
  orders: readonly IntervalEvidenceWorkOrder[],
  words: (order: IntervalEvidenceWorkOrder) => string | null,
): { quote: string; all: boolean } | null {
  const quote = orders.map(words).find((said) => said);
  if (!quote) return null;
  return { quote, all: orders.every((order) => words(order) === quote) };
}

/** The asset as rows name it: its code, else its name. */
function assetName(evidence: IntervalEvidence): string {
  return evidence.asset.code ?? evidence.asset.name;
}

/**
 * The why, in full, worked out from the evidence: `Why: the inlet filter
 * check failed on 3 of the last 4 cycles, and 2 Breakdown work orders between
 * cycles named “Inlet filter clogged”. A shorter interval would reach it
 * before it fails again.`
 */
export function intervalWhy(
  proposal: Pick<
    IntervalProposalView,
    "direction" | "evidence" | "visits_saved"
  >,
): string {
  const { evidence } = proposal;
  const parts: string[] = [];
  const { check, reading } = evidence;
  if (proposal.direction === "shorter") {
    if (check)
      parts.push(
        t("session.pm-interval-proposal.why.checkFailed", {
          check: checkName(check),
          bad: check.bad,
          total: evidence.cycles,
        }),
      );
    if (reading)
      parts.push(
        t("session.pm-interval-proposal.why.readingOutside", {
          reading: reading.title,
          bad: reading.bad,
          total: reading.results.length,
        }),
      );
    const orders = evidence.work_orders;
    const quoted = quoteOf(orders, (order) => order.problem);
    if (orders.length > 0)
      parts.push(
        !quoted
          ? t("session.pm-interval-proposal.why.breakdowns", {
              count: orders.length,
            })
          : quoted.all
            ? t("session.pm-interval-proposal.why.breakdownsNamed", {
                count: orders.length,
                quote: quoted.quote,
              })
            : t("session.pm-interval-proposal.why.breakdownsSuchAs", {
                count: orders.length,
                quote: quoted.quote,
              }),
      );
    return t("session.pm-interval-proposal.why.shorter", {
      reasons: intervalList(parts),
    });
  }
  if (check)
    parts.push(
      t("session.pm-interval-proposal.why.checkPassed", {
        check: checkName(check),
        total: evidence.cycles,
      }),
    );
  if (reading)
    parts.push(
      t("session.pm-interval-proposal.why.readingWithin", {
        reading: reading.title,
        count: reading.results.length,
      }),
    );
  parts.push(
    t("session.pm-interval-proposal.why.noBreakdown", {
      asset: assetName(evidence),
    }),
  );
  return t("session.pm-interval-proposal.why.longer", {
    reasons: intervalList(parts),
    count: proposal.visits_saved ?? 0,
  });
}

/** `Evidence Hum used · 9 records`. */
export function intervalEvidenceHead(count: number): string {
  return t("session.pm-interval-proposal.evidenceHead", { count });
}

export interface IntervalEvidenceRow {
  kind: "check" | "reading" | "work_orders";
  label: string;
  line: string;
  /** The records the row opens, newest first. */
  records: { id: string; code: string | null }[];
  /** Ids shown as chips: up to four, else three and `more`. */
  chips: { id: string; code: string | null }[];
  more: string | null;
  /** `Open 3 readings`, where a row names its count. */
  open: string | null;
}

function chipsOf(records: { id: string; code: string | null }[]) {
  if (records.length <= 4) return { chips: records, more: null };
  return {
    chips: records.slice(0, 3),
    more: t("session.pm-interval-proposal.more", {
      count: records.length - 3,
    }),
  };
}

/** `limit 50 mbar`, `limits 2.0–11.0 mm/s`, `at least 3 bar`. */
function limitsOf(reading: IntervalEvidenceReading): string | null {
  const unit = reading.unit ? ` ${reading.unit}` : "";
  const { min, max } = reading;
  if (min !== null && max !== null)
    return t("session.pm-interval-proposal.limits", {
      min: intervalNumber(min),
      max: intervalNumber(max),
      unit,
    });
  if (max !== null)
    return t("session.pm-interval-proposal.limitMax", {
      max: intervalNumber(max),
      unit,
    });
  if (min !== null)
    return t("session.pm-interval-proposal.limitMin", {
      min: intervalNumber(min),
      unit,
    });
  return null;
}

/**
 * The evidence rows as DESIGN.md words them, up to three; a kind with no
 * records has no row, except work orders when the asset had none in the
 * period, which says so.
 */
export function intervalEvidenceRows(
  evidence: IntervalEvidence,
): IntervalEvidenceRow[] {
  const rows: IntervalEvidenceRow[] = [];
  const { check, reading } = evidence;
  if (check) {
    const records = check.results.map((r) => ({
      id: r.work_order_id,
      code: r.code,
    }));
    rows.push({
      kind: "check",
      label: t("session.pm-interval-proposal.row.checks"),
      line:
        check.bad > 0
          ? t("session.pm-interval-proposal.row.checkFailed", {
              check: checkName(check),
              bad: check.bad,
              total: evidence.cycles,
            })
          : t("session.pm-interval-proposal.row.checkPassed", {
              check: checkName(check),
              total: evidence.cycles,
            }),
      records,
      ...chipsOf(records),
      open: null,
    });
  }
  if (reading) {
    const records = reading.results.map((r) => ({
      id: r.work_order_id,
      code: r.code,
    }));
    const unit = reading.unit ? ` ${reading.unit}` : "";
    const values = t("session.pm-interval-proposal.row.values", {
      values: intervalList(
        reading.results.map((r) =>
          r.value === null
            ? t("session.pm-interval-proposal.readings.unavailable")
            : intervalNumber(r.value),
        ),
      ),
      unit,
    });
    const days = intervalList(
      reading.results.map((r) =>
        r.on === null
          ? t("session.pm-interval-proposal.readings.unavailable")
          : intervalDay(r.on, { year: false }),
      ),
    );
    const limits = limitsOf(reading);
    const line = t("session.pm-interval-proposal.row.reading", {
      reading: reading.title,
      values,
      days,
    });
    rows.push({
      kind: "reading",
      label: t("session.pm-interval-proposal.row.readings"),
      line: limits
        ? t("session.pm-interval-proposal.row.withLimits", { line, limits })
        : line,
      records,
      ...chipsOf(records),
      open: t("session.pm-interval-proposal.row.openReadings", {
        count: records.length,
      }),
    });
  }
  const orders = evidence.work_orders;
  const records = orders.map((o) => ({ id: o.id, code: o.code }));
  const quoted =
    quoteOf(orders, (o) => o.problem) ?? quoteOf(orders, (o) => o.title);
  if (!quoted && evidence.breakdowns > 0) return rows;
  rows.push({
    kind: "work_orders",
    label: t("session.pm-interval-proposal.row.workOrders"),
    line: !quoted
      ? t("session.pm-interval-proposal.row.noBreakdown", {
          asset: assetName(evidence),
          day: intervalDay(evidence.since),
        })
      : quoted.all
        ? t("session.pm-interval-proposal.row.breakdowns", {
            count: orders.length,
            quote: quoted.quote,
          })
        : t("session.pm-interval-proposal.row.breakdownsSuchAs", {
            count: orders.length,
            quote: quoted.quote,
          }),
    records,
    ...chipsOf(records),
    open: null,
  });
  return rows;
}

/** The foot, for someone who may decide. */
export function intervalProposalFoot(): string {
  return t("session.pm-interval-proposal.foot");
}

/**
 * The version history note on the version an approval made: `Interval every
 * 90 days → every 60 days. Proposal from Hum, approved by Priya Nair. 9
 * evidence records kept.`
 */
export function intervalVersionNote(
  change: IntervalChange,
  meter: IntervalMeter | null,
  approvedBy: string,
  evidenceCount: number,
): string {
  return t("session.pm-interval-proposal.versionNote", {
    change: intervalChangeInside(change, meter),
    name: approvedBy,
    count: evidenceCount,
  });
}
