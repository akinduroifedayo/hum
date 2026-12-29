import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type { Change, PushResponse } from "@hum/sync";
import { SyncEngine } from "@hum/sync/device";
import { startSyncHarness } from "./sync-harness.ts";

it("requires an update even after a redownload and carries an unmarked queue across the update (#1487)", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const site = (await h.createSite("Willow", [])).id;
  const id = await withActor(
    h.pool,
    h.admin,
    async (tx) =>
      (await createRecord(tx, "location", { site_id: site, name: "Bay" })).id,
  );
  const phone = await h.device(h.admin, "returning");
  await phone.engine.pull();
  const send = (token: string, changes: Change[]) =>
    h.app.request("/api/sync/push", {
      method: "POST",
      headers: { ...h.bearer(token), "content-type": "application/json" },
      body: JSON.stringify({ changes }),
    });
  const old: Change = {
    change_id: randomUUID(),
    record_id: id,
    table: "location",
    site_id: site,
    op: "update",
    fields: { name: "Hall" },
    base: { name: 1 },
    made_at: new Date().toISOString(),
  };
  assert.equal((await send(phone.token, [old])).status, 200);
  await phone.engine.pull();
  // The lost timeline and the restored timeline both reach name version 3.
  phone.store.applyPull({
    sites: [site],
    pages: [
      {
        site_id: site,
        cursor: phone.store.cursors()[site] ?? "",
        more: false,
        rows: [
          {
            table: "location",
            row: {
              id,
              site_id: site,
              version: 3,
              field_versions: { name: 3 },
              name: "Lost hall",
            },
          },
        ],
      },
    ],
  });
  const pending = phone.store.update("location", id, { name: "Offline" });
  phone.store.queueSaved();
  // The old binary saved neither a restore tag nor an install at enqueue.
  const db = new DatabaseSync(phone.dbPath);
  db.exec("UPDATE outbox SET change=json_remove(change,'$.queued_install')");
  db.close();
  phone.restart();
  await h.pool.query("UPDATE sync_epoch SET id=gen_random_uuid()");
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "location", id, { name: "New hall" }),
  );
  const { token } = await h.signIn(
    h.admin,
    phone.id as ReturnType<typeof randomUUID>,
  );
  const view = (await (
    await h.app.request("/api/session", { headers: h.bearer(token) })
  ).json()) as { sync_identity: string };
  const transport = h.httpTransport(token);
  const legacy = new SyncEngine(phone.store, {
    pull: (request) => transport.pull(request),
    // The old transport sends the stored changes without an install.
    push: ({ changes }) =>
      transport.push({
        changes: changes.map(
          ({ queued_install: _absent, ...change }) => change,
        ),
      }),
  });
  assert.ok(await legacy.pull());
  const batch = phone.store.unansweredChanges(10);
  assert.equal(batch[0]?.base.name, 3);
  assert.equal(phone.store.record("location", id)?.version, 3);
  assert.equal((await send("expired", batch)).status, 401);
  const other = await h.signIn(h.admin);
  assert.equal((await send(other.token, [old])).status, 409);
  // A valid current session header proves nothing about these edits.
  assert.equal(
    (
      await h.app.request("/api/sync/push", {
        method: "POST",
        headers: {
          ...h.bearer(token),
          "x-hum-sync-identity": view.sync_identity,
          "content-type": "application/json",
        },
        body: JSON.stringify({ changes: batch }),
      })
    ).status,
    409,
  );
  const replay = await send(token, [old]);
  assert.equal(replay.status, 200);
  assert.equal(
    ((await replay.json()) as PushResponse).receipts[0]?.replayed,
    true,
  );
  const fresh = {
    ...old,
    change_id: randomUUID(),
    base: { name: 3 },
    fields: { name: "Fresh" },
  };
  for (const changes of [
    [...batch],
    [fresh],
    [{ ...fresh, before_restore: true as const }, old, ...batch],
  ]) {
    const result = await send(token, changes);
    assert.equal(result.status, 409);
    assert.deepEqual(await result.json(), { error: "phone_update_required" });
  }
  assert.equal(
    (
      await h.pool.query("SELECT FROM sync_change WHERE change_id=ANY($1)", [
        [pending, fresh.change_id],
      ])
    ).rowCount,
    0,
  );
  assert.equal(await legacy.push(), false);
  phone.restart();
  assert.deepEqual(phone.store.unansweredChanges(10), batch);
  assert.equal(phone.store.outbox()[0]?.state, "queued");
  assert.ok(view.sync_identity);
  phone.store.beginSession(view.sync_identity);
  const updated = new SyncEngine(phone.store, {
    pull: (request) => transport.pull(request),
    push: (request) => {
      for (const change of request.changes) {
        if (change.change_id === pending)
          assert.equal(change.queued_install, null);
        else assert.ok(change.queued_install);
      }
      return transport.push(request);
    },
  });
  await updated.syncUntilDrained();
  assert.deepEqual(
    (await h.pool.query("SELECT name FROM location WHERE id=$1", [id])).rows,
    [{ name: "New hall" }],
  );
  assert.deepEqual(
    (
      await h.pool.query(
        "SELECT client_value,status FROM sync_conflict WHERE change_id=$1",
        [pending],
      )
    ).rows,
    [{ client_value: "Offline", status: "open" }],
  );
  phone.store.update("location", id, { name: "Online" });
  await updated.syncUntilDrained();
  assert.deepEqual(
    (await h.pool.query("SELECT name FROM location WHERE id=$1", [id])).rows,
    [{ name: "Online" }],
  );
});
