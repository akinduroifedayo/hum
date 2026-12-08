import { perLanguage } from "@hum/i18n";
import { recordKeyAt, recordText, t } from "@hum/i18n/session";
import { viewerMay } from "./guests.ts";
import { isObject } from "./parse.ts";
import type { Action, Role } from "./roles.ts";
import { mayWorkOn, type SiteCrew, type WorkOrderPlan } from "./schedule.ts";
import type { ReasonProblem, WorkOrderStatus } from "./work-order-lifecycle.ts";

// On hold with reasons, and each person's time (#158; WO rules 8, 9, 24).

// Hold reasons: a site's list (WO rule 9), the defaults when it saved none.

export interface HoldReason {
  /** Stays when the name changes; a hold keeps the name it was given. */
  key: string;
  name: string;
  /** Retired: not offered for new holds, kept on old ones. Never removed. */
  retired_at: string | null;
  retired_by: string | null;
  /**
   * The icon an Admin picked when adding it (#356), or null when none was
   * picked (the starter five and reasons from before #356). Never changes.
   */
  icon_key: HoldReasonIcon | null;
}

// Hold reason icons (DESIGN.md "Icons for every status and reason", #356):
// the set an Admin picks from when adding a reason, `hold` first.
export const holdReasonIcons = [
  "hold",
  "part",
  "machine-access",
  "vendor",
  "approval",
  "information",
] as const;
export type HoldReasonIcon = (typeof holdReasonIcons)[number];

export function isHoldReasonIcon(value: unknown): value is HoldReasonIcon {
  return (
    typeof value === "string" &&
    (holdReasonIcons as readonly string[]).includes(value)
  );
}

/** The icon each starter reason shows without a picked one. */
const STARTER_HOLD_REASON_ICONS: ReadonlyMap<string, HoldReasonIcon> = new Map([
  ["parts", "part"],
  ["machine_access", "machine-access"],
  ["vendor", "vendor"],
  ["approval", "approval"],
  ["information", "information"],
]);

function inferredHoldReasonIcon(key: string): HoldReasonIcon {
  return STARTER_HOLD_REASON_ICONS.get(key) ?? "hold";
}

/** A reason's icon: the one picked, else its starter key's, else `hold`. */
export function holdReasonIconOf(
  reason: Pick<HoldReason, "key" | "icon_key">,
): HoldReasonIcon {
  return reason.icon_key ?? inferredHoldReasonIcon(reason.key);
}

/** The icon for a hold's reason key, looked up in the site's list (retired ones included). */
export function holdReasonIconFor(
  reasons: readonly HoldReason[],
  key: string,
): HoldReasonIcon {
  const reason = reasons.find((r) => r.key === key);
  return reason ? holdReasonIconOf(reason) : inferredHoldReasonIcon(key);
}

export interface HoldReasons {
  reasons: HoldReason[];
  /** 0 while the site uses the defaults. */
  version: number;
}

// DESIGN.md *Hold reasons* names (#372). The shorter names before them
// (`.2`-`.5`) stay in the catalog for sites and holds that kept them.
export const DEFAULT_HOLD_REASONS: readonly HoldReason[] = perLanguage(() =>
  [
    ["parts", t("session.work-order-time.DEFAULT_HOLD_REASONS")],
    ["machine_access", t("session.work-order-time.DEFAULT_HOLD_REASONS.6")],
    ["vendor", t("session.work-order-time.DEFAULT_HOLD_REASONS.7")],
    ["approval", t("session.work-order-time.DEFAULT_HOLD_REASONS.8")],
    ["information", t("session.work-order-time.DEFAULT_HOLD_REASONS.9")],
  ].map(([key, name]) => ({
    key: key as string,
    name: name as string,
    retired_at: null,
    retired_by: null,
    icon_key: null,
  })),
);

export const defaultHoldReasons: HoldReasons = perLanguage(() => ({
  reasons: [...DEFAULT_HOLD_REASONS],
  version: 0,
}));

export const MAX_HOLD_REASON_LENGTH = 120;
export const MAX_HOLD_NOTE_LENGTH = 1000;
const MAX_HOLD_REASONS = 100;
const KEY = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The reasons people may pick now, in the order they see them. */
export function liveHoldReasons(reasons: readonly HoldReason[]): HoldReason[] {
  return reasons.filter((r) => r.retired_at === null);
}

