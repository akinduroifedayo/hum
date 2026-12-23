import { t } from "@hum/i18n/mobile";
import {
  type ReadinessCheckName,
  unmetChecks,
  type WorkOrder,
  type WorkOrderStatus,
} from "@hum/session";
import type { IconName } from "../../shell/icons";
import { workOrderCopy as words } from "../copy.ts";
import type { ReadinessRow } from "../readiness.ts";

/** Whether work has begun, looking through a hold to what it was before. */
export function hasStarted(
  status: WorkOrderStatus,
  heldFrom: WorkOrderStatus | null,
): boolean {
  return (
    status === "in_progress" ||
    (status === "on_hold" && heldFrom === "in_progress")
  );
}

/** What the readiness panel counts; null once every check is met. */
export function readinessHeading(
  readiness: WorkOrder["readiness"],
  started: boolean,
): string | null {
  const unmet = unmetChecks(readiness);
  const count = unmet.length;
  if (count === 0) return null;
  return !started && unmet.includes("permit_or_lockout")
    ? t("mobile.next.record.checksBefore", { count })
    : t("mobile.next.record.checksNotMet", { count });
}

export interface NextCheck {
  check: ReadinessCheckName;
  label: string;
  met: boolean;
  icon: IconName;
  /** Under the title: why it isn't met, or who met it. */
  reason: string;
  /** Who set it back, when somebody did. */
  by: string | null;
  note: string | null;
  spoken: string;
  button: {
    does: "mark" | "setBack" | "seeParts";
    label: string;
    spoken: string;
    filled: boolean;
  } | null;
}

export const checkIcon: Record<ReadinessCheckName, IconName> = {
  permit_or_lockout: "lock",
  parts_kitted: "cube",
  machine_available: "machine-access",
  tools_or_contractor_booked: "vendor",
};

function whyNot(
  check: ReadinessCheckName,
  { started, booked }: { started: boolean; booked: boolean },
): string {
  switch (check) {
    case "permit_or_lockout":
      return started
        ? t("mobile.next.record.why.permitStarted")
        : t("mobile.next.record.why.permit");
    case "parts_kitted":
      return t("mobile.next.record.why.parts");
    case "machine_available":
      return t("mobile.next.record.why.machine");
    case "tools_or_contractor_booked":
      return booked
        ? t("mobile.next.record.why.booked")
        : t("mobile.next.record.why.tools");
  }
}

/**
 * The checks as the panel draws them, unmet first and permit or lockout
 * before the rest.
 */
export function nextChecksOf(
  order: Pick<WorkOrder, "readiness" | "purchase_services_booked">,
  rows: readonly ReadinessRow[],
  {
    started,
    startLocked,
    parts,
  }: {
    started: boolean;
    /** The bar shows a locked `Start work`, so its permit check is the way on. */
    startLocked: boolean;
    /** The page has a parts section to go to. */
    parts: boolean;
  },
): NextCheck[] {
  // A purchase order answers for the booking, so nobody marks it by hand.
  const booked = order.purchase_services_booked !== undefined;
  const checks = rows.map((row): NextCheck => {
    const marked = order.readiness.some(
      (c) => c.check === row.check && c.marked_at !== null,
    );
    const by = marked ? row.by : null;
    const reason = row.met
      ? (by ?? words.met)
      : whyNot(row.check, { started, booked });
    const setBack = row.met ? null : by;
    return {
      check: row.check,
      label: row.label,
      met: row.met,
      icon: row.met ? "check" : checkIcon[row.check],
      reason,
      by: setBack,
      note: row.note,
      spoken: [row.label, row.state, reason, setBack, row.note]
        .filter((part, i, all) => part && all.indexOf(part) === i)
        .join(". "),
      button: buttonOf(row, { booked, startLocked, parts }),
    };
  });
  const rank = (c: NextCheck) =>
    (c.met ? 2 : 0) + (c.check === "permit_or_lockout" ? 0 : 1);
  return checks.sort((a, b) => rank(a) - rank(b));
}

function buttonOf(
  row: ReadinessRow,
  {
    booked,
    startLocked,
    parts,
  }: { booked: boolean; startLocked: boolean; parts: boolean },
): NextCheck["button"] {
  const check = row.label;
  if (row.check === "parts_kitted")
    return parts && !row.met
      ? {
          does: "seeParts",
          label: t("mobile.next.record.seeParts"),
          spoken: t("mobile.next.record.seeParts"),
          filled: false,
        }
      : null;
  if (!row.action || (booked && row.check === "tools_or_contractor_booked"))
    return null;
  return row.action.kind === "mark"
    ? {
        does: "mark",
        label: words.markMet,
        spoken: t("mobile.next.record.markSpoken", { check }),
        filled: startLocked && row.check === "permit_or_lockout",
      }
    : {
        does: "setBack",
        label: t("mobile.next.record.setBack"),
        spoken: t("mobile.next.record.setBackSpoken", { check }),
        filled: false,
      };
}

/**
 * Keeps the rows where they were while checks are only being met, so marking
 * one never slides another under the finger that just pressed. A check that
 * stops being met puts what is missing first again.
 */
export function steadyOrder<C extends Pick<NextCheck, "check" | "met">>(
  was: readonly Pick<NextCheck, "check" | "met">[] | null,
  now: readonly C[],
): readonly C[] {
  if (was?.length !== now.length) return now;
  const kept = was.map((old) => {
    const row = now.find((c) => c.check === old.check);
    return row && (row.met || !old.met) ? row : null;
  });
  return kept.every((row) => row !== null) ? kept : now;
}

/** `Added by …`, once for each time checks were chosen, not on every row. */
export function addedLinesOf(
  order: Pick<WorkOrder, "readiness">,
  rows: readonly ReadinessRow[],
): string[] {
  return [
    ...new Set(
      rows.flatMap((row) =>
        row.by &&
        order.readiness.some(
          (c) => c.check === row.check && c.marked_at === null,
        )
          ? [row.by]
          : [],
      ),
    ),
  ];
}
