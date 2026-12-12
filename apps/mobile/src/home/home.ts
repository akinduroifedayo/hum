import {
  mayHere,
  type Role,
  type Session,
  type TodaySection,
} from "@hum/session";
import { formatPhoneDuration } from "../work-orders/hold-model.ts";
import type { StartOffer, TodayRow } from "../work-orders/today.ts";

// What's yours now on the phone's Today (#864): one place takes the shared
// classifier's sections (`todayOf`) and decides the featured job, the
// groups, the count and the screen's state, so a restyle draws from it.

/**
 * Today's to-do order as last snapshotted. Under one key the to-do jobs keep
 * this order and jobs not in it stay hidden; the key is the shift (or the
 * site day), the refresh count and whether the phone has synced once.
 */
export interface FrozenOrder {
  key: string;
  order: readonly string[];
}

interface HomeRow {
  order: Pick<TodayRow["order"], "id" | "status" | "estimated_hours">;
  timer: Pick<TodayRow["timer"], "state">;
}

export interface HomeInput {
  /** The `todayOf` result, or the part of it the model reads. */
  today: {
    today: string;
    shift: { day: string; shift: { id: string } } | null;
    sections: Record<TodaySection, readonly HomeRow[]>;
  };
  refreshCount: number;
  online: boolean;
  syncError: boolean;
  syncedOnce: boolean;
  frozen: FrozenOrder | null;
}

export type HomeState = "loading" | "empty" | "allDone" | "busy";

export interface Home {
  featured: { id: string; inProgress: boolean } | null;
  /** Work order IDs in the order the screen lists them. */
  groups: {
    inProgress: string[];
    next: string[];
    onHold: string[];
    upNext: string[];
    done: string[];
  };
  count: number;
  hours: number;
  state: HomeState;
  /** The same object as the input's while its key holds. */
  frozen: FrozenOrder;
}

export function homeOf({
  today: { sections, today, shift },
  refreshCount,
  online,
  syncError,
  syncedOnce,
  frozen,
}: HomeInput): Home {
  const toDo = sections.up_next.filter((row) => row.order.status !== "on_hold");
  const heldRows = [
    ...sections.up_next.filter((row) => row.order.status === "on_hold"),
    ...sections.carried_over,
  ];
  const shiftKey = shift ? `${shift.day}/${shift.shift.id}` : today;
  const key = `${shiftKey}/${refreshCount}/${syncedOnce}`;
  const snapshot =
    frozen?.key === key
      ? frozen
      : {
          key,
          order: [...toDo, ...heldRows, ...sections.active].map(
            (row) => row.order.id,
          ),
        };
  const byId = new Map(toDo.map((row) => [row.order.id, row]));
  const ordered = snapshot.order.flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
  const visible = new Set(snapshot.order);
  const held = heldRows.filter((row) => visible.has(row.order.id));
  const next = sections.active.length === 0 ? ordered[0] : undefined;
  const upcoming = next ? ordered.slice(1) : ordered;
  const count = sections.active.length + ordered.length + held.length;
  const loading =
    count === 0 &&
    sections.done.length === 0 &&
    !syncedOnce &&
    online &&
    !syncError;
  const featuredActive =
    sections.active.find((row) => row.timer.state === "running") ??
    sections.active[0];
  const hours = [...sections.active, ...ordered, ...held].reduce(
    (sum, row) => sum + (row.order.estimated_hours ?? 0),
    0,
  );
  const ids = (rows: readonly HomeRow[]) => rows.map((row) => row.order.id);
  return {
    featured: featuredActive
      ? { id: featuredActive.order.id, inProgress: true }
      : next
        ? { id: next.order.id, inProgress: false }
        : null,
    groups: {
      inProgress: featuredActive
        ? ids([
            featuredActive,
            ...sections.active.filter((row) => row !== featuredActive),
          ])
        : [],
      next: next ? [next.order.id] : [],
      onHold: ids(held),
      upNext: ids(upcoming),
      done: ids(sections.done),
    },
    count,
    hours,
    state: loading
      ? "loading"
      : count > 0
        ? "busy"
        : sections.done.length > 0
          ? "allDone"
          : "empty",
    frozen: snapshot,
  };
}

// The Now plate and Later today (#820, DESIGN.md *Now plate and Later
// today*): what the restyle draws, read from the model above. No new data
// and no new decisions: the featured job, the order and the states are
// `homeOf`'s; the start offer and who may hold are the shipped ones.

/** The quiet line `Home` shows instead of a list, if any. */
export type HomeQuietLine = "nothingOnList" | "nothingNeedsYou";

/**
 * No jobs today: `Nothing on your list today`. All done: `Nothing needs you
 * right now`, with `Done today · N` under it. A day with only held jobs has
 * no plate and no quiet line; loading has neither.
 */
export function quietLineOf(state: HomeState): HomeQuietLine | null {
  return state === "empty"
    ? "nothingOnList"
    : state === "allDone"
      ? "nothingNeedsYou"
      : null;
}

