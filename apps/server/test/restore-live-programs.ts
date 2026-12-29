import assert from "node:assert/strict";
import type { Pool } from "pg";
import { comparePlant, type Readers } from "./restore-proof/compare.ts";
import { seedPrograms } from "./restore-proof/programs.ts";
import { type SyncHarness, services } from "./sync-harness.ts";

// A restored grant keeps its row. It can only work with a live key on a
// writable agent. Each of these integrations has just one grant.
async function effective(db: Pool) {
  return (
    await db.query({
      text: `SELECT g.agent_id, g.action FROM agent_grant g
      JOIN agent a ON a.id=g.agent_id JOIN agent_key k ON k.agent_id=a.id
      WHERE g.deleted_at IS NULL AND a.read_only_at IS NULL
        AND k.revoked_at IS NULL AND k.deleted_at IS NULL ORDER BY g.agent_id`,
      rowMode: "array",
    })
  ).rows;
}

export async function seedLivePrograms(h: SyncHarness) {
  const p = await seedPrograms(h);
  const { agents } = services(h.appPool);
  // The seed switches grants off between writes so it can also make proposals.
  for (const [id, action] of p.grants) {
    const result = await agents.setGrant(h.admin, id, {
      site_id: p.site,
      action,
      on: true,
    });
    assert.ok(!("error" in result));
  }
  assert.deepEqual(
    await effective(h.pool),
    p.grants.toSorted(([a], [b]) => a.localeCompare(b)),
  );
  const [[watch], [gauge], [desk]] = p.grants;
  const authored = async (db: Pool) => {
    for (const [table, id, author, link, parent] of [
      ["comment", p.comment, watch, "work_order_id", p.workOrderId],
      ["meter_reading", p.reading, gauge, "meter_id", p.meter],
      ["request", p.request, desk, "asset_id", p.asset],
    ] as const) {
      const result = await db.query(
        `SELECT created_by, ${link} AS parent FROM ${table} WHERE id=$1 AND site_id=$2`,
        [id, p.site],
      );
      assert.deepEqual(result.rows, [{ created_by: author, parent }], table);
    }
  };
  await authored(h.pool);
  const pending = await h.pool.query(
    "SELECT id FROM agent_proposal WHERE pending IS NOT NULL ORDER BY id",
  );
  assert.deepEqual(
    pending.rows.map((r) => r.id),
    [p.pendingEdit, p.pendingReading].sort(),
  );

  return {
    async checkAuthor(db: Pool, readers: Readers) {
      await authored(db);
      await assert.rejects(
        comparePlant(h.pool, db, readers, (name, rows) => {
          if (name !== "comment") return;
          const row = rows.get(`id=${p.comment}`);
          assert.ok(row);
          row.created_by = h.admin;
        }),
        {
          message: `The restored plant differs:\ncomment id=${p.comment}: created_by`,
        },
      );
      await comparePlant(h.pool, db, readers);
    },
    async checkOff(db: Pool) {
      // comparePlant already checked the rotated request hashes. From now on
      // every field, including those hashes, must stay exactly as restored.
      const records = async () => {
        const rows = new Map();
        for (const table of [
          "comment",
          "comment_version",
          "meter_reading",
          "request",
          "work_order",
        ]) {
          const result = await db.query(
            `SELECT to_jsonb(r)::text AS record FROM ${table} r WHERE site_id=$1 ORDER BY id`,
            [p.site],
          );
          rows.set(table, result.rows);
        }
        return rows;
      };
      const restored = await records();
      const later = Date.now() + 86_400_000;
      const { agents, agentProposals } = services(
        db,
        undefined,
        undefined,
        () => later,
      );
      const oldKeysOff = async () => {
        for (const secret of p.secrets)
          assert.equal(await agents.authenticate(secret), null);
      };
      await oldKeysOff();
      assert.deepEqual(await effective(db), []);
      const waiting = async () =>
        (
          await db.query(
            `SELECT id FROM agent_proposal WHERE status='waiting' AND pending IS NULL
          AND decision IS NULL AND decided_by IS NULL AND decided_at IS NULL
          AND undo_until IS NULL AND confirm_reached_at IS NULL ORDER BY id`,
          )
        ).rows.map((r) => r.id);
      const open = await waiting();
      assert.ok(
        open.includes(p.pendingEdit) && open.includes(p.pendingReading),
      );
      // Only the reopened edit times out. Closing it must not post a version.
      assert.equal(await agentProposals.finalizeDue(), 1);
      assert.equal(await agentProposals.finalizeDue(), 0);
      assert.deepEqual(
        await waiting(),
        open.filter((id) => id !== p.pendingEdit),
      );
      assert.deepEqual(
        (
          await db.query(
            "SELECT status,closed_as FROM agent_proposal WHERE id=$1",
            [p.pendingEdit],
          )
        ).rows,
        [{ status: "closed", closed_as: "comment_edit_window" }],
      );

      const fresh = await agents.issueKey(h.admin, gauge);
      assert.ok(!("error" in fresh));
      const caller = await agents.authenticate(fresh.key.key);
      assert.ok(caller && "agentId" in caller);
      assert.equal(caller.agentId, gauge);
      await oldKeysOff();
      assert.deepEqual(await effective(db), [p.grants[1]]);
      assert.deepEqual(await records(), restored);
    },
  };
}
