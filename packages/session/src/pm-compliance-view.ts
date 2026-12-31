import {
  PM_COUNTED_OUTCOMES,
  PM_OUTCOMES,
  type PmComplianceAsset,
  type PmComplianceCrew,
  type PmComplianceCycle,
  type PmComplianceLocation,
  type PmComplianceOffPeriod,
  type PmCompliancePeriod,
  type PmCompliancePerson,
  type PmComplianceReport,
  type PmComplianceState,
  type PmComplianceSwitchedOff,
  type PmComplianceTotals,
} from "./pm-compliance.ts";
import type { PmComplianceComparison } from "./pm-compliance-comparison.ts";
import type { PmCycleOutcome } from "./pm-schedule.ts";

/** The API's own sentences for `How this is counted`, shown as they come. */
export interface PmComplianceDefinition {
  metric: string;
  /** Null when the site has no target, or for a part of the site. */
  target: string | null;
  route: string;
}

/** `GET /pm-compliance`: the report without its cycles. */
export type PmComplianceAnswer = Omit<
  PmComplianceReport,
  "cycles" | "locations" | "plans"
> & {
  /** Filtered to part of the site: `site` holds that part, never judged. */
  scope?: "subset";
  assets_with_cycles: number;
  /** Older cached reports predate the optional timeline, breakdowns and comparison. */
  periods?: PmCompliancePeriod[];
  comparison?: PmComplianceComparison;
  locations?: PmComplianceReport["locations"];
  plans?: PmComplianceReport["plans"];
  definition: PmComplianceDefinition;
};

/** `GET /pm-compliance/cycles`: the cycles behind one number. */
export interface PmComplianceCyclesAnswer {
  range: PmComplianceReport["range"];
  definition: PmComplianceDefinition;
  /** The site's target when these were read; a part of the site, or an older cached answer, lacks it. */
  target?: number | null;
  cycles: PmComplianceCycle[];
}

type Json = Record<string, unknown>;

function bad(what: string): never {
  throw new Error(`pm compliance: ${what}`);
}

function obj(value: unknown, what: string): Json {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Json)
    : bad(what);
}

function list(value: unknown, what: string): unknown[] {
  return Array.isArray(value) ? value : bad(what);
}

function str(value: unknown, what: string): string {
  return typeof value === "string" ? value : bad(what);
}

function num(value: unknown, what: string): number {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : bad(what);
}

function bool(value: unknown, what: string): boolean {
  return typeof value === "boolean" ? value : bad(what);
}

function orNull<T>(
  read: (value: unknown, what: string) => T,
): (value: unknown, what: string) => T | null {
  return (value, what) => (value === null ? null : read(value, what));
}

const optStr = orNull(str);
const optNum = orNull(num);

function oneOf<T extends string>(
  values: readonly T[],
): (value: unknown, what: string) => T {
  return (value, what) => values.find((v) => v === value) ?? bad(what);
}

const outcome = oneOf(PM_OUTCOMES);
const state = oneOf<PmComplianceState>([
  "no_target_set",
  "no_data",
  "on_target",
  "below_target",
]);
const scopeOf = oneOf(["subset"] as const);
const kind = oneOf(["asset", "route"] as const);
const mode = oneOf(["fixed", "floating"] as const);

function range(value: unknown): PmComplianceReport["range"] {
  const r = obj(value, "range");
  return {
    from: str(r.from, "range.from"),
    to: str(r.to, "range.to"),
    today: str(r.today, "range.today"),
  };
}

function definition(value: unknown): PmComplianceDefinition {
  const d = obj(value, "definition");
  return {
    metric: str(d.metric, "definition.metric"),
    target: optStr(d.target, "definition.target"),
    route: str(d.route, "definition.route"),
  };
}

function location(value: unknown): PmComplianceLocation {
  const l = obj(value, "location");
  return {
    id: str(l.id, "location.id"),
    name: str(l.name, "location.name"),
    ...(l.code === undefined ? {} : { code: str(l.code, "location.code") }),
  };
}