/**
 * `Later today`: every open job but the plate's, in #161's order: other jobs
 * in progress, jobs on hold, then the jobs not started.
 */
export function laterTodayOf(
  home: Pick<Home, "featured" | "groups">,
): string[] {
  const { inProgress, next, onHold, upNext } = home.groups;
  return [...inProgress, ...onHold, ...next, ...upNext].filter(
    (id) => id !== home.featured?.id,
  );
}

/**
 * The plate's card and buttons, by the featured job (DESIGN.md's three-row
 * table). Lifted only while the job is in progress. The primary is the
 * shipped start offer: `Start work`, `Start my timer`, or none while the
 * person's timer runs. The secondary is `Put on hold…` on a job in progress
 * for someone who may hold it, otherwise `More`.
 */
export interface PlateActions {
  lifted: boolean;
  primary: StartOffer;
  secondary: "hold" | "more";
}

export function plateActionsOf({
  inProgress,
  start,
  mayHold,
}: {
  inProgress: boolean;
  start: StartOffer;
  mayHold: boolean;
}): PlateActions {
  return {
    lifted: inProgress,
    primary: start,
    secondary: inProgress && mayHold ? "hold" : "more",
  };
}

/** The meta row's pill: `In progress`, else `Not ready` when a check is unmet. */
export function platePillOf({
  inProgress,
  unmet,
}: {
  inProgress: boolean;
  unmet: boolean;
}): "inProgress" | "notReady" | null {
  return inProgress ? "inProgress" : unmet ? "notReady" : null;
}

export type ReadoutKind = "myTime" | "steps" | "priority" | "estimate";

export interface ReadoutCell {
  kind: ReadoutKind;
  value: string;
}

/**
 * The plate's readout strip, left to right: `my time` while the job is in
 * progress, otherwise `steps` done over total when it has a checklist; then
 * `priority` and `estimate`. A cell with no data is left out.
 */
export function plateReadoutOf({
  inProgress,
  myTimeMs,
  steps,
  priority,
  estimatedHours,
}: {
  inProgress: boolean;
  myTimeMs: number;
  /** The checklist's counts, or null when the phone holds none. */
  steps: { done: number; total: number } | null;
  priority: number | null;
  estimatedHours: number | null;
}): ReadoutCell[] {
  const first: ReadoutCell | null = inProgress
    ? { kind: "myTime", value: formatPhoneDuration(myTimeMs) }
    : steps && steps.total > 0
      ? { kind: "steps", value: `${steps.done}/${steps.total}` }
      : null;
  return [
    first,
    priority === null ? null : { kind: "priority", value: String(priority) },
    estimatedHours === null
      ? null
      : { kind: "estimate", value: hoursText(estimatedHours) },
  ].filter((cell): cell is ReadoutCell => cell !== null);
}

/**
 * A `Later today` row's time column: the start time, else the planned
 * duration, else nothing.
 */
export function laterTimeOf({
  startTime,
  estimatedHours,
}: {
  startTime: string | null;
  estimatedHours: number | null;
}): string | null {
  return (
    startTime ?? (estimatedHours === null ? null : hoursText(estimatedHours))
  );
}

/**
 * `Start a Breakdown now ›` as a plain list row (#820, point 6): only where
 * `+ › Work order` doesn't start on-the-spot work. For someone who also
 * plans, that action opens the planner's new work order instead, so the row
 * stays for them; for a Technician the add sheet replaces it.
 */
export function onSpotRowShows({
  onTheSpot,
  plans,
  state,
}: {
  onTheSpot: boolean;
  plans: boolean;
  state: HomeState;
}): boolean {
  return onTheSpot && plans && state !== "loading";
}

/** A planned duration as Today shows it: `1.5 h`. */
const hoursText = (hours: number) => `${hours} h`;

/**
 * Whether the person gets Today's personal list: a guest, or a Technician or
 * Team lead (by a site or company role) who may start work at this site.
 */
export function hasPersonalList({
  guest,
  shown,
}: {
  /** The real session's guest, not a previewed role's. */
  guest: boolean;
  shown: Session;
}): boolean {
  const workRoles: Role[] = [
    ...(shown.rolesAt[shown.currentSiteCode] ?? []),
    ...(shown.companyRole ? [shown.companyRole] : []),
  ];
  return (
    guest ||
    (workRoles.some((role) => role === "Technician" || role === "Team lead") &&
      mayHere(shown, "startAndCompleteWork"))
  );
}

/**
 * The Now plate's hand-off (#824 A1, DESIGN.md › Phone gestures): after the
 * plate's job is completed it leaves for `Done today`, and the next job's
 * plate (`next`) or, after the last job, the quiet line (`last`) takes the
 * Now slot with a cross-fade. Any other change of plate (a hold, a refresh)
 * swaps at once.
 */
export type HandOff = "next" | "last";

export function handOffOf(
  was: string | null,
  home: Pick<Home, "featured" | "groups">,
): HandOff | null {
  if (was === null || home.featured?.id === was) return null;
  if (!home.groups.done.includes(was)) return null;
  return home.featured ? "next" : "last";
}
