import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isReady,
  type ReadinessCommand,
  readinessOf,
  readinessStored,
  startReadiness,
} from "@hum/session";
import { partReservationEffects } from "../src/part-reservation-effects.ts";
import {
  allocatePartReservations,
  movePartReservation,
} from "../src/part-reservations.ts";
import {
  effectiveWorkOrderReadiness,
  type PartsKitFacts,
} from "../src/work-order-readiness.ts";

const manual = {
  command: {
    kind: "readiness_mark",
    check: "parts_kitted",
    met: true,
    note: "Checked the parts",
  } satisfies ReadinessCommand,
  actor: { id: "planner", name: "Example Planner", role: "Planner" as const },
  at: "2026-12-17T15:00:00.000Z",
};

const checklist = readinessOf({ parts_kitted: { met: false } });
const source = {
  id: "source-line",
  work_order_id: "source-job",
  queue_position: 1,
  requested: 4,
  picked: 0,
  reserved: 0,
};

function kit(overrides: Partial<Omit<PartsKitFacts, "stock">> = {}) {
  return {
    has_storekeeper: false,
    allow_reserved_as_kitted: true,
    kit_marked_ready: false,
    non_stock_received: true,
    ...overrides,
  };
}

describe("Reservation effects on server readiness and bin totals (#1106)", () => {
  it("rechecks both jobs on a move and counts the bin reservation only once", () => {
    const initial = allocatePartReservations(5, [source]);
    const sourceReady = effectiveWorkOrderReadiness(checklist, { manual });
    const jobs = new Map([
      ["source-job", { readiness: sourceReady, kit: kit(), other_stock: [] }],
      [
        "destination-job",
        { readiness: checklist, kit: kit(), other_stock: [] },
      ],
    ]);
    const before = partReservationEffects(initial, 6, jobs);
    const moved = movePartReservation(initial, {
      source_id: source.id,
      destination_id: "destination-line",
      destination_work_order_id: "destination-job",
      quantity: 2,
    });
    const after = partReservationEffects(moved, 6, jobs);

    assert.deepEqual(before.counts, {
      on_hand: 5,
      reserved: 4,
      available: 1,
      on_order: 6,
    });
    assert.deepEqual(after.counts, before.counts);
    assert.deepEqual(startReadiness(after.readiness.get("source-job") ?? []), {
      kind: "warn",
      unmet: ["parts_kitted"],
    });
    assert.equal(
      isReady(after.readiness.get("destination-job") ?? checklist),
      true,
    );
    assert.equal(isReady(sourceReady), true);
  });

  it("uses current shortage even after replaying a previously accepted manual mark", () => {
    const marked = effectiveWorkOrderReadiness(checklist, { manual });
    const stored = readinessStored(marked);
    const shortage = allocatePartReservations(3, [source]);
    const parts = { ...kit(), stock: shortage.reservations };
    const effective = effectiveWorkOrderReadiness(readinessOf(stored), {
      parts,
      manual,
    });
    const replay = effectiveWorkOrderReadiness(readinessOf(stored), {
      parts,
      manual: { ...manual, at: "2026-12-17T16:00:00.000Z" },
    });

    assert.deepEqual(replay, effective);
    assert.equal(effective[0]?.met, false);
    assert.equal(effective[0]?.marked_at, manual.at);
    assert.equal(readinessOf(stored)[0]?.met, true);
    assert.equal(
      effectiveWorkOrderReadiness(checklist, { parts, manual })[0]?.met,
      false,
    );
  });

  it("uses only confirmed shelf stock for totals and restores readiness on refill", () => {
    const jobs = new Map([
      ["source-job", { readiness: checklist, kit: kit(), other_stock: [] }],
    ]);
    const lost = allocatePartReservations(-0.125, [
      { ...source, picked: 1, reserved: 3 },
    ]);
    const before = partReservationEffects(lost, 3, jobs);
    assert.deepEqual(before.counts, {
      on_hand: -0.125,
      reserved: 0,
      available: -0.125,
      on_order: 3,
    });
    assert.equal(before.readiness.get("source-job")?.[0]?.met, false);

    const refilled = allocatePartReservations(3, lost.reservations);
    const after = partReservationEffects(refilled, 0, jobs);
    assert.deepEqual(after.counts, {
      on_hand: 3,
      reserved: 3,
      available: 0,
      on_order: 0,
    });
    assert.equal(after.readiness.get("source-job")?.[0]?.met, true);
  });

  it("requires complete coverage across bins and receipt of non-stock items", () => {
    const full = allocatePartReservations(4, [source]);
    const readinessWith = (
      non_stock_received: boolean,
      otherShortage: number,
    ) => {
      const jobs = new Map([
        [
          "source-job",
          {
            readiness: checklist,
            kit: kit({ non_stock_received }),
            other_stock: [{ shortage: otherShortage, reserved: 1 }],
          },
        ],
      ]);
      return partReservationEffects(full, 0, jobs).readiness.get(
        "source-job",
      )?.[0]?.met;
    };
    assert.equal(readinessWith(true, 0), true);
    assert.equal(readinessWith(false, 0), false);
    assert.equal(readinessWith(true, 1), false);
  });

  it("honors the site's reserve-only option and otherwise requires picking and kit sign-off", () => {
    const full = allocatePartReservations(4, [source]).reservations;
    const picked = allocatePartReservations(0, [
      { ...source, picked: 4 },
    ]).reservations;
    const met = (parts: PartsKitFacts) =>
      effectiveWorkOrderReadiness(checklist, { parts, manual })[0]?.met;

    assert.equal(met({ ...kit(), stock: full }), true);
    assert.equal(
      met({ ...kit({ allow_reserved_as_kitted: false }), stock: full }),
      false,
    );
    assert.equal(
      met({
        ...kit({ has_storekeeper: true, kit_marked_ready: true }),
        stock: full,
      }),
      false,
    );
    assert.equal(
      met({ ...kit({ has_storekeeper: true }), stock: picked }),
      false,
    );
    assert.equal(
      met({
        ...kit({ has_storekeeper: true, kit_marked_ready: true }),
        stock: picked,
      }),
      true,
    );
    assert.equal(
      met({
        ...kit({ has_storekeeper: true, kit_marked_ready: true }),
        stock: [...picked, { shortage: 0, reserved: 1 }],
      }),
      false,
    );
  });

  it("preserves applicability and the existing permit block", () => {
    const parts = {
      ...kit(),
      stock: allocatePartReservations(4, [source]).reservations,
    };
    const otherCheck = readinessOf({ permit_or_lockout: { met: false } });
    assert.deepEqual(
      effectiveWorkOrderReadiness(otherCheck, { parts }),
      otherCheck,
    );
    const checks = effectiveWorkOrderReadiness([...checklist, ...otherCheck], {
      parts,
    });
    assert.deepEqual(startReadiness(checks), {
      kind: "blocked",
      unmet: ["permit_or_lockout"],
    });
    assert.equal(
      effectiveWorkOrderReadiness(checklist, { manual })[0]?.met,
      true,
    );
  });
});
