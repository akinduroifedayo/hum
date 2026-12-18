type RecordedAction = Readonly<{ id: string; actorId: string }>;

type Inspection = RecordedAction & { outcome: "pass" | "fail" };

export type SerialInspectionState =
  | { kind: "awaiting_inspection" }
  | { kind: "failed"; inspection: Inspection & { outcome: "fail" } }
  | { kind: "passed"; inspection: Inspection & { outcome: "pass" } }
  | {
      kind: "released";
      inspection: Inspection & { outcome: "pass" };
      release: RecordedAction;
    };

export type SerialInspectionAction = RecordedAction & { cycleId: string } & (
    | { kind: "inspect"; outcome: Inspection["outcome"] }
    | { kind: "release"; inspectionId: string }
  );

type SerialInspectionDecision =
  | {
      kind: "record";
      state: Exclude<SerialInspectionState, { kind: "awaiting_inspection" }>;
    }
  | { kind: "replay" }
  | {
      kind: "deny";
      reason:
        | "forbidden"
        | "repair_cycle_changed"
        | "inspection_changed"
        | "action_id_taken"
        | "inspection_required"
        | "inspection_already_recorded"
        | "release_already_recorded"
        | "different_inspector_required";
    };

export function decideSerialInspection({
  cycle,
  action,
  access,
}: {
  cycle: { id: string; state: SerialInspectionState };
  action: SerialInspectionAction;
  access: {
    canInspect: boolean;
    canRelease: boolean;
    isStorekeeper: boolean;
    siteHasStorekeeper: boolean;
  };
}): SerialInspectionDecision {
  const { id, actorId } = action;
  const { state } = cycle;
  const allowed =
    action.kind === "inspect"
      ? access.canInspect
      : access.canRelease &&
        (!access.siteHasStorekeeper || access.isStorekeeper);
  if (!allowed) return { kind: "deny", reason: "forbidden" };
  if (action.cycleId !== cycle.id) {
    return { kind: "deny", reason: "repair_cycle_changed" };
  }

  if (action.kind === "inspect") {
    if (state.kind !== "awaiting_inspection") {
      if (
        state.inspection.id === id &&
        state.inspection.actorId === actorId &&
        state.inspection.outcome === action.outcome
      ) {
        return { kind: "replay" };
      }
      return { kind: "deny", reason: "inspection_already_recorded" };
    }
    return action.outcome === "pass"
      ? {
          kind: "record",
          state: {
            kind: "passed",
            inspection: { id, actorId, outcome: "pass" },
          },
        }
      : {
          kind: "record",
          state: {
            kind: "failed",
            inspection: { id, actorId, outcome: "fail" },
          },
        };
  }

  if (state.kind === "released") {
    return { kind: "deny", reason: "release_already_recorded" };
  }
  if (state.kind !== "passed") {
    return { kind: "deny", reason: "inspection_required" };
  }
  if (state.inspection.id !== action.inspectionId) {
    return { kind: "deny", reason: "inspection_changed" };
  }
  if (state.inspection.id === id) {
    return { kind: "deny", reason: "action_id_taken" };
  }
  if (access.siteHasStorekeeper && state.inspection.actorId === actorId) {
    return { kind: "deny", reason: "different_inspector_required" };
  }
  return {
    kind: "record",
    state: {
      kind: "released",
      inspection: state.inspection,
      release: { id, actorId },
    },
  };
}
