import assert from "node:assert/strict";
import { updateRecord, withActor } from "@hum/db";
import type { ImportFact, ImportReport } from "@hum/session";
import type { Pool } from "pg";
import { summaryFacts } from "../../src/import-ask-facts.ts";
import { partFileAt } from "../import-ai-harness.ts";
import { importsAt } from "../restore-imports.ts";

type Imports = Awaited<ReturnType<typeof importsAt>>;

/** Two parts refreshed and a third left out. The later files' quantities and prices
 * would change both cost books if Hum posted opening balances again. */
export async function seedPartRefresh(pool: Pool, admin: string, site: string) {
  const file = await partFileAt(pool, admin, site, true);
  const parts = (rows: string, continues?: string) => {
    const [upload, selection] = file(rows, continues);
    return { files: [{ ...upload, sources: [selection] }] };
  };
  const api = await importsAt(pool, site);
  const first = await api.send(
    parts("P1,Seal,8,2.50,Original\nP2,Shim,3,4,\nP3,Pin,2,3,\n"),
  );
  const seal = first.outcomes[0]?.record_id;
  const shim = first.outcomes[1]?.record_id;
  const pin = first.outcomes[2]?.record_id;
  assert.ok(seal && shim && pin && seal !== shim);

  const stock = async (
    db: Pool,
    name: string,
    description: string,
    second: string,
    note: string | null,
  ) => {
    const { rows } = await db.query(
      `SELECT p.id, p.name, p.description, b.on_hand::float AS bin,
              c.on_hand::float AS qty, c.average_cost::float AS cost, c.stock_value::float AS value
       FROM part p JOIN part_bin b ON b.part_id=p.id
       JOIN part_site_cost c ON c.part_id=p.id
       WHERE p.site_id=$1 AND p.deleted_at IS NULL ORDER BY p.id=$2 DESC, p.id=$3 DESC`,
      [site, seal, shim],
    );
    assert.deepEqual(rows, [
      {
        id: seal,
        name,
        description,
        bin: 8,
        qty: 8,
        cost: 2.5,
        value: 20,
      },
      {
        id: shim,
        name: second,
        description: note,
        bin: 3,
        qty: 3,
        cost: 4,
        value: 12,
      },
      {
        id: pin,
        name: "Pin",
        description: null,
        bin: 2,
        qty: 2,
        cost: 3,
        value: 6,
      },
    ]);
  };
  await stock(pool, "Seal", "Original", "Shim", null);
  const trial = await api.send(
    parts("P1,Trial seal,80,9,Trial\nP2,Thin shim,30,7,File note\n", first.id),
  );
  assert.equal(trial.counts.refreshed, 2);
  await stock(pool, "Trial seal", "Trial", "Thin shim", "File note");
  const stale = await api.ready(trial.id);
  const note = "Keep for the spindle";
  await withActor(pool, admin, (tx) =>
    updateRecord(tx, "part", shim, { description: note }),
  );
  const changed = await api.post(trial.id, stale, 409);
  assert.deepEqual(changed, {
    error: "undo_changed",
    undo: await api.look(trial.id),
  });
  const undone = await api.undo(trial.id);
  assert.equal(undone.refreshes?.restored, 1);
  assert.deepEqual(
    undone.refreshes?.edited.map((r) => r.id),
    [shim],
  );
  await stock(pool, "Seal", "Original", "Thin shim", note);

  const live = await api.send(
    parts("P1,Ring,80,9,Fresh\nP2,Thick shim,30,7,File note\n", first.id),
  );
  function checkRows(report: ImportReport) {
    assert.deepEqual(
      report.outcomes.map((r) => [
        r.source_id,
        r.record_id,
        r.result,
        r.reason?.code,
      ]),
      [
        ["P1", seal, "refreshed", "refreshed"],
        ["P2", shim, "skipped", "edited"],
      ],
    );
    assert.deepEqual(
      report.missing.map((r) => r.id),
      [pin],
    );
    const facts = summaryFacts(report);
    assert.ok(facts);
    for (const [position, id, record_id] of [
      [0, "refreshed.part", seal],
      [1, "skipped.part", shim],
    ] as const) {
      const fact: ImportFact | undefined = facts.find((f) => f.id === id);
      assert.ok(fact?.about === "records");
      assert.equal(fact.count, 1);
      assert.deepEqual(fact.links, [
        {
          position,
          record_id,
          rows: [{ source: "parts.csv", row: position + 2 }],
        },
      ]);
    }
  }
  checkRows(live);
  await stock(pool, "Ring", "Fresh", "Thin shim", note);
  const digest = await api.ready(live.id);
  assert.equal((await api.look(first.id)).state, "later");

  return {
    site,
    seal,
    async check(copy: Pool, restored: Imports) {
      await stock(copy, "Ring", "Fresh", "Thin shim", note);
      assert.deepEqual(await restored.report(trial.id), undone);
      assert.deepEqual(await restored.look(trial.id), { state: "undone" });
      const report = await restored.report(live.id);
      assert.equal(report.before_restore, true);
      checkRows(report);
      const blocked = { state: "unavailable", before_restore: true };
      assert.deepEqual(await restored.look(live.id), blocked);
      assert.deepEqual(await restored.post(live.id, digest, 409), {
        error: "undo_changed",
        undo: blocked,
      });
      await stock(copy, "Ring", "Fresh", "Thin shim", note);

      const fresh = await restored.send(
        parts("P1,Gasket,10,7,Later\nP2,Thick shim,30,7,File note\n", live.id),
      );
      checkRows(fresh);
      assert.equal(
        (
          await copy.query(
            `SELECT FROM import_batch b CROSS JOIN restore_completion r
         WHERE b.id=$1 AND b.sync_seq>r.restored_sync_seq AND b.created_at>r.undo_cutoff`,
            [fresh.id],
          )
        ).rowCount,
        1,
      );
      await stock(copy, "Gasket", "Later", "Thin shim", note);
      assert.deepEqual((await restored.undo(fresh.id)).refreshes, {
        restored: 1,
        edited: [],
      });
      await stock(copy, "Ring", "Fresh", "Thin shim", note);
      assert.deepEqual(await restored.look(live.id), blocked);
    },
  };
}
