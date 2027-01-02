import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { updateRecord, withActor } from "@hum/db";
import type { Json } from "@hum/sync";
import type { Transport } from "@hum/sync/device";
import { changeAssetDowntime } from "../../mobile/src/assets/downtime.ts";
import { type Answer, ago, stopScene } from "./stop-scene-1736.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// Two Supervisors correct one outage on different records, each without the
// other's in view (#1736). Hum never picks one by which arrived last. It stays
// disputed until they agree, or one correction names the other as Hum showed it.

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

type Boss = "supervisor" | "deputy";

/** One machine with two stops that overlap, which two people ended apart. */
async function outage(
  said: { a?: Json; b?: Json } = {},
  spans: [number, number][] = [
    [40, 10],
    [38, 5],
  ],
) {
  const p = await stopScene(h);
  for (const who of ["tech", "other"] as const) await p.grant(who);
  const made = async (n: 0 | 1, failed: Json = "unknown") => {
    const [from, to] = spans[n] as [number, number];
    const it = p.stop({
      stopped_at: ago(from),
      restarted_at: ago(to),
      ...(failed !== "unknown" && { failed }),
    });
    const res = await p.record("operator", it);
    assert.equal(res.status, 200, res.text);
    return it.id as string;
  };
  const a = await made(0, said.a);
  const b = await made(1, said.b);
  const body = async (
    id: string,
    failed: string | null,
    reason: string,
    over: Record<string, Json> = {},
  ) => {
    const row = await p.row(id);
    return {
      kind: "downtime_correct" as const,
      from_version: row.version as number,
      reason,
      stopped_at: row.stopped_at.toISOString() as string,
      restarted_at: (row.restarted_at?.toISOString() ?? null) as string | null,
      ...(failed && { failed }),
      ...over,
    };
  };
  const impact = async (query?: string): Promise<Answer> => {
    const res = await p.impact("reader", query);
    assert.equal(res.status, 200, res.text);
    return res.body;
  };
  const evidence = async (): Promise<Answer[]> =>
    (await impact()).assets
      .filter((each: Answer) => each.asset.id === p.motor.id)
      .flatMap((each: Answer) => [...each.stops, ...each.outside_period]);
  const of = async (id: string) =>
    (await evidence())
      .flatMap((stop) => [stop, ...stop.also_reported])
      .find((each) => each.id === id) as Answer;
  return {
    ...p,
    a,
    b,
    body,
    impact,
    evidence,
    of,
    /** Confirmed, disputed, unknown. */
    counts: async (query?: string) => {
      const seen = await impact(query);
      return [
        seen.confirmed_failures,
        seen.disputed_failures,
        seen.unknown_failures,
      ];
    },
    /** This answer as Hum shows it now, for a correction to name. */
    seen: async (...ids: string[]) =>
      Promise.all(
        ids.map(async (id) => ({
          id,
          revision: (await of(id)).failed_revision as string,
        })),
      ),
    correct: async (
      who: Parameters<typeof p.command>[0],
      id: string,
      failed: string | null,
      reason: string,
      over: Record<string, Json> = {},
    ) => p.command(who, id, await body(id, failed, reason, over)),
    /** A phone that can lose the reply to what it sends. */
    boss: async (who: Boss, madeAt?: string) => {
      let lose = false;
      const device = await h.device(
        p.people[who].id,
        `boss-${randomUUID()}`,
        (t) => ({
          ...t,
          push: async (request: Parameters<Transport["push"]>[0]) => {
            const reply = await t.push(
              madeAt
                ? {
                    ...request,
                    changes: request.changes.map((change) => ({
                      ...change,
                      made_at: madeAt,
                    })),
                  }
                : request,
            );
            if (lose) throw new Error("the reply was lost");
            return reply;
          },
        }),
      );
      await device.engine.syncUntilDrained();
      return {
        device,
        correct: async (
          id: string,
          failed: "yes" | "no" | "unknown",
          reason: string,
          over: Record<string, Json> = {},
        ) => {
          const { from_version, stopped_at, restarted_at } = device.store
            .records("asset_downtime")
            .map(({ data }) => data as Answer)
            .filter((row) => row.id === id)
            .map((row) => ({ ...row, from_version: row.version }))[0] as Answer;
          changeAssetDowntime(device.store, id, {
            kind: "downtime_correct",
            from_version,
            reason,
            stopped_at,
            restarted_at,
            failed,
            ...over,
          });
        },
        sync: async () => {
          await device.engine.syncUntilDrained();
          assert.deepEqual(device.store.notApplied(), []);
        },
        lost: async () => {
          lose = true;
          await device.engine.push().catch(() => {});
          lose = false;
          device.restart();
        },
      };
    },
  };
}

