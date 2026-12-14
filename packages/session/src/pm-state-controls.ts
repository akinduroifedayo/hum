import type {
  PmCapabilities,
  PmPausedBy,
  PmRow,
  PmRowOpenOrder,
  PmShownState,
  PmView,
} from "./pms.ts";
import { pmImportedOff, pmNotSwitchedOnYet, pmShownState } from "./pms.ts";

export type PmSwitchMove = "off" | "on";

/** The switch a person may make on this PM now, or null. Both need a connection. */
export function pmSwitchOffer(
  view: Pick<PmView<PmRow>, "state" | "pm">,
  may: Pick<PmCapabilities, "build">,
  online: boolean,
): PmSwitchMove | null {
  if (!online || !may.build || view.state === "ended") return null;
  return view.pm.switched_off ? "on" : "off";
}

/** Why a PM is switched off. Only a person's switch-off names a person. */
export type PmSwitchedOff =
  | { kind: "import" }
  /** Hum copied it from the asset type's defaults; nobody has switched it on. */
  | { kind: "copied"; type: string | null }
  | {
      kind: "person";
      name: string | null;
      at: string | null;
      reason: string | null;
    };

/** Null when the switch is on. Still answered while the asset pauses the PM. */
export function pmSwitchedOff(pm: PmRow): PmSwitchedOff | null {
  if (!pm.switched_off) return null;
  if (pmNotSwitchedOnYet(pm))
    return { kind: "copied", type: pm.copied_from_type_name ?? null };
  if (pmImportedOff(pm)) return { kind: "import" };
  return {
    kind: "person",
    name: pm.switched_off_by_name ?? null,
    at: pm.switched_off_at ?? null,
    reason: pm.switched_off_reason ?? null,
  };
}

/** The asset state that flags this PM's open order to the planner, or null (PM rule 9). */
export function pmPlannerFlag(
  view: Pick<PmView<PmRow>, "open" | "pausedBy">,
): PmPausedBy | null {
  return view.open ? view.pausedBy : null;
}

export type PmStaleAction =
  | { kind: "open_order"; order: PmRowOpenOrder }
  | { kind: "raise" }
  /** Nothing to do here; the row's state or the person's role says why. */
  | { kind: "none" };

export interface PmStaleRow<P extends PmRow = PmRow> {
  pm: P;
  state: PmShownState;
  action: PmStaleAction;
}

/**
 * `Last done more than one interval ago`: the PMs the server flags, longest
 * wait first. The server decides who is on it and checks again on the raise.
 */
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
        : state === "on" && !pm.open_due_on && at.may.apply && at.online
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
} as const;

/** Why the server refused a switch or a raise because the PM has moved on. */
export type PmControlRefusal = (typeof refusals)[keyof typeof refusals];

/** Null for an error that isn't about the PM's state: access, sign-in, a field, no answer. */
export function pmControlRefusal(error: string): PmControlRefusal | null {
  return Object.hasOwn(refusals, error)
    ? refusals[error as keyof typeof refusals]
    : null;
}
