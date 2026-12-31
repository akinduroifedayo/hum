// FROZEN TEST FIXTURE: the code clients built from 93ab97a83 run, copied from
// packages/session/src/report-reliability.ts and parse.ts at that commit. Never bring it
// up to date: it stands for open tabs and installed phones that can't change.

import {
  addDays,
  type BacklogPlace,
  backlogAssetText,
  isDay,
  type PickValue,
  pmDay,
  pmIsoDay,
  type ReportFigure,
  type ReportGroupFigure,
  type ReportProjection,
  SessionViewError,
  siteDayBoundary,
  siteToday,
} from "@hum/session";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown, path: string): string {
  if (typeof value !== "string")
    throw new SessionViewError(`${path} is not text`);
  return value;
}

function bool(value: unknown, path: string): boolean {
  if (typeof value !== "boolean")
    throw new SessionViewError(`${path} is not true or false`);
  return value;
}

const capability = {
  source: "asset_stops",
  dated: true,
  groups: ["asset"],
  filters: ["asset"],
  records: ["asset", "asset_type"],
  columns: ["asset", "from", "to", "hours", "workOrder"],
  sorts: ["date", "asset", "hours"],
  unit: "hours",
} as const;

export const RELIABILITY_MEASURES = {
  downtime: { ...capability, target: "at_most", target_per: "week" },
  time_to_repair: { ...capability, target: "at_most", target_per: null },
  time_between_stops: { ...capability, target: "at_least", target_per: null },
} as const;

export type ReliabilityMeasure = keyof typeof RELIABILITY_MEASURES;
type TargetDirection =
  (typeof RELIABILITY_MEASURES)[ReliabilityMeasure]["target"];

export type ReliabilityTargets = Record<ReliabilityMeasure, number | null>;

export interface ReliabilityStop {
  id: string;
  asset_id: string;
  work_order: { id: string; code: string | null };
  stopped_at: string;
  restarted_at: string | null;
  /** The work order's recorded cause; null when none was, left out when not read. */
  cause?: PickValue | null;
}

/** One run of a shift, named by the site day it began. */
export interface ReliabilityShiftRun {
  shift: { id: string; name: string };
  day: string;
  from: string;
  to: string;
}

export interface ReliabilityCalendar {
  time_zone: string;
  /** Every run touching the period, in the order the shifts should show. */
  shift_runs: ReliabilityShiftRun[];
}

export interface ReliabilityAsset extends BacklogPlace {
  recorded_from: string;
  retired: { from: string; to: string | null }[];
}

export interface ReliabilityPeriod {
  from: string;
  to: string;
  starts_at: string;
  ends_at: string;
  so_far: boolean;
}

export interface ReliabilityAnswer {
  site_id: string;
  as_of: string;
  recorded_from: string | null;
  period: ReliabilityPeriod;
  previous: ReliabilityPeriod;
  targets: ReliabilityTargets;
  definition: Record<
    ReliabilityMeasure,
    { metric: string; target: string | null }
  >;
  assets: ReliabilityAsset[];
  stops: ReliabilityStop[];
  /** What downtime is split by besides its stops. */
  calendar?: ReliabilityCalendar;
}

export interface ReliabilityChart {
  readonly measure: ReliabilityMeasure;
  readonly filters: {
    readonly asset: string | null;
    /** Left out until chosen. An answer read for it holds only its assets. */
    readonly asset_type?: string | null;
  };
  readonly group: "asset" | null;
  /** Sorting by hours orders the groups too; any other sort keeps their names in order. */
  readonly sort?: {
    readonly field: (typeof capability)["sorts"][number];
    readonly direction: "asc" | "desc";
  };
}

export interface ReliabilityEvent {
  asset: ReliabilityAsset;
  from: string;
  to: string;
  ongoing: boolean;
  counted: boolean;
  stops: ReliabilityStop[];
}

