import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { RuleAction } from "@hum/session";
import type { TakeAction } from "../src/automation-engine.ts";
import { automationPlant } from "./automation-plant.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/**
 * A rule stored in a form this Hum can't read, beside rules that plan and
 * raise work for the same event (#1502). The engine skips it: no run, no
 * count, and the others do their work once. What is judged is the form the
 * event was written under (#1504).
 */

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

const raises = (title: string): RuleAction[] => [
  { kind: "raise_work_order", title, work_type: "corrective", urgency: "high" },
];
/** An action only a later Hum has. */
const LATER = [{ kind: "close_work_order", note: "Kept private" }];

let plants = 0;
async function plant() {
  const at = await automationPlant(h, `Example Later Mill ${++plants}`);
  const { planner, site } = at;
  const crew = await at.make("site_crew", { site_id: site, name: "Crew A" });
  const on = (name: string, actions: RuleAction[]) =>
    at.addOn(planner, site, at.rule({ name, conditions: [], actions }));
  /** An edit by a later Hum, which gives the rule a new `switch_id` as every edit does. */
  const store = (id: string, actions: object[]) =>
    at.edit("automation_rule", id, {
      actions: JSON.stringify(actions),
      switch_id: randomUUID(),
    });
  return {
    ...at,
    on,
    store,
    beside: async () => ({
      plans: await on("Plans", [{ kind: "fill_crew", value: crew }]),
      raises: await on("Raises", raises("Raises")),
    }),
    async created(title = "Seal leaks") {
      const id = await at.raise(title);
      const { rows } = await h.pool.query<{ id: string }>(
        "SELECT id FROM hum_event WHERE record_id = $1 AND kind = 'work_order_created'",
        [id],
      );
      return rows[0]?.id ?? assert.fail("no event");
    },
    async stored(id: string) {
      const { rows } = await h.pool.query<{
        version: number;
        state: string;
        hum_reason: string | null;
      }>(
        "SELECT version, state, hum_reason FROM automation_rule WHERE id = $1",
        [id],
      );
      return rows[0] ?? assert.fail("no rule");
    },
    async waits(event: string) {
      const { rowCount } = await h.pool.query(
        `SELECT 1 FROM hum_event_read
         WHERE event_id = $1 AND reader = 'automation_rules' AND read_at IS NULL`,
        [event],
      );
      return rowCount === 1;
    },
    /** The version each of the rule's runs had, and how many things it did. */
    async runs(id: string) {
      const { rows } = await h.pool.query<{ version: number; did: number }>(
        `SELECT rule_version AS version, jsonb_array_length(did) AS did
         FROM automation_rule_run WHERE rule_id = $1 ORDER BY created_at`,
        [id],
      );
      return rows.map(({ version, did }) => [version, did]);
    },
  };
}
type Plant = Awaited<ReturnType<typeof plant>>;

const once = async (at: Plant, id: string) => [
  [(await at.stored(id)).version, 1],
];
/** The rules beside it each did their work once, and the event is finished. */
async function othersActedOnce(
  at: Plant,
  beside: Awaited<ReturnType<Plant["beside"]>>,
  event: string,
) {
  assert.equal(await at.waits(event), false, "the event is finished");
  for (const id of Object.values(beside))
    assert.deepEqual(await at.runs(id), await once(at, id));
}

for (const [was, is] of [
  ["readable", "readable"],
  ["readable", "unreadable"],
  ["unreadable", "readable"],
  ["unreadable", "unreadable"],
] as const)
  test(`${was} for the event, ${is} now: ${was === "readable" ? "it runs as it was" : "it is skipped"}, and the rules beside it plan and raise once`, async (t) => {
    const errors = t.mock.method(console, "error", () => {});
    const at = await plant();
    const id = await at.on("As it was", raises("As it was"));
    const beside = await at.beside();
    if (was === "unreadable") await at.store(id, LATER);
    const event = await at.created();
    const { version } = await at.stored(id);
    await at.store(id, is === "readable" ? raises("As it is") : LATER);
    for (let pass = 0; pass < 2; pass++) {
      await at.deliver([event]);
      await othersActedOnce(at, beside, event);
      assert.deepEqual(
        await at.runs(id),
        was === "readable" ? [[version, 1]] : [],
      );
    }
    assert.equal((await at.stored(id)).state, "on");
    const said = JSON.stringify(errors.mock.calls.map((c) => c.arguments));
    assert.doesNotMatch(said, /Kept private|close_work_order|As it was/);
    if (was === "readable") assert.equal(errors.mock.callCount(), 0);
  });

test("an event passed over leaves the count at 100, and the next run is the 101st", async (t) => {
  t.mock.method(console, "error", () => {});
  const at = await plant();
  const id = await at.on("Counts", raises("Counts"));
  const some = async (count: number) => {
    const events: string[] = [];
    for (let i = 0; i < count; i++) events.push(await at.created(`Leak ${i}`));
    await at.deliver(events);
    for (const event of events) assert.equal(await at.waits(event), false);
  };
  await some(100);
  assert.equal((await at.runs(id)).length, 100);
  await at.store(id, LATER);
  await some(3);
  assert.equal((await at.runs(id)).length, 100);
  assert.equal((await at.stored(id)).state, "on");
  await at.store(id, raises("Counts"));
  await some(1);
  assert.equal((await at.runs(id)).length, 101);
  const { state, hum_reason } = await at.stored(id);
  assert.deepEqual([state, hum_reason], ["paused_by_hum", "too_many_runs"]);
});

test("a busy record beside one is tried again, and then the others act once", async (t) => {
  t.mock.method(console, "error", () => {});
  const at = await plant();
  const id = await at.on("Later kind", raises("Later kind"));
  const beside = await at.beside();
  await at.store(id, LATER);
  const event = await at.created();
  await at.as(h.admin, async (tx) => {
    await tx.client.query("SELECT 1 FROM location WHERE id = $1 FOR UPDATE", [
      at.line,
    ]);
    await at.deliver([event]);
  });
  assert.ok(await at.waits(event));
  assert.deepEqual(await at.runs(beside.plans), [], "nothing was kept");
  await at.deliver([event]);
  await othersActedOnce(at, beside, event);
  assert.deepEqual(await at.runs(id), []);
});

const failures: [
  name: string,
  fail: (at: Plant, event: string) => Promise<unknown>,
][] = [
  [
    "an action's own database error",
    (at, event) => {
      const take: TakeAction = async (tx) => {
        await tx.client.query("SELECT 1 / 0");
        return null;
      };
      return at.deliver([event], take);
    },
  ],
  [
    "a query for the rules cut off",
    async (at, event) => {
      const holder = await h.pool.connect();
      try {
        await holder.query("BEGIN; LOCK TABLE audit_entry");
        const running = at.deliver([event]);
        for (let cut = 0; cut === 0; ) {
          const { rows } = await h.pool.query<{ query: string }>(
            `SELECT query, pg_cancel_backend(pid) FROM pg_stat_activity
               WHERE datname = current_database() AND wait_event_type = 'Lock'`,
          );
          cut = rows.length;
          for (const { query } of rows) assert.match(query, /automation_rule/);
        }
        await running;
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
      }
    },
  ],
];
for (const [name, fail] of failures)
  test(`${name} isn't taken for one that can't be read: the event is tried again`, async (t) => {
    t.mock.method(console, "error", () => {});
    const at = await plant();
    const id = await at.on("As it was", raises("As it was"));
    const beside = await at.beside();
    const { version } = await at.stored(id);
    const event = await at.created();
    // So the engine looks the rule up in the audit trail.
    await at.store(id, raises("As it is"));
    await fail(at, event);
    assert.ok(await at.waits(event));
    for (const rule of [id, ...Object.values(beside)])
      assert.deepEqual(await at.runs(rule), []);
    await at.deliver([event]);
    await othersActedOnce(at, beside, event);
    assert.deepEqual(await at.runs(id), [[version, 1]]);
  });
