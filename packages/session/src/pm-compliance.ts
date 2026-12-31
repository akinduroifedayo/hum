import {
  isPmAssetPaused,
  type PmAssetState,
  type PmCheckpointDecision,
  type PmCycleOutcome,
  type PmCycleRecord,
  type PmKind,
  type PmMode,
  type PmState,
  type PmTrigger,
  pmDay,
  pmIsoDay,
  pmOpenCycle,
  pmTimeWindow,
} from "./pm-schedule.ts";
import { pmSwitcherName } from "./pm-state-controls.ts";
import { isDay } from "./schedule.ts";

/** PM compliance (PM rule 7; GLOSSARY): on-time cycles over due cycles, paused and switched-off left out. */
export interface PmCompliance {
  on_time: number;
  early: number;
  late: number;
  overdue: number;
  skipped: number;
  paused: number;
  switched_off: number;
  /** Cycles that count: all but paused and switched off. */
  due: number;
  /** Null with nothing due. */
  rate: number | null;
}

export const PM_COUNTED_OUTCOMES = [
  "on_time",
  "early",
  "late",
  "overdue",
  "skipped",
] as const satisfies readonly PmCycleOutcome[];
export type PmCountedOutcome = (typeof PM_COUNTED_OUTCOMES)[number];

export const PM_OUTCOMES = [
  ...PM_COUNTED_OUTCOMES,
  "paused",
  "switched_off",
] as const satisfies readonly PmCycleOutcome[];

function tally(outcomes: Iterable<PmCycleOutcome>): PmCompliance {
  const c: PmCompliance = {
    on_time: 0,
    early: 0,
    late: 0,
    overdue: 0,
    skipped: 0,
    paused: 0,
    switched_off: 0,
    due: 0,
    rate: null,
  };
  for (const o of outcomes) c[o] += 1;
  c.due = c.on_time + c.early + c.late + c.overdue + c.skipped;
  c.rate = c.due > 0 ? c.on_time / c.due : null;
  return c;
}

/**
 * Compliance over ended cycles. A route's cycle is scored per checkpoint;
 * `assetId` keeps only that asset's cycles and checkpoints.
 */
export function pmCompliance(
  records: readonly PmCycleRecord[],
  assetId?: string,
  assetOf?: (record: PmCycleRecord) => string | null,
): PmCompliance {
  return tally(
    records.flatMap((r) => {
      if (r.checkpoints.length > 0)
        return r.checkpoints
          .filter((cp) => assetId === undefined || cp.asset_id === assetId)
          .map((cp) => cp.outcome);
      return assetId === undefined || assetOf?.(r) === assetId
        ? [r.outcome]
        : [];
    }),
  );
}

/** `n` of `due` as a whole percent, halves up (Metric target rule 13); null with nothing due. */
export function pmComplianceShare(n: number, due: number): number | null {
  return due > 0 ? Math.floor((200 * n + due) / (2 * due)) : null;
}

/** Why a site can't take this PM compliance target: a whole percent from 1 to 100, or null to clear it. */
export function pmComplianceTargetProblem(
  value: unknown,
): "not_whole_percent" | "out_of_range" | null {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value))
    return "not_whole_percent";
  return value < 1 || value > 100 ? "out_of_range" : null;
}

export const PM_COMPLIANCE_DAYS = [7, 30, 90] as const;

export interface PmComplianceRangeError {
  field: "days" | "from" | "to" | "compare_from" | "compare_to";
  problem:
    | "not_before_range"
    | "two_ranges"
    | "not_allowed"
    | "missing"
    | "not_a_date"
    | "after_today"
    | "after_to";
}

/**
 * The days a report covers on the site's calendar, both ends included: the
 * last `days` (7, 30 or 90) ending today, or `from` to `to`; without either,
 * the last 30 days. No day after today.
 */
