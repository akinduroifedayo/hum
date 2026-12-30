import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { createRecord, setAuditContext, updateRecord } from "@hum/db";
import {
  type AutomationRuleInput,
  parseAutomationRuleRuns,
  parseRulePreview,
} from "@hum/session";
import { writeImportedWorkOrders } from "../src/import-work-order-store.ts";
import { undoImportedWorkOrders } from "../src/import-work-order-undo.ts";
import { automationPlant } from "./automation-plant.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/**
 * What rules make of a work order whose import was undone (#1489, #1502). The
 * undo removes an open one and keeps a Cancelled one, hidden. An edit made
 * before it may still wait for the rules.
 */

let h: SyncHarness;

before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

const FILE = "orders.csv";
const MOVED = "work_order_status_moved";

async function plant() {
  const at = await automationPlant(h);
  const crew = await at.make("site_crew", {
    site_id: at.site,
    name: "Day crew",
    member_ids: JSON.stringify([at.tech]),
  });
  const batch = { id: randomUUID(), site_id: at.site };
  const [open, cancelled] = await at.as(h.admin, async (tx) => {
    const role = { role: "Admin", company: true } as const;
    await setAuditContext(tx, {
      role,
      source: {
        kind: "import",
        id: batch.id,
        name: FILE,
        by: { personId: h.admin, role },
      },
    });
    await createRecord(tx, "import_batch", {
      ...batch,
      number: 1,
      kind: "asset",
      file_name: FILE,
      headers: "[]",
      columns: "[]",
      digest: "0".repeat(64),
    });
    return writeImportedWorkOrders(
      tx,
      batch,
      ["A1", "A2"].map((source_id) => ({
        result: "valid" as const,
        source_id,
        rows: [2],
        origins: [{ source: FILE, row: 2 }],
        people: [],
        order: {
          imported: true as const,
          site_id: at.site,
          asset_id: at.pump,
          location_id: at.line,
          title: "Pump rattles",
          description: null,
          estimated_hours: null,
          work_type: "breakdown" as const,
          urgency: "normal" as const,
          priority: 3,
          status: "approved" as const,
          assignee_ids: [],
          history: [],
        },
      })),
    );
  });
  assert.ok(open && cancelled);
  const native = await at.raise("Seal leaks");
  const add = (name: string, actions: AutomationRuleInput["actions"]) =>
    at.addOn(at.planner, at.site, at.rule({ name, event: MOVED, actions }));
  return {
    ...at,
    crew,
    open,
    cancelled,
    native,
    tells: await add("Tells", at.rule().actions),
    fills: await add("Fills", [{ kind: "fill_crew", value: crew }]),
    raises: await add("Raises", [
      {
        kind: "raise_work_order",
        title: "Look again",
        work_type: "corrective",
        urgency: "normal",
      },
    ]),
    /** A person's change to each, which the rules haven't read yet. */
    async change() {
      const moved = { status: "planned" };
      await at.edit("work_order", open, moved, at.planner);
      await at.edit("work_order", native, moved, at.planner);
      await at.as(at.planner, async (tx) => {
        await tx.client.query("SELECT set_config('hum.reason', 'Twice', true)");
        await updateRecord(tx, "work_order", cancelled, {
          status: "cancelled",
        });
      });
    },
    async undo() {
      await at.as(h.admin, async (tx) => {
        const done = await undoImportedWorkOrders(tx, batch);
        assert.equal(done.result, "undone");
      });
    },
    runMoved: (...ids: string[]) => at.run(ids, MOVED),
  };
}

const runsOn = async (record: string) =>
  (
    await h.pool.query(
      "SELECT did FROM automation_rule_run WHERE record_id = $1",
      [record],
    )
  ).rows;
const noticesOn = async (record: string) =>
  (
    await h.pool.query(
      "SELECT id FROM hum_event WHERE record_id = $1 AND kind = 'automation_rule_notice'",
      [record],
    )
  ).rows.length;
const stateOf = async (id: string) =>
  (
    await h.pool.query(
      `SELECT undone_at IS NOT NULL AS undone, deleted_at IS NOT NULL AS removed
       FROM work_order WHERE id = $1`,
      [id],
    )
  ).rows[0];
const crewOf = async (id: string) =>
  (await h.pool.query("SELECT crew_id FROM work_order WHERE id = $1", [id]))
    .rows[0]?.crew_id;
const ordersOn = async (site: string) =>
  (await h.pool.query("SELECT id FROM work_order WHERE site_id = $1", [site]))
    .rows.length;

test("an import and its undo start no rule", async () => {
  const at = await plant();
  const events = async () =>
    (
      await h.pool.query(
        "SELECT kind FROM hum_event WHERE record_id = ANY ($1::uuid[])",
        [[at.open, at.cancelled]],
      )
    ).rows;
  assert.deepEqual(await events(), []);
  await at.undo();
  assert.deepEqual(await events(), []);
});

test("a change still waiting when the import is undone runs nothing, and one beside it runs", async () => {
  const at = await plant();
  await at.change();
  await at.undo();
  assert.deepEqual(await stateOf(at.open), { undone: true, removed: true });
  assert.deepEqual(await stateOf(at.cancelled), {
    undone: true,
    removed: false,
  });
  const orders = await ordersOn(at.site);
  assert.equal(await at.runMoved(at.open, at.cancelled), 2, "both are read");
  for (const id of [at.open, at.cancelled]) {
    assert.deepEqual(await runsOn(id), []);
    assert.equal(await noticesOn(id), 0);
    assert.equal(await crewOf(id), null);
  }
  assert.equal(await ordersOn(at.site), orders, "nothing was raised");
  assert.equal(await at.runMoved(at.native), 1);
  assert.equal((await runsOn(at.native)).length, 3);
  assert.equal(await noticesOn(at.native), 1);
  assert.equal(await crewOf(at.native), at.crew);
  assert.equal(await ordersOn(at.site), orders + 1);
});

test("what a rule did before the undo leaves its list and the preview, and the rows stay", async () => {
  const at = await plant();
  await at.change();
  await at.runMoved(at.open, at.cancelled, at.native);
  const base = `/api/sites/${at.site}/automation-rules`;
  const listed = async () =>
    parseAutomationRuleRuns(
      await at.read(at.planner, `${base}/${at.tells}/runs`),
    )
      .runs.map((run) => run.record_id)
      .sort();
  const previewed = async () => {
    const { event, conditions } = at.rule({ event: MOVED });
    const answer = await at.call(at.planner, "POST", `${base}/preview`, {
      event,
      conditions,
    });
    assert.equal(answer.status, 200, answer.text);
    return parseRulePreview(answer.json())
      .matches.map((match) => match.record_id)
      .sort();
  };
  const all = [at.open, at.cancelled, at.native].sort();
  assert.deepEqual([await listed(), await previewed()], [all, all]);
  const kept = await runsOn(at.open);
  assert.ok(kept.length);

  await at.undo();
  assert.deepEqual(
    [await listed(), await previewed()],
    [[at.native], [at.native]],
  );
  assert.deepEqual(await runsOn(at.open), kept);
});
