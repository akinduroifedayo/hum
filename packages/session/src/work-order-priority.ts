import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import {
  type CriticalityAnswers,
  type CriticalityLevel,
  criticalityLevel,
} from "./asset-types.ts";
import { isObject } from "./parse.ts";
import {
  type PartKitCommand,
  type PartReservationCommand,
  partKitCommandAction,
  partReservationCommandAction,
} from "./part-reservation-command.ts";
import type { Action } from "./roles.ts";
import {
  MAX_WORK_ORDER_REASON_LENGTH,
  moveReasonProblem,
  type ReasonProblem,
  type WorkOrderMoveKind,
  workOrderMoveAction,
} from "./work-order-lifecycle.ts";
import {
  type ReadinessCommand,
  readinessCommandAction,
} from "./work-order-readiness.ts";
import { type HoldCommand, holdCommandAction } from "./work-order-time.ts";

/** How soon a problem needs attention (WO rule 6), most urgent first. */
export const urgencies = ["emergency", "high", "normal", "low"] as const;
export type Urgency = (typeof urgencies)[number];

export const urgencyLabels: Record<Urgency, string> = perLanguage(() => ({
  emergency: t("session.work-order-priority.urgencyLabels.emergency"),
  high: t("session.work-order-priority.urgencyLabels.high"),
  normal: t("session.work-order-priority.urgencyLabels.normal"),
  low: t("session.work-order-priority.urgencyLabels.low"),
}));

export const urgencyLines: Record<Urgency, string> = perLanguage(() => ({
  emergency: t("session.work-order-priority.urgencyLines.emergency"),
  high: t("session.work-order-priority.urgencyLines.high"),
  normal: t("session.work-order-priority.urgencyLines.normal"),
  low: t("session.work-order-priority.urgencyLines.low"),
}));

export function isUrgency(value: unknown): value is Urgency {
  return (urgencies as readonly unknown[]).includes(value);
}

export const priorities = [1, 2, 3, 4] as const;
export type Priority = (typeof priorities)[number];

export function isPriority(value: unknown): value is Priority {
  return (priorities as readonly unknown[]).includes(value);
}

export const criticalityLevels: readonly CriticalityLevel[] = [
  "A",
  "B",
  "C",
  "D",
];

/** A site's priority for each urgency and criticality level. */
export type PriorityTable = Record<Urgency, Record<CriticalityLevel, Priority>>;

/** Minutes from the start to the target finish, by priority. */
export type TargetFinish = Record<Priority, number>;

export interface PrioritySetting {
  priority_table: PriorityTable;
  targets: TargetFinish;
  /** 0 while the site uses the defaults and has saved nothing. */
  version: number;
}

const HOUR = 60;
const DAY = 24 * HOUR;

/** WO rule 6's table, the product lead's proposal. */
export const defaultPriorityTable: PriorityTable = {
  emergency: { A: 1, B: 1, C: 1, D: 1 },
  high: { A: 1, B: 2, C: 2, D: 3 },
  normal: { A: 2, B: 3, C: 3, D: 4 },
  low: { A: 3, B: 4, C: 4, D: 4 },
};

export const defaultTargets: TargetFinish = {
  1: 4 * HOUR,
  2: 24 * HOUR,
  3: 7 * DAY,
  4: 30 * DAY,
};

export const defaultPrioritySetting: PrioritySetting = {
  priority_table: defaultPriorityTable,
  targets: defaultTargets,
  version: 0,
};

/** The level priority reads: an unscored asset, or no asset, is C. */
export function priorityLevel(
  criticality: CriticalityAnswers | null,
): CriticalityLevel {
  return criticalityLevel(criticality) ?? "C";
}

export function priorityOf(
  table: PriorityTable,
  level: CriticalityLevel | null,
  urgency: Urgency,
): Priority {
  return table[urgency][level ?? "C"];
}

/** The target finish: the start plus the priority's target. */
export function finishBy(
  start: string | Date,
  targets: TargetFinish,
  priority: Priority,
): string {
  return new Date(
    new Date(start).getTime() + targets[priority] * 60_000,
  ).toISOString();
}

export type TargetUnit = "hours" | "days";

/** A target as the settings form shows it: days only past one day. */
export function targetParts(minutes: number): {
  value: number;
  unit: TargetUnit;
} {
  return minutes % DAY === 0 && minutes > DAY
    ? { value: minutes / DAY, unit: "days" }
    : { value: minutes / HOUR, unit: "hours" };
}

