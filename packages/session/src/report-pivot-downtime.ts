import type { AssetDowntime } from "./asset-downtime.ts";
import type { PickValue } from "./close-out.ts";
import {
  type PivotFigure,
  type PivotLimit,
  type PivotMeasure,
  type PivotPlace,
  type PivotSettings,
  type PivotSource,
  type PivotTable,
  pivotFigure,
  pivotPercent,
  pivotTable,
  pivotTenths,
} from "./report-pivot.ts";
import { addDays, dayLabel } from "./schedule.ts";
import { siteDayBoundary } from "./sites.ts";

const HOUR = 3_600_000;

/** An asset's stop record the reader may see, with its recorded cause. */
export interface DowntimeStop
  extends Pick<AssetDowntime, "id" | "stopped_at" | "restarted_at"> {
  readonly asset: { readonly id: string; readonly name: string };
  /** Null when none was recorded. */
  readonly cause: PickValue | null;
}

/** One run of a shift, named by the site day it began. */
export interface DowntimeShiftRun {
  readonly shift: { readonly id: string; readonly name: string };
  readonly day: string;
  readonly from: Date;
  readonly to: Date;
}

export interface DowntimeFacts {
  readonly stops: readonly DowntimeStop[];
  /** Every run touching the period, in the order the shifts should show. */
  readonly shift_runs: readonly DowntimeShiftRun[];
  /** Site days, both ends included. */
  readonly period: {
    readonly from: string;
    readonly to: string;
    readonly time_zone: string;
  };
  readonly now: Date;
}

interface Span {
  readonly from: number;
  readonly to: number;
}

/** The part of one stop inside one shift run, or outside every shift. */
interface DowntimePiece extends Span {
  readonly stop: DowntimeStop;
  readonly day: string;
  readonly shift: PivotPlace;
}

interface ShiftSpan extends Span {
  readonly day: string;
  readonly shift: PivotPlace;
}

export interface DowntimeRecords {
  readonly pieces: readonly DowntimePiece[];
  /** Shift runs and whole site days, each cut to the period. */
  readonly runs: readonly ShiftSpan[];
  readonly days: readonly (Span & { readonly day: string })[];
  readonly shifts: readonly PivotPlace[];
  readonly now: number;
  /** Ids of stops still open, counted up to now or the period's end. */
  readonly ongoing: readonly string[];
}

const OFF_SHIFT: PivotPlace = { key: null, label: null, rank: null };

const overlapOf = (a: Span, b: Span): Span => ({
  from: Math.max(a.from, b.from),
  to: Math.min(a.to, b.to),
});
const lasts = ({ from, to }: Span) => from < to;

/** Overlapping and touching spans joined, in order. */
function merged(spans: readonly Span[]): Span[] {
  const joined: { from: number; to: number }[] = [];
  for (const { from, to } of [...spans].sort((a, b) => a.from - b.from)) {
    const last = joined.at(-1);
    if (last && from <= last.to) last.to = Math.max(last.to, to);
    else joined.push({ from, to });
  }
  return joined;
}

/** What is left of `span` outside `taken`. */
function gapsIn(span: Span, taken: readonly Span[]): Span[] {
  const gaps: Span[] = [];
  let { from } = span;
  for (const each of merged(taken)) {
    gaps.push({ from, to: each.from });
    from = each.to;
  }
  return [...gaps, { from, to: span.to }].filter(lasts);
}

