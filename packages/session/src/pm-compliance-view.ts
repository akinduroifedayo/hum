import {
  PM_COUNTED_OUTCOMES,
  PM_OUTCOMES,
  type PmComplianceAsset,
  type PmComplianceCrew,
  type PmComplianceCycle,
  type PmComplianceOffPeriod,
  type PmCompliancePeriod,
  type PmCompliancePerson,
  type PmComplianceReport,
  type PmComplianceState,
  type PmComplianceSwitchedOff,
  type PmComplianceTotals,
} from "./pm-compliance.ts";
import type { PmCycleOutcome } from "./pm-schedule.ts";

/** The API's own sentences for `How this is counted`, shown as they come. */
export interface PmComplianceDefinition {
  metric: string;
  /** Null when the site has no target, or for a part of the site. */
  target: string | null;
  route: string;
}

/** `GET /pm-compliance`: the report without its cycles. */
export type PmComplianceAnswer = Omit<PmComplianceReport, "cycles"> & {
  assets_with_cycles: number;
  /** Older cached reports predate the optional timeline. */
  periods?: PmCompliancePeriod[];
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

function asset(value: unknown): PmComplianceAsset {
  const a = obj(value, "asset");
  return {
    id: str(a.id, "asset.id"),
    name: str(a.name, "asset.name"),
    code: optStr(a.code, "asset.code"),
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

/** `GET /pm-compliance`, checked once where it arrives. Throws on any other shape. */
export function parsePmComplianceAnswer(body: unknown): PmComplianceAnswer {
  const b = obj(body, "answer");
  const site = obj(b.site, "site");
  const off = obj(b.switched_off, "switched_off");
  return {
    range: range(b.range),
    ...(b.periods === undefined
      ? {}
      : {
          periods: list(b.periods, "periods").map((item) => {
            // i18n-ignore: a field path in a parse error for developers
            const p = obj(item, "periods[]");
            return {
              from: str(p.from, "period.from"),
              to: str(p.to, "period.to"),
              due: num(p.due, "period.due"),
              on_time: num(p.on_time, "period.on_time"),
            };
          }),
        }),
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
    switched_off: {
      pms: num(off.pms, "switched_off.pms"),
      cycles: num(off.cycles, "switched_off.cycles"),
      list: list(off.list, "switched_off.list").map(switchedOff),
    },
    assets_with_cycles: num(b.assets_with_cycles, "assets_with_cycles"),
    definition: definition(b.definition),
  };
}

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