const optLocation = orNull(location);

function asset(value: unknown): PmComplianceAsset {
  const a = obj(value, "asset");
  return {
    id: str(a.id, "asset.id"),
    name: str(a.name, "asset.name"),
    code: optStr(a.code, "asset.code"),
    ...(a.location === undefined
      ? {}
      : { location: optLocation(a.location, "asset.location") }),
  };
}

function crew(value: unknown): PmComplianceCrew {
  const c = obj(value, "crew");
  return { id: str(c.id, "crew.id"), name: str(c.name, "crew.name") };
}

function person(value: unknown): PmCompliancePerson {
  const p = obj(value, "person");
  return { name: str(p.name, "person.name"), role: optStr(p.role, "role") };
}

function pm(value: unknown): PmComplianceCycle["pm"] {
  const p = obj(value, "pm");
  return {
    id: str(p.id, "pm.id"),
    number: str(p.number, "pm.number"),
    name: str(p.name, "pm.name"),
    kind: kind(p.kind, "pm.kind"),
    mode: mode(p.mode, "pm.mode"),
  };
}

export function parsePmComplianceCycle(value: unknown): PmComplianceCycle {
  const c = obj(value, "cycle");
  const order = c.work_order === null ? null : obj(c.work_order, "work_order");
  return {
    pm: pm(c.pm),
    asset: asset(c.asset),
    crew: c.crew === null ? null : crew(c.crew),
    cycle: num(c.cycle, "cycle.cycle"),
    due_on: optStr(c.due_on, "cycle.due_on"),
    due_reading: optNum(c.due_reading, "cycle.due_reading"),
    on: str(c.on, "cycle.on"),
    outcome: outcome(c.outcome, "cycle.outcome"),
    still_open: bool(c.still_open, "cycle.still_open"),
    work_order: order && {
      id: str(order.id, "work_order.id"),
      number: str(order.number, "work_order.number"),
    },
    done_on: optStr(c.done_on, "cycle.done_on"),
    window_closed_on: optStr(c.window_closed_on, "cycle.window_closed_on"),
    days_after_window: optNum(c.days_after_window, "cycle.days_after_window"),
    ...(c.imported !== undefined && {
      imported: c.imported === null ? null : bool(c.imported, "cycle.imported"),
    }),
    reason: optStr(c.reason, "cycle.reason"),
    by: c.by === null ? null : person(c.by),
    at: optStr(c.at, "cycle.at"),
  };
}

function totals(value: Json): PmComplianceTotals {
  const counts = obj(value.counts, "counts");
  const shares = obj(value.shares, "shares");
  return {
    due: num(value.due, "due"),
    left_out: num(value.left_out, "left_out"),
    rate: optNum(value.rate, "rate"),
    counts: Object.fromEntries(
      PM_OUTCOMES.map((o) => [o, num(counts[o], `counts.${o}`)]),
    ) as PmComplianceTotals["counts"],
    shares: Object.fromEntries(
      PM_COUNTED_OUTCOMES.map((o) => [o, optNum(shares[o], `shares.${o}`)]),
    ) as PmComplianceTotals["shares"],
  };
}

function period(value: unknown): PmComplianceOffPeriod {
  const p = obj(value, "period");
  return {
    from: str(p.from, "period.from"),
    to: optStr(p.to, "period.to"),
    at: str(p.at, "period.at"),
    by: p.by === null ? null : person(p.by),
    reason: optStr(p.reason, "period.reason"),
    imported: bool(p.imported, "period.imported"),
    cycles: list(p.cycles, "period.cycles").map(parsePmComplianceCycle),
  };
}

function switchedOff(value: unknown): PmComplianceSwitchedOff {
  const s = obj(value, "switched_off.list");
  return {
    pm: pm(s.pm),
    asset: s.asset === null ? null : asset(s.asset),
    cycles: num(s.cycles, "switched_off.cycles"),
    periods: list(s.periods, "periods").map(period),
  };
}