/** `4 hours`, `24 hours`, `7 days`. */
export function targetText(minutes: number): string {
  const { value, unit } = targetParts(minutes);
  return t(
    unit === "hours"
      ? "session.work-order-priority.targetText.hours"
      : "session.work-order-priority.targetText.days",
    { count: value },
  );
}

/** `Crit A with Normal urgency gives Priority 2.` */
export function priorityRuleText(
  level: CriticalityLevel,
  urgency: Urgency,
  priority: Priority,
): string {
  return t("session.work-order-priority.priorityRuleText", {
    level,
    urgencyLabels: urgencyLabels[urgency],
    priority,
  });
}

export const MAX_TARGET_MINUTES = 365 * DAY;

export type TargetProblem = "not_whole" | "too_long";

/** A typed target: a whole number of hours or days, up to 365 days. */
export function targetProblem(
  typed: string,
  unit: TargetUnit,
): TargetProblem | null {
  const trimmed = typed.trim();
  if (!/^\d{1,6}$/.test(trimmed) || Number(trimmed) === 0) return "not_whole";
  return targetMinutes(trimmed, unit) > MAX_TARGET_MINUTES ? "too_long" : null;
}

export function targetMinutes(typed: string, unit: TargetUnit): number {
  return Number(typed.trim()) * (unit === "days" ? DAY : HOUR);
}

function isTarget(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value > 0 &&
    value % HOUR === 0 &&
    value <= MAX_TARGET_MINUTES
  );
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]) {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((k) => own.includes(k));
}

/** A whole table: every urgency, every level, each a priority. */
export function parsePriorityTable(value: unknown): PriorityTable | null {
  if (!isObject(value) || !exactKeys(value, urgencies)) return null;
  const table = {} as PriorityTable;
  for (const urgency of urgencies) {
    const row = value[urgency];
    if (!isObject(row) || !exactKeys(row, criticalityLevels)) return null;
    const cells = {} as Record<CriticalityLevel, Priority>;
    for (const level of criticalityLevels) {
      const cell = row[level];
      if (!isPriority(cell)) return null;
      cells[level] = cell;
    }
    table[urgency] = cells;
  }
  return table;
}

/** Four targets, whole hours from 1 hour to 365 days. */
export function parseTargets(value: unknown): TargetFinish | null {
  const keys = priorities.map(String);
  if (!isObject(value) || !exactKeys(value, keys)) return null;
  const targets = {} as TargetFinish;
  for (const p of priorities) {
    const minutes = value[String(p)];
    if (!isTarget(minutes)) return null;
    targets[p] = minutes;
  }
  return targets;
}

/** A saved setting (a synced row or an API answer), or null. */
export function parsePrioritySetting(value: unknown): PrioritySetting | null {
  if (!isObject(value)) return null;
  const table = parsePriorityTable(value.priority_table);
  const targets = parseTargets(value.targets);
  const { version } = value;
  if (
    !table ||
    !targets ||
    typeof version !== "number" ||
    !Number.isInteger(version) ||
    version < 0
  )
    return null;
  return { priority_table: table, targets, version };
}

/** A Planner's override (WO rule 6): from the priority they saw, with a reason. */
export interface PriorityChange {
  kind: "priority";
  from: Priority;
  to: Priority;
  reason: string;
}

export function priorityReasonProblem(reason: string): ReasonProblem | null {
  return moveReasonProblem(reason);
}

export function parsePriorityChange(value: unknown): PriorityChange | null {
  if (!isObject(value) || !exactKeys(value, ["kind", "from", "to", "reason"]))
    return null;
  const { kind, from, to, reason } = value;
  if (
    kind !== "priority" ||
    !isPriority(from) ||
    !isPriority(to) ||
    from === to ||
    typeof reason !== "string" ||
    reason.length > 4 * MAX_WORK_ORDER_REASON_LENGTH ||
    reason.includes("\0")
  )
    return null;
  return { kind, from, to, reason };
}

/**
 * Every command a work order takes, with the role table row it needs (a
 * list: any one is enough; a readiness mark's own check decides the rest).
 */
export const workOrderCommandAction: Readonly<
  Record<
    | WorkOrderMoveKind
    | "priority"
    | ReadinessCommand["kind"]
    | HoldCommand["kind"]
    | PartReservationCommand["kind"]
    | PartKitCommand["kind"],
    Action | readonly [Action, ...Action[]]
  >
> = {
  ...workOrderMoveAction,
  priority: "overridePriority",
  ...readinessCommandAction,
  ...holdCommandAction,
  ...partReservationCommandAction,
  ...partKitCommandAction,
};