/** Cuts each stop to the period, up to now, and by the shift it fell in. */
export function downtimeRecords({
  stops,
  shift_runs,
  period: { from, to, time_zone },
  now: at,
}: DowntimeFacts): DowntimeRecords {
  const now = at.getTime();
  const start = (day: string) => Date.parse(siteDayBoundary(day, time_zone));
  const whole: Span = { from: start(from), to: start(addDays(to, 1)) };
  const days: DowntimeRecords["days"][number][] = [];
  for (let day = from; day <= to; day = addDays(day, 1))
    days.push({ day, from: start(day), to: start(addDays(day, 1)) });

  const shifts = new Map<string, PivotPlace>();
  const runs: ShiftSpan[] = [];
  for (const run of shift_runs) {
    const { id, name } = run.shift;
    const shift = shifts.get(id) ?? { key: id, label: name, rank: shifts.size };
    shifts.set(id, shift);
    const span = overlapOf(whole, {
      from: run.from.getTime(),
      to: run.to.getTime(),
    });
    if (lasts(span)) runs.push({ ...span, day: run.day, shift });
  }

  const pieces: DowntimePiece[] = [];
  const ongoing: string[] = [];
  for (const stop of stops) {
    const stopped = overlapOf(
      { from: whole.from, to: Math.min(whole.to, now) },
      {
        from: Date.parse(stop.stopped_at),
        to: stop.restarted_at === null ? now : Date.parse(stop.restarted_at),
      },
    );
    if (!lasts(stopped)) continue;
    if (stop.restarted_at === null) ongoing.push(stop.id);
    const onShift = runs
      .map((run) => ({ ...run, ...overlapOf(stopped, run) }))
      .filter(lasts);
    const offShift = gapsIn(stopped, onShift).flatMap((gap) =>
      days
        .map((day) => ({ ...day, ...overlapOf(gap, day), shift: OFF_SHIFT }))
        .filter(lasts),
    );
    for (const span of [...onShift, ...offShift])
      pieces.push({ ...span, stop });
  }
  return { pieces, runs, days, shifts: [...shifts.values()], now, ongoing };
}

/** Stopped time, with one asset's overlapping stops counted once. */
function stoppedMs(pieces: readonly DowntimePiece[]): number {
  const byAsset = new Map<string, DowntimePiece[]>();
  for (const piece of pieces) {
    const own = byAsset.get(piece.stop.asset.id);
    if (own) own.push(piece);
    else byAsset.set(piece.stop.asset.id, [piece]);
  }
  let total = 0;
  for (const own of byAsset.values())
    for (const { from, to } of merged(own)) total += to - from;
  return total;
}

const downtime: PivotMeasure<DowntimePiece> = {
  unit: "hours",
  amount: (pieces) => {
    const ms = stoppedMs(pieces);
    return {
      value: pivotTenths(ms, HOUR),
      numerator: ms,
      denominator: null,
      counted: pieces,
    };
  },
};

const places = {
  day: ({ day }) => ({ key: day, label: dayLabel(day), rank: day }),
  shift: ({ shift }) => shift,
  cause: ({ stop: { cause } }) => ({
    key: cause?.key ?? null,
    label: cause?.text ?? null,
    rank: cause?.text ?? null,
  }),
  asset: ({ stop: { asset } }) => ({
    key: asset.id,
    label: asset.name,
    rank: asset.name,
  }),
} as const satisfies Record<string, (piece: DowntimePiece) => PivotPlace>;

export type DowntimeField = keyof typeof places;
export type DowntimeFigure = PivotFigure<"downtime">;

const sourceOf = ({
  pieces,
}: DowntimeRecords): PivotSource<DowntimePiece, DowntimeField, "downtime"> => ({
  rows: pieces,
  evidence: ({ stop }) => stop.id,
  place: (field) => places[field],
  measures: { downtime },
});

export const pivotDowntime = (
  records: DowntimeRecords,
  settings: PivotSettings<DowntimeField, "downtime">,
): PivotTable<"downtime"> => pivotTable(sourceOf(records), settings);

export interface ParetoBar {
  /** Null for stops with no recorded cause. */
  key: string | null;
  label: string | null;
  figure: DowntimeFigure;
  /** Its percent of all stopped time. */
  share: number;
  /** This cause and every larger one together, their shared time once. */
  cumulative: { value: number; numerator: number; denominator: number };
}

