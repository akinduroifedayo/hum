import { t } from "@hum/i18n/session";
import type {
  PmCapabilities,
  PmPausedBy,
  PmRow,
  PmRowOpenOrder,
  PmScheduleRow,
  PmShownState,
  PmView,
} from "./pms.ts";
import { pmImportedOff, pmNotSwitchedOnYet, pmShownState } from "./pms.ts";

export type PmSwitchMove = "off" | "on";

export function pmSwitchOffer(
  view: Pick<PmView<PmScheduleRow>, "state" | "pm">,
  may: Pick<PmCapabilities, "build">,
  online: boolean,
): PmSwitchMove | null {
  if (!online || !may.build || view.state === "ended") return null;
  return view.pm.switched_off ? "on" : "off";
}

export type PmSwitchedOff =
  | { kind: "import" }
  | { kind: "copied"; type: string | null }
  | {
      kind: "person";
      name: string | null;
      at: string | null;
      reason: string | null;
    };

/** Hum switches a PM off itself when a replaced safety procedure is approved. */
export const pmSwitcherName = (name: string) =>
  name.startsWith("system:") ? t("session.pm-state.hum") : name;

export function pmSwitchedOff(pm: PmScheduleRow): PmSwitchedOff | null {
  if (!pm.switched_off) return null;
  if (pmNotSwitchedOnYet(pm))
    return { kind: "copied", type: pm.copied_from_type_name ?? null };
  if (pmImportedOff(pm)) return { kind: "import" };
  return {
    kind: "person",
    name: pm.switched_off_by_name
      ? pmSwitcherName(pm.switched_off_by_name)
      : null,
    at: pm.switched_off_at ?? null,
    reason: pm.switched_off_reason ?? null,
  };
}

export function pmPlannerFlag(
  view: Pick<PmView<PmScheduleRow>, "open" | "pausedBy">,
): PmPausedBy | null {
  return view.open ? view.pausedBy : null;
}

export type PmStaleAction =
  | { kind: "open_order"; order: PmRowOpenOrder }
  | { kind: "raise" }
  | { kind: "none" };

export interface PmStaleRow<P extends PmRow = PmRow> {
  pm: P;
  state: PmShownState;
  action: PmStaleAction;
}

/** The server decides which PMs are stale, and checks again on the raise. */
export function pmStaleRows<P extends PmRow>(
  pms: readonly P[],
  at: { may: Pick<PmCapabilities, "apply">; online: boolean },
): PmStaleRow<P>[] {
  return pms
    .filter((pm) => pm.needs_attention)
    .map((pm) => {
      const state =
        pm.state ??
        pmShownState(pm.switched_off, pm.asset_state ?? "in_service");
      const action: PmStaleAction = pm.open_work_order
        ? { kind: "open_order", order: pm.open_work_order }
        : state === "on" &&
            !pm.open_due_on &&
            pm.open_due_reading == null &&
            at.may.apply &&
            at.online
          ? { kind: "raise" }
          : { kind: "none" };
      return { pm, state, action };
    })
    .sort((a, b) =>
      (a.pm.last_completed_on ?? "").localeCompare(
        b.pm.last_completed_on ?? "",
      ),
    );
}

const refusals = {
  pm_work_order_open: "open_order",
  pm_paused: "paused",
  pm_switched_off: "switched_off",
  pm_not_overdue_for_completion: "not_overdue",
  pm_already_switched_off: "already_off",
  pm_not_switched_off: "already_on",
  pm_asset_retired: "retired",
  pm_procedures_unapproved: "procedures_unapproved",
  pm_procedures_missing: "procedures_missing",
} as const;

export type PmControlRefusal = (typeof refusals)[keyof typeof refusals];

export function pmControlRefusal(error: string): PmControlRefusal | null {
  return Object.hasOwn(refusals, error)
    ? refusals[error as keyof typeof refusals]
    : null;
}
