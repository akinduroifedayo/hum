import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assetDowntimeOf,
  newAssetDowntimeOf,
  parseDowntimeCommand,
  parseStopReasonsInput,
  type SiteStopReason,
  savedStopReasons,
  wasNowOf,
} from "../src/index.ts";
import type { FailedAnswer } from "../src/stop-answers.ts";
import { type ImpactStop, stopImpact } from "../src/stop-impact.ts";

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const base = {
  asset_id: id(1),
  work_order_id: null,
  stopped_at: "2026-12-03T14:00:00.000Z",
  restarted_at: "2026-12-03T14:20:00.000Z",
  planned: "unplanned",
  start_uncertain: false,
};
const motorFault = { key: "e-1", text: "Mechanical fault" };
const seal = { kind: "entry", key: "seal", text: "Seal" };

describe("what a stop says about its cause and the machine", () => {
  it("leaves out what the sender left out, so an older client erases nothing", () => {
    assert.deepEqual(newAssetDowntimeOf(base), base);
    const correct = parseDowntimeCommand({
      kind: "downtime_correct",
      reason: "Wrong clock",
      from_version: 2,
      stopped_at: base.stopped_at,
      restarted_at: base.restarted_at,
    });
    for (const field of ["stop_reason", "failed", "component"])
      assert.ok(correct && !(field in correct), field);
  });

  it("reads each answer on its own", () => {
    const told = {
      ...base,
      stop_reason: motorFault,
      failed: "no",
      component: seal,
    };
    assert.deepEqual(newAssetDowntimeOf(told), told);
    assert.deepEqual(newAssetDowntimeOf({ ...base, planned: "planned" }), {
      ...base,
      planned: "planned",
    });
  });

  it("refuses an answer it can't read", () => {
    for (const bad of [
      { failed: "maybe" },
      { failed: true },
      { failed: null },
      { stop_reason: "Mechanical fault" },
      { stop_reason: { key: "No Spaces", text: "x" } },
      { component: { kind: "entry", key: "seal" } },
      { component: { kind: "asset", asset_id: "1", text: "Seal" } },
    ])
      assert.equal(newAssetDowntimeOf({ ...base, ...bad }), null);
  });

  it("answers later with at least one real answer", () => {
    assert.deepEqual(
      parseDowntimeCommand({ kind: "downtime_classify", failed: "yes" }),
      { kind: "downtime_classify", failed: "yes" },
    );
    for (const empty of [{}, { stop_reason: null }, { component: null }])
      assert.equal(
        parseDowntimeCommand({ kind: "downtime_classify", ...empty }),
        null,
      );
  });

  it("reads who answered, also from a source this client doesn't know yet", () => {
    const stamp = {
      by: id(9),
      by_name: "Ona Operator",
      at: "2026-12-03T14:21:00.000Z",
      source: "machine_mapping",
      corrected: false,
    };
    const stop = assetDowntimeOf({
      ...base,
      id: id(2),
      site_id: id(3),
      version: 1,
      failed: "yes",
      answered: { failed: stamp },
    });
    assert.deepEqual(stop?.answered, { failed: stamp });
  });

  it("shows a late answer to whoever reviews it", () => {
    const rows = wasNowOf({
      table_name: "asset_downtime",
      op: "command",
      fields: { kind: "downtime_classify", failed: "yes", component: seal },
      late_was: { failed: "unknown", component: null },
    } as never);
    assert.deepEqual(rows, [
      { field: "Did this machine fail?", was: "Unknown", now: "Yes" },
      { field: "Failed component", was: null, now: "Seal" },
    ]);
  });
});

