import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import { isObject } from "./parse.ts";
import { type Action, can, isRole, type Role } from "./roles.ts";
import {
  hasAssignment,
  isAssignedTo,
  type SiteCrew,
  type WorkOrderPlan,
} from "./schedule.ts";
import { isLocked, type WorkOrderStatus } from "./work-order-lifecycle.ts";

/**
 * Readiness (#159, WO rules 1, 2 and 24): whether a work order can start,
 * kept beside its status and never shown as one. Each check applies only
 * when a Planner or Supervisor picks it; a person marks it met or sets it
 * back to not met, never AI or an agent (AI rule 5). It lives on the work
 * order as `readiness`, keyed by check: a key is there only while the check
 * applies.
 */

export const readinessChecks = [
  "parts_kitted",
  "machine_available",
  "permit_or_lockout",
  "tools_or_contractor_booked",
] as const;
export type ReadinessCheckName = (typeof readinessChecks)[number];

export function isReadinessCheck(value: unknown): value is ReadinessCheckName {
  return (readinessChecks as readonly unknown[]).includes(value);
}

export const readinessCheckLabels: Record<ReadinessCheckName, string> =
  perLanguage(() => ({
    parts_kitted: t(
      "session.work-order-readiness.readinessCheckLabels.parts_kitted",
    ),
    machine_available: t(
      "session.work-order-readiness.readinessCheckLabels.machine_available",
    ),
    permit_or_lockout: t(
      "session.work-order-readiness.readinessCheckLabels.permit_or_lockout",
    ),
    tools_or_contractor_booked: t(
      "session.work-order-readiness.readinessCheckLabels.tools_or_contractor_booked",
    ),
  }));

/** The role table row that lets a person mark each check (#159). */
export const readinessMarkAction: Record<ReadinessCheckName, Action> = {
  parts_kitted: "markPartsKittedCheck",
  machine_available: "markMachineOrToolsCheck",
  permit_or_lockout: "markPermitOrLockoutCheck",
  tools_or_contractor_booked: "markMachineOrToolsCheck",
};

/** Any row that marks some check: enough to send a mark at all. */
export const MARK_READINESS_ACTIONS = [
  "markPartsKittedCheck",
  "markMachineOrToolsCheck",
  "markPermitOrLockoutCheck",
] as const satisfies readonly [Action, ...Action[]];

/** Which checks apply changes only before work starts (#159). */
export const READINESS_CHOICE_STATUSES: readonly WorkOrderStatus[] = [
  "requested",
  "approved",
  "planned",
  "scheduled",
];

export function readinessChoiceOpen(status: WorkOrderStatus): boolean {
  return READINESS_CHOICE_STATUSES.includes(status);
}

/** A check is marked on any work order that isn't Closed or Cancelled. */
export function readinessMarkOpen(status: WorkOrderStatus): boolean {
  return !isLocked(status);
}

export function mayChooseReadiness(roles: readonly Role[]): boolean {
  return roles.some((r) => can(r, "chooseReadinessChecks"));
}

export function mayMarkReadiness(
  roles: readonly Role[],
  check: ReadinessCheckName,
): boolean {
  return roles.some((r) => can(r, readinessMarkAction[check]));
}

/**
 * WO rule 8 (#159 after #157): once work is assigned, a Technician marks
 * Permit or lockout only on work that is theirs (its lead, one of its others
 * or its crew), the same people who may start it. Team leads, Planners and
 * Supervisors at the site, and every role on unassigned work, keep the row.
 */
export function mayMarkCheckOn(
  plan: Pick<WorkOrderPlan, "lead_id" | "assignee_ids" | "crew_id">,
  check: ReadinessCheckName,
  personId: string,
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
  roles: readonly Role[],
): boolean {
  const onTheJob = !hasAssignment(plan) || isAssignedTo(plan, personId, crews);
  return roles.some(
    (r) =>
      can(r, readinessMarkAction[check]) &&
      (onTheJob || check !== "permit_or_lockout" || r !== "Technician"),
  );
}

/** One applicable check, with who picked it and who last marked it. */
export interface ReadinessCheck {
  check: ReadinessCheckName;
  met: boolean;
  /** The note given with the last mark, if any. */
  note: string | null;
  applied_by_name: string | null;
  applied_by_role: Role | null;
  applied_at: string | null;
  marked_by: string | null;
  marked_by_name: string | null;
  marked_by_role: Role | null;
  marked_at: string | null;
}

/** The applicable checks, in the spec's order. None means nothing applies. */
export type Readiness = readonly ReadinessCheck[];

const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
const roleOf = (v: unknown): Role | null =>
  typeof v === "string" && isRole(v) ? v : null;
const time = (v: unknown): string | null =>
  typeof v === "string" && !Number.isNaN(Date.parse(v))
    ? new Date(v).toISOString()
    : null;

/**
 * A work order's `readiness` as checks: the stored shape (a JSON object keyed
 * by check, or its text) that phones sync, or the checks array the API sends.
 */