const chars = (text: string) => [...text].length;

function nameProblem(name: string): ReasonProblem | null {
  const trimmed = name.trim();
  if (trimmed === "") return "blank";
  return chars(trimmed) > MAX_HOLD_REASON_LENGTH ? "too_long" : null;
}

export type HoldReasonsError =
  | { error: "invalid"; field: "name"; problem: ReasonProblem }
  | { error: "hold_reasons_none_live" }
  | { error: "hold_reason_name_taken" }
  | { error: "hold_reason_kept" };

/** What is wrong with a whole list, or null. */
export function holdReasonsProblem(
  reasons: readonly HoldReason[],
): HoldReasonsError | null {
  for (const r of reasons) {
    const problem = nameProblem(r.name);
    if (problem) return { error: "invalid", field: "name", problem };
  }
  const live = liveHoldReasons(reasons);
  if (live.length === 0) return { error: "hold_reasons_none_live" };
  const names = new Set(live.map((r) => r.name.trim().toLowerCase()));
  if (names.size !== live.length) return { error: "hold_reason_name_taken" };
  return null;
}

/** One row of the list an Admin saves: a key for an existing reason, none for a new one. */
export interface HoldReasonInput {
  key: string | null;
  name: string;
  retired: boolean;
  /** The picked icon; only a new row's counts (an existing reason keeps its own). */
  icon_key: HoldReasonIcon | null;
}

export function parseHoldReasonsInput(
  value: unknown,
): { version: number; reasons: HoldReasonInput[] } | null {
  if (!isObject(value) || !exactKeys(value, ["version", "reasons"]))
    return null;
  const { version, reasons } = value;
  if (
    typeof version !== "number" ||
    !Number.isInteger(version) ||
    version < 0 ||
    !Array.isArray(reasons) ||
    reasons.length === 0 ||
    reasons.length > MAX_HOLD_REASONS
  )
    return null;
  const out: HoldReasonInput[] = [];
  for (const r of reasons) {
    // A web from before #356 sends no icon.
    if (
      !isObject(r) ||
      !(
        exactKeys(r, ["key", "name", "retired"]) ||
        exactKeys(r, ["key", "name", "retired", "icon_key"])
      )
    )
      return null;
    const icon = r.icon_key ?? null;
    if (icon !== null && !isHoldReasonIcon(icon)) return null;
    if (r.key !== null && (typeof r.key !== "string" || !KEY.test(r.key)))
      return null;
    if (
      typeof r.name !== "string" ||
      r.name.length > 4 * MAX_HOLD_REASON_LENGTH ||
      r.name.includes("\0") ||
      typeof r.retired !== "boolean"
    )
      return null;
    out.push({ key: r.key, name: r.name, retired: r.retired, icon_key: icon });
  }
  return { version, reasons: out };
}

/**
 * The list as it will be saved: names trimmed, newly retired ones stamped
 * with who and when, restored ones cleared, new ones given a key. Every
 * reason the list had stays on it (`hold_reason_kept`).
 */
export function savedHoldReasons(
  before: readonly HoldReason[],
  input: readonly HoldReasonInput[],
  stamp: { by: string; at: string; newKey: () => string },
): HoldReason[] | HoldReasonsError {
  const was = new Map(before.map((r) => [r.key, r]));
  const keys = input.map((r) => r.key).filter((k): k is string => k !== null);
  if (
    new Set(keys).size !== keys.length ||
    keys.some((k) => !was.has(k)) ||
    before.some((r) => !keys.includes(r.key))
  )
    return { error: "hold_reason_kept" };
  const saved = input.map((r): HoldReason => {
    const old = r.key === null ? undefined : was.get(r.key);
    const retired = r.retired
      ? old?.retired_at
        ? { retired_at: old.retired_at, retired_by: old.retired_by }
        : { retired_at: stamp.at, retired_by: stamp.by }
      : { retired_at: null, retired_by: null };
    return {
      key: r.key ?? stamp.newKey(),
      name: r.name.trim(),
      ...retired,
      // Picked once, when added: a rename, retire or restore keeps it.
      icon_key: old ? old.icon_key : r.icon_key,
    };
  });
  for (const r of input) {
    const problem = nameProblem(r.name);
    if (problem) return { error: "invalid", field: "name", problem };
  }
  return holdReasonsProblem(saved) ?? saved;
}

