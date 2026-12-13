import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseCloseOutChanges } from "../src/close-out.ts";
import { pmCompliance } from "../src/pm-schedule.ts";
import {
  type CheckpointResult,
  checkpointHeld,
  checkpointResultOf,
  checkpointReviewName,
  countedCheckpointResults,
  MAX_ROUTE_STOPS,
  parseCheckpointResultInput,
  readRouteStops,
  routeCycleRecordOf,
  routeFollowUpAsset,
  routeOutcomeCount,
  routeProgress,
  stepsHoldingComplete,
  undecidedCheckpoints,
  type WorkOrderCheckpoint,
  workOrderCheckpointOf,
} from "../src/routes.ts";

const SITE = "00000000-0000-4000-8000-000000000001";
const ORDER = "00000000-0000-4000-8000-000000000002";
const asset = (n: number) =>
  `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const meter = (n: number) =>
  `00000000-0000-4000-8000-0000000002${String(n).padStart(2, "0")}`;
const cpId = (n: number) =>
  `00000000-0000-4000-8000-0000000003${String(n).padStart(2, "0")}`;

const checkpoint = (
  n: number,
  over: Partial<WorkOrderCheckpoint> = {},
): WorkOrderCheckpoint => ({
  id: cpId(n),
  site_id: SITE,
  work_order_id: ORDER,
  position: n,
  asset_id: asset(n),
  state: "active",
  readings: [],
  ...over,
});

const STEP = {
  section: "",
  kind: "pass_fail",
  title: "Belt tension",
  required: true,
  reading_min: null,
  reading_max: null,
  reading_unit: null,
};

let seq = 0;
const result = (
  n: number,
  over: Partial<CheckpointResult> = {},
): CheckpointResult => ({
  id: `00000000-0000-4000-8000-0000000004${String(++seq).padStart(2, "0")}`,
  site_id: SITE,
  work_order_id: ORDER,
  checkpoint_id: cpId(n),
  status: "done",
  reason: null,
  recorded_at: "2026-12-01T10:00:00.000Z",
  recorded_by: "person-a",
  recorded_by_name: "Sam Okafor",
  recorded_by_role: "technician",
  made_offline: false,
  sync_seq: seq,
  ...over,
});

describe("readRouteStops", () => {
  it("keeps the stops in order, lowercased, with their steps and meters", () => {
    const stops = readRouteStops([
      {
        asset_id: asset(2).toUpperCase(),
        readings: [{ meter_id: meter(1), required: true }],
      },
      {
        asset_id: asset(1),
        checklist: [STEP],
      },
    ]);
    assert.ok(Array.isArray(stops));
    assert.deepEqual(
      stops.map((s) => s.asset_id),
      [asset(2), asset(1)],
    );
    assert.deepEqual(stops[0]?.readings, [
      { meter_id: meter(1), required: true },
    ]);
    assert.deepEqual(stops[0]?.checklist, []);
    assert.equal(stops[1]?.checklist.length, 1);
  });

  it("refuses no stops, an asset twice, a meter twice and unknown keys", () => {
    assert.deepEqual(readRouteStops([]), {
      field: "checkpoints",
      problem: "invalid",
    });
    assert.deepEqual(readRouteStops("x"), {
      field: "checkpoints",
      problem: "invalid",
    });
    assert.deepEqual(
      readRouteStops([{ asset_id: asset(1) }, { asset_id: asset(1) }]),
      { field: "checkpoints", problem: "asset_twice", index: 1 },
    );
    assert.deepEqual(
      readRouteStops([
        {
          asset_id: asset(1),
          readings: [
            { meter_id: meter(1), required: true },
            { meter_id: meter(1), required: false },
          ],
        },
      ]),
      { field: "checkpoints", problem: "meter_twice", index: 0, item: 1 },
    );
    assert.deepEqual(readRouteStops([{ asset_id: asset(1), parts: [] }]), {
      field: "checkpoints",
      problem: "invalid",
      index: 0,
    });
    assert.deepEqual(
      readRouteStops([
        { asset_id: asset(1), readings: [{ meter_id: meter(1) }] },
      ]),
      { field: "checkpoints", problem: "invalid", index: 0, item: 0 },
    );
  });

  it("refuses more stops than a route holds and a bad step", () => {
    const many = Array.from({ length: MAX_ROUTE_STOPS + 1 }, (_, i) => ({
      asset_id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    }));
    assert.deepEqual(readRouteStops(many), {
      field: "checkpoints",
      problem: "too_many_stops",
    });
    const bad = readRouteStops([
      { asset_id: asset(1), checklist: [{ ...STEP, title: "" }] },
    ]);
    assert.ok(!Array.isArray(bad));
    assert.equal(bad.index, 0);
  });
});

describe("checkpoint results", () => {
  it("parses a done or a skip with a reason, and nothing else", () => {
    assert.deepEqual(
      parseCheckpointResultInput({
        checkpoint_id: cpId(1).toUpperCase(),
        status: "done",
      }),
      { checkpoint_id: cpId(1), status: "done" },
    );
    assert.deepEqual(
      parseCheckpointResultInput({
        checkpoint_id: cpId(1),
        status: "skipped",
        reason: "  Guard locked out  ",
      }),
      { checkpoint_id: cpId(1), status: "skipped", reason: "Guard locked out" },
    );
    assert.equal(
      parseCheckpointResultInput({ checkpoint_id: cpId(1), status: "skipped" }),
      null,
    );
    assert.equal(
      parseCheckpointResultInput({
        checkpoint_id: cpId(1),
        status: "done",
        reason: "x",
      }),
      null,
    );
    assert.equal(
      parseCheckpointResultInput({
        checkpoint_id: cpId(1),
        status: "done",
        extra: 1,
      }),
      null,
    );
    assert.equal(
      parseCheckpointResultInput({ checkpoint_id: "nope", status: "done" }),
      null,
    );
  });

  it("reads stored rows", () => {
    const row = checkpointResultOf({
      ...result(1),
      created_by: "person-a",
      recorded_at: new Date("2026-12-01T10:00:00Z"),
      sync_seq: "12",
    });
    assert.equal(row?.recorded_at, "2026-12-01T10:00:00.000Z");
    assert.equal(row?.sync_seq, 12);
    assert.equal(checkpointResultOf({ ...result(1), status: "skipped" }), null);
    assert.equal(
      workOrderCheckpointOf({ ...checkpoint(1), state: "gone" }),
      null,
    );
    assert.deepEqual(
      workOrderCheckpointOf({ ...checkpoint(1), readings: "[]" })?.readings,
      [],
    );
  });

  it("counts the first to reach Hum and keeps the rest", () => {
    const first = result(1, { recorded_by: "person-a", sync_seq: 5 });
    const second = result(1, {
      recorded_by: "person-b",
      sync_seq: 9,
      status: "skipped",
      reason: "Busy",
    });
    const counted = countedCheckpointResults([second, first]);
    assert.equal(counted.get(cpId(1))?.id, first.id);
    assert.equal(counted.size, 1);
  });
});

describe("route progress", () => {
  const stops = [
    checkpoint(1),
    checkpoint(2),
    checkpoint(3, { state: "left_out" }),
    checkpoint(4, { state: "dropped" }),
    checkpoint(5),
  ];

  it("counts done, skipped, left out and to do, and names the next stop", () => {
    const p = routeProgress(stops, [
      result(1),
      result(5, { status: "skipped", reason: "Locked out" }),
    ]);
    assert.deepEqual(p, {
      done: 1,
      skipped: 1,
      left_out: 1,
      to_do: 1,
      total: 4,
      next: cpId(2),
    });
  });

  it("holds Complete for active stops with no result only", () => {
    assert.deepEqual(
      undecidedCheckpoints(stops, [result(1)]).map((c) => c.id),
      [cpId(2), cpId(5)],
    );
    assert.deepEqual(
      undecidedCheckpoints(stops, [
        result(1),
        result(2),
        result(5, { status: "skipped", reason: "Locked out" }),
      ]),
      [],
    );
  });

  it("lets a skipped, left-out or dropped stop's steps go, and holds the rest", () => {
    const steps = [
      { id: "s1", checkpoint_id: cpId(1) },
      { id: "s2", checkpoint_id: cpId(2) },
      { id: "s3", checkpoint_id: cpId(3) },
      { id: "s4", checkpoint_id: cpId(4) },
      { id: "s0", checkpoint_id: undefined },
    ];
    assert.deepEqual(
      stepsHoldingComplete(steps, stops, [
        result(2, { status: "skipped", reason: "No access" }),
      ]).map((s) => s.id),
      ["s1", "s0"],
    );
    assert.equal(stepsHoldingComplete(steps, [], []).length, steps.length);
  });

  it("keeps Done until the stop's required steps and meters are in", () => {
    const stop = checkpoint(1, {
      readings: [
        { meter_id: meter(1), required: true },
        { meter_id: meter(2), required: false },
      ],
    });
    const steps = [
      { id: "s1", required: true, checkpoint_id: cpId(1) },
      { id: "s2", required: false, checkpoint_id: cpId(1) },
      { id: "s3", required: true, checkpoint_id: cpId(2) },
    ];
    assert.deepEqual(checkpointHeld(stop, steps, [], []), {
      steps: ["s1"],
      meters: [meter(1)],
    });
    assert.deepEqual(
      checkpointHeld(stop, steps, [{ step_id: "s1" }], [meter(1)]),
      {
        steps: [],
        meters: [],
      },
    );
  });

  it("raises a follow-up from a stop's step for that stop's asset", () => {
    assert.equal(
      routeFollowUpAsset({ checkpoint_id: cpId(2) }, stops),
      asset(2),
    );
    assert.equal(routeFollowUpAsset({ checkpoint_id: undefined }, stops), null);
  });
});

describe("route outcomes", () => {
  const row = {
    cycle_index: 3,
    due_on: "2026-12-07",
    ended_on: "2026-12-09",
    outcome: "late" as const,
    reason: null,
    work_order_id: ORDER,
    checkpoints: [
      { asset_id: asset(1), outcome: "early" as const },
      { asset_id: asset(2), outcome: "late" as const },
      { asset_id: asset(3), outcome: "on_time" as const },
      { asset_id: asset(4), outcome: "paused" as const },
      { asset_id: asset(5), outcome: "skipped" as const },
    ],
  };

  it("counts a cycle's checkpoints with paused ones left out", () => {
    assert.deepEqual(routeOutcomeCount(row.checkpoints), {
      on_time: 1,
      early: 1,
      late: 1,
      skipped: 1,
      overdue: 0,
      left_out: 1,
      switched_off: 0,
      total: 4,
    });
  });

  it("scores each asset apart from what the API returns", () => {
    const records = [routeCycleRecordOf(row)];
    assert.equal(pmCompliance(records, asset(1)).early, 1);
    assert.equal(pmCompliance(records, asset(1)).late, 0);
    assert.equal(pmCompliance(records, asset(2)).late, 1);
    assert.equal(pmCompliance(records, asset(2)).early, 0);
    assert.equal(pmCompliance(records, asset(4)).due, 0);
    assert.equal(pmCompliance(records).due, 4);
  });

  it("names a late checkpoint in the review queue", () => {
    assert.equal(
      checkpointReviewName(5, { name: "Gearbox", code: "GB-12" }),
      "Checkpoint 5 · Gearbox GB-12",
    );
  });
});

describe("route part lines", () => {
  it("may name an asset on a part line, and only as an id", () => {
    assert.deepEqual(
      parseCloseOutChanges({
        parts_used: [
          { name: "V-belt", quantity: 2, asset_id: asset(2).toUpperCase() },
        ],
      }),
      { parts_used: [{ name: "V-belt", quantity: 2, asset_id: asset(2) }] },
    );
    assert.equal(
      parseCloseOutChanges({
        parts_used: [{ name: "V-belt", quantity: 2, asset_id: "pump" }],
      }),
      null,
    );
    assert.equal(
      parseCloseOutChanges({
        parts_used: [{ name: "V-belt", quantity: 2, asset_ids: [asset(1)] }],
      }),
      null,
    );
  });
});