export function pmComplianceRange(
  query: { days?: string; from?: string; to?: string },
  today: number,
): { from: number; to: number } | PmComplianceRangeError {
  const { days, from, to } = query;
  if (days !== undefined && (from !== undefined || to !== undefined))
    return { field: "days", problem: "two_ranges" };
  if (days !== undefined) {
    const n = PM_COMPLIANCE_DAYS.find((d) => String(d) === days);
    return n === undefined
      ? { field: "days", problem: "not_allowed" }
      : { from: today - n + 1, to: today };
  }
  if (from === undefined && to === undefined)
    return { from: today - 29, to: today };
  const ends: [number, number] = [0, 0];
  for (const [i, field, value] of [
    [0, "from", from],
    [1, "to", to],
  ] as const) {
    if (value === undefined) return { field, problem: "missing" };
    if (!isDay(value)) return { field, problem: "not_a_date" };
    ends[i] = pmDay(value);
    if (ends[i] > today) return { field, problem: "after_today" };
  }
  if (ends[0] > ends[1]) return { field: "from", problem: "after_to" };
  return { from: ends[0], to: ends[1] };
}

/** The earlier days asked for, or undefined with none. They end before `range` starts. */
export function pmComplianceCompareRange(
  { from, to }: { from?: string; to?: string },
  range: { from: number; to: number },
): { from: number; to: number } | PmComplianceRangeError | undefined {
  if (from === undefined && to === undefined) return undefined;
  const asked = pmComplianceRange({ from, to }, range.to);
  if ("problem" in asked)
    return {
      ...asked,
      field: asked.field === "from" ? "compare_from" : "compare_to",
    };
  return asked.to < range.from
    ? asked
    : { field: "compare_to", problem: "not_before_range" };
}

export interface PmCompliancePerson {
  name: string;
  /** Their role when they did it, as Hum recorded it. */
  role: string | null;
}

export interface PmComplianceAct {
  reason: string | null;
  by: PmCompliancePerson | null;
  at: string | null;
}

export interface PmComplianceOrder {
  id: string;
  number: string;
  /** The days each side the work order recorded; null without a due date. */
  window_days: number | null;
}

export type PmComplianceStop = Omit<PmCheckpointDecision, "reason"> &
  PmComplianceAct;

export interface PmComplianceEnded extends PmComplianceAct {
  cycle: number;
  due_day: number | null;
  due_reading: number | null;
  /** Null on a cycle recorded without the meter columns: time governed. */
  governing: PmTrigger | null;
  outcome: PmCycleOutcome;
  ended_day: number;
  work_order: PmComplianceOrder | null;
  checkpoints: readonly { asset_id: string; outcome: PmCycleOutcome }[];
  /** A route's counted stop results, where its work order kept them. */
  stops: readonly PmComplianceStop[];
  /** Switched-off cycles: when the switch-off they were recorded under was made. */
  switched_off_at: string | null;
  imported?: boolean | null;
  /** When it ended by the device that ended it; `at` is when Hum recorded it. */
  happened_at?: string | null;
}

export interface PmComplianceOpen {
  work_order: PmComplianceOrder;
  stops: readonly PmComplianceStop[];
  /** Each stop asset's state changes, oldest first. */
  asset_changes: Readonly<
    Record<string, readonly { day: number; to: PmAssetState }[]>
  >;
}

/** A switch off or on, from the PM's audit trail, oldest first. */
export interface PmComplianceSwitch {
  off: boolean;
  day: number;
  at: string;
  by: PmCompliancePerson | null;
  reason: string | null;
  imported: boolean;
  /** A type's default copy made switched off and not yet switched on (#527). */
  copy_waiting: boolean;
}

/** The PM's own switched-off columns. */
export type PmComplianceSwitchedOffNow = Omit<
  PmComplianceSwitch,
  "off" | "by"
> & {
  by_name: string | null;
};

export interface PmCompliancePmFacts {
  id: string;
  number: string;
  name: string;
  kind: PmKind;
  mode: PmMode;
  /** An asset PM's asset; null on a route. */
  asset_id: string | null;
  state: PmState | null;
  open: PmComplianceOpen | null;
  /** In order: the day each version was made and its default crew. */
  versions: readonly { day: number; default_crew_id: string | null }[];
  ended: readonly PmComplianceEnded[];
  /** The earliest day a cycle of it counts on, though `ended` may start later. */
  first_cycle_day?: number | null;
  switches: readonly PmComplianceSwitch[];
  /** Null while it is on. */
  switched_off: PmComplianceSwitchedOffNow | null;
}