function holdReasonOf(value: unknown): HoldReason | null {
  if (!isObject(value)) return null;
  const { key, name, retired_at, retired_by, icon_key } = value;
  if (typeof key !== "string" || typeof name !== "string") return null;
  return {
    key,
    name,
    retired_at: typeof retired_at === "string" ? retired_at : null,
    retired_by: typeof retired_by === "string" ? retired_by : null,
    // An icon this Hum doesn't know (a newer Hum's) reads as none picked.
    icon_key: isHoldReasonIcon(icon_key) ? icon_key : null,
  };
}

/** A site's list from its row (or the API), or null when it doesn't read. */
export function parseHoldReasons(value: unknown): HoldReasons | null {
  if (!isObject(value) || !Array.isArray(value.reasons)) return null;
  const reasons = value.reasons.map((item) => {
    const reason = holdReasonOf(item);
    if (reason)
      reason.name = recordText(
        recordKeyAt(value.name_keys, reason.key),
        reason.name,
      );
    return reason;
  });
  if (reasons.some((r) => r === null)) return null;
  return {
    reasons: reasons as HoldReason[],
    version: typeof value.version === "number" ? value.version : 0,
  };
}

// Holds.

export const holdEndKinds = ["resumed", "undone", "cancelled"] as const;
export type HoldEndKind = (typeof holdEndKinds)[number];

/** Statuses a work order can be put on hold from, and come back to. */
export const holdableStatuses = [
  "approved",
  "planned",
  "scheduled",
  "in_progress",
] as const satisfies readonly WorkOrderStatus[];
export type HoldableStatus = (typeof holdableStatuses)[number];

export function isHoldable(status: unknown): status is HoldableStatus {
  return (holdableStatuses as readonly unknown[]).includes(status);
}

/**
 * Who may put on hold from a status, and resume back to it: the same role
 * table row as moving the work order forward from there, and on Scheduled
 * or In progress work only its assignees and Supervisors (WO rule 8).
 * The spec gives no row of its own (an open question on #158).
 */
const HOLD_RULES: Record<
  HoldableStatus,
  { action: Action; assigned: boolean }
> = {
  approved: { action: "planWorkOrders", assigned: false },
  planned: { action: "planWorkOrders", assigned: false },
  scheduled: { action: "startAndCompleteWork", assigned: true },
  in_progress: { action: "startAndCompleteWork", assigned: true },
};

export function holdRule(
  from: WorkOrderStatus,
): { action: Action; assigned: boolean } | null {
  return isHoldable(from) ? HOLD_RULES[from] : null;
}

/**
 * The row a sync change for each hold command must pass before its
 * authority checks the exact row: every holder of `planWorkOrders` also
 * holds `startAndCompleteWork`.
 */
export const holdCommandAction = {
  hold: "startAndCompleteWork",
  resume: "startAndCompleteWork",
  undo_hold: "startAndCompleteWork",
} as const satisfies Record<string, Action>;

export interface WorkOrderHold {
  id: string;
  site_id: string;
  work_order_id: string;
  reason_key: string;
  /** The reason as it was given. */
  reason: string;
  note: string | null;
  from_status: HoldableStatus;
  started_at: string;
  held_by_name: string;
  ended_at: string | null;
  end_kind: HoldEndKind | null;
  ended_by: string | null;
  ended_by_name: string | null;
  /** Who put it on hold. */
  created_by: string;
  created_at: string;
  version: number;
  /** Queued on this phone, not yet on Hum. */
  pending?: boolean;
}

export type HoldCommand =
  | {
      kind: "hold";
      from: HoldableStatus;
      /** Made by the device, so Undo and the phone name the same hold. */
      hold_id: string;
      reason_key: string;
      note: string | null;
    }
  | { kind: "resume"; hold_id: string }
  | { kind: "undo_hold"; hold_id: string };

export const holdCommandKinds = ["hold", "resume", "undo_hold"] as const;

function exactKeys(value: Record<string, unknown>, keys: readonly string[]) {
  const have = Object.keys(value);
  return have.length === keys.length && have.every((k) => keys.includes(k));
}

