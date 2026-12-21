import { t } from "@hum/i18n/session";
import { isObject } from "./parse.ts";
import { readPmSavedChecklist } from "./pm-contents.ts";
import { formatLocale, intervalDay } from "./pm-interval-proposal.ts";
import {
  type PmAssetState,
  type PmCheckpointOutcome,
  type PmCycleOutcome,
  pmDay,
  pmIsoDay,
} from "./pm-schedule.ts";
import {
  type PmOutcome,
  type PmPreview,
  type PmRowOpenOrder,
  type PmScheduleDraft,
  type PmScheduleRow,
  type PmStateFilter,
  type PmView,
  pmByDue,
  pmHistory,
  pmPreview,
  pmSearchFinds,
  pmView,
  readPmOutcome,
  readPmRowOpenOrder,
  readPmSchedule,
} from "./pms.ts";
import {
  type CheckpointState,
  type RouteOutcomeCount,
  type RouteProgress,
  type RouteStop,
  type RouteStopReading,
  routeOutcomeCount,
} from "./routes.ts";

// What a route's list row and page show (#522, DESIGN.md "Routes"), read
// from the server's answer and worked out once for the web and the phones.

export interface RouteLocation {
  id: string;
  name: string;
  /** From the top of the site down to this location, its own name last. */
  path: string[];
}

export interface RouteStopView extends RouteStop {
  /** Walking order, from 1. */
  position: number;
  asset_name: string | null;
  asset_code: string | null;
  asset_state: PmAssetState | null;
  place: { id: string; name: string } | null;
  retired_at: string | null;
}

export interface RouteOutcome extends PmOutcome {
  checkpoints: PmCheckpointOutcome[];
  counts: RouteOutcomeCount;
  skipped_by_name: string | null;
}

export interface RouteOpenOrder extends PmRowOpenOrder {
  /** Its lead, else its first person, else its crew. */
  assigned_to: string | null;
  progress: RouteProgress | null;
  /** Its stops as they were made, which an edit of the route leaves alone. */
  checkpoints: { id: string; asset_id: string; state: CheckpointState }[];
}

/** A PM with `kind: "route"`: it holds a location and stops, never an asset. */
export interface RouteRow extends PmScheduleRow {
  kind: "route";
  asset_id: null;
  location_id: string;
  location: RouteLocation | null;
  stops: RouteStopView[];
  /** A route repeats by time only, so its time trigger is always there. */
  interval_days: number;
  start_on: string;
  lead_days: number;
  open_work_order: RouteOpenOrder | null;
  last_outcome: RouteOutcome | null;
}

export interface RouteVersion {
  id: string;
  number: number;
  created_at: string | null;
  created_by_name: string | null;
}

export interface RouteDetail {
  kind: "route";
  pm: RouteRow;
  version: RouteVersion | null;
  outcomes: RouteOutcome[];
  open: RouteOpenOrder | null;
}

const ASSET_STATES: readonly unknown[] = [
  "in_service",
  "out_of_service",
  "in_storage",
  "retired",
] satisfies PmAssetState[];
const CYCLE_OUTCOMES: readonly unknown[] = [
  "on_time",
  "early",
  "late",
  "overdue",
  "skipped",
  "paused",
  "switched_off",
] satisfies PmCycleOutcome[];
const CHECKPOINT_STATES: readonly unknown[] = [
  "active",
  "left_out",
  "dropped",
] satisfies CheckpointState[];

const text = (v: unknown): string | null =>
  typeof v === "string" && v !== "" ? v : null;
const count = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const each = <T>(v: unknown, read: (row: unknown) => T | null): T[] =>
  list(v)
    .map(read)
    .filter((row): row is T => row !== null);

function readLocation(value: unknown): RouteLocation | null {
  if (!isObject(value)) return null;
  const id = text(value.id);
  const name = text(value.name);
  if (!id || !name) return null;
  const path = list(value.path).filter(
    (part): part is string => typeof part === "string",
  );
  return { id, name, path: path.length > 0 ? path : [name] };
}

function readReading(value: unknown): RouteStopReading | null {
  return isObject(value) && typeof value.meter_id === "string"
    ? { meter_id: value.meter_id, required: value.required === true }
    : null;
}

