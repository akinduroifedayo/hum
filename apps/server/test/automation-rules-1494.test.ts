import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  type ActorTx,
  createRecord,
  type NamedSource,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import { asSystem } from "../src/close-out.ts";
import { emitEvent } from "../src/events.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let planner: string;

before(async () => {
  h = await startSyncHarness();
  planner = await h.person("Sample Planner");
});
after(() => h?.close());

const as = <T>(actor: string, fn: (tx: ActorTx) => Promise<T>) =>
  withActor(h.appPool, actor, fn);
const make = (
  table: string,
  values: Record<string, unknown>,
  actor = h.admin,
) => as(actor, async (tx) => (await createRecord(tx, table, values)).id);

const source = (
  kind: NamedSource["kind"],
  id: string = randomUUID(),
): { source: NamedSource } => ({
  source: {
    kind,
    id,
    name: "Sample source",
    by: { personId: planner, role: { role: "Planner", company: false } },
  },
});
const HUM: [string, string, string, string] = ["system:pm", "", "", "hum"];

/** The cause on the location's events, oldest first. */
const causes = async (location: string) =>
  (
    await h.pool.query<{ cause: string | null }>(
      `SELECT caused_by_rule AS cause FROM hum_event
       WHERE record_id = $1 ORDER BY created_at`,
      [location],
    )
  ).rows.map((e) => e.cause);

test("an event keeps the rule that caused it from the moment of the write", async () => {
  const { id: site } = await h.createSite("Example Plant 30", [planner]);
  const [one, two] = [randomUUID(), randomUUID()];
  const add = async (tx: ActorTx, name: string) =>
    (await createRecord(tx, "location", { site_id: site, name })).id;

  const made = await as("system:automation", async (tx) => {
    const before = await add(tx, "Before the rule");
    await setAuditContext(tx, source("automation_rule", one));
    const own = await add(tx, "By rule one");
    const [nested, deeper] = await asSystem(tx, "step", HUM, async (hum) => [
      await add(hum, "Hum's step"),
      await asSystem(hum, "inner_step", HUM, (inner) => add(inner, "Inside")),
    ]);
    await tx.client.query("SAVEPOINT second_rule");
    await setAuditContext(tx, source("automation_rule", two));
    await add(tx, "Rolled back");
    await tx.client.query("ROLLBACK TO SAVEPOINT second_rule");
    const again = await add(tx, "By rule one again");
    await setAuditContext(tx, source("automation_rule", two));
    const next = await add(tx, "By rule two");
    await emitEvent(tx, {
      kind: "pm_work_orders_summary",
      siteId: site,
      recordId: site,
    });
    return { before, own, nested, deeper, again, next };
  });
  assert.deepEqual(await causes(made.before), [null]);
  assert.deepEqual(await causes(made.own), [one]);
  assert.deepEqual(await causes(made.nested), [one]);
  assert.deepEqual(await causes(made.deeper), [one]);
  assert.deepEqual(await causes(made.again), [one]);
  assert.deepEqual(await causes(made.next), [two]);
  assert.deepEqual(await causes(site), [two]);
});

test("a person's change and the pool's next transaction carry no cause, and an import raises no event", async () => {
  const { id: site } = await h.createSite("Example Plant 31", [planner]);
  const client = await h.appPool.connect();
  const release = client.release;
  const oneConnection = Object.create(h.appPool, {
    connect: {
      value: async () => Object.assign(client, { release: () => {} }),
    },
  });
  try {
    const add = (
      name: string,
      context?: Parameters<typeof setAuditContext>[1],
    ) =>
      withActor(oneConnection, planner, async (tx) => {
        if (context) await setAuditContext(tx, context);
        return (await createRecord(tx, "location", { site_id: site, name })).id;
      });
    const rule = randomUUID();
    const byRule = await add("By a rule", source("automation_rule", rule));
    assert.deepEqual(await causes(byRule), [rule]);
    assert.deepEqual(await causes(await add("By a person")), [null]);
    assert.deepEqual(await causes(await add("Import", source("import"))), []);
  } finally {
    client.release = release;
    client.release();
  }
});