const DISPUTED = [0, 1, 0];
const FAILED = [1, 0, 0];
const DIDNT = [0, 0, 0];

describe("two Supervisors who correct one outage with no signal", () => {
  for (const order of ["supervisor first", "deputy first"] as const)
    it(`is disputed when they disagree, ${order}, with both histories kept`, async () => {
      const s = await outage();
      const one = await s.boss("supervisor");
      const two = await s.boss("deputy");
      await one.correct(s.a, "no", "The belt upstream was off");
      await two.correct(s.b, "yes", "The bearing had seized");
      for (const phone of order === "supervisor first"
        ? [one, two]
        : [two, one])
        await phone.sync();
      assert.deepEqual(await s.counts(), DISPUTED);
      const stops = await s.evidence();
      assert.deepEqual(
        stops.map((stop) => [
          stop.id,
          stop.failed,
          stop.failed_verdict,
          stop.failed_settled_by,
          stop.failed_ruling.failed,
          stop.failed_ruling.reason,
          stop.failed_ruling.by,
          stop.failed_ruling.evidence,
        ]),
        [
          [
            s.a,
            "no",
            "disputed",
            null,
            "no",
            "The belt upstream was off",
            s.people.supervisor.id,
            null,
          ],
          [
            s.b,
            "yes",
            "disputed",
            null,
            "yes",
            "The bearing had seized",
            s.people.deputy.id,
            null,
          ],
        ],
      );
      for (const { failed_ruling } of stops) {
        assert.match(failed_ruling.at, /^\d{4}-.*Z$/);
        assert.ok(failed_ruling.by_name);
      }
    });

  it("reopens a dispute when the same Supervisor corrects B at the same device time", async () => {
    const s = await outage();
    const at = ago(1);
    const b = await s.boss("supervisor", at);
    await b.correct(s.b, "yes", "The bearing seized");
    await b.sync();
    const first = await s.seen(s.b);
    const a = await s.boss("deputy");
    await a.correct(s.a, "yes", "Checked both reports", { evidence: first });
    await a.sync();
    assert.deepEqual(await s.counts(), FAILED);
    assert.equal((await s.of(s.b)).failed_settled_by, s.a);

    await b.correct(s.b, "no", "The belt upstream stopped");
    await b.lost();
    const revised = await s.of(s.b);
    await b.sync();
    assert.equal((await s.row(s.b)).version, 3);
    assert.deepEqual(await s.counts(), DISPUTED);
    assert.equal(revised.failed_settled_by, null);
    assert.equal(revised.failed_ruling.at, at);
    assert.equal(revised.failed_ruling.reason, "The belt upstream stopped");
    assert.notEqual(revised.failed_revision, first[0]?.revision);
    assert.deepEqual(await s.of(s.b), revised);
    const stale = await s.correct("deputy", s.a, "yes", "Old evidence", {
      evidence: first,
    });
    assert.deepEqual(
      [stale.status, stale.body],
      [409, { error: "downtime_changed" }],
    );
    // The same correction under a new change ID has its own revision too.
    await b.correct(s.b, "no", "The belt upstream stopped");
    await b.sync();
    assert.notEqual((await s.of(s.b)).failed_revision, revised.failed_revision);
    const { rows } = await h.pool.query(
      `SELECT after_value ->> 'correction_reason' AS reason
       FROM audit_entry WHERE table_name = 'asset_downtime' AND record_id = $1
         AND after_value #> '{answered,failed,corrected}' = 'true' ORDER BY sync_seq`,
      [s.b],
    );
    assert.deepEqual(
      rows.map((row) => row.reason),
      [
        "The bearing seized",
        "The belt upstream stopped",
        "The belt upstream stopped",
      ],
    );
  });

  it("reads a repeated stamp from before 0273 without taking a later time edit's reason", async () => {
    const s = await outage();
    const at = ago(1);
    // Older writers left no pointer to the correction's version.
    const old = (failed: string, reason: string) =>
      withActor(h.pool, s.people.supervisor.id, (tx) =>
        updateRecord(tx, "asset_downtime", s.b, {
          failed,
          answered: { failed: { at, corrected: true } },
          correction_reason: reason,
        }),
      );
    await old("yes", "Seized");
    const previous = await s.of(s.b);
    await old("no", "Supply stopped");
    const changed = await s.of(s.b);
    assert.notEqual(changed.failed_revision, previous.failed_revision);
    assert.equal(changed.failed_ruling.reason, "Supply stopped");
    const edit = await s.correct("supervisor", s.b, null, "Earlier end", {
      restarted_at: ago(8),
    });
    assert.equal(edit.status, 200, edit.text);
    const current = await s.of(s.b);
    assert.equal(current.failed_revision, changed.failed_revision);
    assert.equal(current.failed_ruling.reason, "Supply stopped");
  });

  it("is settled when they agree", async () => {
    for (const [failed, counts] of [
      ["yes", FAILED],
      ["no", DIDNT],
    ] as const) {
      const s = await outage({ a: "yes", b: "no" });
      const one = await s.boss("supervisor");
      const two = await s.boss("deputy");
      await one.correct(s.a, failed, "Checked it");
      await two.correct(s.b, failed, "Checked it too");
      await one.sync();
      await two.sync();
      assert.deepEqual(await s.counts(), counts);
    }
  });

  it("keeps one of each through a lost reply, and so does what resolves them", async () => {
    const s = await outage();
    const one = await s.boss("supervisor");
    const two = await s.boss("deputy");
    await one.correct(s.a, "no", "The belt upstream was off");
    await two.correct(s.b, "yes", "The bearing had seized");
    for (const phone of [one, two]) {
      await phone.lost();
      await phone.sync();
    }
    assert.deepEqual(await s.counts(), DISPUTED);
    assert.deepEqual(
      [(await s.row(s.a)).version, (await s.row(s.b)).version],
      [2, 2],
    );
    await one.correct(s.a, "yes", "We found the bearing", {
      evidence: await s.seen(s.b),
    });
    await one.lost();
    assert.deepEqual(await s.counts(), FAILED);
    await one.sync();
    await one.sync();
    assert.equal((await s.row(s.a)).version, 3);
    assert.deepEqual(await s.counts(), FAILED);
  });

  it("is refused on the same record when it is stale, and replaces the other when it isn't", async () => {
    const s = await outage();
    const one = await s.boss("supervisor");
    const two = await s.boss("deputy");
    await one.correct(s.a, "no", "The belt upstream was off");
    await two.correct(s.a, "yes", "The bearing had seized");
    await one.sync();
    await two.device.engine.syncUntilDrained();
    assert.deepEqual(
      two.device.store.notApplied().map((each) => each.detail),
      ["downtime_changed"],
    );
    assert.deepEqual(await s.counts(), DIDNT);
    const again = await s.correct("deputy", s.a, "yes", "It had seized");
    assert.equal(again.status, 200, again.text);
    assert.deepEqual(await s.counts(), FAILED);
    const { entries } = await s.ok(
      "admin",
      "GET",
      `/api/sites/${s.site.id}/audit`,
    );
    const trail = JSON.stringify(entries);
    assert.match(trail, /The belt upstream was off/);
    assert.match(trail, /It had seized/);
  });
});

