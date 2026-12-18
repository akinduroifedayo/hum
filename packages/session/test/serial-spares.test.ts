import assert from "node:assert/strict";
import test from "node:test";
import {
  confirmSerialSpare,
  parseSerialSpareReceipt,
  type SerialSpare,
  serialSpareCommand,
  serialSpareState,
} from "../src/serial-spares.ts";

const awaiting: SerialSpare = {
  cycle: { id: "cycle", serial_number: "EX-001" },
  eligibility: { inspect: true, release: false },
  state: { kind: "awaiting_inspection" },
  repair_order: null,
  inspection_pending: false,
  inspector: null,
  return_bin: "A",
  projected_available: 2,
};
test("inspection requires a deliberate selection, including when queued offline", () => {
  assert.equal(serialSpareCommand(awaiting, "action", null, false), null);
  assert.deepEqual(serialSpareCommand(awaiting, "action", "fail", false), {
    id: "action",
    kind: "inspect",
    outcome: "fail",
  });
  assert.equal(serialSpareState(awaiting, true), "pending");
  assert.equal(
    serialSpareCommand(
      { ...awaiting, inspection_pending: true },
      "action",
      "pass",
      true,
    ),
    null,
  );
});

test("release uses the server's passing inspection and is disabled offline or without eligibility", () => {
  const passed: SerialSpare = {
    ...awaiting,
    state: { kind: "passed", inspection: { id: "inspection" } },
    eligibility: { inspect: false, release: true },
  };
  assert.equal(serialSpareCommand(passed, "action", null, false), null);
  assert.deepEqual(serialSpareCommand(passed, "action", null, true), {
    id: "action",
    kind: "release",
    inspection_id: "inspection",
  });
  assert.equal(
    serialSpareCommand(
      { ...passed, eligibility: { inspect: false, release: false } },
      "action",
      null,
      true,
    ),
    null,
  );
  assert.equal(
    serialSpareCommand(
      {
        ...passed,
        state: { kind: "released", inspection: { id: "inspection" } },
      },
      "action",
      null,
      true,
    ),
    null,
  );
});

test("only a valid server receipt can preserve a confirmed release across a failed refresh", () => {
  assert.throws(
    () => parseSerialSpareReceipt({ kind: "deny" }),
    /serial_spare_receipt/,
  );
  assert.equal(parseSerialSpareReceipt({ kind: "replay" }), "confirmed");
  const list = { tracked: true, spares: [awaiting] };
  const released = confirmSerialSpare(list, "cycle", {
    id: "action",
    kind: "release",
    inspection_id: "inspection",
  });
  assert.deepEqual(released?.spares[0]?.state, {
    kind: "released",
    inspection: { id: "inspection" },
  });
  assert.equal(released?.spares[0]?.eligibility.release, false);
  assert.equal(list.spares[0]?.state.kind, "awaiting_inspection");
});