/** Tells one measure's events apart: an asset has only one from any instant. */
export const reliabilityEventId = ({
  asset,
  from,
}: Pick<ReliabilityEvent, "asset" | "from">): string =>
  `${asset.id}:${Date.parse(from)}`;

/** One measure's events in a period, and what its figures need besides them. */
export interface ReliabilityReading {
  as_of: string;
  recorded_from: string | null;
  period: ReliabilityPeriod;
  calculation: string;
  events: ReliabilityEvent[];
  /** Kept only for a chart that splits its downtime by date, shift or cause. */
  calendar?: ReliabilityCalendar;
}

export type ReliabilityGap =
  | { kind: "left_out" | "ongoing"; count: number }
  | { kind: "no_events" }
  | { kind: "history_starts"; at: string | null };

export type ReliabilityTargetView =
  | { state: "whole_site_only" }
  | { state: "no_target_set" }
  | {
      state: "no_data" | "on_target" | "off_target";
      direction: TargetDirection;
      entered: number;
      applied: number;
      days: number | null;
    };

export interface ReliabilityComparison {
  from: string;
  to: string;
  previous: ReportFigure;
  change: number | null;
  missing_history: boolean;
}

export interface ReliabilityProjection
  extends Omit<ReportProjection, "unit" | "gaps"> {
  unit: "hours";
  so_far: boolean;
  gaps: ReliabilityGap[];
  target: ReliabilityTargetView;
  comparison: ReliabilityComparison;
}

const HOUR_MS = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();

export function reliabilityPeriods(
  range: { from: number; to: number },
  now: Date,
  timeZone: string,
): Pick<ReliabilityAnswer, "period" | "previous"> {
  const startOf = (day: number) =>
    Date.parse(siteDayBoundary(pmIsoDay(day), timeZone));
  const days = range.to - range.from + 1;
  const today = pmDay(siteToday(now, timeZone));
  const so_far = today <= range.to;
  const sameTime = startOf(today - days) + now.getTime() - startOf(today);
  const period = (from: number, to: number, end: number) => ({
    from: pmIsoDay(from),
    to: pmIsoDay(to),
    starts_at: iso(startOf(from)),
    ends_at: iso(end),
    so_far,
  });
  return {
    period: period(
      range.from,
      range.to,
      so_far ? now.getTime() : startOf(range.to + 1),
    ),
    previous: {
      ...period(
        range.from - days,
        range.to - days,
        so_far
          ? Math.min(sameTime, startOf(today - days + 1))
          : startOf(range.from),
      ),
      so_far: false,
    },
  };
}

interface Interval {
  from: number;
  to: number | null;
  stops: ReliabilityStop[];
}

function intervalsOf(
  stops: readonly ReliabilityStop[],
  asOf: number,
): Interval[] {
  const joined: Interval[] = [];
  const known = stops
    .map((stop) => {
      const to = stop.restarted_at && Date.parse(stop.restarted_at);
      return {
        from: Date.parse(stop.stopped_at),
        to: to && to <= asOf ? to : null,
        stops: [stop],
      };
    })
    .filter(({ from }) => from < asOf)
    .sort((a, b) => a.from - b.from);
  for (const next of known) {
    const last = joined.at(-1);
    if (!last || (last.to !== null && next.from > last.to)) {
      joined.push(next);
      continue;
    }
    last.stops.push(...next.stops);
    last.to =
      last.to === null || next.to === null ? null : Math.max(last.to, next.to);
  }
  return joined;
}

function byAsset(
  stops: readonly ReliabilityStop[],
): Map<string, ReliabilityStop[]> {
  const found = new Map<string, ReliabilityStop[]>();
  for (const stop of stops) {
    const own = found.get(stop.asset_id);
    if (own) own.push(stop);
    else found.set(stop.asset_id, [stop]);
  }
  return found;
}