describe("a disputed outage", () => {
  const disputed = async () => {
    const s = await outage();
    await s.correct("supervisor", s.a, "no", "The belt upstream was off");
    await s.correct("deputy", s.b, "yes", "The bearing had seized");
    assert.deepEqual(await s.counts(), DISPUTED);
    return s;
  };

  it("ends when today's clients correct the records to agree", async () => {
    const s = await disputed();
    const res = await s.correct("supervisor", s.a, "yes", "It had seized");
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(await s.counts(), FAILED);
  });

  it("ends with a correction that names the other, on either record", async () => {
    for (const [on, other, failed, counts] of [
      ["a", "b", "no", DIDNT],
      ["b", "a", "yes", FAILED],
    ] as const) {
      const s = await disputed();
      const res = await s.correct("supervisor", s[on], failed, "Read both", {
        evidence: await s.seen(s[other]),
      });
      assert.equal(res.status, 200, res.text);
      assert.deepEqual(await s.counts(), counts);
      const settled = await s.of(s[other]);
      assert.equal(settled.failed_settled_by, s[on]);
      // The one it settled is still there to read.
      assert.ok(settled.failed_ruling.reason);
    }
  });

  it("stays open to one that says nothing of the other, even a third", async () => {
    const s = await disputed();
    await s.correct("supervisor", s.a, "no", "Still upstream");
    assert.deepEqual(await s.counts(), DISPUTED);
    const c = s.stop({ stopped_at: ago(30), restarted_at: ago(8) });
    await s.record("operator", c);
    await s.correct("supervisor", c.id, "yes", "It had seized");
    assert.deepEqual(await s.counts(), DISPUTED);
  });

  it("isn't ended by a correction that leaves the answer alone", async () => {
    const s = await disputed();
    await s.correct("supervisor", s.a, null, "Wrong end", {
      restarted_at: ago(9),
    });
    assert.deepEqual(await s.counts(), DISPUTED);
    assert.equal(
      (await s.of(s.a)).failed_ruling.reason,
      "The belt upstream was off",
      "the reason is the ruling's own, not the later change's",
    );
  });

  it("counts apart from a confirmed and an unknown failure", async () => {
    const s = await disputed();
    const on = (asset_id: string, over = {}) =>
      s.record("operator", s.stop({ asset_id, ...over }));
    await on(s.conveyor.id, { failed: "yes" });
    await on(s.bearing.id);
    assert.deepEqual(await s.counts(), [1, 1, 1]);
  });
});

