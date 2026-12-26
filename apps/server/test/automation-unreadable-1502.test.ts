import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { removeRecord } from "@hum/db";
import type { AutomationRuleInput, RaiseWorkOrderAction } from "@hum/session";
import { dispatchEvents } from "../src/notifications.ts";
import { automationPlant } from "./automation-plant.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/**
 * What an event does when the rule it was on for has changed under it
 * (#1502): saved by a later Hum in a form this one can't read, or edited,
 * paused or left without its author while the event waits for a busy record.
 */

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

const raises = (title: string): RaiseWorkOrderAction[] => [
  { kind: "raise_work_order", title, work_type: "corrective", urgency: "high" },
];
/** An action only a later Hum has. */
const LATER = [{ kind: "close_work_order" }];

let plants = 0;
async function plant() {
  const at = await automationPlant(h, `Example Later Mill ${++plants}`);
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
    /** An edit by a later Hum, which gives the rule a new `switch_id` as every edit does. */
    store: (id: string, actions: object[]) =>
      at.edit("automation_rule", id, {
        actions: JSON.stringify(actions),
        switch_id: randomUUID(),
      }),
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

const forms: [
  was: "readable" | "unreadable",
  is: "readable" | "unreadable",
  does: "raised" | "rule_unreadable",
][] = [
  ["readable", "readable", "raised"],
  ["readable", "unreadable", "raised"],
  ["unreadable", "readable", "rule_unreadable"],
  ["unreadable", "unreadable", "rule_unreadable"],
];
for (const [was, is, does] of forms)
  test(`a rule that was ${was} for an event and is ${is} now: the event ${does === "raised" ? "runs it as it was" : "does nothing with it, once"}, and the next rule runs`, async (t) => {
    const errors = t.mock.method(console, "error", () => {});
    const at = await plant();
    const id = await at.on("As it was");
    const next = await at.on("Next in the list");
    if (was === "unreadable") await at.store(id, LATER);
    const event = await at.changed("Feed pump 2");
    const then = await at.version(id);
    await at.store(id, is === "readable" ? raises("As it is") : LATER);

    for (let pass = 0; pass < 2; pass++) {
      await at.deliver([event]);
      assert.equal(await at.waits(event), false);
      assert.deepEqual(await at.runs(id), [[then, does]]);
      assert.deepEqual(await at.runs(next), [
        [await at.version(next), "raised"],
      ]);
      assert.deepEqual(await at.raised(), [
        ...(does === "raised" ? ["As it was"] : []),
        "Next in the list",
      ]);
    }
    assert.equal(errors.mock.callCount(), 0, "no event was tried again");
  });

test("a rule Hum can't read is paused like any other past 100 runs in an hour, and its author and the Admins hear", async () => {
  const at = await plant();
  const siteAdmin = await at.member("Sample Site Admin", "Admin");
  await at.member("Sample Bystander", "Planner");
  const id = await at.on("Later kind");
  await at.store(id, LATER);
  const events: string[] = [];
  for (let i = 0; i < 101; i++) events.push(await at.changed(`Pump ${i}`));
  const state = async () =>
    (
      await h.pool.query(
        "SELECT state, hum_reason FROM automation_rule WHERE id = $1",
        [id],
      )
    ).rows[0];
  await at.deliver(events.slice(0, 100));
  assert.equal((await at.runs(id)).length, 100);
  assert.deepEqual(await state(), { state: "on", hum_reason: null });
  await at.deliver(events.slice(100));
  assert.equal((await at.runs(id)).length, 101);
  assert.deepEqual(await state(), {
    state: "paused_by_hum",
    hum_reason: "too_many_runs",
  });

  await dispatchEvents(h.appPool);
  const { rows } = await h.pool.query<{ person_id: string }>(
    `SELECT person_id FROM notification
     WHERE site_id = $1 AND kind = 'automation_rule_paused' AND record_id = $2`,
    [at.site, id],
  );
  assert.deepEqual(
    rows.map((row) => row.person_id).sort(),
    [at.planner, siteAdmin.person, h.admin].sort(),
  );
});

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