export function holdNoteProblem(note: string | null): ReasonProblem | null {
  if (note === null || note.trim() === "") return null;
  return chars(note.trim()) > MAX_HOLD_NOTE_LENGTH ? "too_long" : null;
}

export function parseHoldCommand(value: unknown): HoldCommand | null {
  if (!isObject(value)) return null;
  const { kind, hold_id } = value;
  if (typeof hold_id !== "string" || !UUID.test(hold_id)) return null;
  if (kind === "resume" || kind === "undo_hold")
    return exactKeys(value, ["kind", "hold_id"])
      ? { kind, hold_id: hold_id.toLowerCase() }
      : null;
  if (
    kind !== "hold" ||
    !exactKeys(value, ["kind", "from", "hold_id", "reason_key", "note"])
  )
    return null;
  const { from, reason_key, note } = value;
  if (
    !isHoldable(from) ||
    typeof reason_key !== "string" ||
    !KEY.test(reason_key) ||
    (note !== null &&
      (typeof note !== "string" ||
        note.length > 4 * MAX_HOLD_NOTE_LENGTH ||
        note.includes("\0")))
  )
    return null;
  return {
    kind,
    from,
    hold_id: hold_id.toLowerCase(),
    reason_key,
    note: note as string | null,
  };
}

const time = (v: unknown): string | null => {
  if (v instanceof Date) return v.toISOString();
  return typeof v === "string" && !Number.isNaN(Date.parse(v))
    ? new Date(v).toISOString()
    : null;
};
const id = (v: unknown): string | null =>
  typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null;
const text = (v: unknown): string | null => (typeof v === "string" ? v : null);

export function workOrderHoldOf(row: unknown): WorkOrderHold | null {
  if (!isObject(row)) return null;
  const holdId = id(row.id);
  const site = id(row.site_id);
  const order = id(row.work_order_id);
  const started = time(row.started_at);
  const created = time(row.created_at);
  const end = holdEndKinds.find((k) => k === row.end_kind) ?? null;
  if (
    !holdId ||
    !site ||
    !order ||
    !started ||
    !created ||
    !isHoldable(row.from_status) ||
    typeof row.reason_key !== "string" ||
    typeof row.reason !== "string" ||
    typeof row.held_by_name !== "string" ||
    typeof row.created_by !== "string"
  )
    return null;
  return {
    id: holdId,
    site_id: site,
    work_order_id: order,
    reason_key: row.reason_key,
    reason: recordText(row.reason_message_key, row.reason),
    note: text(row.note),
    from_status: row.from_status,
    started_at: started,
    held_by_name: row.held_by_name,
    ended_at: time(row.ended_at),
    end_kind: end,
    ended_by: text(row.ended_by),
    ended_by_name: text(row.ended_by_name),
    created_by: row.created_by,
    created_at: created,
    version: typeof row.version === "number" ? row.version : 0,
  };
}

/** The open hold among a work order's holds, if any. */
export function openHold<H extends WorkOrderHold>(
  holds: readonly H[],
): H | null {
  return holds.find((h) => h.ended_at === null) ?? null;
}

// Time: each person's own (WO rule 8), only ever added.

export const timeKinds = ["start", "stop", "manual"] as const;
export type TimeKind = (typeof timeKinds)[number];

/**
 * Why a timer stopped (#161, product lead): the person stopped it, they
 * started their timer on another work order, a hold stopped it, or
 * Complete did. A person sends only the first two; Hum writes the others.
 */
export const stopReasons = [
  "stopped_by_me",
  "switched",
  "hold",
  "completed",
] as const;
export type StopReason = (typeof stopReasons)[number];
export const personStopReasons = [
  "stopped_by_me",
  "switched",
] as const satisfies readonly StopReason[];
export type PersonStopReason = (typeof personStopReasons)[number];

export interface WorkOrderTime {
  id: string;
  site_id: string;
  work_order_id: string;
  /** Whose time. */
  person_id: string;
  kind: TimeKind;
  started_at: string | null;
  ended_at: string | null;
  /** The hold that stopped this timer, or the resume that started it. */
  hold_id: string | null;
  /** Why a stop stopped the timer; null on a start or time added by hand. */
  stop_reason: StopReason | null;
  /** Who wrote it: the person, or whoever put it on hold for a hold's stop. */
  created_by: string;
  created_at: string;
}