function scoredPeriod(value: unknown): PmCompliancePeriod {
  // i18n-ignore: a field path in a parse error for developers
  const p = obj(value, "periods[]");
  return {
    from: str(p.from, "period.from"),
    to: str(p.to, "period.to"),
    due: num(p.due, "period.due"),
    on_time: num(p.on_time, "period.on_time"),
  };
}

function comparison(value: unknown): PmComplianceComparison {
  const c = obj(value, "comparison");
  const previous = obj(c.previous, "comparison.previous");
  const trend = obj(c.trend, "comparison.trend");
  return {
    previous: {
      ...scoredPeriod(previous),
      left_out: num(previous.left_out, "comparison.left_out"),
      ...(previous.until !== undefined && {
        until: optStr(previous.until, "comparison.until"),
      }),
    },
    recorded_from: optStr(c.recorded_from, "comparison.recorded_from"),
    trend: {
      current: list(trend.current, "trend.current").map(scoredPeriod),
      previous: list(trend.previous, "trend.previous").map(scoredPeriod),
    },
  };
}

/** `GET /pm-compliance`, checked once where it arrives. Throws on any other shape. */
export function parsePmComplianceAnswer(body: unknown): PmComplianceAnswer {
  const b = obj(body, "answer");
  const site = obj(b.site, "site");
  const off = obj(b.switched_off, "switched_off");
  return {
    ...(b.scope === undefined ? {} : { scope: scopeOf(b.scope, "scope") }),
    range: range(b.range),
    ...(b.periods === undefined
      ? {}
      : { periods: list(b.periods, "periods").map(scoredPeriod) }),
    ...(b.comparison === undefined
      ? {}
      : { comparison: comparison(b.comparison) }),
    site: {
      ...totals(site),
      target: optNum(site.target, "site.target"),
      state: state(site.state, "site.state"),
      more_on_time_needed: optNum(
        site.more_on_time_needed,
        "site.more_on_time_needed",
      ),
    },
    crews: list(b.crews, "crews").map((row) => {
      // i18n-ignore: a field path named in a parse error for developers
      const r = obj(row, "crews[]");
      return { ...totals(r), crew: r.crew === null ? null : crew(r.crew) };
    }),
    assets: list(b.assets, "assets").map((row) => {
      // i18n-ignore: a field path named in a parse error for developers
      const r = obj(row, "assets[]");
      return { ...totals(r), asset: asset(r.asset) };
    }),
    ...(b.locations === undefined
      ? {}
      : {
          locations: list(b.locations, "locations").map((row) => {
            // i18n-ignore: a field path named in a parse error for developers
            const r = obj(row, "locations[]");
            return {
              ...totals(r),
              location: optLocation(r.location, "location"),
            };
          }),
        }),
    ...(b.plans === undefined
      ? {}
      : {
          plans: list(b.plans, "plans").map((row) => {
            // i18n-ignore: a field path named in a parse error for developers
            const r = obj(row, "plans[]");
            return { ...totals(r), plan: pm(r.plan) };
          }),
        }),
    switched_off: {
      pms: num(off.pms, "switched_off.pms"),
      cycles: num(off.cycles, "switched_off.cycles"),
      list: list(off.list, "switched_off.list").map(switchedOff),
    },
    assets_with_cycles: num(b.assets_with_cycles, "assets_with_cycles"),
    definition: definition(b.definition),
  };
}

export type PmComplianceJudgement = Pick<
  PmComplianceAnswer["site"],
  "target" | "state"
>;

/** Null for part of the site, which no target judges (Metric target rule 18). */
export const judgePmCompliance = ({
  scope,
  site: { target, state },
}: Pick<PmComplianceAnswer, "scope" | "site">): PmComplianceJudgement | null =>
  scope === "subset" ? null : { target, state };

