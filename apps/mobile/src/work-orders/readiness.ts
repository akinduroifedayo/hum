import {
  type Action,
  checkList,
  type ReadinessCheck,
  type ReadinessCheckName,
  type ReadinessCommand,
  readinessCheckLabels,
  readinessChecks,
  readinessChoiceOpen,
  readinessLine,
  readinessMarkAction,
  readinessMarkOpen,
  siteClock,
  startReadiness,
  type WorkOrder,
} from "@hum/session";
import { workOrderCopy as words } from "./copy.ts";

/**
 * Readiness on the phone's work order page (#159): the line under the
 * status, the check list with who and when, and what Start asks. A role
 * that may not mark a check gets no control for it (Foundation rule 14).
 */

export interface ReadinessRow {
  check: ReadinessCheckName;
  label: string;
  state: string;
  met: boolean;
  by: string | null;
  note: string | null;
  action: { kind: "mark" | "unmark"; label: string } | null;
}

/** `Ready`, or `Not ready: …` naming the unmet checks; none once locked. */
export function readinessLineOf(
  order: Pick<WorkOrder, "readiness" | "status">,
): string | null {
  return order.status !== "complete" && readinessMarkOpen(order.status)
    ? readinessLine(order.readiness)
    : null;
}

function byLine(check: ReadinessCheck, timeZone: string): string | null {
  if (check.marked_at && check.marked_by_name) {
    const time = siteClock(check.marked_at, timeZone);
    const role = check.marked_by_role ?? "";
    return check.met
      ? words.metBy(check.marked_by_name, role, time)
      : words.setBackBy(check.marked_by_name, role, time);
  }
  return check.applied_at && check.applied_by_name
    ? words.addedBy(
        check.applied_by_name,
        check.applied_by_role ?? "",
        siteClock(check.applied_at, timeZone),
      )
    : null;
}

export function readinessRowsOf(
  order: Pick<WorkOrder, "readiness" | "status">,
  may: (action: Action) => boolean,
  timeZone: string,
): ReadinessRow[] {
  const open = readinessMarkOpen(order.status);
  return order.readiness.map((c) => ({
    check: c.check,
    label: readinessCheckLabels[c.check],
    met: c.met,
    state: c.met ? words.met : words.notMet,
    by: c.check === "parts_kitted" ? null : byLine(c, timeZone),
    note: c.check !== "parts_kitted" && c.note ? words.quoted(c.note) : null,
    action:
      open && c.check !== "parts_kitted" && may(readinessMarkAction[c.check])
        ? c.met
          ? { kind: "unmark", label: words.setBack }
          : { kind: "mark", label: words.markMet }
        : null,
  }));
}

/** A Planner or Supervisor chooses the checks, from Requested through Scheduled. */
export function mayChooseChecksOf(
  order: Pick<WorkOrder, "status">,
  may: (action: Action) => boolean,
): boolean {
  return readinessChoiceOpen(order.status) && may("chooseReadinessChecks");
}

/** The four checks for the Choose checks screen, ticked where they apply. */
export function checkChoicesOf(
  order: Pick<WorkOrder, "readiness">,
): { check: ReadinessCheckName; label: string; applies: boolean }[] {
  return readinessChecks.map((check) => ({
    check,
    label: readinessCheckLabels[check],
    applies: order.readiness.some((r) => r.check === check),
  }));
}

/** One whole command per check whose tick changed, in the spec's order. */
export function choiceCommandsOf(
  order: Pick<WorkOrder, "readiness">,
  ticked: ReadonlySet<ReadinessCheckName>,
): ReadinessCommand[] {
  return checkChoicesOf(order)
    .filter((c) => c.applies !== ticked.has(c.check))
    .map((c) => ({
      kind: "readiness_applies",
      check: c.check,
      applies: ticked.has(c.check),
    }));
}

/** What Start asks (WO rule 24): nothing, a warning with Start anyway, or the hold on permit or lockout. */
export type StartAlert =
  | null
  | { kind: "warn"; title: string; body: string }
  | { kind: "held"; title: string; body: string };

export function startAlertOf(
  order: Pick<WorkOrder, "readiness">,
  code: string,
): StartAlert {
  const start = startReadiness(order.readiness);
  if (start.kind === "ready") return null;
  if (start.kind === "warn")
    return {
      kind: "warn",
      title: words.startTitle(code),
      body: words.startWarn(checkList(start.unmet)),
    };
  const others = start.unmet.filter((c) => c !== "permit_or_lockout");
  return {
    kind: "held",
    title: words.startHeldTitle(code),
    body: words.startHeld(others.length ? checkList(others) : null),
  };
}