describe("a site's stop reasons", () => {
  const stamp = {
    by: id(9),
    at: "2026-12-01T00:00:00Z",
    newKey: () => "e-new",
  };
  const was: SiteStopReason[] = [
    { key: "e-1", name: "Changeover", retired_at: null, retired_by: null },
  ];
  it("adds, renames, retires and keeps every one it had", () => {
    assert.deepEqual(
      savedStopReasons(
        was,
        [
          { key: "e-1", name: " Product changeover ", retired: true },
          { key: null, name: "Supply delay", retired: false },
        ],
        stamp,
      ),
      [
        {
          key: "e-1",
          name: "Product changeover",
          retired_at: stamp.at,
          retired_by: stamp.by,
        },
        {
          key: "e-new",
          name: "Supply delay",
          retired_at: null,
          retired_by: null,
        },
      ],
    );
    assert.deepEqual(savedStopReasons(was, [], stamp), {
      error: "stop_reason_kept",
    });
  });
  it("takes no second name that reads the same, nor Hum's own Unknown reason", () => {
    for (const name of ["CHANGEOVER", "unknown reason"])
      assert.deepEqual(
        savedStopReasons(
          was,
          [
            { key: "e-1", name: "Changeover", retired: false },
            { key: null, name, retired: false },
          ],
          stamp,
        ),
        { error: "stop_reason_name_taken" },
      );
    assert.equal(
      parseStopReasonsInput({
        version: 0,
        reasons: [{ key: "unknown", name: "Anything", retired: false }],
      }),
      null,
    );
  });
});