/** `GET /pm-compliance/cycles`, checked once where it arrives. */
export function parsePmComplianceCyclesAnswer(
  body: unknown,
): PmComplianceCyclesAnswer {
  // i18n-ignore: a field path named in a parse error for developers
  const b = obj(body, "cycles answer");
  return {
    range: range(b.range),
    definition: definition(b.definition),
    ...(b.target === undefined ? {} : { target: optNum(b.target, "target") }),
    cycles: list(b.cycles, "cycles").map(parsePmComplianceCycle),
  };
}

/**
 * What a cycle's row says under its PM. A `done_on` date always reads as
 * done, even while a route's work order is still open.
 */
export type PmComplianceCycleStatus =
  | {
      kind: "late_done";
      done_on: string;
      window_closed_on: string | null;
      days_after_window: number | null;
    }
  | {
      kind: "late_open";
      window_closed_on: string | null;
      /** A floating PM says why it shows as late, not overdue. */
      floats: boolean;
    }
  | { kind: "done"; outcome: "on_time" | "early"; done_on: string }
  | {
      kind: "act";
      outcome: "skipped" | "paused" | "switched_off";
      by: PmCompliancePerson | null;
      at: string | null;
      reason: string | null;
      imported?: true;
    }
  | { kind: "plain"; outcome: PmCycleOutcome };

export interface PmComplianceCycleLine {
  status: PmComplianceCycleStatus;
  /** A route's checkpoint: the asset it checks and counts against. */
  checkpoint: PmComplianceAsset | null;
  /** The due point: a site day, or a meter reading with no unit given. */
  due: { day: string } | { reading: number } | null;
}

export function pmComplianceCycleLine(
  c: PmComplianceCycle,
): PmComplianceCycleLine {
  return {
    status: statusOf(c),
    checkpoint: c.pm.kind === "route" ? c.asset : null,
    due:
      c.due_on !== null
        ? { day: c.due_on }
        : c.due_reading !== null
          ? { reading: c.due_reading }
          : null,
  };
}

function statusOf(c: PmComplianceCycle): PmComplianceCycleStatus {
  switch (c.outcome) {
    case "late":
      if (c.done_on !== null)
        return {
          kind: "late_done",
          done_on: c.done_on,
          window_closed_on: c.window_closed_on,
          days_after_window: c.days_after_window,
        };
      if (c.still_open)
        return {
          kind: "late_open",
          window_closed_on: c.window_closed_on,
          floats: c.pm.mode === "floating",
        };
      return { kind: "plain", outcome: c.outcome };
    case "on_time":
    case "early":
      return c.done_on === null
        ? { kind: "plain", outcome: c.outcome }
        : { kind: "done", outcome: c.outcome, done_on: c.done_on };
    case "skipped":
    case "paused":
    case "switched_off":
      if (c.outcome === "switched_off" && c.imported === true) {
        return {
          kind: "act",
          outcome: c.outcome,
          by: null,
          at: c.at,
          reason: null,
          imported: true,
        };
      }
      return {
        kind: "act",
        outcome: c.outcome,
        by: c.by,
        at: c.at,
        reason: c.reason,
      };
    case "overdue":
      return { kind: "plain", outcome: c.outcome };
  }
}

/** The number a person opened: one outcome, or every due cycle. */
export type PmComplianceNumber = PmCycleOutcome | "due";

export type PmComplianceRange =
  | { kind: "days"; days: 7 | 30 | 90 }
  | {
      kind: "dates";
      from: string;
      to: string;
      /** The earlier days a summary compares with, instead of the ones just before. */
      compare?: { from: string; to: string };
    };

export type PmComplianceSubset =
  | { kind: "crew"; crew: PmComplianceCrew | null }
  | { kind: "asset"; asset: PmComplianceAsset }
  | { kind: "location"; location: PmComplianceLocation | null }
  | { kind: "plan"; plan: PmComplianceCycle["pm"] };

/** `part` marks everything a filtered report counts, which isn't the whole site. */
export type PmComplianceGroup =
  | { kind: "site"; part?: true }
  | PmComplianceSubset;