export function reliabilityStopsNeeded(
  stops: readonly ReliabilityStop[],
  since: string,
  asOf: string,
): ReliabilityStop[] {
  const start = Date.parse(since);
  return [...byAsset(stops).values()].flatMap((own) => {
    const intervals = intervalsOf(own, Date.parse(asOf));
    const first = intervals.findIndex(({ to }) => to === null || to >= start);
    return first < 0
      ? []
      : intervals.slice(Math.max(0, first - 1)).flatMap((each) => each.stops);
  });
}

const wholeSite = ({ filters }: Pick<ReliabilityChart, "filters">) =>
  filters.asset === null && (filters.asset_type ?? null) === null;

const covered = (asset: ReliabilityAsset, from: number, to: number) =>
  Date.parse(asset.recorded_from) <= from &&
  !asset.retired.some(
    (each) =>
      Date.parse(each.from) < to &&
      (each.to === null || Date.parse(each.to) > from),
  );

const stopsBefore = (stops: readonly ReliabilityStop[], end: number) =>
  stops.filter(({ stopped_at }) => Date.parse(stopped_at) < end);

const openAfter = ({ restarted_at }: ReliabilityStop, at: number) =>
  restarted_at === null || Date.parse(restarted_at) > at;

const stopsWithin = (
  stops: readonly ReliabilityStop[],
  from: number,
  to: number,
) => stopsBefore(stops, to).filter((stop) => openAfter(stop, from));

function eventsOf(
  measure: ReliabilityMeasure,
  asset: ReliabilityAsset,
  intervals: readonly Interval[],
  period: ReliabilityPeriod,
  asOf: number,
): ReliabilityEvent[] {
  const start = Date.parse(period.starts_at);
  const end = Date.parse(period.ends_at);
  const within = (at: number) => at >= start && at < end;
  return intervals.flatMap((interval, index): ReliabilityEvent[] => {
    const { from, to, stops } = interval;
    const event = { asset, ongoing: false, counted: true, stops };
    switch (measure) {
      case "downtime": {
        const first = Math.max(from, start);
        const last = Math.min(to ?? end, end);
        if (last <= first) return [];
        const own = stopsWithin(stops, first, last);
        return [
          {
            ...event,
            from: iso(first),
            to: iso(last),
            ongoing: own.some((stop) => openAfter(stop, asOf)),
            stops: own,
          },
        ];
      }
      case "time_to_repair":
        return to !== null && within(to)
          ? [{ ...event, from: iso(from), to: iso(to) }]
          : [];
      case "time_between_stops": {
        const before = intervals[index - 1];
        if (!before || before.to === null || !within(from)) return [];
        return [
          {
            ...event,
            from: iso(before.to),
            to: iso(from),
            counted: covered(asset, before.to, from),
            stops: [...before.stops, ...stopsBefore(stops, end)],
          },
        ];
      }
      default:
        return measure satisfies never;
    }
  });
}

export function reliabilityEvidence(
  answer: ReliabilityAnswer,
  chart: ReliabilityChart,
  group?: { key: string | null },
  which: "period" | "previous" = "period",
): ReliabilityEvent[] {
  if (group && chart.group === null) return [];
  const stops = byAsset(answer.stops);
  const asOf = Date.parse(answer.as_of);
  return answer.assets
    .filter(
      ({ id }) =>
        (chart.filters.asset === null || id === chart.filters.asset) &&
        (!group || id === group.key),
    )
    .flatMap((asset) =>
      eventsOf(
        chart.measure,
        asset,
        intervalsOf(stops.get(asset.id) ?? [], asOf),
        answer[which],
        asOf,
      ),
    )
    .sort(
      (a, b) =>
        Date.parse(b.from) - Date.parse(a.from) ||
        a.asset.id.localeCompare(b.asset.id),
    );
}

const hoursOf = (ms: number, count: number) =>
  Math.floor((20 * ms + count * HOUR_MS) / (2 * count * HOUR_MS)) / 10;