function readStop(value: unknown): RouteStopView | null {
  if (!isObject(value)) return null;
  const asset = text(value.asset_id);
  const position = count(value.position);
  if (!asset || position === null) return null;
  const place = isObject(value.place) ? value.place : null;
  const placeId = text(place?.id);
  const placeName = text(place?.name);
  return {
    position,
    asset_id: asset,
    asset_name: text(value.asset_name),
    asset_code: text(value.asset_code),
    asset_state: ASSET_STATES.includes(value.asset_state)
      ? (value.asset_state as PmAssetState)
      : null,
    place: placeId && placeName ? { id: placeId, name: placeName } : null,
    retired_at: text(value.retired_at),
    checklist: readPmSavedChecklist(value.checklist) ?? [],
    readings: each(value.readings, readReading),
  };
}

function readCheckpointOutcome(value: unknown): PmCheckpointOutcome | null {
  return isObject(value) &&
    typeof value.asset_id === "string" &&
    CYCLE_OUTCOMES.includes(value.outcome)
    ? (value as unknown as PmCheckpointOutcome)
    : null;
}

export function readRouteOutcome(value: unknown): RouteOutcome | null {
  const outcome = readPmOutcome(value);
  if (!outcome || !isObject(value)) return null;
  const checkpoints = each(value.checkpoints, readCheckpointOutcome);
  return {
    ...outcome,
    checkpoints,
    counts: routeOutcomeCount(checkpoints),
    skipped_by_name: text(value.skipped_by_name),
  };
}

function readProgress(value: unknown): RouteProgress | null {
  if (!isObject(value)) return null;
  const done = count(value.done);
  const skipped = count(value.skipped);
  const left_out = count(value.left_out);
  const to_do = count(value.to_do);
  const total = count(value.total);
  return done === null ||
    skipped === null ||
    left_out === null ||
    to_do === null ||
    total === null
    ? null
    : { done, skipped, left_out, to_do, total, next: text(value.next) };
}

function readOpen(
  value: unknown,
  row: Record<string, unknown>,
): RouteOpenOrder | null {
  if (!isObject(value)) return null;
  // The list keeps the cycle's due point on the route, not on its order.
  const order = readPmRowOpenOrder({
    ...value,
    pm_due_on: value.pm_due_on ?? row.open_due_on,
    pm_cycle_index: value.pm_cycle_index ?? row.cycle_index,
  });
  if (!order) return null;
  return {
    ...order,
    assigned_to: text(value.assigned_to),
    progress: readProgress(value.progress),
    checkpoints: each(value.checkpoints, (c) =>
      isObject(c) &&
      typeof c.id === "string" &&
      typeof c.asset_id === "string" &&
      CHECKPOINT_STATES.includes(c.state)
        ? {
            id: c.id,
            asset_id: c.asset_id,
            state: c.state as CheckpointState,
          }
        : null,
    ),
  };
}

/** Whether an answered PM row is a route, before anything else is read. */
export function isRoute(row: unknown): boolean {
  return isObject(row) && row.kind === "route";
}

export function readRouteRow(value: unknown): RouteRow | null {
  if (!isObject(value) || value.kind !== "route") return null;
  const location = text(value.location_id);
  const pm = location && readPmSchedule(value, location);
  if (!location || !pm) return null;
  const { interval_days, start_on, lead_days } = pm;
  if (interval_days === null || start_on === null || lead_days === null)
    return null;
  return {
    ...pm,
    interval_days,
    start_on,
    lead_days,
    kind: "route",
    asset_id: null,
    location_id: location,
    location: readLocation(value.location),
    stops: each(value.stops, readStop).sort((a, b) => a.position - b.position),
    open_work_order: readOpen(value.open_work_order, value),
    last_outcome: readRouteOutcome(value.last_outcome),
  };
}

/** `GET /pms/:id` and every action under it, for a route. */
export function readRouteDetail(body: unknown): RouteDetail | null {
  if (!isObject(body) || !isObject(body.pm)) return null;
  const pm = readRouteRow({
    ...body.pm,
    location: body.location,
    stops: body.stops,
    open_work_order: body.open_work_order,
  });
  if (!pm) return null;
  const outcomes = pmHistory(
    each(body.outcomes, readRouteOutcome),
  ) as RouteOutcome[];
  const version = isObject(body.version) ? body.version : null;
  const versionId = text(version?.id);
  const number = count(version?.number);
  return {
    kind: "route",
    pm: { ...pm, last_outcome: outcomes[0] ?? null },
    version:
      versionId && number !== null
        ? {
            id: versionId,
            number,
            created_at: text(version?.created_at),
            created_by_name: text(version?.created_by_name),
          }
        : null,
    outcomes,
    open: pm.open_work_order,
  };
}

