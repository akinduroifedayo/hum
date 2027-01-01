import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { withActor } from "@hum/db";
import type { Json } from "@hum/sync";
import { applyDowntimeCommand } from "../src/asset-downtime.ts";
import { type Answer, ago, stopScene } from "./stop-scene-1736.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// A report filed with another stop can become one of its own while an answer or
// an end under it waits for the machine (#1736). Whoever waited judges the stop
// the report is by then, not the one it was when they asked.

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

/** A's running stop, with B's report filed under it, and B's phone. */
async function filed(first: Record<string, Json> = {}) {
  const p = await stopScene(h);
  await p.grant("other");
  const a = p.stop({ stopped_at: ago(20), restarted_at: null, ...first });
  assert.equal((await p.record("operator", a)).status, 200);
  const b = await p.phone("other");
  const mine = b.queue(p.stop({ stopped_at: ago(60), restarted_at: null }));
  await b.sync();
  assert.deepEqual(b.store.notApplied(), []);
  return { ...p, b, stop: a.id as string, mine, me: p.people.other.id };
}

/**
 * One connection splits B's report and holds the machine. `waiter` then asks on
 * another. The first lets go only once PostgreSQL says the other waits for it.
 */
async function duringSplit<T>(
  p: Awaited<ReturnType<typeof filed>>,
  ends: string,
  waiter: () => Promise<T>,
  meanwhile: () => Promise<unknown> = async () => {},
) {
  let waited: Answer[] = [];
  let answer: Promise<T> | undefined;
  await withActor(h.pool, p.me, async (tx) => {
    const split = await applyDowntimeCommand(tx, p.me, p.mine, {
      kind: "downtime_restart",
      restarted_at: ends,
    });
    assert.ok("row" in split && split.row.id === p.mine, "B is its own stop");
    const [me] = (
      await tx.client.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")
    ).rows;
    answer = waiter();
    answer.catch(() => {});
    while (waited.length === 0)
      waited = (
        await h.pool.query<Answer>(
          `SELECT l.locktype, l.granted, a.wait_event_type, a.wait_event,
             pg_blocking_pids(l.pid) AS blocked_by
           FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
           WHERE NOT l.granted AND a.wait_event = 'advisory' AND $1 = ANY (pg_blocking_pids(l.pid))`,
          [me?.pid],
        )
      ).rows;
    assert.deepEqual(waited, [
      {
        locktype: "advisory",
        granted: false,
        wait_event_type: "Lock",
        wait_event: "advisory",
        blocked_by: [me?.pid],
      },
    ]);
    await meanwhile();
  });
  return answer as Promise<T>;
}

/** Sends it from B's phone, and gives the answer Hum keeps for it. */
const push = async (
  p: Awaited<ReturnType<typeof filed>>,
  fields: Record<string, Json>,
): Promise<Answer> => {
  const change = p.b.send(p.mine, fields);
  await p.b.engine.push();
  const { rows } = await h.pool.query<{ response: Answer }>(
    "SELECT response FROM sync_change WHERE change_id = $1",
    [change],
  );
  return rows[0]?.response ?? {};
};

const held = async (p: Awaited<ReturnType<typeof filed>>, id: string) => {
  const row = await p.row(id);
  return [row.failed, row.answered.failed?.by ?? null, row.version];
};

describe("a report that splits while a change under it waits", () => {
  it("takes the answer with it, and leaves the other stop alone", async () => {
    const p = await filed();
    const before = await held(p, p.stop);
    const receipt = await duringSplit(p, ago(50), () =>
      push(p, { kind: "downtime_classify", failed: "yes" }),
    );
    assert.deepEqual((await held(p, p.mine)).slice(0, 2), ["yes", p.me]);
    assert.deepEqual(await held(p, p.stop), before);
    assert.equal(receipt.outcome, "applied");
    assert.equal(receipt.downtime_id, p.mine, "the receipt names B");
  });

  it("is judged by what its own stop says, not the other", async () => {
    // A has an answer, so this would be refused there.
    const p = await filed({ failed: "no" });
    const before = await held(p, p.stop);
    const made = await duringSplit(p, ago(50), () =>
      p.command("other", p.mine, { kind: "downtime_classify", failed: "yes" }),
    );
    assert.equal(made.status, 200, made.text);
    assert.equal(made.body.downtime.id, p.mine);
    assert.deepEqual((await held(p, p.mine)).slice(0, 2), ["yes", p.me]);
    assert.deepEqual(await held(p, p.stop), before);
  });

  it("is refused a second end, and the other stop keeps running", async () => {
    const p = await filed();
    const made = await duringSplit(p, ago(50), () =>
      p.command("other", p.mine, {
        kind: "downtime_restart",
        restarted_at: ago(5),
      }),
    );
    assert.deepEqual(
      [made.status, made.body.error],
      [409, "downtime_already_restarted"],
    );
    assert.equal((await p.row(p.stop)).restarted_at, null);
  });

  it("takes the same end twice as one", async () => {
    const p = await filed();
    const ends = ago(50);
    const made = await duringSplit(p, ends, () =>
      p.command("other", p.mine, {
        kind: "downtime_restart",
        restarted_at: ends,
      }),
    );
    assert.equal(made.status, 200, made.text);
    assert.equal(made.body.downtime.id, p.mine);
    assert.equal((await p.row(p.stop)).restarted_at, null);
  });

  it("checks what the person may do once it is their turn", async () => {
    const p = await filed();
    const made = await duringSplit(
      p,
      ago(50),
      () =>
        p.command("other", p.mine, {
          kind: "downtime_classify",
          failed: "yes",
        }),
      () => p.grant("other", false),
    );
    assert.deepEqual(
      [made.status, made.body.error],
      [403, "downtime_not_assigned"],
    );
    assert.equal((await p.row(p.mine)).failed, "unknown");
    assert.equal((await p.row(p.stop)).failed, "unknown");
  });
});