export interface PmComplianceLocation {
  id: string;
  name: string;
  code?: string;
}

export interface PmComplianceAsset {
  id: string;
  name: string;
  code: string | null;
  location?: PmComplianceLocation | null;
}

export interface PmComplianceCrew {
  id: string;
  name: string;
}

export interface PmComplianceFacts {
  range: { from: number; to: number };
  today: number;
  /** The site's target, a whole percent; null when none is set. */
  target: number | null;
  pms: readonly PmCompliancePmFacts[];
  assets: readonly PmComplianceAsset[];
  crews: readonly PmComplianceCrew[];
  /** Counts only the cycles it keeps; part of the site has no target. */
  filter?: PmComplianceGroupFilter;
}

export interface PmComplianceCycle extends PmComplianceAct {
  /** Historical source of a switched-off cycle, when known. */
  imported?: boolean | null;
  pm: {
    id: string;
    number: string;
    name: string;
    kind: PmKind;
    mode: PmMode;
  };
  /** The asset it counts against: a route checkpoint's own asset. */
  asset: PmComplianceAsset;
  /** The PM's default crew when the cycle fell due. */
  crew: PmComplianceCrew | null;
  cycle: number;
  due_on: string | null;
  due_reading: number | null;
  /** The day that places it in a range. */
  on: string;
  outcome: PmCycleOutcome;
  still_open: boolean;
  work_order: { id: string; number: string } | null;
  done_on: string | null;
  /** Late on a due date: the window's last day, and how many days after it. */
  window_closed_on: string | null;
  days_after_window: number | null;
}

/** What makes a cycle's row one record: a route's cycle has a row per stop. */
export const pmComplianceCycleId = ({
  pm,
  cycle,
  asset,
}: Pick<PmComplianceCycle, "pm" | "cycle" | "asset">): string =>
  `${pm.id}:${cycle}:${asset.id}`;

export interface PmComplianceTotals {
  due: number;
  left_out: number;
  /** On time over due, a whole percent; null with nothing due. */
  rate: number | null;
  counts: Record<PmCycleOutcome, number>;
  /** Each counted outcome over due, rounded on its own. */
  shares: Record<PmCountedOutcome, number | null>;
}

export type PmComplianceState =
  | "no_target_set"
  | "no_data"
  | "on_target"
  | "below_target";

export interface PmComplianceOffPeriod {
  from: string;
  /** Null while still off. */
  to: string | null;
  at: string;
  by: PmCompliancePerson | null;
  reason: string | null;
  imported: boolean;
  cycles: PmComplianceCycle[];
}

export interface PmComplianceSwitchedOff {
  pm: PmComplianceCycle["pm"];
  asset: PmComplianceAsset | null;
  cycles: number;
  /** Newest first. */
  periods: PmComplianceOffPeriod[];
}

export interface PmComplianceReport {
  range: { from: string; to: string; today: string };
  site: PmComplianceTotals & {
    target: number | null;
    state: PmComplianceState;
    /** Below target only: the fewest more on-time cycles that meet it. */
    more_on_time_needed: number | null;
  };
  /** Lowest rate first, nothing due last; a null crew is the No crew row. */
  crews: (PmComplianceTotals & { crew: PmComplianceCrew | null })[];
  /** In the crews' order. */
  assets: (PmComplianceTotals & { asset: PmComplianceAsset })[];
  locations: (PmComplianceTotals & { location: PmComplianceLocation | null })[];
  plans: (PmComplianceTotals & { plan: PmComplianceCycle["pm"] })[];
  switched_off: {
    pms: number;
    cycles: number;
    list: PmComplianceSwitchedOff[];
  };
  /** Every cycle in range, newest first. */
  cycles: PmComplianceCycle[];
}

const scored = (o: PmCycleOutcome) =>
  o === "on_time" || o === "early" || o === "late";
const leftOut = (o: PmCycleOutcome) => o === "paused" || o === "switched_off";
export interface PmCompliancePeriod {
  from: string;
  to: string;
  due: number;
  on_time: number;
}

/**
 * Use the same placement day as the underlying cycle list, including meter
 * cycles and route stops. Zero due is a gap, never a zero compliance rate.
 * The response has at most 31 periods even for a custom multi-year range.
 */