/** A stop's asset is paused: the stop stays, and work orders leave it out. */
export function routeStopPaused(
  stop: Pick<RouteStopView, "asset_state">,
): boolean {
  return (
    stop.asset_state === "out_of_service" || stop.asset_state === "in_storage"
  );
}

/** The stops a route still walks; a Retired asset's is dropped for good. */
export function routeLiveStops(route: Pick<RouteRow, "stops">) {
  return route.stops.filter((stop) => stop.asset_state !== "retired");
}

export function routeRetiredStops(route: Pick<RouteRow, "stops">) {
  return route.stops.filter((stop) => stop.asset_state === "retired");
}

/** `Labeler LB-3`. */
export function routeAssetLabel(
  stop: Pick<RouteStopView, "asset_name" | "asset_code">,
): string | null {
  return (
    [stop.asset_name, stop.asset_code].filter(Boolean).join(" ").trim() || null
  );
}

/** A route pauses only when every asset it walks is paused (PM rule 9). */
function routeAssetState(route: Pick<RouteRow, "stops">): PmAssetState {
  const live = routeLiveStops(route);
  if (route.stops.length > 0 && live.length === 0) return "retired";
  const paused = live.find(routeStopPaused);
  return paused?.asset_state && live.every(routeStopPaused)
    ? paused.asset_state
    : "in_service";
}

export function routeView(
  pm: RouteRow,
  siteShare: number,
  open: RouteOpenOrder | null = pm.open_work_order,
): PmView<RouteRow> {
  const view = pmView(pm, {
    assetState: routeAssetState(pm),
    siteShare,
    open,
    last: pm.last_outcome,
  });
  // While every asset is paused no work order comes, whatever day is saved.
  return view.state === "paused" && view.next.kind === "date"
    ? { ...view, next: { kind: "not_scheduled" } }
    : view;
}

/** `2 of 7 checkpoints done`: a left-out stop is in neither number. */
export function routeDoneOf(progress: RouteProgress): {
  done: number;
  of: number;
} {
  return { done: progress.done, of: progress.total - progress.left_out };
}

/** The list's Routes group: what the search and state filter keep, by due. */
export function routeList(
  views: readonly PmView<RouteRow>[],
  filter: { query: string; state: PmStateFilter },
): PmView<RouteRow>[] {
  return views
    .filter(
      ({ pm, state }) =>
        (filter.state === "all" || state === filter.state) &&
        pmSearchFinds(filter.query, [
          pm.title,
          pm.code,
          pm.open_work_order?.code ?? null,
          ...(pm.location?.path ?? []),
        ]),
    )
    .sort(pmByDue);
}

export interface RouteDueDay {
  /** Days from today; negative once it is past. */
  in_days: number;
  /** The weekday, when every due point falls on it. */
  weekday: string | null;
}

export function routeDueDay(
  due_on: string,
  pm: Pick<PmScheduleRow, "interval_days" | "mode">,
  today: string,
): RouteDueDay {
  return {
    in_days: pmDay(due_on) - pmDay(today),
    weekday:
      pm.mode === "fixed" && pm.interval_days === 7 ? weekdayOf(due_on) : null,
  };
}

