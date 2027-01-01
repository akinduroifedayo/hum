import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Json } from "@hum/sync";
import { type Answer, stopScene } from "./stop-scene-1736.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// What a failure count says of one interruption never depends on which dates a
// reader chose (#1736). The plant is in Tokyo, nine hours ahead of UTC.

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

const DAY = 86_400_000;
const ZONE = 9 * 3_600_000;
/** Plant midnight, three days ago. */
const midnight = Math.floor((Date.now() + ZONE) / DAY) * DAY - ZONE - 3 * DAY;
/** `at(5)` is 00:05 on the second day, `at(-10)` 23:50 on the first. */
const at = (minute: number) =>
  new Date(midnight + minute * 60_000).toISOString();
const date = (day: number) =>
  new Date(midnight + ZONE + day * DAY).toISOString().slice(0, 10);

async function plant() {
  const p = await stopScene(h, "Asia/Tokyo");
  const record = async (
    from: number,
    to: number | null,
    more: Record<string, Json> = {},
    asset = p.motor.id,
  ) => {
    const made = await p.record("operator", {
      ...p.stop({
        asset_id: asset,
        stopped_at: at(from),
        restarted_at: to === null ? null : at(to),
        ...more,
      }),
    });
    assert.equal(made.status, 200, made.text);
    return made.body.downtime.id as string;
  };
  return {
    ...p,
    record,
    correct: async (id: string, failed: string) => {
      const row = await p.row(id);
      const res = await p.command("supervisor", id, {
        kind: "downtime_correct",
        from_version: row.version,
        reason: "Checked the motor",
        stopped_at: row.stopped_at.toISOString(),
        restarted_at: row.restarted_at?.toISOString() ?? null,
        failed,
      });
      assert.equal(res.status, 200, res.text);
    },
    read: async (first: number, last = first) => {
      const { body, status, text } = await p.impact(
        "reader",
        `from=${date(first)}&to=${date(last)}`,
      );
      assert.equal(status, 200, text);
      const [asset] = body.assets as Answer[];
      return {
        counts: [
          body.confirmed_failures,
          body.disputed_failures,
          body.unknown_failures,
        ],
        uncoded: body.uncoded_stops as number,
        minutes: asset && asset.stopped_ms / 60_000,
        stops: asset?.stops.map((s: Answer) => s.id),
        outside: (asset?.outside_period ?? []).map((s: Answer) => s.id),
        settled: Object.fromEntries(
          (asset ? [...asset.stops, ...(asset.outside_period ?? [])] : []).map(
            (s: Answer) => [s.id, s.failed_settled_by],
          ),
        ),
      };
    },
  };
}

describe("one interruption across the edge of the dates", () => {
  it("is settled the same by a correction on a stop that begins after midnight", async () => {
    const p = await plant();
    const yes = await p.record(-10, 20, { failed: "yes" });
    const no = await p.record(5, 30);
    await p.correct(no, "no");
    const settled = { [yes]: no, [no]: null };
    const first = await p.read(-1);
    assert.deepEqual(first, {
      counts: [0, 0, 0],
      uncoded: 1,
      minutes: 10,
      stops: [yes],
      outside: [no],
      settled,
    });
    const both = await p.read(-1, 0);
    assert.deepEqual([both.counts, both.settled], [[0, 0, 0], settled]);
    assert.deepEqual([both.minutes, both.uncoded, both.outside], [40, 2, []]);
    const second = await p.read(0);
    assert.deepEqual([second.minutes, second.stops], [30, [yes, no]]);
    assert.deepEqual([second.counts, second.settled], [[0, 0, 0], settled]);
  });

  it("is disputed the same by an answer that begins after midnight", async () => {
    const p = await plant();
    await p.record(-10, 20, { failed: "yes" });
    await p.record(5, 30, { failed: "no" });
    assert.deepEqual((await p.read(-1)).counts, [0, 1, 0]);
    assert.deepEqual((await p.read(-1, 0)).counts, [0, 1, 0]);
    assert.deepEqual((await p.read(0)).counts, [0, 0, 0], "no onset there");
  });

  it("follows a chain both ways past the dates", async () => {
    const p = await plant();
    const chain = [
      await p.record(-1500, -1435, { failed: "yes" }),
      await p.record(-1440, 5),
      await p.record(3, 40, { failed: "no" }),
    ];
    // Apart from the chain by a minute, and on another machine.
    await p.record(41, 50, { failed: "yes" });
    await p.record(3, 40, { failed: "yes" }, p.conveyor.id);
    const middle = await p.read(-1);
    assert.deepEqual(
      [middle.stops, middle.outside.sort(), middle.minutes],
      [chain.slice(0, 2), [chain[2]], 1440],
    );
    assert.deepEqual((await p.read(-2)).counts, [0, 1, 0]);
    assert.deepEqual((await p.read(-2, 0)).counts, [2, 1, 0]);
  });

  it("groups a stop still running by its real extent", async () => {
    const p = await plant();
    const running = await p.record(-10, null, { failed: "yes" });
    const later = await p.record(2 * 1440, 2 * 1440 + 5, { failed: "no" });
    const first = await p.read(-1);
    assert.deepEqual(
      [first.counts, first.minutes, first.stops, first.outside],
      [[0, 1, 0], 10, [running], [later]],
    );
  });
});