export function workOrderTimeOf(row: unknown): WorkOrderTime | null {
  if (!isObject(row)) return null;
  const timeId = id(row.id);
  const site = id(row.site_id);
  const order = id(row.work_order_id);
  const person = id(row.person_id);
  const kind = timeKinds.find((k) => k === row.kind);
  const created = time(row.created_at);
  const started = time(row.started_at);
  const ended = time(row.ended_at);
  const reason = stopReasons.find((r) => r === row.stop_reason) ?? null;
  if (
    (kind === "stop") !== (reason !== null) ||
    !timeId ||
    !site ||
    !order ||
    !person ||
    !kind ||
    !created ||
    typeof row.created_by !== "string" ||
    (kind !== "stop" && !started) ||
    (kind !== "start" && !ended)
  )
    return null;
  return {
    id: timeId,
    site_id: site,
    work_order_id: order,
    person_id: person,
    kind,
    started_at: kind === "stop" ? null : started,
    ended_at: kind === "start" ? null : ended,
    hold_id: id(row.hold_id),
    stop_reason: reason,
    created_by: row.created_by,
    created_at: created,
  };
}

/**
 * Time that reached Hum late (WO rule 18): after Close or Cancel, or after
 * its author's access ended. Shown on the work order as late while a
 * Supervisor decides it in the review queue; never filed until accepted.
 */
export interface LateTime {
  review_id: string;
  person_id: string;
  kind: TimeKind;
  started_at: string | null;
  ended_at: string | null;
  late_reason: string;
  late_at: string;
  status: "open" | "resolved";
  resolution: "accepted" | "rejected" | null;
}

export function lateTimeOf(row: unknown): LateTime | null {
  if (!isObject(row)) return null;
  const review = id(row.review_id);
  const person = id(row.person_id);
  const kind = timeKinds.find((k) => k === row.kind);
  const lateAt = time(row.late_at);
  const status =
    row.status === "open" || row.status === "resolved" ? row.status : null;
  const resolution =
    row.resolution === "accepted" || row.resolution === "rejected"
      ? row.resolution
      : null;
  if (
    !review ||
    !person ||
    !kind ||
    !lateAt ||
    !status ||
    typeof row.late_reason !== "string"
  )
    return null;
  return {
    review_id: review,
    person_id: person,
    kind,
    started_at: time(row.started_at),
    ended_at: time(row.ended_at),
    late_reason: row.late_reason,
    late_at: lateAt,
    status,
    resolution,
  };
}

/** The longest stretch one entry may add (the database checks it too). */
export const MAX_TIME_ENTRY_MS = 24 * 60 * 60 * 1000;

export type TimeEntryInput =
  | { kind: "start"; at?: string }
  | {
      kind: "stop";
      at?: string;
      reason?: PersonStopReason;
      /** The time category (#416); none is Normal. */
      category?: string;
    }
  | { kind: "manual"; started_at: string; ended_at: string; category?: string };

/**
 * A time entry from the API: a timer start or stop (Hum's clock), or a
 * stretch added by hand, ending after it starts and at most 24 hours long.
 * A stop or a stretch may name its time category (#416).
 */
export function parseTimeEntryInput(value: unknown): TimeEntryInput | null {
  if (!isObject(value)) return null;
  const { kind } = value;
  const category =
    typeof value.category === "string" && KEY.test(value.category)
      ? value.category
      : undefined;
  if ("category" in value && (kind === "start" || category === undefined))
    return null;
  const keys = (names: string[]) =>
    exactKeys(value, category === undefined ? names : [...names, "category"]);
  if (kind === "start") return keys(["kind"]) ? { kind } : null;
  if (kind === "stop") {
    const withCategory = category === undefined ? {} : { category };
    if (keys(["kind"])) return { kind, ...withCategory };
    const reason = personStopReasons.find((r) => r === value.reason);
    return reason && keys(["kind", "reason"])
      ? { kind, reason, ...withCategory }
      : null;
  }
  if (kind !== "manual" || !keys(["kind", "started_at", "ended_at"]))
    return null;
  const started = time(value.started_at);
  const ended = time(value.ended_at);
  if (!started || !ended) return null;
  const length = Date.parse(ended) - Date.parse(started);
  if (length <= 0 || length > MAX_TIME_ENTRY_MS) return null;
  return {
    kind,
    started_at: started,
    ended_at: ended,
    ...(category === undefined ? {} : { category }),
  };
}