export interface DowntimePareto {
  /** Longest first. */
  bars: ParetoBar[];
  total: DowntimeFigure;
  /** How many milliseconds the causes add up to beyond the total. */
  overlap: number;
  omitted: { groups: number; figure: DowntimeFigure } | null;
}

/** A top or bottom list keeps the shares it has among all the causes. */
export function downtimePareto(
  records: DowntimeRecords,
  limit: PivotLimit | null = null,
): DowntimePareto {
  const { pieces } = records;
  const source = sourceOf(records);
  const total = pivotFigure(source, "downtime", pieces);
  const table = pivotTable(source, {
    rows: ["cause"],
    columns: [],
    measures: ["downtime"],
    sort: { measure: "downtime", direction: "desc" },
    limit: null,
  });
  const piecesFor = (keys: ReadonlySet<string | null>) =>
    pieces.filter((piece) => keys.has(places.cause(piece).key));

  const denominator = total.numerator;
  const soFar = new Set<string | null>();
  const all = table.rows.slice(1).map(({ path, label }): ParetoBar => {
    const key = path[0] ?? null;
    soFar.add(key);
    const figure = pivotFigure(source, "downtime", piecesFor(new Set([key])));
    const numerator = stoppedMs(piecesFor(soFar));
    return {
      key,
      label,
      figure,
      share: pivotPercent(figure.numerator, denominator),
      cumulative: {
        value: pivotPercent(numerator, denominator),
        numerator,
        denominator,
      },
    };
  });
  const bars = !limit
    ? all
    : limit.keep === "top"
      ? all.slice(0, limit.count)
      : all.slice(-limit.count);
  const left = all.filter((bar) => !bars.includes(bar));
  return {
    bars,
    total,
    overlap:
      all.reduce((sum, { figure }) => sum + figure.numerator, 0) - denominator,
    omitted:
      left.length > 0
        ? {
            groups: left.length,
            figure: pivotFigure(
              source,
              "downtime",
              piecesFor(new Set(left.map(({ key }) => key))),
            ),
          }
        : null,
  };
}

export type DowntimeCell = {
  day: string;
  /** Null for time outside every shift. */
  shift: string | null;
} & (
  | { state: "measured"; figure: DowntimeFigure }
  | { state: "no_run_in_period" | "not_reached"; figure: null }
);

export interface DowntimeHeatmap {
  /** The first may be the day before the period: a night shift's own day. */
  days: string[];
  shifts: { key: string | null; label: string | null }[];
  /** Every day and shift, a day at a time. */
  cells: DowntimeCell[];
  total: DowntimeFigure;
}

export function downtimeHeatmap(records: DowntimeRecords): DowntimeHeatmap {
  const { pieces, runs, now } = records;
  const source = sourceOf(records);
  const days = [
    ...new Set([...records.days, ...runs].map(({ day }) => day)),
  ].sort();
  const shifts = pieces.some(({ shift }) => shift.key === null)
    ? [...records.shifts, OFF_SHIFT]
    : records.shifts;
  const cellAt = (day: string, shift: string | null): DowntimeCell => {
    const spans: readonly (Span & { readonly day: string })[] =
      shift === null
        ? records.days
        : runs.filter((run) => run.shift.key === shift);
    const span = spans.find((each) => each.day === day);
    if (!span) return { day, shift, state: "no_run_in_period", figure: null };
    if (span.from >= now)
      return { day, shift, state: "not_reached", figure: null };
    const own = pieces.filter(
      (piece) => piece.day === day && piece.shift.key === shift,
    );
    return {
      day,
      shift,
      state: "measured",
      figure: pivotFigure(source, "downtime", own),
    };
  };
  return {
    days,
    shifts: shifts.map(({ key, label }) => ({ key, label })),
    cells: days.flatMap((day) => shifts.map(({ key }) => cellAt(day, key))),
    total: pivotFigure(source, "downtime", pieces),
  };
}