function figureOf(
  measure: ReliabilityMeasure,
  events: readonly ReliabilityEvent[],
  recorded: boolean,
): ReportFigure {
  const counted = events.filter((event) => event.counted);
  const ms = reliabilityEventsMs(counted);
  const none = counted.length === 0;
  const value =
    measure === "downtime"
      ? none && !recorded
        ? null
        : hoursOf(ms, 1)
      : none
        ? null
        : hoursOf(ms, counted.length);
  return { value, records: events.length, counted: counted.length };
}

export function reliabilityTargetProblem(
  value: unknown,
): "not_one_decimal" | "not_positive" | null {
  if (value === null) return null;
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    Math.round(value * 10) / 10 !== value
  )
    return "not_one_decimal";
  return value > 0 ? null : "not_positive";
}

export const reliabilityPeriodDays = ({
  from,
  to,
}: Pick<ReliabilityPeriod, "from" | "to">): number =>
  pmDay(to) - pmDay(from) + 1;

/** A weekly target for this many calendar days, rounded half up once. */
export const weeklyTargetOver = (entered: number, days: number): number =>
  Math.floor((2 * Math.round(entered * 10) * days + 7) / 14) / 10;

/** A chart's whole figure against these targets, scaled to the period where they are a rate. */
export function reliabilityTargetView(
  { targets, period }: Pick<ReliabilityAnswer, "targets" | "period">,
  { measure, filters }: ReliabilityChart,
  value: number | null,
): ReliabilityTargetView {
  if (!wholeSite({ filters })) return { state: "whole_site_only" };
  const entered = targets[measure];
  if (entered === null) return { state: "no_target_set" };
  const { target: direction, target_per } = RELIABILITY_MEASURES[measure];
  const days = target_per === "week" ? reliabilityPeriodDays(period) : null;
  const applied = days === null ? entered : weeklyTargetOver(entered, days);
  const met =
    value !== null &&
    (direction === "at_most" ? value <= applied : value >= applied);
  return {
    state: value === null ? "no_data" : met ? "on_target" : "off_target",
    direction,
    entered,
    applied,
    days,
  };
}

function groupsOf(
  measure: ReliabilityMeasure,
  events: readonly ReliabilityEvent[],
  sort: ReliabilityChart["sort"],
): ReportGroupFigure[] {
  const assets = [
    ...new Map(events.map(({ asset }) => [asset.id, asset])).values(),
  ].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const groups = assets.map((asset) => ({
    key: asset.id,
    label: backlogAssetText(asset),
    ...figureOf(
      measure,
      events.filter((event) => event.asset.id === asset.id),
      true,
    ),
  }));
  if (sort?.field !== "hours") return groups;
  const sign = sort.direction === "asc" ? 1 : -1;
  return groups.sort((a, b) =>
    a.value === null || b.value === null
      ? Number(a.value === null) - Number(b.value === null)
      : sign * (a.value - b.value),
  );
}

const startOfRecords = (recorded_from: string | null) =>
  recorded_from === null ? Number.POSITIVE_INFINITY : Date.parse(recorded_from);

export const reliabilityReading = (
  answer: ReliabilityAnswer,
  chart: ReliabilityChart,
): ReliabilityReading => ({
  as_of: answer.as_of,
  recorded_from: answer.recorded_from,
  period: answer.period,
  calculation: answer.definition[chart.measure].metric,
  events: reliabilityEvidence(answer, chart),
});

export const reliabilityEventsMs = (
  events: readonly Pick<ReliabilityEvent, "from" | "to">[],
): number =>
  events.reduce(
    (sum, { from, to }) => sum + Date.parse(to) - Date.parse(from),
    0,
  );

