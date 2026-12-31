import {
  approvalStopsStart,
  type GuestInvited,
  type GuestWorkRow,
  timeSheet,
  type WorkOrderDetail,
  type WorkOrderMove,
} from "@hum/session";
import { workOrdersCopy } from "./work-orders-copy.ts";

/**
 * Inviting a contractor guest with the site's mail on (#413): the line
 * under the form, above the link, saying Hum is emailing the invite. None
 * with mail off.
 */
export function guestEmailingLine(invited: GuestInvited): string | null {
  return invited.emailing
    ? workOrdersCopy.guestEmailing(invited.emailing.to)
    : null;
}

/**
 * The note after a contractor guest is invited (#413): with the site's mail
 * on Hum emails the link, so the note doesn't ask the admin to send it.
 */
export function guestInvitedNote(invited: GuestInvited): string {
  return invited.emailing
    ? workOrdersCopy.guestInvitedMailOn(invited.guest.name)
    : workOrdersCopy.guestInvited(invited.guest.name);
}

/**
 * A contractor guest's web (#176): Today is the work orders assigned to
 * them, and only those. Working first, then up next, then Complete waiting
 * to be closed; Closed and Cancelled work isn't theirs to do.
 */
export interface GuestToday {
  working: GuestWorkRow[];
  upNext: GuestWorkRow[];
  waiting: GuestWorkRow[];
}

export function guestToday(rows: readonly GuestWorkRow[]): GuestToday {
  return {
    working: rows.filter((r) => r.status === "in_progress"),
    upNext: rows.filter(
      (r) =>
        r.status !== "in_progress" &&
        r.status !== "complete" &&
        r.status !== "closed" &&
        r.status !== "cancelled",
    ),
    waiting: rows.filter((r) => r.status === "complete"),
  };
}

/**
 * What a guest may do on one of their work orders now, besides the
 * close-out: Start, then their own timer. Mark Complete is the close-out's
 * (WO rule 11), as for staff.
 */
export type GuestAction =
  | { kind: "move"; move: WorkOrderMove }
  | { kind: "timer"; entry: "start" | "stop" };

export function guestActions(
  detail: WorkOrderDetail,
  guestId: string,
  now: string,
): GuestAction[] {
  const order = detail.work_order;
  switch (order.status) {
    case "scheduled":
      return [{ kind: "move", move: { kind: "start", from: "scheduled" } }];
    case "in_progress":
      return [
        {
          kind: "timer",
          entry: guestRunning(detail, guestId, now) ? "stop" : "start",
        },
      ];
    default:
      return [];
  }
}

/** Whether their own timer runs on the work order. */
export function guestRunning(
  detail: WorkOrderDetail,
  guestId: string,
  now: string,
): boolean {
  return timeSheet(detail.time, detail.holds, now).people.some(
    (p) => p.person_id === guestId && p.running,
  );
}

/** Whether an approval locks the guest's Start, which stays in its place. */
export function guestStartHeld({ work_order }: WorkOrderDetail): boolean {
  return (
    work_order.status === "scheduled" && approvalStopsStart(work_order.approval)
  );
}

/** Their own time on the work order, in whole minutes. */
export function guestMinutes(
  detail: WorkOrderDetail,
  guestId: string,
  now: string,
): number {
  const mine = timeSheet(detail.time, detail.holds, now).people.find(
    (p) => p.person_id === guestId,
  );
  return Math.floor((mine?.total_ms ?? 0) / 60_000);
}