describe("evidence Hum can't accept", () => {
  it("refuses it whole, and says the same for every cause", async () => {
    const s = await outage();
    await s.correct("supervisor", s.a, "no", "Upstream");
    await s.correct("deputy", s.b, "yes", "Seized");
    const stale = await s.seen(s.b);
    await s.correct("deputy", s.b, "yes", "Seized, I saw it");
    const [now] = await s.seen(s.b);
    // Another machine here, another site, one apart, and one that isn't there.
    const on = async (p: typeof s, over: Record<string, Json>) => {
      const it = p.stop({ failed: "yes", ...over });
      await p.record("operator", it);
      return it.id as string;
    };
    const elsewhere = await outage();
    await elsewhere.correct("supervisor", elsewhere.a, "yes", "Seized");
    const far = await on(s, { stopped_at: ago(300), restarted_at: ago(200) });
    const conveyor = await on(s, { asset_id: s.conveyor.id });
    const was = await s.row(s.a);
    for (const [why, evidence] of [
      ["an earlier revision", stale],
      ["another machine", [now, { id: conveyor, revision: now?.revision }]],
      ["another site", await elsewhere.seen(elsewhere.a)],
      ["apart from it", [now, { id: far, revision: now?.revision }]],
      ["not there", [now, { id: randomUUID(), revision: now?.revision }]],
    ] as const) {
      const res = await s.correct("supervisor", s.a, "no", "Read both", {
        evidence: evidence as unknown as Json,
      });
      assert.deepEqual(
        [res.status, res.body],
        [409, { error: "downtime_changed" }],
        why,
      );
    }
    assert.deepEqual(await s.row(s.a), was, "nothing was changed");
    // The two apart from it failed too, each on its own.
    assert.deepEqual(await s.counts(), [2, 1, 0]);
  });

  it("can't be read at all without an answer, or in another shape", async () => {
    const s = await outage();
    await s.correct("deputy", s.b, "yes", "Seized");
    const evidence = await s.seen(s.b);
    for (const over of [
      { evidence },
      { failed: "no", evidence: {} },
      { failed: "no", evidence: [{ id: s.b }] },
      { failed: "no", evidence: [{ id: s.b, revision: 4 }] },
    ] as Record<string, Json>[]) {
      const res = await s.correct("supervisor", s.a, null, "Read both", over);
      assert.equal(res.status, 400, res.text);
    }
  });

  it("gives nobody else the right to settle it", async () => {
    const s = await outage();
    await s.correct("deputy", s.b, "yes", "Seized");
    const evidence = await s.seen(s.b);
    for (const who of ["tech", "operator", "reader"] as const) {
      const res = await s.correct(who, s.a, "no", "Read both", { evidence });
      assert.deepEqual(
        [res.status, res.body.error],
        [403, "role_refused"],
        who,
      );
    }
    assert.deepEqual(await s.counts(), FAILED);
  });
});

