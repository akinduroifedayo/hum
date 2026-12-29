import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import {
  type ActorTx,
  createRecord,
  migrate,
  migrationsDir,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  NOTIFICATION_EVENTS,
  type RuleEventKind,
  ruleEventConditions,
  siteToday,
} from "@hum/session";
import { runAutomationRules } from "../src/automation-engine.ts";
import { previewRule } from "../src/automation-match.ts";
import { emitEvent } from "../src/events.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import { automationSteps } from "./automation-steps.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/**
 * What the 30-day preview keeps on a Hum that had automation rules before they
 * could start from approvals and readings (#1494, Automation rule 8). Its two
 * migrations are found by name, since a number can change before it lands.
 */

const fileOf = (name: string) =>
  fs.readdirSync(migrationsDir).find((file) => file.slice(5) === name) ??
  assert.fail(`no migration is named ${name}`);
const RULES = fileOf("automation_rules.sql");
const MORE_EVENTS = fileOf("automation_rule_events.sql");

const DAY = 86_400_000;
const ZONE = "America/Chicago";
const FIRST = [
  "work_order_created",
  "work_order_status_moved",
  "asset_created",
  "asset_changed",
  "location_created",
  "location_changed",
  "pm_created",
  "pm_changed",
] as const satisfies readonly RuleEventKind[];
const LATER = (Object.keys(ruleEventConditions) as RuleEventKind[]).filter(
  (kind) => !FIRST.some((first) => first === kind),
);

let h: SyncHarness;
let planner: string;
const now = new Date();
const ago = (days: number) => new Date(now.getTime() - days * DAY);
const rulesAt = ago(20);
const moreAt = ago(5);

const as = <T>(fn: (tx: ActorTx) => Promise<T>) =>
  withActor(h.appPool, planner, fn);
const byAdmin = <T>(fn: (tx: ActorTx) => Promise<T>) =>
  withActor(h.appPool, h.admin, fn);
const make = (table: string, values: Record<string, unknown>) =>
  byAdmin(async (tx) => (await createRecord(tx, table, values)).id as string);

/** One event of every kind a rule can start from, all dated `at`. */
async function everyEvent(site: string, at: Date) {
  const { rows: before } = await h.pool.query("SELECT id FROM hum_event");
  const location = await make("location", { site_id: site, name: "Hall" });
  const asset = await make("asset", {
    site_id: site,
    name: "Sample Pump",
    location_id: location,
  });
  const pm = await make("pm", {
    site_id: site,
    asset_id: asset,
    title: "Grease the bearings",
    work_type: "preventive",
    interval_days: 30,
    lead_days: 4,
    start_on: siteToday(now, ZONE),
  });
  const meter = await make("meter", {
    site_id: site,
    asset_id: asset,
    name: "Run hours",
    kind: "hours",
    unit: "hr",
  });
  await byAdmin(async (tx) => {
    await updateRecord(tx, "location", location, { name: "Hall 2" });
    await updateRecord(tx, "asset", asset, { name: "Sample Pump 2" });
    await updateRecord(tx, "pm", pm, { title: "Grease both bearings" });
  });
  const order = await as(async (tx) => {
    const { id } = await insertWorkOrder(tx, planner, site, {
      asset_id: asset,
      location_id: location,
      title: "Seal leaks",
      work_type: "breakdown",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
    });
    return id;
  });
  await as((tx) =>
    updateRecord(tx, "work_order", order, { status: "planned" }),
  );
  const reading = randomUUID();
  await as((tx) =>
    tx.client.query(
      `INSERT INTO meter_reading (id, site_id, meter_id, value, source, recorded_at)
       VALUES ($1, $2, $3, 5, 'typed', $4)`,
      [reading, site, meter, at],
    ),
  );
  // Half say the record's own change, as an old Hum kept details for, and half another's.
  for (const [i, kind] of LATER.entries())
    await as(async (tx) => {
      const { record } = NOTIFICATION_EVENTS[kind];
      const table = [record].flat()[0] as string;
      const recordId = { meter_reading: reading, pm }[table] ?? order;
      if (i % 2 === 0 && table === "work_order")
        await updateRecord(tx, table, order, { title: `Seal leaks ${i}` });
      await emitEvent(tx, {
        kind,
        siteId: site,
        recordId,
        ...(Array.isArray(record) && { recordTable: table }),
      } as Parameters<typeof emitEvent>[1]);
    });
  await h.pool.query(
    "UPDATE hum_event SET created_at = $1 WHERE site_id = $2 AND id <> ALL ($3::uuid[])",
    [at, site, before.map(({ id }) => id)],
  );
}