export function readinessOf(value: unknown): ReadinessCheck[] {
  let stored = value;
  if (typeof stored === "string") {
    try {
      stored = JSON.parse(stored);
    } catch {
      return [];
    }
  }
  if (Array.isArray(stored))
    stored = Object.fromEntries(
      stored.flatMap((entry) =>
        isObject(entry) && typeof entry.check === "string"
          ? [[entry.check, entry]]
          : [],
      ),
    );
  if (!isObject(stored)) return [];
  const out: ReadinessCheck[] = [];
  for (const check of readinessChecks) {
    const entry = stored[check];
    if (!isObject(entry)) continue;
    out.push({
      check,
      met: entry.met === true,
      note: text(entry.note),
      applied_by_name: text(entry.applied_by_name),
      applied_by_role: roleOf(entry.applied_by_role),
      applied_at: time(entry.applied_at),
      marked_by: text(entry.marked_by),
      marked_by_name: text(entry.marked_by_name),
      marked_by_role: roleOf(entry.marked_by_role),
      marked_at: time(entry.marked_at),
    });
  }
  return out;
}

/** Back to the stored shape, keyed by check. */
export function readinessStored(
  readiness: Readiness,
): Record<string, Record<string, unknown>> {
  return Object.fromEntries(
    readiness.map(({ check, ...rest }) => [check, rest]),
  );
}

/** Legacy manual marks cannot substitute for confirmed kit or reservation coverage. */
export function readinessWithPartsStock(
  checks: Readiness,
  met: unknown,
  appliesFromStock = false,
): ReadinessCheck[] {
  if (
    appliesFromStock &&
    typeof met === "boolean" &&
    !checks.some(({ check }) => check === "parts_kitted")
  )
    return [...readinessOf({ parts_kitted: { met } }), ...checks];
  return checks.map((check) =>
    check.check === "parts_kitted" && check.met !== (met === true)
      ? { ...check, met: met === true }
      : check,
  );
}

export function readinessWithBoughtServices(
  checks: Readiness,
  booked: unknown,
): ReadinessCheck[] {
  if (typeof booked !== "boolean") return [...checks];
  if (!checks.some(({ check }) => check === "tools_or_contractor_booked"))
    return [
      ...checks,
      ...readinessOf({ tools_or_contractor_booked: { met: booked } }),
    ];
  return checks.map((check) =>
    check.check === "tools_or_contractor_booked"
      ? { ...check, met: booked }
      : check,
  );
}

export function unmetChecks(readiness: Readiness): ReadinessCheckName[] {
  return readiness.filter((c) => !c.met).map((c) => c.check);
}

/** Ready when every check that applies is met; no checks is Ready. */
export function isReady(readiness: Readiness): boolean {
  return unmetChecks(readiness).length === 0;
}

/** WO rule 24: an unmet permit or lockout check blocks the start. */
export function permitBlocksStart(readiness: Readiness): boolean {
  return readiness.some((c) => c.check === "permit_or_lockout" && !c.met);
}

export function checkList(checks: readonly ReadinessCheckName[]): string {
  return checks.map((c) => readinessCheckLabels[c]).join(", ");
}

/**
 * What starting asks of the person (WO rule 24): nothing when Ready; a
 * warning naming the unmet checks; or a block while the permit or lockout
 * check is unmet.
 */
export type StartReadiness =
  | { kind: "ready" }
  | { kind: "warn"; unmet: ReadinessCheckName[] }
  | { kind: "blocked"; unmet: ReadinessCheckName[] };

export function startReadiness(readiness: Readiness): StartReadiness {
  const unmet = unmetChecks(readiness);
  if (unmet.length === 0) return { kind: "ready" };
  return permitBlocksStart(readiness)
    ? { kind: "blocked", unmet }
    : { kind: "warn", unmet };
}

export const MAX_READINESS_NOTE_LENGTH = 500;

export function readinessNoteProblem(note: string | null): "too_long" | null {
  return [...(note ?? "").trim()].length > MAX_READINESS_NOTE_LENGTH
    ? "too_long"
    : null;
}

/**
 * A readiness change, whole: pick whether a check applies, or mark one met
 * or set it back to not met with an optional note. Each says the state it
 * wants, so sending it twice changes nothing.
 */
export type ReadinessCommand =
  | { kind: "readiness_applies"; check: ReadinessCheckName; applies: boolean }
  | {
      kind: "readiness_mark";
      check: ReadinessCheckName;
      met: boolean;
      note: string | null;
    };

export const readinessCommandKinds = [
  "readiness_applies",
  "readiness_mark",
] as const;

/** The role row a readiness command needs before its check is known. */
export const readinessCommandAction: Readonly<
  Record<
    (typeof readinessCommandKinds)[number],
    Action | readonly [Action, ...Action[]]
  >
> = {
  readiness_applies: "chooseReadinessChecks",
  readiness_mark: MARK_READINESS_ACTIONS,
};

/** The role row a readiness command needs, its check known. */
export function readinessActionFor(command: ReadinessCommand): Action {
  return command.kind === "readiness_applies"
    ? "chooseReadinessChecks"
    : readinessMarkAction[command.check];
}