export function pmCompliancePeriods(
  range: Pick<PmComplianceReport["range"], "from" | "to">,
  cycles: readonly Pick<PmComplianceCycle, "on" | "outcome">[],
): PmCompliancePeriod[] {
  const first = pmDay(range.from);
  const last = pmDay(range.to);
  const days = last - first + 1;
  const weekly = days > 31 && days <= 182;
  const width = days <= 31 ? 1 : weekly ? 7 : Math.ceil(days / 24);
  const start = weekly ? first - ((((first + 3) % 7) + 7) % 7) : first;
  return pmComplianceBuckets(
    { from: first, to: last },
    { start, width },
    cycles,
  );
}

/** Due and on-time cycles in steps of `width` days from `start`, clipped to the range. */
export function pmComplianceBuckets(
  { from: first, to: last }: PmComplianceFacts["range"],
  { start, width }: { start: number; width: number },
  cycles: readonly Pick<PmComplianceCycle, "on" | "outcome">[],
): PmCompliancePeriod[] {
  const periods: PmCompliancePeriod[] = [];
  for (let at = start; at <= last; at += width) {
    periods.push({
      from: pmIsoDay(Math.max(first, at)),
      to: pmIsoDay(Math.min(last, at + width - 1)),
      due: 0,
      on_time: 0,
    });
  }
  for (const cycle of cycles) {
    if (leftOut(cycle.outcome)) continue;
    const on = pmDay(cycle.on);
    if (on < first || on > last) continue;
    const period = periods[Math.floor((on - start) / width)];
    if (!period) continue;
    period.due++;
    if (cycle.outcome === "on_time") period.on_time++;
  }
  return periods;
}

const NO_ACT: PmComplianceAct = { reason: null, by: null, at: null };

export function placingDay(
  dueDay: number | null,
  governing: PmTrigger | null,
  endedDay: number,
): number {
  return governing !== "meter" && dueDay !== null ? dueDay : endedDay;
}

export function windowClose(
  dueDay: number | null,
  governing: PmTrigger | null,
  order: PmComplianceOrder | null,
  plan: PmState["plan"] | undefined,
): number | null {
  const window =
    order?.window_days ?? (plan?.time ? pmTimeWindow(plan.time) : null);
  return governing !== "meter" && dueDay !== null && window !== null
    ? Math.floor(dueDay + window)
    : null;
}

function crewOn(pm: PmCompliancePmFacts, day: number): string | null {
  let crew = pm.versions[0]?.default_crew_id ?? null;
  for (const v of pm.versions) if (v.day <= day) crew = v.default_crew_id;
  return crew;
}

function leftOutSince(
  changes: readonly { day: number; to: PmAssetState }[],
): number | undefined {
  let since: number | undefined;
  for (const c of changes) {
    if (!isPmAssetPaused(c.to)) since = undefined;
    else since ??= c.day;
  }
  return since;
}

function offPeriods(pm: PmCompliancePmFacts) {
  const periods: (Omit<PmComplianceSwitch, "off" | "day"> & {
    from: number;
    to: number | null;
  })[] = [];
  let current: (typeof periods)[number] | null = null;
  for (const s of pm.switches) {
    if (s.off && !current) {
      const by = s.by && { ...s.by, name: pmSwitcherName(s.by.name) };
      current = { ...s, by, from: s.day, to: null };
      periods.push(current);
    } else if (!s.off && current) {
      current.to = s.day;
      current = null;
    }
  }
  const now = pm.switched_off;
  if (now) {
    const by = now.by_name
      ? { name: pmSwitcherName(now.by_name), role: current?.by?.role ?? null }
      : null;
    const facts = { ...now, by, from: now.day, to: null };
    if (current) Object.assign(current, facts);
    else periods.push(facts);
  }
  return periods;
}

interface Part {
  asset_id: string;
  outcome: PmCycleOutcome;
  done_day: number | null;
  act: PmComplianceAct & Pick<PmComplianceCycle, "imported">;
}

interface Names {
  today: number;
  asset: (id: string) => PmComplianceAsset;
  crew: (id: string | null) => PmComplianceCrew | null;
}

