import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { removeRecord } from "@hum/db";
import type { AutomationRuleInput, RaiseWorkOrderAction } from "@hum/session";
import { automationPlant } from "./automation-plant.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/**
 * What an event does when the rule it was on for is edited, paused, removed or
 * left without its author while the event waits for a busy record (#1502).
 */

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

const raises = (title: string): RaiseWorkOrderAction[] => [
  { kind: "raise_work_order", title, work_type: "corrective", urgency: "high" },
];

let plants = 0;
async function plant() {
  const at = await automationPlant(h, `Example Busy Mill ${++plants}`);
  const { planner, site } = at;
  const on = (name: string, over: Partial<AutomationRuleInput> = {}) =>
    at.addOn(
      planner,
      site,
      at.rule({
        name,
        event: "asset_changed",
        conditions: [],
        actions: raises(name),
        ...over,
      }),
    );
  const one = async <T>(sql: string, ...values: unknown[]) =>
    (await h.pool.query<T & object>(sql, values)).rows[0] ?? assert.fail(sql);
  return {
    ...at,
    on,
    version: async (id: string) =>
      (
        await one<{ version: number }>(
          "SELECT version FROM automation_rule WHERE id = $1",
          id,
        )
      ).version,
    async changed(name: string) {
      await at.edit("asset", at.pump, { name });
      const { id } = await one<{ id: string }>(
        `SELECT id FROM hum_event WHERE record_id = $1 AND kind = 'asset_changed'
         ORDER BY created_at DESC LIMIT 1`,
        at.pump,
      );
      return id;
    },
    waits: async (event: string) =>
      (
        await one<{ waits: boolean }>(
          `SELECT read_at IS NULL AS waits FROM hum_event_read
           WHERE event_id = $1 AND reader = 'automation_rules'`,
          event,
        )
      ).waits,
    /** Each of the rule's runs: its version, and why it did nothing or what it did. */
    runs: async (id: string) =>
      (
        await h.pool.query<{ version: number; did: string }>(
          `SELECT rule_version AS version,
                  coalesce(did #>> '{0,why}', did #>> '{0,did}') AS did
           FROM automation_rule_run WHERE rule_id = $1 ORDER BY created_at`,
          [id],
        )
      ).rows.map(({ version, did }) => [version, did]),
    raised: async () =>
      (
        await h.pool.query<{ title: string }>(
          `SELECT title FROM work_order
           WHERE site_id = $1 AND created_by = 'system:automation' ORDER BY code`,
          [site],
        )
      ).rows.map((row) => row.title),
  };
}

type Plant = Awaited<ReturnType<typeof plant>>;
const meanwhile: [
  name: string,
  change: (at: Plant, id: string) => Promise<unknown>,
  raised: string[],
][] = [
  ["the edit alone: it runs once, as it was", async () => {}, ["As it was"]],
  [
    "its author lost the role: nothing runs",
    (at) => at.edit("site_member", at.plannerRole, { roles: ["Technician"] }),
    [],
  ],
  [
    "it was paused: nothing runs",
    (at, id) => at.pause(at.planner, at.site, id),
    [],
  ],
  [
    "it was paused and resumed: nothing runs",
    async (at, id) => {
      await at.pause(at.planner, at.site, id);
      await at.switchOn(at.planner, at.site, id);
    },
    [],
  ],
  [
    "it was removed: nothing runs",
    (at, id) =>
      at.as(at.planner, (tx) => removeRecord(tx, "automation_rule", id)),
    [],
  ],
];
for (const [name, change, raised] of meanwhile)
  test(`a rule edited while its event waits for a busy record, and ${name}`, async (t) => {
    t.mock.method(console, "error", () => {});
    const at = await plant();
    const id = await at.on("As it was");
    const then = await at.version(id);
    const event = await at.changed("Feed pump 2");
    // Someone's write holds the asset's place, so each try gives way.
    await at.as(h.admin, async (tx) => {
      await tx.client.query("SELECT 1 FROM location WHERE id = $1 FOR UPDATE", [
        at.line,
      ]);
      for (let tries = 0; tries < 3; tries++) await at.deliver([event]);
    });
    assert.ok(await at.waits(event));
    assert.deepEqual(await at.runs(id), [], "a try that gave way isn't a run");
    await at.change(at.planner, at.site, id, { actions: raises("As it is") });
    await change(at, id);
    for (let pass = 0; pass < 2; pass++) {
      await at.deliver([event]);
      assert.equal(await at.waits(event), false);
      assert.deepEqual(await at.raised(), raised);
      assert.deepEqual(
        await at.runs(id),
        raised.map(() => [then, "raised"]),
      );
    }
  });