/** A downtime reading cut to some of its site days, both ends included. */
export function downtimeReadingWithin(
  reading: ReliabilityReading,
  from: string,
  to: string,
): ReliabilityReading {
  const { calendar, period, events } = reading;
  if (!calendar) throw new SessionViewError("reading has no calendar");
  const startOf = (day: string) =>
    Date.parse(siteDayBoundary(day, calendar.time_zone));
  const start = Math.max(startOf(from), Date.parse(period.starts_at));
  const end = Math.min(startOf(addDays(to, 1)), Date.parse(period.ends_at));
  return {
    ...reading,
    period: {
      from,
      to,
      starts_at: iso(start),
      ends_at: iso(end),
      so_far: period.so_far && to === period.to,
    },
    events: events.flatMap((event) => {
      const first = Math.max(Date.parse(event.from), start);
      const last = Math.min(Date.parse(event.to), end);
      if (last <= first) return [];
      return [
        {
          ...event,
          from: iso(first),
          to: iso(last),
          ongoing: event.ongoing && last === Date.parse(event.to),
          stops: stopsWithin(event.stops, first, last),
        },
      ];
    }),
  };
}

/** The figures of a reading, all from its own events. */
export function projectReliabilityReading(
  { events, period, recorded_from }: ReliabilityReading,
  {
    measure,
    group,
    sort,
  }: Pick<ReliabilityChart, "measure" | "group" | "sort">,
): Pick<ReliabilityProjection, "total" | "groups" | "gaps"> {
  const starts = startOfRecords(recorded_from);
  const total = figureOf(measure, events, starts < Date.parse(period.ends_at));
  const gaps: ReliabilityGap[] = [];
  if (starts > Date.parse(period.starts_at))
    gaps.push({ kind: "history_starts", at: recorded_from });
  const ongoing = events.filter((event) => event.ongoing).length;
  if (ongoing > 0) gaps.push({ kind: "ongoing", count: ongoing });
  const leftOut = events.filter((event) => !event.counted).length;
  if (leftOut > 0) gaps.push({ kind: "left_out", count: leftOut });
  if (total.value === null) gaps.push({ kind: "no_events" });
  return {
    total,
    groups: group === null ? [] : groupsOf(measure, events, sort),
    gaps,
  };
}

export function projectReliabilityChart(
  answer: ReliabilityAnswer,
  chart: ReliabilityChart,
): ReliabilityProjection {
  const { measure } = chart;
  const { period, previous } = answer;
  const reading = reliabilityReading(answer, chart);
  const figures = projectReliabilityReading(reading, chart);
  const { total } = figures;
  const starts = startOfRecords(answer.recorded_from);
  const before = figureOf(
    measure,
    reliabilityEvidence(answer, chart, undefined, "previous"),
    starts < Date.parse(previous.ends_at),
  );
  const missing_history = starts > Date.parse(previous.starts_at);

  return {
    unit: RELIABILITY_MEASURES[measure].unit,
    calculation: reading.calculation,
    scope: wholeSite(chart) ? "site" : "subset",
    so_far: period.so_far,
    ...figures,
    target: reliabilityTargetView(answer, chart, total.value),
    comparison: {
      from: previous.from,
      to: previous.to,
      previous: before,
      change:
        missing_history || total.value === null || before.value === null
          ? null
          : Math.round((total.value - before.value) * 10) / 10,
      missing_history,
    },
  };
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  return value;
}

function list(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value))
    throw new SessionViewError(`${path} is not a list`);
  return value;
}

function time(value: unknown, path: string): string {
  const at = str(value, path);
  if (Number.isNaN(Date.parse(at)))
    throw new SessionViewError(`${path} is not a time`);
  return at;
}

const orNull = <T>(
  read: (value: unknown, path: string) => T,
  value: unknown,
  path: string,
): T | null => (value === null ? null : read(value, path));

function perMeasure<T>(
  value: unknown,
  path: string,
  read: (value: unknown, path: string) => T,
): Record<ReliabilityMeasure, T> {
  const given = object(value, path);
  const at = (measure: ReliabilityMeasure) =>
    read(given[measure], `${path}.${measure}`);
  return {
    downtime: at("downtime"),
    time_to_repair: at("time_to_repair"),
    time_between_stops: at("time_between_stops"),
  };
}