/**
 * Whether a person may log their own time on this work order: their roles
 * start and complete work, and on assigned work they are its lead, another
 * technician, a crew member, or a Supervisor (WO rule 8, as Start reads it).
 */
export function mayLogTime(
  plan: Pick<WorkOrderPlan, "lead_id" | "assignee_ids" | "crew_id">,
  personId: string,
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
  roles: readonly Role[],
  /** A guest, on work assigned to them (#176). */
  guest = false,
): boolean {
  return (
    viewerMay({ roles, guest }, "startAndCompleteWork") &&
    mayWorkOn(plan, personId, crews, roles)
  );
}

/** One stretch of a person's time. */
export interface TimeInterval {
  started_at: string;
  /** Null while the timer runs. */
  ended_at: string | null;
  /** Added by hand, not a timer. */
  manual: boolean;
  /** The hold that stopped this timer, if one did. */
  stopped_by_hold: string | null;
  /** Why the timer stopped; null while it runs and on time added by hand. */
  stop_reason: StopReason | null;
  /** It overlaps a hold: kept exactly as entered, never trimmed (#158). */
  while_on_hold: boolean;
  /**
   * The entries its cost reads (#416): the start fixes the rate, the stop
   * the category. Time added by hand is one entry, so both are its id. Null
   * for a stop still queued on a phone.
   */
  start_id: string | null;
  stop_id: string | null;
}

export interface PersonTime {
  person_id: string;
  intervals: TimeInterval[];
  total_ms: number;
  /** When their running timer started, or null. */
  running: string | null;
  /** Their timer was last stopped by a hold, and they haven't started it since. */
  stopped: { at: string; hold_id: string } | null;
}

export interface TimeSheet {
  people: PersonTime[];
  /** Time worked, everyone's entries as entered. */
  worked_ms: number;
  /** Time on hold, counted apart (WO rule 9); undone holds don't count. */
  hold_ms: number;
  hold_count: number;
}

const ms = (iso: string) => Date.parse(iso);

type Mark =
  | {
      at: number;
      createdAt: number;
      kind: "start";
      initial: boolean;
      id: string;
    }
  | {
      at: number;
      createdAt: number;
      kind: "stop";
      hold: string | null;
      reason: StopReason;
      id: string | null;
    };

// The initial on-the-spot timer precedes every stop. A regular resume can follow a switch.
function markOrder(mark: Mark): number {
  if (mark.kind === "start") return mark.initial ? -1 : 1;
  return mark.hold !== null || mark.reason === "completed" ? 2 : 0;
}

/**
 * Each person's time and the time on hold. A person's starts and stops pair
 * up in time order; a hold's stop ends the timer running then (a hold still
 * queued on a phone stops it where the hold began). An undone hold stops
 * nothing, so its timers run on with no gap. A person's own stop after a
 * hold already stopped them came from a phone that hadn't seen the hold: it
 * stands as entered and the stretch reads as logged while on hold.
 *
 * Complete stops every running timer (#383): Hum writes a `completed` stop
 * for each, and `completions` are the times of Complete moves still queued
 * on a phone, each ending the timers running then as Hum will. A stop that
 * reaches a timer Complete already stopped adds no time.
 */
