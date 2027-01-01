import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type { Json } from "@hum/sync";
import type { Transport } from "@hum/sync/device";
import {
  changeAssetDowntime,
  stopsByAsset,
} from "../../mobile/src/assets/downtime.ts";
import { type Answer, ago, stopScene } from "./stop-scene-1736.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// One person, two phones (#1736). The first knows their report B as part of A's
// stop. The second makes B a stop of its own. What the first then sends under B
// is B's, and its receipt says so: the phone never guesses it back onto A.

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

async function twoPhones(first: Record<string, Json> = {}) {
  const p = await stopScene(h);
  await p.grant("other");
  const a = p.stop({ stopped_at: ago(20), restarted_at: null, ...first });
  assert.equal((await p.record("operator", a)).status, 200);
  const stop = a.id as string;
  const me = p.people.other.id;
  let lose = false;
  const phone = async (name: string) => {
    const device = await h.device(me, `${name}-${randomUUID()}`, (t) => ({
      ...t,
      push: async (request: Parameters<Transport["push"]>[0]) => {
        const reply = await t.push(request);
        if (lose) throw new Error("the reply was lost");
        return reply;
      },
    }));
    await device.engine.syncUntilDrained();
    return device;
  };
  const one = await phone("one");
  const { id: _, ...told } = p.stop({
    stopped_at: ago(60),
    restarted_at: null,
  });
  const mine = one.store.create("asset_downtime", p.site.id, told).record_id;
  await one.engine.syncUntilDrained();
  const two = await phone("two");
  return {
    ...p,
    scene: p,
    one,
    stop,
    mine,
    me,
    /** The second phone ends B before A began, which makes it its own stop. */
    split: async (ends: string) => {
      two.store.command(
        "asset_downtime",
        mine,
        { kind: "downtime_restart", restarted_at: ends },
        p.site.id,
      );
      await two.engine.syncUntilDrained();
      assert.deepEqual(two.store.notApplied(), []);
      assert.ok(await p.row(mine), "B is a stop of its own");
    },
    lost: async (send: () => Promise<unknown>) => {
      lose = true;
      await send().catch(() => {});
      lose = false;
    },
    /** What the first phone shows, by stop. */
    shown: () =>
      Object.fromEntries(
        (stopsByAsset(one.store, p.site.id).get(p.motor.id) ?? []).map((s) => [
          s.id === stop ? "a" : s.id === mine ? "b" : s.id,
          [s.failed, s.restarted_at !== null],
        ]),
      ),
    receipts: async (kind: string) =>
      (
        await h.pool.query<{ response: Answer }>(
          `SELECT response FROM sync_change WHERE record_id = $1
             AND payload #>> '{fields,kind}' = $2`,
          [mine, kind],
        )
      ).rows.map(({ response }) => response),
  };
}

describe("an answer from a phone that missed the split", () => {
  for (const reply of ["arrives", "is lost and sent again"])
    it(`stays on its own stop when the reply ${reply}`, async () => {
      const s = await twoPhones({ failed: "no" });
      changeAssetDowntime(s.one.store, s.mine, {
        kind: "downtime_classify",
        failed: "yes",
      });
      await s.split(ago(50));
      if (reply !== "arrives") {
        await s.lost(() => s.one.engine.push());
        s.one.restart();
      }
      await s.one.engine.push();
      const [receipt] = await s.receipts("downtime_classify");
      assert.equal(receipt?.outcome, "applied");
      assert.equal(receipt?.downtime_id, s.mine, "it names B");
      // Before the pull: B's answer is on B, and nothing covers A.
      assert.deepEqual(s.shown().a, ["no", false]);
      assert.equal(s.shown().b?.[0], "yes");
      const settled = { a: ["no", false], b: ["yes", true] };
      await s.one.engine.syncUntilDrained();
      assert.deepEqual(s.shown(), settled);
      s.one.restart();
      assert.deepEqual(s.shown(), settled);
      assert.deepEqual(s.one.store.commandsShown("asset_downtime"), []);
      assert.deepEqual(s.one.store.notApplied(), []);
      assert.equal((await s.row(s.stop)).failed, "no");
      assert.equal((await s.row(s.mine)).failed, "yes");
    });

  it("names its target too when that is the stop it was recorded as", async () => {
    const s = await twoPhones();
    const { id: _, ...told } = s.scene.stop({ asset_id: s.conveyor.id });
    const own = s.one.store.create("asset_downtime", s.site.id, told).record_id;
    changeAssetDowntime(s.one.store, own, {
      kind: "downtime_classify",
      failed: "no",
    });
    await s.one.engine.syncUntilDrained();
    const { rows } = await h.pool.query<{ response: Answer }>(
      `SELECT response FROM sync_change WHERE record_id = $1
         AND payload #>> '{fields,kind}' = 'downtime_classify'`,
      [own],
    );
    assert.equal(rows[0]?.response.downtime_id, own);
    assert.deepEqual(s.one.store.commandsShown("asset_downtime"), []);
  });

  it("leaves nothing over the other stop when it sends the same end", async () => {
    const s = await twoPhones();
    const ends = ago(50);
    changeAssetDowntime(s.one.store, s.mine, {
      kind: "downtime_restart",
      restarted_at: ends,
    });
    await s.split(ends);
    await s.one.engine.syncUntilDrained();
    assert.deepEqual(s.one.store.notApplied(), []);
    assert.deepEqual(s.shown(), {
      a: ["unknown", false],
      b: ["unknown", true],
    });
    s.one.restart();
    assert.deepEqual(s.one.store.commandsShown("asset_downtime"), []);
  });
});
