import {
  type Action,
  allowedMoves,
  currentSite,
  draftFields,
  historyOf,
  latestEvent,
  mayHere,
  type NewWorkOrder,
  nextStatus,
  type Session,
  type StepperStep,
  shownAt,
  siteClock,
  siteDayTime,
  siteStepTime,
  stepperOf,
  type WorkOrderDraft,
  type WorkOrderEvent,
  type WorkOrderMoveKind,
  type WorkOrderStatus,
  workOrderStatusLabels,
} from "@hum/session";
import { settleInInbox } from "../inbox/copy.ts";
import { type RefusalReasonText, workOrderCopy as words } from "./copy.ts";
import type { WorkOrderNode, WorkOrderRefusal } from "./store.ts";

export interface MoveRow {
  kind: WorkOrderMoveKind;
  to: WorkOrderStatus;
  label: string;
  effect: string;
  asks: boolean;
}

/** With `waiting` photos or recordings Hum hasn't verified, Close isn't offered (WO rule 20). */
export function moveRows(
  status: WorkOrderStatus,
  may: (action: Action) => boolean,
  waiting = 0,
): MoveRow[] {
  return allowedMoves(status, may)
    .filter((m) => m.kind !== "reopen" && !(m.kind === "close" && waiting > 0))
    .map((m) => ({
      kind: m.kind,
      to: m.to,
      asks: m.kind === "close" || m.reason,
      label:
        m.kind === "back"
          ? words.backTo(m.to)
          : m.kind === "cancel"
            ? words.cancelAction
            : workOrderStatusLabels[m.to],
      effect:
        m.kind === "back"
          ? words.requiresReason
          : m.kind === "cancel"
            ? words.cancelEffect
            : (words.forward[m.to] ?? ""),
    }));
}

/** Today for a role that can't read work orders (a Requester): a plain note, never a load error. */
export function noWorkOrdersOf(
  session: Session,
): { title: string; body: string } | null {
  if (mayHere(session, "readSiteRecords")) return null;
  return {
    title: words.noReadTitle,
    body: words.noReadBody(currentSite(session).name),
  };
}

/** The line Change status shows in place of Close while files are on their way. */
export function closeWaitsNote(
  status: WorkOrderStatus,
  may: (action: Action) => boolean,
  waiting: number,
): string | null {
  return waiting > 0 &&
    allowedMoves(status, may).some((m) => m.kind === "close")
    ? words.closeWaits
    : null;
}

export function mayReopen(
  status: WorkOrderStatus,
  may: (action: Action) => boolean,
): boolean {
  return allowedMoves(status, may).some((m) => m.kind === "reopen");
}

/**
 * Why Hum refused a change. A locked work order names what locked it from
 * its pulled events; until they arrive the phone only knows it was locked.
 */
export function refusalWhy(
  refusal: WorkOrderRefusal,
  events: readonly WorkOrderEvent[],
): RefusalReasonText {
  if (refusal.reason === "not_allowed") return "role";
  if (refusal.reason === "unknown_record" || refusal.reason === "wrong_site")
    return "gone";
  if (refusal.detail === "work_order_locked") {
    const lock = historyOf(events).findLast(
      (e) => e.kind === "cancelled" || e.kind === "closed",
    );
    return lock?.kind === "cancelled"
      ? "cancelled"
      : lock
        ? "closed"
        : "locked";
  }
  if (
    refusal.detail === "work_order_status_changed" ||
    refusal.detail === "work_order_move_invalid"
  )
    return "moved";
  if (refusal.detail === "work_order_media_uploading") return "media";
  return "invalid";
}

/** Keeps `WO-0041` and `AST-0001` whole on screen: a line wraps at spaces only. */
export function unbroken(text: string): string {
  return text.replace(/-/g, "\u2011");
}

export const codeOf = (w: { code: string | null }) =>
  w.code ?? words.codeOnUpload;

/** The code in a narrow slot, such as the Android bar title (#68). */
export const barCodeOf = (w: { code: string | null }) =>
  w.code ?? words.noCodeYet;

export function placeOf(
  w: Pick<WorkOrderNode, "asset_id" | "location_id">,
  assets: readonly { id: string; name: string; code: string | null }[],
  places: readonly { id: string; name: string }[],
): string {
  const asset = w.asset_id
    ? assets.find((a) => a.id === w.asset_id)
    : undefined;
  if (asset) return [asset.code, asset.name].filter(Boolean).join(" · ");
  return places.find((p) => p.id === w.location_id)?.name ?? words.none;
}

/** The status card's line under the pill: `since Sat 5 Dec, 07:51`. */
export function statusLine(
  order: Pick<WorkOrderNode, "status" | "status_since">,
  events: readonly WorkOrderEvent[],
  timeZone: string,
): string {
  const last = latestEvent(events);
  if (order.status === "cancelled" && last?.kind === "cancelled")
    return words.cancelledBy(
      siteDayTime(shownAt(last), timeZone),
      [last.actor_name, last.role].filter(Boolean).join(", "),
    );
  const since = words.since(siteDayTime(order.status_since, timeZone));
  return order.status === "closed" ? `${since} · ${words.locked}` : since;
}