export function timeSheet(
  entries: readonly WorkOrderTime[],
  holds: readonly WorkOrderHold[],
  now: string,
  completions: readonly string[] = [],
): TimeSheet {
  const counted = holds.filter((h) => h.end_kind !== "undone");
  const undone = new Set(
    holds.filter((h) => h.end_kind === "undone").map((h) => h.id),
  );
  const nowMs = ms(now);
  const spans = counted.map((h) => ({
    from: ms(h.started_at),
    to: h.ended_at === null ? nowMs : ms(h.ended_at),
  }));
  const onHold = (from: number, to: number) =>
    spans.some((s) => Math.min(to, s.to) > Math.max(from, s.from));

  const people = [...new Set(entries.map((e) => e.person_id))].map(
    (person): PersonTime => {
      const own = entries.filter((e) => e.person_id === person);
      const marks: Mark[] = [];
      for (const e of own) {
        if (e.kind === "start" && e.started_at)
          marks.push({
            at: ms(e.started_at),
            createdAt: ms(e.created_at),
            kind: "start",
            initial: e.id === e.work_order_id,
            id: e.id,
          });
        if (e.kind === "stop" && e.ended_at) {
          if (e.hold_id !== null && undone.has(e.hold_id)) continue;
          marks.push({
            at: ms(e.ended_at),
            createdAt: ms(e.created_at),
            kind: "stop",
            hold: e.hold_id,
            reason: e.stop_reason ?? (e.hold_id ? "hold" : "stopped_by_me"),
            id: e.id,
          });
        }
      }
      for (const h of counted)
        if (h.pending)
          marks.push({
            at: ms(h.started_at),
            createdAt: ms(h.created_at),
            kind: "stop",
            hold: h.id,
            reason: "hold",
            id: null,
          });
      for (const at of completions)
        marks.push({
          at: ms(at),
          createdAt: ms(at),
          kind: "stop",
          hold: null,
          reason: "completed",
          id: null,
        });
      marks.sort(
        (a, b) =>
          a.at - b.at ||
          a.createdAt - b.createdAt ||
          markOrder(a) - markOrder(b),
      );

      const timers: Array<{
        from: number;
        to: number | null;
        hold: string | null;
        reason: StopReason | null;
        startId: string;
        stopId: string | null;
      }> = [];
      let running: number | null = null;
      let runningId = "";
      for (const m of marks) {
        if (m.kind === "start") {
          if (running === null) {
            running = m.at;
            runningId = m.id;
          }
          continue;
        }
        if (running !== null) {
          timers.push({
            from: running,
            to: Math.max(m.at, running),
            hold: m.hold,
            reason: m.reason,
            startId: runningId,
            stopId: m.id,
          });
          running = null;
          continue;
        }
        const last = timers.at(-1);
        if (
          m.hold === null &&
          m.reason !== "completed" &&
          last?.hold &&
          last.to !== null &&
          m.at > last.to
        ) {
          last.to = m.at;
          last.hold = null;
          last.reason = m.reason;
          last.stopId = m.id;
        }
      }
      if (running !== null)
        timers.push({
          from: running,
          to: null,
          hold: null,
          reason: null,
          startId: runningId,
          stopId: null,
        });

      const intervals: TimeInterval[] = [
        ...timers.map((t) => ({
          started_at: new Date(t.from).toISOString(),
          ended_at: t.to === null ? null : new Date(t.to).toISOString(),
          manual: false,
          stopped_by_hold: t.hold,
          stop_reason: t.reason,
          while_on_hold: onHold(t.from, t.to ?? nowMs),
          start_id: t.startId,
          stop_id: t.stopId,
        })),
        ...own
          .filter((e) => e.kind === "manual")
          .map((e) => ({
            started_at: e.started_at as string,
            ended_at: e.ended_at as string,
            manual: true,
            stopped_by_hold: null,
            stop_reason: null,
            while_on_hold: onHold(
              ms(e.started_at as string),
              ms(e.ended_at as string),
            ),
            start_id: e.id,
            stop_id: e.id,
          })),
      ].sort((a, b) => ms(a.started_at) - ms(b.started_at));

      const last = timers.at(-1);
      return {
        person_id: person,
        intervals,
        total_ms: intervals.reduce(
          (sum, i) =>
            sum +
            (i.ended_at === null ? nowMs : ms(i.ended_at)) -
            ms(i.started_at),
          0,
        ),
        running: running === null ? null : new Date(running).toISOString(),
        stopped:
          last?.hold && last.to !== null
            ? { at: new Date(last.to).toISOString(), hold_id: last.hold }
            : null,
      };
    },
  );
  return {
    people,
    worked_ms: people.reduce((sum, p) => sum + p.total_ms, 0),
    hold_ms: spans.reduce((sum, s) => sum + Math.max(0, s.to - s.from), 0),
    hold_count: counted.length,
  };
}