const plant = async (name: string, created: Date) => {
  const { id } = await h.createSite(name, [planner], ["Planner"], ZONE);
  await withActor(h.pool, h.admin, async ({ client }) => {
    // Hum's own triggers keep the day a record was made.
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query("UPDATE site SET created_at = $2 WHERE id = $1", [
      id,
      created,
    ]);
  });
  return id;
};
async function preview(site: string, event: RuleEventKind) {
  const answer = await previewRule(
    h.appPool,
    planner,
    site,
    { event, conditions: [] },
    new Date(),
  );
  assert.ok(!("error" in answer), JSON.stringify(answer));
  const days = (at: string) =>
    Math.round((now.getTime() - Date.parse(at)) / DAY);
  return {
    from: answer.from,
    days: answer.days,
    // How many days ago each matched event was.
    seen: [...new Set(answer.matches.map((match) => days(match.at)))],
    unknown: answer.unknown,
  };
}
const day = (at: Date) => Date.parse(`${siteToday(at, ZONE)}T00:00Z`) / DAY;
const since = (from: Date, seen: number[]) => ({
  from: from.toISOString(),
  days: day(new Date()) - day(from) + 1,
  seen,
  unknown: 0,
});

/** Created before automation rules, between the two migrations, and after both. */
let sites: { old: string; between: string; young: string };

before(async () => {
  const older = fs.mkdtempSync(path.join(os.tmpdir(), "hum-first-rules-"));
  for (const file of fs.readdirSync(migrationsDir))
    if (file !== MORE_EVENTS)
      fs.copyFileSync(path.join(migrationsDir, file), path.join(older, file));
  h = await startSyncHarness({ migrationDirectory: older });
  planner = await h.person("Sample Planner");
  const old = await plant("Example Mill 1", ago(60));
  const between = await plant("Example Mill 2", ago(12));
  // From before Hum kept what a rule reads.
  await everyEvent(old, ago(25));
  await h.pool.query("UPDATE hum_event SET facts = NULL");
  await everyEvent(old, ago(10));
  await everyEvent(between, ago(10));

  assert.deepEqual(await migrate(h.pool), [MORE_EVENTS]);
  for (const [file, at] of [
    [RULES, rulesAt],
    [MORE_EVENTS, moreAt],
  ] as const)
    await h.pool.query(
      "UPDATE schema_migration SET applied_at = $2 WHERE name = $1",
      [file, at],
    );
  const young = await plant("Example Mill 3", ago(3));
  sites = { old, between, young };
  for (const site of Object.values(sites)) await everyEvent(site, ago(2));
});
after(() => h?.close());

test("the first eight events keep the history they had before rules could start from more", async () => {
  for (const event of FIRST) {
    assert.deepEqual(
      await preview(sites.old, event),
      since(rulesAt, [2, 10]),
      event,
    );
    assert.deepEqual(
      await preview(sites.between, event),
      since(ago(12), [2, 10]),
      event,
    );
    assert.deepEqual(
      await preview(sites.young, event),
      since(ago(3), [2]),
      event,
    );
  }
});

test("a later event is previewed only from when Hum kept what its rules read", async () => {
  assert.equal(LATER.length, 24);
  for (const event of LATER) {
    for (const site of [sites.old, sites.between])
      assert.deepEqual(await preview(site, event), since(moreAt, [2]), event);
    assert.deepEqual(
      await preview(sites.young, event),
      since(ago(3), [2]),
      event,
    );
  }
  // Some of the older ones held details, so it is the day that keeps them out.
  const { rows } = await h.pool.query(
    `SELECT count(*) FILTER (WHERE facts IS NULL)::int AS bare, count(facts)::int AS kept
     FROM hum_event WHERE site_id = $1 AND kind = ANY ($2) AND created_at = $3`,
    [sites.old, LATER, ago(10)],
  );
  assert.ok(rows[0].bare > 0 && rows[0].kept > 0, JSON.stringify(rows));
});

test("previewing and switching on over that history runs no rule for it, also after a new install id", async () => {
  const steps = automationSteps(h.appPool, h.pool);
  const add = (event: RuleEventKind) =>
    steps.addOn(planner, sites.old, {
      name: `Tell of ${event}`,
      event,
      conditions: [],
      actions: [{ kind: "notify", people: [planner], roles: [], crews: [] }],
    });
  await add("work_order_created");
  await add("meter_reading_confirmed");
  const replay = async () => {
    await h.pool.query(
      "UPDATE hum_event_read SET read_at = NULL, ready_at = now()",
    );
    while ((await runAutomationRules(h.appPool)) > 0);
    return (await h.pool.query("SELECT 1 FROM automation_rule_run")).rowCount;
  };
  assert.equal(await replay(), 0);
  const was = await preview(sites.old, "work_order_created");
  await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
  assert.deepEqual(await preview(sites.old, "work_order_created"), was);
  assert.equal(await replay(), 0);
});