const sameKeys = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).length === keys.length &&
  keys.every((k) => Object.hasOwn(value, k));

export function parseReadinessCommand(value: unknown): ReadinessCommand | null {
  if (!isObject(value) || !isReadinessCheck(value.check)) return null;
  const { check } = value;
  if (value.kind === "readiness_applies") {
    if (
      !sameKeys(value, ["kind", "check", "applies"]) ||
      typeof value.applies !== "boolean"
    )
      return null;
    return { kind: "readiness_applies", check, applies: value.applies };
  }
  if (value.kind === "readiness_mark") {
    const keys = Object.hasOwn(value, "note")
      ? ["kind", "check", "met", "note"]
      : ["kind", "check", "met"];
    const note = value.note ?? null;
    if (
      !sameKeys(value, keys) ||
      typeof value.met !== "boolean" ||
      (note !== null &&
        (typeof note !== "string" ||
          note.length > 4 * MAX_READINESS_NOTE_LENGTH ||
          note.includes("\0")))
    )
      return null;
    return {
      kind: "readiness_mark",
      check,
      met: value.met,
      note: note as string | null,
    };
  }
  return null;
}

/** A note as stored: trimmed, or none. */
export function readinessNote(note: string | null): string | null {
  const trimmed = (note ?? "").trim();
  return trimmed === "" ? null : trimmed;
}

export type ReadinessRefusal =
  | "work_order_locked"
  | "work_order_readiness_choice_status"
  | "work_order_readiness_not_applicable";

/** Why a command can't apply to what is shown now, or null. Repeats apply as no change. */
export function readinessCommandProblem(
  status: WorkOrderStatus,
  readiness: Readiness,
  command: ReadinessCommand,
): ReadinessRefusal | null {
  if (isLocked(status)) return "work_order_locked";
  if (command.kind === "readiness_applies")
    return readinessChoiceOpen(status)
      ? null
      : "work_order_readiness_choice_status";
  return readiness.some((c) => c.check === command.check)
    ? null
    : "work_order_readiness_not_applicable";
}

export interface ReadinessActor {
  id: string;
  name: string;
  role: Role | null;
}

/**
 * The checks after a command, as Hum's rules stamp them: a newly picked
 * check starts not met, a mark keeps who, the role and when, and taking a
 * check off forgets its marks. A command that changes nothing returns the
 * same checks.
 */
export function applyReadiness(
  readiness: Readiness,
  command: ReadinessCommand,
  actor: ReadinessActor,
  at: string,
): ReadinessCheck[] {
  const current = readiness.find((c) => c.check === command.check);
  const others = readiness.filter((c) => c.check !== command.check);
  const ordered = (list: ReadinessCheck[]) =>
    list.sort(
      (a, b) =>
        readinessChecks.indexOf(a.check) - readinessChecks.indexOf(b.check),
    );
  if (command.kind === "readiness_applies") {
    if (!command.applies) return ordered([...others]);
    if (current) return [...readiness];
    return ordered([
      ...others,
      {
        check: command.check,
        met: false,
        note: null,
        applied_by_name: actor.name,
        applied_by_role: actor.role,
        applied_at: at,
        marked_by: null,
        marked_by_name: null,
        marked_by_role: null,
        marked_at: null,
      },
    ]);
  }
  if (!current || current.met === command.met) return [...readiness];
  return ordered([
    ...others,
    {
      ...current,
      met: command.met,
      note: readinessNote(command.note),
      marked_by: actor.id,
      marked_by_name: actor.name,
      marked_by_role: actor.role,
      marked_at: at,
    },
  ]);
}

/** The readiness line beside the status: `Ready`, or `Not ready` and the unmet checks. */
export function readinessLine(readiness: Readiness): string {
  const unmet = unmetChecks(readiness);
  return unmet.length === 0
    ? t("session.work-order-readiness.readinessLine")
    : t("session.work-order-readiness.readinessLine.2", {
        checkList: checkList(unmet),
      });
}

/** Change status must explain the same start decision as the work order. */
export function startMoveNotice(readiness: Readiness) {
  const start = startReadiness(readiness);
  if (start.kind === "ready") return null;
  return {
    kind: start.kind,
    text:
      start.kind === "blocked"
        ? t("session.work-order-readiness.startPermit")
        : readinessLine(readiness),
  };
}

/** The count beside the Readiness pill, with no count when nothing applies. */
export function readinessCount(unmet: number, total: number): string | null {
  if (total === 0) return null;
  return unmet > 0
    ? t("session.work-order-readiness.readinessCount", {
        unmet,
        count: total,
      })
    : t("session.work-order-readiness.readinessCount.2", { total });
}

/** A check's state in words, for the audit trail and lists. */
export function readinessStateWords(check: ReadinessCheck | undefined): string {
  if (!check) return t("session.work-order-readiness.readinessStateWords");
  return check.met
    ? t("session.work-order-readiness.readinessStateWords.2")
    : t("session.work-order-readiness.readinessStateWords.3");
}
