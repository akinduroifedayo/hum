import { containsRecordText } from "./labels.ts";
import {
  type PmComplianceAsset,
  type PmComplianceCycle,
  type PmComplianceState,
  type PmComplianceTotals,
  pmComplianceState,
  pmComplianceTotals,
} from "./pm-compliance.ts";
import type { PmComplianceCyclesAnswer } from "./pm-compliance-view.ts";
import { pmDay, pmIsoDay } from "./pm-schedule.ts";

/**
 * The due work on the PM compliance page (#1709): the cycles behind one
 * number, as rows by date and as marks by week. Everything here counts the
 * same cycles, so a figure is always the number of rows it opens.
 */

/** What a cycle's mark says. A late cycle still open is never the same as one done. */
export type PmMarkKind =
  | "on_time"
  | "early"
  | "late_done"
  | "still_open"
  | "overdue"
  | "skipped"
  | "paused"
  | "switched_off";

/** A route's stop that is done reads as done, also while its work order is open. */
export function pmMarkKind(
  c: Pick<PmComplianceCycle, "outcome" | "still_open" | "done_on">,
): PmMarkKind {
  if (c.outcome !== "late") return c.outcome;
  return c.still_open && c.done_on === null ? "still_open" : "late_done";
}

/** The misses in the order the page gives them: what still needs someone first. */
export const PM_MISSED_KINDS = [
  "still_open",
  "overdue",
  "late_done",
  "early",
  "skipped",
] as const satisfies readonly PmMarkKind[];
export type PmMissedKind = (typeof PM_MISSED_KINDS)[number];

export const pmMarkMissed = (kind: PmMarkKind): kind is PmMissedKind =>
  (PM_MISSED_KINDS as readonly PmMarkKind[]).includes(kind);

/** Nobody has done it yet. */
export const pmMarkOpen = (kind: PmMarkKind): boolean =>
  kind === "still_open" || kind === "overdue";

export const PM_DUE_TABS = ["missed", "on_time", "left_out", "all"] as const;
export type PmDueTab = (typeof PM_DUE_TABS)[number];

export function pmInDueTab(
  c: Pick<PmComplianceCycle, "outcome" | "still_open" | "done_on">,
  tab: PmDueTab,
): boolean {
  if (tab === "all") return true;
  const kind = pmMarkKind(c);
  if (tab === "missed") return pmMarkMissed(kind);
  return tab === "on_time"
    ? kind === "on_time"
    : kind === "paused" || kind === "switched_off";
}

export interface PmDueFacts {
  totals: PmComplianceTotals;
  /** Null for part of the site, and when none is set. */
  target: number | null;
  state: PmComplianceState;
  missed: number;
  split: { kind: PmMissedKind; count: number }[];
  tabs: Record<PmDueTab, number>;
}

/** Every figure about due work, from the cycles themselves. */
export function pmDueFacts({
  cycles,
  target = null,
}: Pick<PmComplianceCyclesAnswer, "cycles" | "target">): PmDueFacts {
  const totals = pmComplianceTotals(cycles);
  const count = (tab: PmDueTab) =>
    cycles.filter((c) => pmInDueTab(c, tab)).length;
  const kinds = cycles.map(pmMarkKind);
  return {
    totals,
    target,
    state: pmComplianceState(totals, target),
    missed: count("missed"),
    split: PM_MISSED_KINDS.map((kind) => ({
      kind,
      count: kinds.filter((k) => k === kind).length,
    })).filter((part) => part.count > 0),
    tabs: {
      missed: count("missed"),
      on_time: count("on_time"),
      left_out: count("left_out"),
      all: count("all"),
    },
  };
}

/** Finds a machine by its name or code. */
export const pmMachineMatches = (
  machine: { name: string; code: string | null },
  query: string,
): boolean =>
  query.trim() === "" ||
  containsRecordText(machine.name, query) ||
  containsRecordText(machine.code ?? "", query);

/**
 * The day a cycle sits on, as PM compliance places it: its due day, or the day
 * it ended when a meter governs it. `reading` says which.
 */
export function pmMarkDue(
  c: Pick<PmComplianceCycle, "on" | "due_on" | "due_reading">,
): { day: string; reading: number | null } {
  return { day: c.on, reading: c.due_on === c.on ? null : c.due_reading };
}

export interface PmDueChoice {
  tab: PmDueTab;
  query: string;
  oldestFirst?: boolean;
}

/** The rows of one tab, latest due first as Hum sends them. */
export function pmDueRows(
  cycles: readonly PmComplianceCycle[],
  { tab, query, oldestFirst = false }: PmDueChoice,
): PmComplianceCycle[] {
  const rows = cycles
    .filter((c) => pmInDueTab(c, tab) && pmMachineMatches(c.asset, query))
    .sort((a, b) => pmDay(pmMarkDue(b).day) - pmDay(pmMarkDue(a).day));
  return oldestFirst ? rows.reverse() : rows;
}

export interface PmWeek {
  /** The days it covers inside the range. */
  from: string;
  to: string;
  /** Today is in it, so more can still fall due. */
  so_far: boolean;
}

const monday = (day: number) => day - ((((day + 3) % 7) + 7) % 7);

