import { t } from "@hum/i18n/web";
import {
  type Action,
  checkList,
  type partsRequired,
  type Readiness,
  type ReadinessCheck,
  type ReadinessCheckName,
  readinessCheckLabels,
  readinessChecks,
  readinessChoiceOpen,
  readinessMarkAction,
  readinessMarkOpen,
  readinessNoteProblem,
  siteClock,
  startReadiness,
  type WorkOrder,
} from "@hum/session";
import { readinessCopy as words } from "./readiness-copy.ts";
import { approvalHeldReason } from "./work-order-approval-model.ts";

/**
 * Readiness on the web work order page (#159): the line beside the status,
 * the check list with who and when, and what starting asks. Controls a role
 * may not use are left out, never greyed (Foundation rule 14).
 */

export interface ReadinessRow {
  check: ReadinessCheckName;
  label: string;
  met: boolean;
  state: string;
  /** Who last marked it, or who picked it when no one has marked it yet. */
  by: string | null;
  note: string | null;
  /** `mark` (Mark met), `unmark` (Set back to not met), or none for this person. */
  action: "mark" | "unmark" | null;
}

function byLine(check: ReadinessCheck, timeZone: string): string | null {
  if (check.marked_at && check.marked_by_name) {
    const role = check.marked_by_role ?? "";
    const time = siteClock(check.marked_at, timeZone);
    return check.met
      ? words.metBy(check.marked_by_name, role, time)
      : words.setBackBy(check.marked_by_name, role, time);
  }
  if (check.applied_at && check.applied_by_name)
    return words.addedBy(
      check.applied_by_name,
      check.applied_by_role ?? "",
      siteClock(check.applied_at, timeZone),
    );
  return null;
}

export function readinessRows(
  order: Pick<WorkOrder, "status"> & { readiness: Readiness },
  may: (action: Action) => boolean,
  timeZone: string,
): ReadinessRow[] {
  const open = readinessMarkOpen(order.status);
  return order.readiness.map((check) => ({
    check: check.check,
    label: readinessCheckLabels[check.check],
    met: check.met,
    state: check.met ? words.met : words.notMet,
    by: check.check === "parts_kitted" ? null : byLine(check, timeZone),
    note:
      check.check !== "parts_kitted" && check.note
        ? words.quoted(check.note)
        : null,
    action:
      open &&
      check.check !== "parts_kitted" &&
      may(readinessMarkAction[check.check])
        ? check.met
          ? "unmark"
          : "mark"
        : null,
  }));
}

export const checkIcon = (check: ReadinessCheckName) =>
  check === "parts_kitted"
    ? "part"
    : check === "machine_available"
      ? "asset"
      : check === "permit_or_lockout"
        ? "lock"
        : "vendor";

/** The checks to read and not mark, where only they are known of the work order. */
export function checkRows(
  readiness: Readiness,
  timeZone: string,
): (Omit<ReadinessRow, "action"> & { marked: boolean })[] {
  return readinessRows(
    { readiness, status: "closed" },
    () => false,
    timeZone,
  ).map(({ action: _, ...row }, index) => {
    const marked = Boolean(readiness[index]?.marked_at);
    const waitsOn = { parts: undefined, assetState: undefined };
    return {
      ...row,
      marked,
      state: !row.met
        ? unmetReason(row.check, waitsOn)
        : marked && row.by
          ? row.by
          : row.state,
    };
  });
}

/** "1 of 2 pulled": the parts with enough units picked for the job. */
export function partsPulled(
  parts: NonNullable<ReturnType<typeof partsRequired>>,
): string {
  return t("web.orderPage.partsPulled", {
    pulled: parts.filter(
      (part) =>
        part.allocations.reduce((sum, line) => sum + line.picked, 0) >=
        part.required,
    ).length,
    total: parts.length,
  });
}

/** Why an unmet check waits, as far as the record can say. */
export function unmetReason(
  check: ReadinessCheckName,
  {
    parts,
    assetState,
  }: {
    parts: ReturnType<typeof partsRequired> | undefined;
    assetState: string | undefined;
  },
): string {
  if (check === "permit_or_lockout") return t("web.orderPage.notInPlace");
  if (check === "tools_or_contractor_booked")
    return t("web.orderPage.notBooked");
  if (check === "machine_available")
    return assetState === "in_service"
      ? t("web.orderPage.stillInService")
      : words.notMet;
  return parts?.length ? partsPulled(parts) : words.notMet;
}

/** A Planner or Supervisor picks the checks, from Requested through Scheduled. */
export function mayChooseChecks(
  order: Pick<WorkOrder, "status">,
  may: (action: Action) => boolean,
): boolean {
  return readinessChoiceOpen(order.status) && may("chooseReadinessChecks");
}

/** The four checks, ticked where they apply now. */
export function choiceOf(
  order: Pick<WorkOrder, "readiness">,
): Record<ReadinessCheckName, boolean> {
  return Object.fromEntries(
    readinessChecks.map((c) => [c, order.readiness.some((r) => r.check === c)]),
  ) as Record<ReadinessCheckName, boolean>;
}

/** The checks whose ticks changed, in the spec's order. */
export function choiceChanges(
  order: Pick<WorkOrder, "readiness">,
  ticked: Record<ReadinessCheckName, boolean>,
): { check: ReadinessCheckName; applies: boolean }[] {
  const now = choiceOf(order);
  return readinessChecks
    .filter((c) => now[c] !== ticked[c])
    .map((c) => ({ check: c, applies: ticked[c] }));
}

/** What starting asks (WO rule 24): nothing, a warning naming the unmet checks, or a hold on permit or lockout. */
export type StartPrompt =
  | { kind: "ready" }
  | { kind: "warn"; title: string; body: string }
  | { kind: "held"; title: string; body: string };

export function startPrompt(
  order: Pick<WorkOrder, "readiness" | "status" | "approval">,
  code: string,
): StartPrompt {
  const approval = approvalHeldReason(order);
  if (approval)
    return { kind: "held", title: words.startHeldTitle(code), body: approval };
  const start = startReadiness(order.readiness);
  if (start.kind === "ready") return start;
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

export function noteError(note: string): string | null {
  return readinessNoteProblem(note) ? words.noteLong : null;
}