function cyclesOf(pm: PmCompliancePmFacts, names: Names): PmComplianceCycle[] {
  const periods = offPeriods(pm);
  const head = {
    id: pm.id,
    number: pm.number,
    name: pm.name,
    kind: pm.kind,
    mode: pm.mode,
  };
  const rows: PmComplianceCycle[] = [];
  const add = (
    r: {
      cycle: number;
      due_day: number | null;
      due_reading: number | null;
      governing: PmTrigger | null;
    },
    order: PmComplianceOrder | null,
    endedDay: number,
    stillOpen: boolean,
    parts: Part[],
  ) => {
    const on = placingDay(r.due_day, r.governing, endedDay);
    const close = windowClose(r.due_day, r.governing, order, pm.state?.plan);
    const crew = names.crew(crewOn(pm, on));
    for (const p of parts) {
      const lateBy =
        p.outcome === "late" && close !== null
          ? (p.done_day ?? names.today) - close
          : null;
      rows.push({
        pm: head,
        asset: names.asset(p.asset_id),
        crew,
        cycle: r.cycle,
        due_on: r.due_day === null ? null : pmIsoDay(r.due_day),
        due_reading: r.due_reading,
        on: pmIsoDay(on),
        outcome: p.outcome,
        still_open: stillOpen,
        work_order: order && { id: order.id, number: order.number },
        done_on: p.done_day === null ? null : pmIsoDay(p.done_day),
        window_closed_on:
          lateBy === null || close === null ? null : pmIsoDay(close),
        days_after_window: lateBy,
        ...p.act,
      });
    }
  };

  const stopAct = (stop: PmComplianceStop | undefined): PmComplianceAct =>
    stop?.status === "skipped"
      ? { reason: stop.reason, by: stop.by, at: stop.at }
      : NO_ACT;
  const stopDay = (o: PmCycleOutcome, stop: PmComplianceStop | undefined) =>
    scored(o) && stop?.status === "done" ? (stop.day ?? null) : null;

  for (const e of pm.ended) {
    const act: Part["act"] =
      e.outcome === "switched_off"
        ? {
            imported: e.imported,
            reason: e.imported === true ? null : e.reason,
            by:
              e.imported === true
                ? null
                : (periods.find((p) => p.at === e.switched_off_at)?.by ?? e.by),
            at: e.switched_off_at ?? e.at,
          }
        : e.outcome === "skipped" || e.outcome === "paused"
          ? { reason: e.reason, by: e.by, at: e.at }
          : NO_ACT;
    const stops = new Map(e.stops.map((s) => [s.asset_id, s]));
    const parts: Part[] =
      e.checkpoints.length > 0
        ? e.checkpoints.map((cp) => {
            const stop = stops.get(cp.asset_id);
            return {
              asset_id: cp.asset_id,
              outcome: cp.outcome,
              done_day: scored(cp.outcome)
                ? (stopDay(cp.outcome, stop) ?? e.ended_day)
                : null,
              act: cp.outcome === "skipped" && stop ? stopAct(stop) : act,
            };
          })
        : pm.asset_id === null
          ? []
          : [
              {
                asset_id: pm.asset_id,
                outcome: e.outcome,
                done_day:
                  e.work_order && scored(e.outcome) ? e.ended_day : null,
                act,
              },
            ];
    add(e, e.work_order, e.ended_day, false, parts);
  }

  const open = pm.open;
  if (!pm.state || !open) return rows;
  const left_out_days: Record<string, number> = {};
  for (const [asset, changes] of Object.entries(open.asset_changes)) {
    const since = leftOutSince(changes);
    if (since !== undefined) left_out_days[asset] = since;
  }
  const r = pmOpenCycle(pm.state, {
    day: names.today,
    ...(open.work_order.window_days !== null && {
      window_days: open.work_order.window_days,
    }),
    checkpoints: open.stops,
    left_out_days,
  });
  if (!r || pm.ended.some((e) => e.cycle === r.cycle)) return rows;
  const stops = new Map(open.stops.map((s) => [s.asset_id, s]));
  const parts: Part[] =
    r.checkpoints.length > 0
      ? r.checkpoints.map((cp) => {
          const stop = stops.get(cp.asset_id);
          return {
            asset_id: cp.asset_id,
            outcome: cp.outcome,
            done_day: stopDay(cp.outcome, stop),
            act: stopAct(stop),
          };
        })
      : pm.asset_id === null
        ? []
        : [
            {
              asset_id: pm.asset_id,
              outcome: r.outcome,
              done_day: null,
              act: NO_ACT,
            },
          ];
  add(r, open.work_order, names.today, true, parts);
  return rows;
}

