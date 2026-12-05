import {
  type Action,
  allowedMoves,
  draftFields,
  type NewWorkOrder,
  type WorkOrderDraft,
  type WorkOrderMoveKind,
  type WorkOrderStatus,
  workOrderStatusLabels,
} from "@hum/session";
import type { SyncState } from "@hum/sync/device";
import { type RefusalReasonText, workOrderCopy as words } from "./copy.ts";
import type { WorkOrderRefusal } from "./store.ts";

/** One row of the Change status sheet (`144-21`, `144-37`). */
export interface MoveRow {
  kind: WorkOrderMoveKind;
  to: WorkOrderStatus;
  label: string;
  effect: string;
  /** Asks for a reason or a confirmation before it is queued. */
  asks: boolean;
}

/**
 * The moves a person sees on the phone: only those their roles allow here,
 * forward first, then back and cancel. Reopen has its own button on a Closed
 * work order.
 */
export function moveRows(
  status: WorkOrderStatus,
  may: (action: Action) => boolean,
): MoveRow[] {
  return allowedMoves(status, may)
    .filter((m) => m.kind !== "reopen")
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

export function mayReopen(
  status: WorkOrderStatus,
  may: (action: Action) => boolean,
): boolean {
  return allowedMoves(status, may).some((m) => m.kind === "reopen");
}

/** The plain reason a refused change card gives (WO rule 21, `144-30`). */
export function refusalWhy(refusal: WorkOrderRefusal): RefusalReasonText {
  if (refusal.reason === "not_allowed") return "role";
  if (refusal.reason === "unknown_record" || refusal.reason === "wrong_site")
    return "gone";
  if (refusal.detail === "work_order_locked") return "locked";
  if (
    refusal.detail === "work_order_status_changed" ||
    refusal.detail === "work_order_move_invalid"
  )
    return "moved";
  return "invalid";
}

/** The sync word a row or page shows; Synced shows nothing on a row. */
export function syncWord(sync: SyncState): string | null {
  switch (sync) {
    case "saved_on_device":
      return words.savedOnDevice;
    case "queued":
      return words.queued;
    case "uploading":
      return words.uploading;
    case "needs_review":
      return words.needsReview;
    default:
      return null;
  }
}

const parts = (
  iso: string,
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
): Record<string, string> =>
  Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", ...options })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value]),
  );

/** `Thu 3 Dec, 09:12`, in the site's time zone. */
export function dayTime(iso: string, timeZone: string): string {
  const p = parts(iso, timeZone, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${p.weekday} ${p.day} ${p.month}, ${p.hour}:${p.minute}`;
}

/** `1 Dec 09:12`, the dated history's mono date. */
export function stepTime(iso: string, timeZone: string): string {
  const p = parts(iso, timeZone, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${p.day} ${p.month} ${p.hour}:${p.minute}`;
}

/** `09:52`. */
export function clockTime(iso: string, timeZone: string): string {
  const p = parts(iso, timeZone, { hour: "2-digit", minute: "2-digit" });
  return `${p.hour}:${p.minute}`;
}

/**
 * A draft as the work order the phone makes: on an asset, it sits in that
 * asset's location; null while the asset or location isn't chosen.
 */
export function newWorkOrderOf(
  draft: WorkOrderDraft,
  assets: readonly { id: string; location_id: string }[],
): NewWorkOrder | null {
  const location =
    draft.on === "asset"
      ? assets.find((a) => a.id === draft.asset_id)?.location_id
      : draft.location_id;
  if (!location) return null;
  return {
    asset_id: draft.on === "asset" ? draft.asset_id : null,
    location_id: location,
    ...draftFields(draft),
  };
}