describe("what comes after a resolution", () => {
  const resolved = async (spans?: [number, number][]) => {
    const s = await outage({}, spans);
    await s.correct("supervisor", s.a, "no", "The belt upstream was off");
    await s.correct("deputy", s.b, "yes", "The bearing had seized");
    const res = await s.correct("supervisor", s.a, "no", "Read both", {
      evidence: await s.seen(s.b),
    });
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(await s.counts(), DIDNT);
    return s;
  };

  it("opens it again with a new answer, or a new correction", async () => {
    const s = await resolved();
    const late = s.stop({
      stopped_at: ago(30),
      restarted_at: ago(20),
      failed: "yes",
    });
    await s.record("operator", late);
    assert.deepEqual(await s.counts(), DISPUTED);
    const two = await resolved();
    await two.correct("deputy", two.b, "yes", "I was there");
    assert.deepEqual(await two.counts(), DISPUTED);
  });

  it("opens it again when a changed time brings in an answer nobody saw", async () => {
    const s = await outage();
    const apart = s.stop({
      stopped_at: ago(90),
      restarted_at: ago(60),
      failed: "yes",
    });
    await s.record("operator", apart);
    await s.correct("supervisor", s.a, "no", "Upstream");
    await s.correct("deputy", s.b, "yes", "Seized");
    await s.correct("supervisor", s.a, "no", "Read both", {
      evidence: await s.seen(s.b),
    });
    assert.deepEqual(await s.counts(), FAILED, "the one apart stands alone");
    await s.correct("supervisor", apart.id, null, "It ran on", {
      restarted_at: ago(39),
    });
    assert.deepEqual(await s.counts(), DISPUTED);
    // Named too, it is settled.
    await s.correct("supervisor", s.a, "no", "Read all three", {
      evidence: await s.seen(s.b, apart.id),
    });
    assert.deepEqual(await s.counts(), DIDNT);
  });

  it("leaves each stop to its own once they no longer overlap", async () => {
    const s = await resolved();
    await s.correct("deputy", s.b, null, "It began later", {
      stopped_at: ago(8),
    });
    assert.deepEqual(await s.counts(), FAILED);
    assert.equal((await s.of(s.b)).failed_settled_by, null);
  });

  it("judges the new times of the correction that names it", async () => {
    const s = await outage();
    await s.correct("deputy", s.b, "yes", "Seized");
    const res = await s.correct("supervisor", s.a, "no", "Ended sooner", {
      restarted_at: ago(39),
      evidence: await s.seen(s.b),
    });
    assert.deepEqual([res.status, res.body.error], [409, "downtime_changed"]);
  });

  it("settles a report it names, and still does once that is its own stop", async () => {
    const s = await outage();
    await s.correct("supervisor", s.a, "no", "Upstream");
    await s.correct("deputy", s.b, "no", "Upstream");
    const first = s.stop({ stopped_at: ago(4), restarted_at: null });
    await s.record("operator", first);
    const phone = await s.phone("other");
    const mine = phone.queue(
      s.stop({ stopped_at: ago(3), restarted_at: null, failed: "yes" }),
    );
    await phone.sync();
    await s.correct("supervisor", first.id, "unknown", "Not sure yet");
    const res = await s.correct("supervisor", first.id, "no", "Read it", {
      evidence: await s.seen(mine),
    });
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(await s.counts(), DIDNT);
    const ends = await s.correct("supervisor", first.id, null, "It ended", {
      restarted_at: ago(1),
    });
    assert.equal(ends.status, 200, ends.text);
    phone.send(mine, { kind: "downtime_restart", restarted_at: ago(2) });
    await phone.sync();
    assert.ok(await s.row(mine), "a stop of its own");
    assert.deepEqual(await s.counts(), DIDNT);
    assert.equal((await s.of(mine)).failed_settled_by, first.id);
  });

  it("reads the same from every dates that hold its start", async () => {
    // Across several midnights, so the dates cut it.
    const day = 24 * 60;
    const s = await resolved([
      [4 * day, 2 * day],
      [3 * day, day],
    ]);
    const on = (days: number) => ago(days * day).slice(0, 10);
    for (const to of [4, 3, 2, 0])
      assert.deepEqual(await s.counts(`from=${on(4)}&to=${on(to)}`), DIDNT);
    await s.correct("deputy", s.b, "yes", "I was there");
    for (const to of [4, 3, 2, 0])
      assert.deepEqual(await s.counts(`from=${on(4)}&to=${on(to)}`), DISPUTED);
  });
});