export function pmComplianceTotals(
  rows: readonly Pick<PmComplianceCycle, "outcome">[],
): PmComplianceTotals {
  const c = tally(rows.map((r) => r.outcome));
  const share = (n: number) => pmComplianceShare(n, c.due);
  return {
    due: c.due,
    left_out: c.paused + c.switched_off,
    rate: share(c.on_time),
    counts: {
      on_time: c.on_time,
      early: c.early,
      late: c.late,
      overdue: c.overdue,
      skipped: c.skipped,
      paused: c.paused,
      switched_off: c.switched_off,
    },
    shares: {
      on_time: share(c.on_time),
      early: share(c.early),
      late: share(c.late),
      overdue: share(c.overdue),
      skipped: share(c.skipped),
    },
  };
}

/** How the whole site's rate stands against its target (Metric target rule 5). */
export function pmComplianceState(
  t: Pick<PmComplianceTotals, "rate">,
  target: number | null,
): PmComplianceState {
  if (target === null) return "no_target_set";
  if (t.rate === null) return "no_data";
  return t.rate >= target ? "on_target" : "below_target";
}

function moreNeeded(t: PmComplianceTotals, target: number): number {
  let k = 0;
  while ((pmComplianceShare(t.counts.on_time + k, t.due) ?? 0) < target) k += 1;
  return k;
}

function byRate<T extends PmComplianceTotals>(
  rows: readonly T[],
  key: (row: T) => { name: string; id: string } | null,
): T[] {
  return [...rows].sort((a, b) => {
    if (a.rate !== b.rate) {
      if (a.rate === null) return 1;
      if (b.rate === null) return -1;
      return a.rate - b.rate;
    }
    const ka = key(a);
    const kb = key(b);
    if (!ka || !kb) return ka ? -1 : kb ? 1 : 0;
    return ka.name.localeCompare(kb.name) || ka.id.localeCompare(kb.id);
  });
}

function groups<K>(
  rows: readonly PmComplianceCycle[],
  key: (row: PmComplianceCycle) => K,
): Map<K, PmComplianceCycle[]> {
  const out = new Map<K, PmComplianceCycle[]>();
  for (const r of rows) {
    const k = key(r);
    const group = out.get(k);
    if (group) group.push(r);
    else out.set(k, [r]);
  }
  return out;
}

