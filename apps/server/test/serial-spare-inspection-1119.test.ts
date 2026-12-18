import assert from "node:assert/strict";
import { it } from "node:test";
import {
  decideSerialInspection,
  type SerialInspectionAction,
  type SerialInspectionState,
} from "../src/serial-spare-inspection.ts";

const technician = {
  canInspect: true,
  canRelease: false,
  isStorekeeper: false,
  siteHasStorekeeper: true,
};
const storekeeper = {
  canInspect: false,
  canRelease: true,
  isStorekeeper: true,
  siteHasStorekeeper: true,
};
const dual = { ...technician, canRelease: true, isStorekeeper: true };
const pass = {
  kind: "inspect",
  id: "inspection-1",
  cycleId: "repair-1",
  actorId: "technician",
  outcome: "pass",
} satisfies SerialInspectionAction;
const release = {
  kind: "release",
  id: "release-1",
  cycleId: pass.cycleId,
  inspectionId: pass.id,
  actorId: "storekeeper",
} satisfies SerialInspectionAction;

function decide(
  state: SerialInspectionState,
  action: SerialInspectionAction,
  access: typeof technician,
  cycleId = pass.cycleId,
) {
  return decideSerialInspection({
    cycle: { id: cycleId, state },
    action,
    access,
  });
}

function record(
  state: SerialInspectionState,
  action: SerialInspectionAction,
  access: typeof technician,
) {
  const decision = decide(state, action, access);
  assert.equal(decision.kind, "record");
  return decision.state;
}

const awaiting = {
  kind: "awaiting_inspection",
} satisfies SerialInspectionState;

it("requires an authorized inspection before stock can be released", () => {
  assert.deepEqual(decide(awaiting, pass, storekeeper), {
    kind: "deny",
    reason: "forbidden",
  });
  assert.deepEqual(decide(awaiting, release, storekeeper), {
    kind: "deny",
    reason: "inspection_required",
  });
});

it("keeps a failed inspection recorded and blocks release", () => {
  const fail = { ...pass, outcome: "fail" } satisfies SerialInspectionAction;
  const failed = record(awaiting, fail, technician);
  assert.deepEqual(failed, {
    kind: "failed",
    inspection: { id: fail.id, actorId: fail.actorId, outcome: "fail" },
  });
  assert.deepEqual(decide(failed, release, storekeeper), {
    kind: "deny",
    reason: "inspection_required",
  });
  assert.deepEqual(decide(failed, pass, technician), {
    kind: "deny",
    reason: "inspection_already_recorded",
  });
});

it("records inspection and release separately and refuses a second release", () => {
  const passed = record(awaiting, pass, technician);
  const released = record(passed, release, storekeeper);
  assert.deepEqual(released, {
    kind: "released",
    inspection: { id: pass.id, actorId: pass.actorId, outcome: "pass" },
    release: { id: release.id, actorId: release.actorId },
  });
  for (const action of [release, { ...release, id: "another-release" }]) {
    assert.deepEqual(decide(released, action, storekeeper), {
      kind: "deny",
      reason: "release_already_recorded",
    });
  }
});

it("requires a different storekeeper at a staffed site and allows both actions at an unstaffed site", () => {
  const passed = record(awaiting, pass, technician);
  const ownRelease = { ...release, actorId: pass.actorId };
  const fallback = { ...technician, canRelease: true };
  assert.deepEqual(decide(passed, ownRelease, fallback), {
    kind: "deny",
    reason: "forbidden",
  });
  assert.deepEqual(decide(passed, ownRelease, dual), {
    kind: "deny",
    reason: "different_inspector_required",
  });
  assert.equal(
    record(passed, ownRelease, { ...fallback, siteHasStorekeeper: false }).kind,
    "released",
  );
  assert.deepEqual(
    decide(passed, ownRelease, { ...technician, siteHasStorekeeper: false }),
    { kind: "deny", reason: "forbidden" },
  );
});

it("takes one matching inspection per cycle and rejects stale or mismatched actions", () => {
  const passed = record(awaiting, pass, technician);
  const released = record(passed, release, storekeeper);
  assert.deepEqual(decide(released, pass, technician), { kind: "replay" });
  assert.deepEqual(
    decide(released, { ...pass, actorId: "other" }, technician),
    {
      kind: "deny",
      reason: "inspection_already_recorded",
    },
  );
  assert.deepEqual(decide(awaiting, pass, technician, "repair-2"), {
    kind: "deny",
    reason: "repair_cycle_changed",
  });
  assert.deepEqual(
    decide(passed, { ...release, inspectionId: "another-pass" }, storekeeper),
    { kind: "deny", reason: "inspection_changed" },
  );
  assert.deepEqual(decide(passed, { ...release, id: pass.id }, storekeeper), {
    kind: "deny",
    reason: "action_id_taken",
  });
});