function targetValue(value: unknown, path: string): number | null {
  if (
    (value !== null && typeof value !== "number") ||
    reliabilityTargetProblem(value) !== null
  )
    throw new SessionViewError(`${path} is not a target`);
  return value;
}

function finite(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new SessionViewError(`${path} is not a number`);
  return value;
}

export function parseReliabilityTargetView(
  value: unknown,
  measure: ReliabilityMeasure,
): ReliabilityTargetView {
  const given = object(value, "target");
  switch (given.state) {
    case "whole_site_only":
    case "no_target_set":
      return { state: given.state };
    case "no_data":
    case "on_target":
    case "off_target": {
      const { target: direction } = RELIABILITY_MEASURES[measure];
      if (given.direction !== direction)
        throw new SessionViewError("target.direction is not its measure's");
      return {
        state: given.state,
        direction,
        entered: finite(given.entered, "target.entered"),
        applied: finite(given.applied, "target.applied"),
        days: orNull(finite, given.days, "target.days"),
      };
    }
    default:
      throw new SessionViewError("target.state is unknown");
  }
}

export function parseReliabilityComparison(
  value: unknown,
): ReliabilityComparison {
  const given = object(value, "comparison");
  const previous = object(given.previous, "comparison.previous");
  const at = (key: "value" | "records" | "counted") =>
    orNull(finite, previous[key], `comparison.previous.${key}`);
  return {
    from: str(given.from, "comparison.from"),
    to: str(given.to, "comparison.to"),
    previous: {
      value: at("value"),
      records: at("records"),
      counted: at("counted"),
    },
    change: orNull(finite, given.change, "comparison.change"),
    missing_history: bool(given.missing_history, "comparison.missing_history"),
  };
}

function definitionOf(value: unknown, path: string) {
  const given = object(value, path);
  return {
    metric: str(given.metric, `${path}.metric`),
    target: orNull(str, given.target, `${path}.target`),
  };
}

function periodOf(value: unknown, path: string): ReliabilityPeriod {
  const given = object(value, path);
  if (typeof given.so_far !== "boolean")
    throw new SessionViewError(`${path}.so_far is not true or false`);
  return {
    from: str(given.from, `${path}.from`),
    to: str(given.to, `${path}.to`),
    starts_at: time(given.starts_at, `${path}.starts_at`),
    ends_at: time(given.ends_at, `${path}.ends_at`),
    so_far: given.so_far,
  };
}

function assetOf(value: unknown): ReliabilityAsset {
  const given = object(value, "asset");
  return {
    id: str(given.id, "asset.id"),
    code: orNull(str, given.code, "asset.code"),
    name: str(given.name, "asset.name"),
    recorded_from: time(given.recorded_from, "asset.recorded_from"),
    retired: list(given.retired, "asset.retired").map((each) => {
      const span = object(each, "asset.retired");
      return {
        from: time(span.from, "asset.retired.from"),
        to: orNull(time, span.to, "asset.retired.to"),
      };
    }),
  };
}

function causeOf(value: unknown, path: string): PickValue {
  const given = object(value, path);
  return {
    key: str(given.key, `${path}.key`),
    text: str(given.text, `${path}.text`),
  };
}

function shiftRunOf(value: unknown): ReliabilityShiftRun {
  const given = object(value, "shift_run");
  const shift = object(given.shift, "shift_run.shift");
  const run = {
    shift: {
      id: str(shift.id, "shift_run.shift.id"),
      name: str(shift.name, "shift_run.shift.name"),
    },
    day: str(given.day, "shift_run.day"),
    from: time(given.from, "shift_run.from"),
    to: time(given.to, "shift_run.to"),
  };
  if (!isDay(run.day) || Date.parse(run.to) <= Date.parse(run.from))
    throw new SessionViewError("shift_run is not a run");
  return run;
}