export function pmComplianceReport(
  facts: PmComplianceFacts,
): PmComplianceReport {
  const { range, today, filter = {} } = facts;
  const whole = pmComplianceWholeSite(filter);
  const target = whole ? facts.target : null;
  const assets = new Map(facts.assets.map((a) => [a.id, a]));
  const crews = new Map(facts.crews.map((c) => [c.id, c]));
  const names: Names = {
    today,
    asset: (id) => assets.get(id) ?? { id, name: "", code: null },
    crew: (id) => (id === null ? null : (crews.get(id) ?? { id, name: "" })),
  };
  const inRange = (day: string) => {
    const d = pmDay(day);
    return d >= range.from && d <= range.to;
  };

  const perPm = facts.pms.map((pm) => ({
    pm,
    cycles: pmComplianceCycles(
      { cycles: cyclesOf(pm, names).filter((c) => inRange(c.on)) },
      filter,
    ),
  }));
  const cycles = perPm
    .flatMap((p) => p.cycles)
    .sort(
      (a, b) =>
        b.on.localeCompare(a.on) ||
        a.pm.number.localeCompare(b.pm.number) ||
        b.cycle - a.cycle ||
        a.asset.name.localeCompare(b.asset.name) ||
        a.asset.id.localeCompare(b.asset.id),
    );

  const site = pmComplianceTotals(cycles);
  const state = pmComplianceState(site, target);

  const crewRows = byRate(
    [...groups(cycles, (c) => c.crew?.id ?? null).values()].map((rows) => ({
      ...pmComplianceTotals(rows),
      crew: rows[0]?.crew ?? null,
    })),
    (r) => r.crew,
  );
  const assetRows = byRate(
    [...groups(cycles, (c) => c.asset.id).values()].flatMap((rows) =>
      rows[0] ? [{ ...pmComplianceTotals(rows), asset: rows[0].asset }] : [],
    ),
    (r) => r.asset,
  );
  const locationRows = byRate(
    [...groups(cycles, (c) => c.asset.location?.id ?? null).values()].map(
      (rows) => ({
        ...pmComplianceTotals(rows),
        location: rows[0]?.asset.location ?? null,
      }),
    ),
    (r) => r.location,
  );
  const planRows = byRate(
    [...groups(cycles, (c) => c.pm.id).values()].flatMap((rows) =>
      rows[0] ? [{ ...pmComplianceTotals(rows), plan: rows[0].pm }] : [],
    ),
    (r) => r.plan,
  );

  const list: PmComplianceSwitchedOff[] = [];
  for (const { pm } of perPm) {
    const own = cycles.filter((c) => c.pm.id === pm.id);
    if (!whole && own.length === 0) continue;
    const periods = offPeriods(pm)
      .filter(
        (p) =>
          !p.copy_waiting &&
          p.from <= range.to &&
          (p.to ?? today) >= range.from,
      )
      .reverse()
      .map(
        (p): PmComplianceOffPeriod => ({
          from: pmIsoDay(p.from),
          to: p.to === null ? null : pmIsoDay(p.to),
          at: p.at,
          by: p.by,
          reason: p.reason,
          imported: p.imported,
          cycles: own.filter((c) => {
            const d = pmDay(c.on);
            return leftOut(c.outcome) && d >= p.from && d <= (p.to ?? today);
          }),
        }),
      );
    const [newest] = periods;
    if (!newest) continue;
    list.push({
      pm: {
        id: pm.id,
        number: pm.number,
        name: pm.name,
        kind: pm.kind,
        mode: pm.mode,
      },
      asset: pm.asset_id === null ? null : names.asset(pm.asset_id),
      cycles: new Set(periods.flatMap((p) => p.cycles)).size,
      periods,
    });
  }
  list.sort(
    (a, b) =>
      (b.periods[0]?.at ?? "").localeCompare(a.periods[0]?.at ?? "") ||
      a.pm.number.localeCompare(b.pm.number),
  );

  return {
    range: {
      from: pmIsoDay(range.from),
      to: pmIsoDay(range.to),
      today: pmIsoDay(today),
    },
    site: {
      ...site,
      target,
      state,
      more_on_time_needed:
        state === "below_target" && target !== null
          ? moreNeeded(site, target)
          : null,
    },
    crews: crewRows,
    assets: assetRows,
    locations: locationRows,
    plans: planRows,
    switched_off: {
      pms: list.length,
      cycles: list.reduce((n, p) => n + p.cycles, 0),
      list,
    },
    cycles,
  };
}

export interface PmComplianceFilter {
  outcome?: PmCycleOutcome;
  /** A crew's id, or null for cycles with no crew. */
  crew?: string | null;
  asset?: string;
  location?: string | null;
  plan?: string;
}

export type PmComplianceGroupFilter = Omit<PmComplianceFilter, "outcome">;

export const pmComplianceWholeSite = ({
  crew,
  asset,
  location,
  plan,
}: PmComplianceGroupFilter): boolean =>
  [crew, asset, location, plan].every((id) => id === undefined);

export function pmComplianceCycles(
  report: Pick<PmComplianceReport, "cycles">,
  filter: PmComplianceFilter,
): PmComplianceCycle[] {
  return report.cycles.filter(
    (c) =>
      (filter.outcome === undefined || c.outcome === filter.outcome) &&
      (filter.crew === undefined || (c.crew?.id ?? null) === filter.crew) &&
      (filter.asset === undefined || c.asset.id === filter.asset) &&
      (filter.location === undefined ||
        (c.asset.location?.id ?? null) === filter.location) &&
      (filter.plan === undefined || c.pm.id === filter.plan),
  );
}