describe("affected assets, their impact and their failures", () => {
  const MINUTE = 60_000;
  const at = (minute: number) =>
    new Date(Date.UTC(2026, 11, 3, 14, minute)).toISOString();
  const stop = (n: number, over: Partial<ImpactStop>): ImpactStop => ({
    id: id(100 + n),
    asset_id: id(1),
    stopped_at: at(0),
    restarted_at: at(20),
    failed: "unknown",
    failed_received: BigInt(n),
    failed_corrected: null,
    accounts: [],
    ...over,
  });
  const within = { from: at(-60), to: at(120), asOf: at(120) };

  it("counts one failure and two affected assets, and never a total of both", () => {
    const seen = stopImpact(
      [
        stop(1, { asset_id: id(1), failed: "yes" }),
        stop(2, { asset_id: id(2), failed: "no" }),
      ],
      within,
    );
    assert.equal(seen.affected_assets, 2);
    assert.equal(seen.confirmed_failures, 1);
    assert.deepEqual(
      seen.assets.map((a) => [a.asset_id, a.stopped_ms, a.confirmed_failures]),
      [
        [id(1), 20 * MINUTE, 1],
        [id(2), 20 * MINUTE, 0],
      ],
    );
    assert.ok(!JSON.stringify(seen).includes(String(40 * MINUTE)));
  });

  it("counts overlapping accounts of one interruption once", () => {
    const seen = stopImpact(
      [
        stop(1, { failed: "yes" }),
        stop(2, { failed: "yes", stopped_at: at(10), restarted_at: at(30) }),
      ],
      within,
    );
    assert.equal(seen.confirmed_failures, 1);
    assert.equal(seen.assets[0]?.stopped_ms, 30 * MINUTE);
    assert.equal(seen.assets[0]?.stops_started, 1);
  });

  it("confirms nothing two people answered differently, until a correction settles it", () => {
    const against = {
      id: id(200),
      failed: "no" as const,
      failed_received: 25n,
    };
    const open = stopImpact(
      [stop(1, { failed: "yes", accounts: [against] })],
      within,
    );
    assert.equal(open.confirmed_failures, 0);
    assert.equal(open.disputed_failures, 1);
    const settled = stopImpact(
      [
        stop(1, {
          failed: "yes",
          accounts: [against],
          failed_received: 40n,
          failed_corrected: 40n,
        }),
      ],
      within,
    );
    assert.equal(settled.confirmed_failures, 1);
    assert.equal(settled.disputed_failures, 0);
  });

  const counts = (...stops: ImpactStop[]) => {
    const seen = stopImpact(stops, within);
    return [
      seen.confirmed_failures,
      seen.disputed_failures,
      seen.unknown_failures,
      seen.assets[0]?.settled_by,
    ];
  };
  const corrected = (n: number, failed: FailedAnswer, received: bigint) =>
    stop(n, { failed, failed_received: received, failed_corrected: received });
  const overlapping = (failed: FailedAnswer, received: bigint) =>
    stop(2, {
      failed,
      failed_received: received,
      stopped_at: at(10),
      restarted_at: at(30),
    });

  it("lets a correction settle what Hum had by then, on every overlapping stop and account", () => {
    const by = { [id(102)]: id(101) };
    for (const [failed, said, seen] of [
      ["no", "yes", [0, 0, 0]],
      ["yes", "no", [1, 0, 0]],
      ["unknown", "yes", [0, 0, 1]],
    ] as const)
      assert.deepEqual(
        counts(corrected(1, failed, 40n), overlapping(said, 25n)),
        [...seen, by],
      );
    const account = {
      id: id(200),
      failed: "yes" as const,
      failed_received: 26n,
    };
    assert.deepEqual(
      counts(corrected(1, "no", 40n), {
        ...overlapping("no", 25n),
        accounts: [account],
      }),
      [0, 0, 0, { ...by, [id(200)]: id(101) }],
    );
    // An answer after it counts beside it: one that differs is a dispute.
    assert.deepEqual(
      counts(corrected(1, "no", 40n), {
        ...overlapping("no", 25n),
        accounts: [{ ...account, failed_received: 41n }],
      }),
      [0, 1, 0, by],
    );
    assert.deepEqual(counts(corrected(1, "no", 40n), overlapping("yes", 41n)), [
      0,
      1,
      0,
      {},
    ]);
  });

  it("goes by the later of two corrections that disagree", () => {
    const other = (received: bigint) => ({
      ...overlapping("yes", received),
      failed_corrected: received,
    });
    assert.deepEqual(counts(corrected(1, "no", 40n), other(50n)), [
      1,
      0,
      0,
      { [id(101)]: id(102) },
    ]);
    assert.deepEqual(counts(corrected(1, "no", 60n), other(50n)), [
      0,
      0,
      0,
      { [id(102)]: id(101) },
    ]);
  });

  it("never lets a correction reach a stop apart from it", () => {
    const apart = {
      ...overlapping("yes", 25n),
      stopped_at: at(21),
      restarted_at: at(30),
    };
    assert.deepEqual(counts(corrected(1, "no", 40n), apart), [1, 0, 0, {}]);
  });

  it("clips to the dates, and counts a failure only where it started", () => {
    const seen = stopImpact(
      [stop(1, { failed: "yes", stopped_at: at(-90), restarted_at: null })],
      within,
    );
    assert.equal(seen.assets[0]?.stopped_ms, 180 * MINUTE);
    assert.equal(seen.assets[0]?.stops_started, 0);
    assert.equal(seen.assets[0]?.carried_in, 1);
    assert.equal(seen.confirmed_failures, 0);
    assert.equal(seen.affected_assets, 1);
  });

  it("names only the stops of an interruption it counts", () => {
    const named = (...stops: ImpactStop[]) =>
      stopImpact(stops, within).assets.map((a) => a.stop_ids);
    // It ended as the dates began, and no later stop touches it.
    const before = stop(1, { stopped_at: at(-90), restarted_at: at(-60) });
    const later = stop(2, { stopped_at: at(0), restarted_at: at(20) });
    assert.deepEqual(named(before, later), [[later.id]]);
    assert.deepEqual(named(before), []);
    // One that starts at that moment goes on with it: both are the evidence.
    const next = stop(3, { stopped_at: at(-60), restarted_at: at(-50) });
    assert.deepEqual(named(before, next, later), [
      [before.id, next.id, later.id],
    ]);
  });

  it("keeps an unanswered stop apart from a No", () => {
    const seen = stopImpact(
      [stop(1, {}), stop(2, { asset_id: id(2), failed: "no" })],
      within,
    );
    assert.equal(seen.unknown_failures, 1);
    assert.equal(seen.confirmed_failures, 0);
  });
});