/** The weeks of a range, Monday to Sunday, cut to the days it really covers. */
export function pmWeeks({
  from,
  to,
  today,
}: {
  from: string;
  to: string;
  today: string;
}): PmWeek[] {
  const first = pmDay(from);
  const last = pmDay(to);
  const weeks: PmWeek[] = [];
  for (let at = monday(first); at <= last; at += 7) {
    const week = {
      from: pmIsoDay(Math.max(first, at)),
      to: pmIsoDay(Math.min(last, at + 6)),
    };
    weeks.push({ ...week, so_far: week.from <= today && today <= week.to });
  }
  return weeks;
}

export interface PmWeekRow {
  asset: PmComplianceAsset;
  /** For each week, its marks, earliest due first. */
  cells: PmComplianceCycle[][];
  count: number;
}

export interface PmWeekGrid {
  weeks: PmWeek[];
  rows: PmWeekRow[];
  /** Every machine in scope, whatever the tab and the search. */
  totals: { on_time: number; due: number }[];
  /** All marks in the rows. */
  count: number;
}

export function pmWeekGrid(
  { range, cycles }: Pick<PmComplianceCyclesAnswer, "range" | "cycles">,
  choice: Pick<PmDueChoice, "tab" | "query">,
): PmWeekGrid {
  const weeks = pmWeeks(range);
  const start = monday(pmDay(range.from));
  const weekOf = (c: PmComplianceCycle) =>
    Math.floor((pmDay(pmMarkDue(c).day) - start) / 7);
  const rows = new Map<string, PmWeekRow>();
  const shown = pmDueRows(cycles, choice);
  for (const c of shown) {
    const row = rows.get(c.asset.id) ?? {
      asset: c.asset,
      cells: weeks.map(() => []),
      count: 0,
    };
    row.cells[weekOf(c)]?.unshift(c);
    row.count += 1;
    rows.set(c.asset.id, row);
  }
  const totals = weeks.map(() => ({ on_time: 0, due: 0 }));
  for (const c of cycles) {
    const total = totals[weekOf(c)];
    if (!total || pmInDueTab(c, "left_out")) continue;
    total.due += 1;
    if (c.outcome === "on_time") total.on_time += 1;
  }
  return { weeks, rows: [...rows.values()], totals, count: shown.length };
}

/** Weeks the phone's narrow grid shows at once (DESIGN.md, PM compliance). */
export const PM_WEEKS_AT_ONCE = 5;

/**
 * The run of weeks on show, `back` steps before the latest. The first step is
 * as full as the rest, so it can repeat weeks the next one has.
 */
export function pmWeekWindow(
  weeks: number,
  back: number,
): { from: number; to: number; earlier: boolean; later: boolean } {
  const end = Math.max(
    Math.min(weeks, PM_WEEKS_AT_ONCE),
    weeks - back * PM_WEEKS_AT_ONCE,
  );
  const from = Math.max(0, end - PM_WEEKS_AT_ONCE);
  return { from, to: end, earlier: from > 0, later: end < weeks };
}

export interface PmDoughnut {
  /** One path for each slice with anything in it. */
  on_time: string | null;
  missed: string | null;
  /** The cuts between the two; none when one slice is the whole ring. */
  gaps: string | null;
}

/** The shortest arc a slice is drawn at, so one miss in hundreds is still seen. */
const LEAST_ARC = 7;

/**
 * The one doughnut (DESIGN.md, PM compliance): on time clockwise from the top,
 * then not on time. Null with nothing due. The counts beside it are exact; a
 * slice too thin to see is drawn at the least arc.
 */
export function pmDoughnut({
  on_time,
  due,
  size,
  ring,
}: {
  on_time: number;
  due: number;
  size: number;
  ring: number;
}): PmDoughnut | null {
  if (due <= 0) return null;
  const c = size / 2;
  const inner = c - ring;
  const n = (v: number) => String(Number(v.toFixed(2)));
  const at = (turn: number, r: number) => {
    const angle = turn * 2 * Math.PI;
    return `${n(c + r * Math.sin(angle))} ${n(c - r * Math.cos(angle))}`;
  };
  const whole = [c, inner]
    .map(
      (r, i) =>
        `M${n(c)} ${n(c - r)}A${n(r)} ${n(r)} 0 1 ${1 - i} ${n(c)} ${n(c + r)}A${n(r)} ${n(r)} 0 1 ${1 - i} ${n(c)} ${n(c - r)}Z`,
    )
    .join("");
  const met = on_time / due;
  if (met >= 1) return { on_time: whole, missed: null, gaps: null };
  if (met <= 0) return { on_time: null, missed: whole, gaps: null };
  const least = LEAST_ARC / (2 * Math.PI * c);
  const cut = Math.min(1 - least, Math.max(least, met));
  const slice = (from: number, to: number) => {
    const large = to - from > 0.5 ? 1 : 0;
    return `M${at(from, c)}A${n(c)} ${n(c)} 0 ${large} 1 ${at(to, c)}L${at(to, inner)}A${n(inner)} ${n(inner)} 0 ${large} 0 ${at(from, inner)}Z`;
  };
  const gap = (turn: number) => `M${at(turn, inner - 1)}L${at(turn, c + 1)}`;
  return {
    on_time: slice(0, cut),
    missed: slice(cut, 1),
    gaps: gap(0) + gap(cut),
  };
}
