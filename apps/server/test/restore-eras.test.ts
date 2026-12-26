import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import pg from "pg";
import { hashToken } from "../src/auth.ts";
import { readEvents } from "../src/event-readers.ts";
import { EXPORT_RECORDS } from "../src/full-export-records.ts";
import { hashPassword } from "../src/passwords.ts";
import { requestTokenOf } from "../src/requests.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { applyHoldCommand } from "../src/work-order-time.ts";
import { restoreDatabase } from "./restore-db.ts";
import {
  exported,
  fixture,
  limits,
  readArchive,
  server,
} from "./restore-fixture.ts";
import { assertQuiet, seedQuiet } from "./restore-quiet.ts";

const hash = await hashPassword("Synthetic pass 456!");
async function target(t: TestContext) {
  const h = await restoreDatabase();
  const client = await h.owner.connect();
  t.after(async () => {
    client.release();
    await h.close();
  });
  return { ...h, client };
}
async function snapshot(pool: pg.Pool) {
  const tables = await pool.query<{ name: string }>(
    "SELECT table_name AS name FROM information_schema.columns WHERE table_schema='public' AND column_name='sync_txid' AND table_name=ANY($1)",
    [Object.keys(EXPORT_RECORDS)],
  );
  const sql = tables.rows.map(
    ({ name }) =>
      `SELECT tableoid::regclass::text AS tab,sync_seq,sync_txid::text AS xid,hum_sync_era(sync_seq) AS era FROM ${pg.escapeIdentifier(name)}`,
  );
  return (await pool.query(`${sql.join(" UNION ALL ")} ORDER BY 1,2,3,4`)).rows;
}
async function boundaries(pool: pg.Pool) {
  return (
    await pool.query("SELECT last_seq FROM sync_era ORDER BY last_seq")
  ).rows.map((r) => BigInt(r.last_seq));
}
async function credentials(pool: pg.Pool) {
  return (
    await pool.query(
      "SELECT id,base_seq,(SELECT token_hash FROM request LIMIT 1) AS link,(SELECT key_hash FROM agent_key LIMIT 1) AS key FROM sync_epoch",
    )
  ).rows[0];
}
test("unused sequence numbers between eras survive two ZIP restores", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hum-eras-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "source.zip");
  let rows: pg.QueryResultRow[] = [];
  let previous: Awaited<ReturnType<typeof credentials>>;
  const ends = [9007199254741100n, 9007199254741200n];
  const personId = await fixture(path, async (pool, admin, site, local) => {
    await withActor(pool, admin, async (tx) => {
      await updateRecord(tx, "site", site, { approval_rules_on: true });
      await createRecord(tx, "approval_rule", {
        site_id: site,
        position: 1,
        name: "Check lift",
        approver_role: "Planner",
        backup_person_id: admin,
      });
    });
    await seedQuiet(pool, admin, site, local);
    await withActor(pool, admin, async (tx) => {
      await tx.client.query("SET LOCAL session_replication_role=replica");
      await tx.client.query(`UPDATE work_order SET status='on_hold';
    INSERT INTO work_order_hold(site_id,work_order_id,reason_key,reason,from_status,started_at,held_by_name,created_by,sync_seq)
    SELECT site_id,id,'parts','Parts','approved',now(),'Ada',hum_current_actor(),nextval('hum_sync_seq') FROM work_order`);
    });
    for (const seq of ends) {
      await pool.query("SELECT setval('hum_sync_seq',$1)", [seq.toString()]);
      await pool.query("UPDATE sync_epoch SET id=gen_random_uuid()");
    }
    const request = (await pool.query("SELECT id FROM request")).rows[0].id;
    const token = await requestTokenOf(pool, request);
    await withActor(pool, admin, async (tx) => {
      await tx.client.query("SET LOCAL session_replication_role=replica");
      await tx.client.query("UPDATE request SET token_hash=$1 WHERE id=$2", [
        hashToken(token),
        request,
      ]);
    });
    rows = await snapshot(pool);
    previous = await credentials(pool);
  });
  assert.ok(previous);
  let archive = path;
  let check = await checkRestore(archive, server, limits);
  for (const round of [1, 2]) {
    assert.ok(check.ok);
    assert.ok(!check.manifest.records.sync_epoch);
    for (const data of (await readArchive(archive)).values())
      assert.ok(!Buffer.from(data).includes(previous.id));
    assert.ok(!Object.hasOwn(check.manifest.hum, "base_seq"));
    const { app, client, admin } = await target(t);
    const restoreId = randomUUID();
    const result = await loadRestore({
      client,
      check,
      restoreId,
      admin: { personId, passwordHash: hash },
    });
    assert.ok(result.ok, JSON.stringify(result));
    const current = await credentials(app);
    assert.notEqual(current.id, previous.id);
    assert.notEqual(current.base_seq, previous.base_seq);
    assert.ok(current.link !== previous.link && current.key !== previous.key);
    const { restored_sync_seq: high } = (
      await app.query("SELECT restored_sync_seq FROM restore_completion")
    ).rows[0];
    const max = rows.reduce(
      (n, r) => (BigInt(r.sync_seq) > n ? BigInt(r.sync_seq) : n),
      ends.at(-1) ?? 0n,
    );
    assert.equal(BigInt(high), max);
    ends.push(max + 1n);
    t.diagnostic(
      `restore ${round}, boundaries ${ends.join(", ")}, rows ${rows.length}`,
    );
    assert.equal(BigInt(current.base_seq), max + 1n);
    assert.deepEqual(await boundaries(app), ends);
    const loaded = await snapshot(app);
    assert.deepEqual(
      loaded.filter((r) => BigInt(r.sync_seq) <= max),
      rows,
    );
    assert.deepEqual(
      loaded.filter((r) => BigInt(r.sync_seq) > max).map((r) => r.tab),
      ["audit_entry"],
    );
    assert.equal(
      (
        await app.query(
          `SELECT FROM audit_entry a JOIN audit_entry b ON b.sync_txid=a.sync_txid AND hum_sync_era(a.sync_seq)=hum_sync_era(b.sync_seq) AND a.id<>b.id WHERE a.record_id=$1`,
          [restoreId],
        )
      ).rowCount,
      0,
    );
    assert.equal(
      (
        await app.query(
          "SELECT FROM approval_rule r JOIN site s ON s.id=r.site_id WHERE s.approval_rules_on AND r.enabled AND r.name='Check lift'",
        )
      ).rowCount,
      1,
    );
    assert.equal(
      (
        await app.query(
          "SELECT FROM login WHERE password_hash IS NOT NULL AND person_id<>$1",
          [personId],
        )
      ).rowCount,
      0,
    );
    assert.equal((await app.query("SELECT FROM auth_session")).rowCount, 0);
    await app.query("SELECT hum_add_event_reader('test_reader')");
    await assertQuiet(app);
    const events: string[] = [];
    const read = () =>
      readEvents(app, "test_reader", async (_, e) => {
        events.push(e.kind);
      });
    assert.equal(await read(), 0);
    const location = (await app.query("SELECT id FROM location LIMIT 1"))
      .rows[0].id;
    // Simulate a cluster reusing the previous writer's xid on the first edit.
    await withActor(admin, personId, async (tx) => {
      await tx.client.query("SET LOCAL session_replication_role=replica");
      await tx.client.query(
        "UPDATE audit_entry SET sync_txid=pg_current_xact_id() WHERE id=(SELECT max(id) FROM audit_entry WHERE record_id=$1)",
        [location],
      );
      await tx.client.query("SET LOCAL session_replication_role=origin");
      await updateRecord(tx, "location", location, { name: `Bay ${round}` });
    });
    assert.equal(await read(), 1);
    assert.equal(await read(), 0);
    assert.deepEqual(events, ["location_changed"]);
    assert.ok(
      Number(
        (
          await app.query(
            `SELECT count(distinct hum_sync_era(sync_seq)) AS n FROM audit_entry WHERE record_id=$1 AND sync_txid=(SELECT sync_txid FROM location WHERE id=$1)`,
            [location],
          )
        ).rows[0].n,
      ) >= 2,
    );
    const hold = (
      await app.query("SELECT id,work_order_id FROM work_order_hold")
    ).rows[0];
    await withActor(admin, personId, async (tx) => {
      await tx.client.query(
        "SET LOCAL session_replication_role=replica; UPDATE work_order_hold SET sync_txid=pg_current_xact_id(); SET LOCAL session_replication_role=origin",
      );
      await updateRecord(tx, "work_order", hold.work_order_id, {
        description: `New note ${round}`,
      });
    });
    assert.deepEqual(
      await withActor(app, personId, (tx) =>
        applyHoldCommand(
          tx,
          personId,
          hold.work_order_id,
          { kind: "undo_hold", hold_id: hold.id },
          undefined,
          null,
          () => 0,
        ),
      ),
      { error: "work_order_changed_since_hold" },
    );
    assert.ok(
      BigInt(
        (
          await app.query("SELECT sync_seq FROM location WHERE id=$1", [
            location,
          ])
        ).rows[0].sync_seq,
      ) >
        max + 1n,
    );
    previous = current;
    rows = await snapshot(app);
    archive = join(dir, `${round}.zip`);
    const again = await exported(app, personId, archive);
    for (const name of ["approval_rule", "site"]) {
      const file = `records/${name}.jsonl`;
      assert.deepEqual(
        again.manifest.files.find((f) => f.path === file),
        check.manifest.files.find((f) => f.path === file),
      );
    }
    check = again;
  }
});

test("the boundary must leave room for the restore and the next write", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hum-end-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { client, app } = await target(t);
  const limit = 9223372036854775807n;
  for (const left of [0n, 1n, 2n]) {
    const path = join(dir, "end.zip");
    const personId = await fixture(path, async (pool) => {
      await pool.query("INSERT INTO sync_era VALUES ($1)", [
        (limit - left).toString(),
      ]);
    });
    const check = await checkRestore(path, server, limits);
    assert.ok(check.ok);
    const result = await loadRestore({
      client,
      check,
      restoreId: randomUUID(),
      admin: { personId, passwordHash: hash },
    });
    if (left < 2n) {
      assert.deepEqual(result, {
        ok: false,
        failure: { kind: "invalid_data" },
      });
      assert.deepEqual(await boundaries(app), []);
    } else {
      assert.ok(result.ok);
      assert.deepEqual(await boundaries(app), [limit - 2n, limit - 1n]);
      assert.equal(
        (await app.query("SELECT nextval('hum_sync_seq') AS n")).rows[0].n,
        limit.toString(),
      );
    }
  }
});