export function cancelReasonOf(
  events: readonly WorkOrderEvent[],
): string | null {
  const last = latestEvent(events);
  return last?.kind === "cancelled" ? last.reason : null;
}

export function historyLine(
  events: readonly WorkOrderEvent[],
  timeZone: string,
): string {
  return historyOf(events)
    .flatMap((e) =>
      e.to_status
        ? [
            `${workOrderStatusLabels[e.to_status]} ${siteStepTime(shownAt(e), timeZone)}`,
          ]
        : [],
    )
    .join(" · ");
}

export interface StepRow {
  status: WorkOrderStatus;
  state: StepperStep["state"];
  label: string;
  offline: boolean;
  /** `5 Dec 07:51`, or `–` for a step not reached. */
  date: string;
}

export function stepRows(
  status: WorkOrderStatus,
  events: readonly WorkOrderEvent[],
  timeZone: string,
): StepRow[] {
  return stepperOf(status, events).map((s) => ({
    status: s.status,
    state: s.state,
    label: workOrderStatusLabels[s.status],
    offline:
      s.state !== "future" &&
      events.some((e) => e.to_status === s.status && e.made_offline),
    date: s.at ? siteStepTime(s.at, timeZone) : words.notReached,
  }));
}

/** #144: done steps are filled 8pt dots, the current step a 2px ring, future steps hollow. */
export const stepDots: Readonly<
  Record<StepperStep["state"], { size: number; filled: boolean; ring: number }>
> = {
  done: { size: 8, filled: true, ring: 0 },
  current: { size: 10, filled: false, ring: 2 },
  future: { size: 10, filled: false, ring: 1 },
};

/** A step's name stays on one line: its date wraps under it first. */
export const stepName = { lines: 1 } as const;

export interface RefusedCard {
  title: string;
  body: string;
  actions: { kind: "discard" | "settle"; label: string }[];
  settleId: string | null;
}

/**
 * One card for a refused change: what was refused, then Discard and
 * Settle in Conflict Inbox. The record's review banner is left only for a
 * field clash the card doesn't cover.
 */
export function refusedCardOf<
  R extends { fields: string[]; itemId: string | null },
>(
  order: Pick<WorkOrderNode, "code" | "refusal">,
  events: readonly WorkOrderEvent[],
  review: R | null,
  timeZone: string,
): { card: RefusedCard | null; banner: R | null } {
  const refusal = order.refusal;
  if (!refusal) return { card: null, banner: review };
  const why = words.why[refusalWhy(refusal, events)];
  const time = siteClock(refusal.made_at, timeZone);
  const to = refusal.move
    ? (nextStatus(refusal.move.from, refusal.move.kind)?.to ?? null)
    : null;
  const settleId = review?.itemId ?? null;
  return {
    card: {
      title: words.refusedTitle,
      body: to
        ? words.refusedMove(codeOf(order), to, time, why)
        : words.refusedEdit(codeOf(order), time, why),
      actions: [
        { kind: "discard", label: words.discard },
        ...(settleId
          ? [{ kind: "settle" as const, label: settleInInbox }]
          : []),
      ],
      settleId,
    },
    banner: review && review.fields.length > 0 ? review : null,
  };
}

export interface ReasonScreenText {
  title: string;
  intro: string;
  label: string;
  act: string;
  tone: "primary" | "destructive";
  keep: string;
}

export function reasonScreenOf(
  move: "back" | "cancel" | "reopen",
  code: string,
  to: WorkOrderStatus,
): ReasonScreenText {
  switch (move) {
    case "back":
      return {
        title: words.backTitle(code, to),
        intro: words.backIntro,
        label: words.reason,
        act: words.moveBack,
        tone: "primary",
        keep: words.cancel,
      };
    case "cancel":
      return {
        title: words.cancelTitle(code),
        intro: `${words.cancelIntro} ${words.cancelledForGood}`,
        label: words.cancelReason,
        act: words.cancelWorkOrder,
        tone: "destructive",
        keep: words.keepWorkOrder,
      };
    case "reopen":
      return {
        title: words.reopenTitle(code),
        intro: words.reopenIntro,
        label: words.reason,
        act: words.reopenWorkOrder,
        tone: "primary",
        keep: words.keepClosed,
      };
  }
}

export function newWorkOrderOf(
  draft: WorkOrderDraft,
  assets: readonly { id: string; location_id: string }[],
): NewWorkOrder | null {
  const location =
    draft.on === "asset"
      ? assets.find((a) => a.id === draft.asset_id)?.location_id
      : draft.location_id;
  if (!location || !draft.urgency) return null;
  return {
    asset_id: draft.on === "asset" ? draft.asset_id : null,
    location_id: location,
    urgency: draft.urgency,
    ...draftFields(draft),
  };
}