function calendarOf(value: unknown): { calendar?: ReliabilityCalendar } {
  if (value === undefined) return {};
  const given = object(value, "calendar");
  return {
    calendar: {
      time_zone: str(given.time_zone, "calendar.time_zone"),
      shift_runs: list(given.shift_runs, "calendar.shift_runs").map(shiftRunOf),
    },
  };
}

function stopOf(value: unknown): ReliabilityStop {
  const given = object(value, "stop");
  const order = object(given.work_order, "stop.work_order");
  const stop = {
    id: str(given.id, "stop.id"),
    asset_id: str(given.asset_id, "stop.asset_id"),
    work_order: {
      id: str(order.id, "stop.work_order.id"),
      code: orNull(str, order.code, "stop.work_order.code"),
    },
    stopped_at: time(given.stopped_at, "stop.stopped_at"),
    restarted_at: orNull(time, given.restarted_at, "stop.restarted_at"),
    ...(given.cause !== undefined && {
      cause: orNull(causeOf, given.cause, "stop.cause"),
    }),
  };
  if (
    stop.restarted_at !== null &&
    Date.parse(stop.restarted_at) < Date.parse(stop.stopped_at)
  )
    throw new SessionViewError("stop restarts before it stops");
  return stop;
}

export function parseReliabilityEvent(value: unknown): ReliabilityEvent {
  const given = object(value, "event");
  const event = {
    asset: assetOf(given.asset),
    from: time(given.from, "event.from"),
    to: time(given.to, "event.to"),
    ongoing: bool(given.ongoing, "event.ongoing"),
    counted: bool(given.counted, "event.counted"),
    stops: list(given.stops, "event.stops").map(stopOf),
  };
  if (Date.parse(event.to) < Date.parse(event.from))
    throw new SessionViewError("event ends before it starts");
  if (
    event.stops.length === 0 ||
    event.stops.some(({ asset_id }) => asset_id !== event.asset.id)
  )
    throw new SessionViewError("event is not from its asset's stops");
  return event;
}

export function parseReliabilityReading(value: unknown): ReliabilityReading {
  const given = object(value, "reliability");
  const events = list(given.events, "events").map(parseReliabilityEvent);
  if (new Set(events.map(reliabilityEventId)).size !== events.length)
    throw new SessionViewError("events lists an event twice");
  return {
    as_of: time(given.as_of, "as_of"),
    recorded_from: orNull(time, given.recorded_from, "recorded_from"),
    period: periodOf(given.period, "period"),
    calculation: str(given.calculation, "calculation"),
    events,
    ...calendarOf(given.calendar),
  };
}

export function parseReliabilityAnswer(body: unknown): ReliabilityAnswer {
  const given = object(body, "reliability");
  const assets = list(given.assets, "assets").map(assetOf);
  const stops = list(given.stops, "stops").map(stopOf);
  const known = new Set(assets.map(({ id }) => id));
  if (known.size !== assets.length)
    throw new SessionViewError("assets lists an asset twice");
  if (new Set(stops.map(({ id }) => id)).size !== stops.length)
    throw new SessionViewError("stops lists a stop twice");
  if (!stops.every(({ asset_id }) => known.has(asset_id)))
    throw new SessionViewError("stops names an asset it does not describe");
  return {
    site_id: str(given.site_id, "site_id"),
    as_of: time(given.as_of, "as_of"),
    recorded_from: orNull(time, given.recorded_from, "recorded_from"),
    period: periodOf(given.period, "period"),
    previous: periodOf(given.previous, "previous"),
    targets: perMeasure(given.targets, "targets", targetValue),
    definition: perMeasure(given.definition, "definition", definitionOf),
    assets,
    stops,
    ...calendarOf(given.calendar),
  };
}