export interface PmComplianceScope {
  number: PmComplianceNumber;
  group: PmComplianceGroup;
  period?: { from: string; to: string };
}

function subsetId(group: PmComplianceSubset): string {
  switch (group.kind) {
    case "crew":
      return group.crew?.id ?? "none";
    case "asset":
      return group.asset.id;
    case "location":
      return group.location?.id ?? "none";
    case "plan":
      return group.plan.id;
  }
}

export function pmComplianceQuery(
  range: PmComplianceRange,
  scope?: PmComplianceScope,
): string {
  const q = new URLSearchParams();
  if (scope?.period) {
    q.set("from", scope.period.from);
    q.set("to", scope.period.to);
  } else if (range.kind === "days") q.set("days", String(range.days));
  else {
    q.set("from", range.from);
    q.set("to", range.to);
  }
  if (scope && scope.number !== "due") q.set("outcome", scope.number);
  if (scope && scope.group.kind !== "site")
    q.set(scope.group.kind, subsetId(scope.group));
  return q.toString();
}

export function pmComplianceScopeKey(scope: PmComplianceScope): string {
  const g = scope.group;
  const who = g.kind === "site" ? "site" : `${g.kind}:${subsetId(g)}`;
  const key = `${who}/${scope.number}`;
  return scope.period ? `${key}/${scope.period.from}/${scope.period.to}` : key;
}

export function pmComplianceGroupTotals(
  value: Pick<
    PmComplianceAnswer,
    "site" | "crews" | "assets" | "locations" | "plans"
  >,
  group: PmComplianceGroup,
): PmComplianceTotals | null {
  switch (group.kind) {
    case "site":
      return value.site;
    case "crew": {
      const id = group.crew?.id ?? null;
      return value.crews.find((r) => (r.crew?.id ?? null) === id) ?? null;
    }
    case "asset":
      return value.assets.find((r) => r.asset.id === group.asset.id) ?? null;
    case "location": {
      const id = group.location?.id ?? null;
      return (
        value.locations?.find((r) => (r.location?.id ?? null) === id) ?? null
      );
    }
    case "plan":
      return value.plans?.find((r) => r.plan.id === group.plan.id) ?? null;
  }
}

export function pmComplianceGroupCode(group: PmComplianceGroup): string | null {
  if (group.kind === "location") return group.location?.code ?? null;
  return group.kind === "plan" ? group.plan.number : null;
}

export type PmComplianceBreakdownKind = "asset" | "location" | "plan";

export type PmComplianceBreakdownRow = PmComplianceTotals & {
  id: string;
  code: string | null;
  group: PmComplianceSubset;
};

export function pmComplianceBreakdown(
  value: Pick<PmComplianceAnswer, "assets" | "locations" | "plans">,
  kind: PmComplianceBreakdownKind,
): PmComplianceBreakdownRow[] {
  const row = (
    totals: PmComplianceTotals,
    group: PmComplianceSubset,
    code: string | null,
  ) => ({ ...totals, id: subsetId(group), group, code });
  switch (kind) {
    case "asset":
      return value.assets.map(({ asset, ...totals }) =>
        row(totals, { kind: "asset", asset }, asset.code),
      );
    case "location":
      return (value.locations ?? []).map(({ location, ...totals }) =>
        row(totals, { kind: "location", location }, location?.code ?? null),
      );
    case "plan":
      return (value.plans ?? []).map(({ plan, ...totals }) =>
        row(totals, { kind: "plan", plan }, plan.number),
      );
  }
}

/**
 * The cycles a number counts. `due` keeps the counted outcomes; an outcome
 * keeps its own. Filtering only: the order is the API's.
 */
export function pmComplianceScopeCycles(
  cycles: readonly PmComplianceCycle[],
  number: PmComplianceNumber,
): PmComplianceCycle[] {
  const keep: readonly PmCycleOutcome[] =
    number === "due" ? PM_COUNTED_OUTCOMES : [number];
  return cycles.filter((c) => keep.includes(c.outcome));
}
