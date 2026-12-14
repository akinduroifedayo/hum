import { t } from "@hum/i18n/web";
import {
  assetStateLabels,
  type Pm,
  type PmControlRefusal,
  type PmPausedBy,
  type PmRowOpenOrder,
  type PmSwitchMove,
  type PmView,
  pmControlRefusal,
  pmFlagText,
  pmPausedText,
  pmPlannerFlag,
  pmRowFlagText,
  pmSwitchedOff,
  pmSwitchedOffText,
  sitePhotoTime,
} from "@hum/session";
import type { PmDetail, PmResult } from "./pms-api.ts";
import { stateText } from "./pms-copy.ts";
import { pmLateFloating } from "./pms-model.ts";
import type { IconId } from "./shell-model.ts";

export interface PmStateNote {
  kind: "ended" | "paused" | "switched_off" | "flag" | "late";
  icon: IconId;
  title: string | null;
  body: string;
  order?: { id: string; code: string | null };
}

export function pmStateNotes(view: PmView, timeZone: string): PmStateNote[] {
  if (view.state === "ended")
    return [
      {
        kind: "ended",
        icon: "archive",
        title: t("web.pms.retiredTitle"),
        body: t("web.pms.retiredBody"),
      },
    ];
  const notes: PmStateNote[] = [];
  if (view.pausedBy)
    notes.push({
      kind: "paused",
      icon: "pause-bars",
      ...pmPausedText(view.pausedBy),
    });
  const off = pmSwitchedOff(view.pm);
  if (off)
    notes.push({
      kind: "switched_off",
      icon: "lock",
      ...pmSwitchedOffText(
        off,
        off.kind === "person" && off.at
          ? sitePhotoTime(off.at, timeZone)
          : null,
      ),
    });
  if (view.open && pmPlannerFlag(view))
    notes.push({
      kind: "flag",
      icon: "flag",
      ...pmFlagText(view.open.code),
      order: { id: view.open.id, code: view.open.code },
    });
  if (notes.length === 0 && pmLateFloating(view))
    notes.push({
      kind: "late",
      icon: "timer",
      title: null,
      body: t("web.pms.lateNote"),
    });
  return notes;
}

export function pmRowNotes(view: PmView): string[] {
  const { pm, pausedBy, state } = view;
  if (state === "ended") return [];
  const notes: string[] = [];
  if (pausedBy) notes.push(assetStateLabels[pausedBy]);
  const off = pmSwitchedOff(pm);
  if (off?.kind === "person") {
    if (state === "paused") notes.push(stateText("switched_off"));
  } else if (off) {
    const text = pmSwitchedOffText(off, null);
    notes.push(off.kind === "import" ? text.title : text.body);
  }
  const open = pm.open_work_order ?? null;
  if (pausedBy && (open || pm.open_asset_paused))
    notes.push(pmRowFlagText(open?.code ?? null));
  return notes;
}

export function pmOrderPausedBy(state: string | undefined): PmPausedBy | null {
  return state === "out_of_service" || state === "in_storage" ? state : null;
}

export function pmRowOf(detail: PmDetail): Pm {
  const open: PmRowOpenOrder | null = detail.open && {
    ...detail.open,
    due_reading: null,
    tolerance_reading: null,
    reading_from: null,
    reading_through: null,
  };
  return {
    ...detail.pm,
    open_work_order: open,
    last_outcome: detail.outcomes[0] ?? null,
  };
}

export type PmControl = PmSwitchMove | "raise";

export type PmControlFailure =
  | { kind: "refused"; refusal: PmControlRefusal }
  | { kind: "lost" }
  | { kind: "signed_out" }
  | { kind: "access"; role: boolean }
  | { kind: "reason"; problem: "blank" | "too_long" }
  | { kind: "failed" };

const LOST_STATUS = [408, 502, 504];

export function pmControlFailure(
  error: Extract<PmResult<PmDetail>, { ok: false }>["error"],
): PmControlFailure {
  const refusal = pmControlRefusal(error.error);
  if (refusal) return { kind: "refused", refusal };
  switch (error.error) {
    case "signed_out":
    case "session_ended":
    case "access_ended":
      return { kind: "signed_out" };
    case "role_refused":
      return { kind: "access", role: true };
    case "not_found":
      return { kind: "access", role: false };
    case "no_connection":
      return { kind: "lost" };
    case "bad_request":
      return "field" in error && error.field === "reason"
        ? {
            kind: "reason",
            problem: error.problem === "too_long" ? "too_long" : "blank",
          }
        : { kind: "failed" };
    default:
      return "status" in error &&
        (error.status < 300 || LOST_STATUS.includes(error.status))
        ? { kind: "lost" }
        : { kind: "failed" };
  }
}

export function pmControlHappened(control: PmControl, detail: PmDetail) {
  if (control === "raise") return detail.open !== null;
  return detail.pm.switched_off === (control === "off");
}

export type PmControlAnswer =
  | { kind: "done"; detail: PmDetail }
  | { kind: "refused"; refusal: PmControlRefusal; now: PmDetail | null }
  | { kind: "lost"; now: PmDetail | null }
  | Exclude<PmControlFailure, { kind: "refused" | "lost" }>;

/** Never resends: a write whose answer was lost may have gone through. */
export async function runPmControl(
  control: PmControl,
  send: () => Promise<PmResult<PmDetail>>,
  read: () => Promise<PmResult<PmDetail>>,
): Promise<PmControlAnswer> {
  const result = await send();
  if (result.ok) return { kind: "done", detail: result.value };
  const failure = pmControlFailure(result.error);
  if (failure.kind !== "refused" && failure.kind !== "lost") return failure;
  const fresh = await read();
  if (!fresh.ok) {
    const again = pmControlFailure(fresh.error);
    if (again.kind === "signed_out" || again.kind === "access") return again;
    return { ...failure, now: null };
  }
  if (failure.kind === "lost" && pmControlHappened(control, fresh.value))
    return { kind: "done", detail: fresh.value };
  return { ...failure, now: fresh.value };
}