function weekdayOf(day: string): string {
  return new Intl.DateTimeFormat(formatLocale(), {
    weekday: "long",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`));
}

/** How many routes walk each asset, by asset id. */
export function routesByAsset(
  routes: readonly Pick<RouteRow, "stops">[],
): Map<string, number> {
  const on = new Map<string, number>();
  for (const route of routes)
    for (const stop of routeLiveStops(route))
      on.set(stop.asset_id, (on.get(stop.asset_id) ?? 0) + 1);
  return on;
}

export type RouteOutcomeTone = "clear" | "amber" | "neutral";

export interface RouteOutcomeLines {
  kind: "counts" | "skipped" | "paused" | "switched_off";
  tone: RouteOutcomeTone;
  /** `5 of 7 on time`, `Cycle skipped`, `Paused`. */
  title: string;
  /** Every part that is not zero, or who skipped the cycle and why. */
  detail: string | null;
  /** The detail as history gives it, with the late assets named. */
  history: string | null;
}

/**
 * The two lines of a route cycle's outcome. The total is the checkpoints
 * that count; one left out for a paused asset stands apart from it.
 */
export function routeOutcomeLines(
  outcome: Pick<
    RouteOutcome,
    "outcome" | "reason" | "checkpoints" | "counts" | "skipped_by_name"
  >,
  stops: readonly Pick<
    RouteStopView,
    "asset_id" | "asset_name" | "asset_code"
  >[],
): RouteOutcomeLines {
  const { counts } = outcome;
  if (outcome.outcome === "skipped") {
    const said =
      [
        outcome.skipped_by_name,
        outcome.reason &&
          t("session.routes.quoted", { reason: outcome.reason }),
      ]
        .filter(Boolean)
        .join(" · ") || null;
    return {
      kind: "skipped",
      tone: "neutral",
      title: t("session.routes.cycleSkipped"),
      detail: said,
      history: said,
    };
  }
  if (outcome.outcome === "paused") {
    const why = t("session.routes.everyAssetPaused");
    return {
      kind: "paused",
      tone: "neutral",
      title: t("session.routes.paused"),
      detail: why,
      history: why,
    };
  }
  if (outcome.outcome === "switched_off")
    return {
      kind: "switched_off",
      tone: "neutral",
      title: t("session.routes.switchedOff"),
      detail: outcome.reason,
      history: outcome.reason,
    };
  const late = outcome.checkpoints
    .filter((c) => c.outcome === "late")
    .map((c) => {
      const stop = stops.find((s) => s.asset_id === c.asset_id);
      return stop ? routeAssetLabel(stop) : null;
    });
  const lateNames = late.every((name) => name !== null) ? late.join(", ") : "";
  const parts = (named: boolean) =>
    [
      counts.early > 0 && t("session.routes.early", { count: counts.early }),
      counts.late > 0 &&
        (named && lateNames
          ? t("session.routes.lateNamed", {
              count: counts.late,
              assets: lateNames,
            })
          : t("session.routes.late", { count: counts.late })),
      counts.skipped > 0 &&
        t("session.routes.skipped", { count: counts.skipped }),
      counts.overdue > 0 &&
        t("session.routes.overdue", { count: counts.overdue }),
      counts.left_out > 0 &&
        t("session.routes.leftOut", { count: counts.left_out }),
      counts.switched_off > 0 &&
        t("session.routes.offParts", { count: counts.switched_off }),
    ]
      .filter(Boolean)
      .join(" · ") || null;
  return {
    kind: "counts",
    tone: counts.on_time === counts.total ? "clear" : "amber",
    title: t("session.routes.onTime", {
      onTime: counts.on_time,
      total: counts.total,
    }),
    detail: parts(false),
    history: parts(true),
  };
}

export type RoutePreview =
  | { kind: "none" }
  | { kind: "failed" }
  | {
      kind: "ready";
      /** The next due points; one only when the rest follow a completion. */
      due: string[];
      rest: "repeats" | "after_completion";
      opens:
        | { kind: "due_day" }
        /** A whole-week interval and a lead under a week: one weekday fits all. */
        | { kind: "weekday"; weekday: string }
        | { kind: "days"; days: number };
      /** An edit with an open order: the new schedule starts after it. */
      after_open: string | null;
    };

/** The builder's Schedule preview, from the same engine as an asset PM's. */
export function routePreview(
  draft: PmScheduleDraft,
  at: Parameters<typeof pmPreview>[1],
): RoutePreview {
  const preview: PmPreview = pmPreview(draft, at);
  if (preview.kind === "failed") return { kind: "failed" };
  if (preview.kind !== "ready") return { kind: "none" };
  const interval = Number(draft.interval_days.trim());
  const lead = Number(draft.lead_days.trim());
  const { current } = preview;
  if (current?.kind === "after_completion") return { kind: "none" };
  const first =
    preview.opens_order?.due_on ??
    (current?.kind === "date" ? current.due_on : preview.first.due_on);
  const repeats = draft.mode === "fixed";
  const opensOn = pmIsoDay(pmDay(first) - lead);
  return {
    kind: "ready",
    due: repeats
      ? [0, 1, 2].map((n) => pmIsoDay(pmDay(first) + n * interval))
      : [first],
    rest: repeats ? "repeats" : "after_completion",
    opens:
      lead === 0
        ? { kind: "due_day" }
        : lead < 7 && (!repeats || interval % 7 === 0)
          ? { kind: "weekday", weekday: weekdayOf(opensOn) }
          : { kind: "days", days: lead },
    after_open: current?.kind === "after_open_order" ? current.due_on : null,
  };
}

/** `Mon 14 Dec`, as every route surface writes a day. */
export function routeDayText(day: string): string {
  return intervalDay(day, { year: false, weekday: true });
}
