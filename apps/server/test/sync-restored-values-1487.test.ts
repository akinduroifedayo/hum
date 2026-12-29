import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import type { Change, PushResponse, Receipt } from "@hum/sync";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// Whether an edit's versions count (#1478, #1487). They don't on a record that
// is gone, nor in a change queued before a restore: only the values count then.

const HUMS = "Name in Hum";
const PHONES = "Name on the phone";
/** The name's version in Hum, after one edit. */
const VERSION = 2;

describe("an edit of a gone record, or from before a restore (#1478, #1487)", () => {
  let h: SyncHarness;
  let clock = Date.now();
  let site = "";
  let place = "";
  let token = "";
  before(async () => {
    h = await startSyncHarness({ now: () => clock });
    site = (await h.createSite("Birch Plant", [])).id;
    token = (await h.signIn(h.admin)).token;
    place = await withActor(
      h.pool,
      h.admin,
      async (tx) =>
        (await createRecord(tx, "location", { site_id: site, name: "Hall" }))
          .id,
    );
  });
  after(() => h.close());

  async function push(
    change: Pick<Change, "table" | "record_id" | "op" | "fields"> &
      Partial<Change>,
  ): Promise<Receipt> {
    const res = await h.app.request("/api/sync/push", {
      method: "POST",
      headers: { ...h.bearer(token), "content-type": "application/json" },
      body: JSON.stringify({
        changes: [
          {
            change_id: randomUUID(),
            made_at: new Date(clock).toISOString(),
            site_id: site,
            base: {},
            ...change,
          },
        ],
      }),
    });
    const { receipts } = (await res.json()) as PushResponse;
    assert.ok(receipts[0]);
    return receipts[0];
  }

  /** The row with its version, and how much its trail holds. */
  async function stored(table: string, id: string) {
    const { rows } = await h.pool.query<{
      row: { name: string; version: number };
      trail: number;
    }>(
      `SELECT to_jsonb(t) AS row,
              (SELECT count(*)::int FROM audit_entry WHERE record_id = $1) AS trail
       FROM ${table} t WHERE id = $1`,
      [id],
    );
    assert.ok(rows[0]);
    return rows[0];
  }
  const conflicts = async (id: string) =>
    (
      await h.pool.query(
        `SELECT route, status, resolution, field, client_value, server_value,
                base_field_version AS base, server_field_version AS server
         FROM sync_conflict WHERE record_id = $1 ORDER BY sync_seq`,
        [id],
      )
    ).rows;

  const either = [false, true];
  for (const table of ["asset", "location"] as const)
    for (const gone of either)
      for (const restored of either)
        for (const differs of either)
          for (const base of [VERSION - 1, VERSION, VERSION + 1])
            for (const late of either) {
              const name = [
                `${gone ? "gone" : "present"} ${table}`,
                restored ? "from before a restore" : "ordinary",
                differs ? "another value" : "the same value",
                `base ${base} of ${VERSION}`,
                late ? "late" : "on time",
              ].join(", ");
              it(name, async () => {
                const id = await withActor(h.pool, h.admin, async (tx) => {
                  const made = await createRecord(tx, table, {
                    site_id: site,
                    name: "First name",
                    ...(table === "asset" && { location_id: place }),
                  });
                  await updateRecord(tx, table, made.id, { name: HUMS });
                  if (gone) await removeRecord(tx, table, made.id);
                  return made.id;
                });
                const held = await stored(table, id);
                const value = differs ? PHONES : HUMS;
                const receipt = await push({
                  table,
                  record_id: id,
                  op: "update",
                  fields: { name: value },
                  base: { name: base },
                  ...(restored && { before_restore: true }),
                  ...(late && { access: 99 }),
                });
                const now = await stored(table, id);
                const rows = await conflicts(id);

                if (late) {
                  assert.equal(receipt.outcome, "late");
                  assert.deepEqual(now, held);
                  assert.equal(rows.length, 1);
                  const decision = await push({
                    table: "sync_conflict",
                    record_id: receipt.review_id,
                    op: "command",
                    fields: { kind: "accept", seen: held.row.version },
                  });
                  clock += REVIEW_UNDO_GRACE_MS + 1;
                  await h.sync.finalizeDue();
                  const kept = await conflicts(id);
                  assert.equal(kept.length, 1, "one entry, and no new clash");
                  if (gone) {
                    assert.equal(decision.outcome, "refused");
                    assert.equal(decision.reason, "unknown_record");
                    assert.equal(kept[0].status, "open");
                    assert.deepEqual(await stored(table, id), held);
                  } else {
                    assert.equal(decision.outcome, "applied");
                    assert.equal(kept[0].resolution, "accepted");
                    assert.equal((await stored(table, id)).row.name, value);
                  }
                  return;
                }

                const clashes = differs && (gone || restored || base < VERSION);
                assert.equal(receipt.outcome, clashes ? "conflict" : "applied");
                assert.deepEqual(
                  rows,
                  clashes
                    ? [
                        {
                          route: "conflict_inbox",
                          status: "open",
                          resolution: null,
                          field: "name",
                          client_value: PHONES,
                          server_value: HUMS,
                          base,
                          server: VERSION,
                        },
                      ]
                    : [],
                );
                if (gone || clashes) assert.deepEqual(now, held);
                else assert.equal(now.row.name, value);
              });
            }

  it("a late move waiting since before a restore still applies once accepted", async () => {
    const make = (table: "asset" | "location", fields: object) =>
      withActor(
        h.pool,
        h.admin,
        async (tx) =>
          (await createRecord(tx, table, { site_id: site, ...fields })).id,
      );
    const dock = await make("location", { name: "Dock" });
    const id = await make("asset", { name: "Pump", location_id: place });
    for (const location_id of [dock, place])
      await withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "asset", id, { location_id }),
      );
    const install = await h.pool.query<{ id: string }>(
      "SELECT id::text FROM sync_epoch",
    );
    const receipt = await push({
      table: "asset",
      record_id: id,
      op: "command",
      fields: {
        kind: "move",
        from: { location_id: place, parent_id: null },
        to: { location_id: dock, parent_id: null },
      },
      base: { location_id: 3, parent_id: 0 },
      move_origin: install.rows[0]?.id,
      access: 99,
    });
    assert.equal(receipt.outcome, "late");
    await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
    const decision = await push({
      queued_install: (await h.pool.query("SELECT id FROM sync_epoch")).rows[0]
        .id,
      table: "sync_conflict",
      record_id: receipt.review_id,
      op: "command",
      fields: { kind: "accept", seen: 3 },
    });
    assert.equal(decision.outcome, "applied", JSON.stringify(decision));
    clock += REVIEW_UNDO_GRACE_MS + 1;
    await h.sync.finalizeDue();
    const { rows } = await h.pool.query(
      "SELECT location_id FROM asset WHERE id = $1",
      [id],
    );
    assert.equal(rows[0].location_id, dock);
    assert.deepEqual(
      (await conflicts(id)).map((c) => [c.status, c.resolution]),
      [["resolved", "accepted"]],
    );
  });
});
