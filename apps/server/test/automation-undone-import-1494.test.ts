import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { readAuditTrail } from "@hum/db";
import {
  type AutomationRuleInput,
  parseAutomationRuleRuns,
  parseAutomationRules,
  parseRulePreview,
} from "@hum/session";
import { createNotificationsService } from "../src/notification-inbox.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { automationPlant } from "./automation-plant.ts";
import { importedAs, importSteps } from "./import-steps.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/**
 * What rules make of an asset whose import was undone (#1478, #1494). The undo
 * keeps a Retired asset and the one it sits under, both hidden. That one is
 * still in service, so only the undo can be what takes it away here.
 */

let h: SyncHarness;

before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

const FILE =
  "A1,Coil press,Line 3,\nA2,Coil pump,Line 3,Coil press\nA3,Quench fan,Line 3,\n";
const ANY_CHANGE: Pick<AutomationRuleInput, "event" | "conditions"> = {
  event: "asset_changed",
  conditions: [],
};

/** A plant with a rule on any changed asset, and an import whose undo keeps `press`. */
async function plant() {
  const at = await automationPlant(h);
  const imports = await importSteps(h, at.site);
  const batch = await imports.bringIn(FILE);
  const press = importedAs(batch, "A1");
  await imports.retire(importedAs(batch, "A2"));
  const base = `/api/sites/${at.site}/automation-rules`;
  const change = async (asset: string, name: string) =>
    at.edit("asset", asset, { name }, at.planner);
  return {
    ...at,
    base,
    imports,
    batch,
    press,
    fan: importedAs(batch, "A3"),
    change,
    any: await at.addOn(at.planner, at.site, at.rule(ANY_CHANGE)),
    runChanges: (...assets: string[]) => at.run(assets, "asset_changed"),
    async undo() {
      await imports.undo(batch);
      assert.deepEqual(await stateOf(press), {
        state: "in_service",
        undone: true,
        removed: false,
      });
    },
    list: async () => parseAutomationRules(await at.read(at.planner, base)),
    async previewed(rule: typeof ANY_CHANGE) {
      const { event, conditions } = rule;
      const answer = await at.call(at.planner, "POST", `${base}/preview`, {
        event,
        conditions,
      });
      assert.equal(answer.status, 200, answer.text);
      const { matches, unknown } = parseRulePreview(answer.json());
      return { ids: new Set(matches.map((m) => m.record_id)), unknown };
    },
    did: async (rule: string) =>
      parseAutomationRuleRuns(
        await at.read(at.planner, `${base}/${rule}/runs`),
      ).runs.map((run) => run.record_id),
  };
}

const stateOf = async (asset: string) =>
  (
    await h.pool.query(
      `SELECT state, undone_at IS NOT NULL AS undone, deleted_at IS NOT NULL AS removed
       FROM asset WHERE id = $1`,
      [asset],
    )
  ).rows[0];
const runsOn = async (asset: string) =>
  (
    await h.pool.query(
      "SELECT * FROM automation_rule_run WHERE record_id = $1",
      [asset],
    )
  ).rows;
const noticesOn = async (asset: string) =>
  (
    await h.pool.query(
      "SELECT id FROM hum_event WHERE record_id = $1 AND kind = 'automation_rule_notice'",
      [asset],
    )
  ).rows.length;

test("an asset an undone import kept is no choice, a rule that names it says it is gone, and one beside it stays", async () => {
  const at = await plant();
  const naming = (asset: string) => [{ kind: "asset", value: asset } as const];
  const rule = (name: string, asset: string) =>
    at.rule({ ...ANY_CHANGE, name, conditions: naming(asset) });
  const named = await at.addOn(at.planner, at.site, rule("Press", at.press));
  const other = await at.addOn(at.planner, at.site, rule("Pump", at.pump));
  const choices = async () =>
    ((await at.list()).choices?.asset ?? []).map((choice) => choice.id);
  const goneIn = async (id: string) =>
    (await at.list()).rules
      .find((r) => r.id === id)
      ?.refs.filter((ref) => ref.kind === "asset")
      .map((ref) => [ref.name, ref.gone]);
  assert.deepEqual(
    (await choices()).sort(),
    [at.press, at.fan, at.pump].sort(),
  );
  assert.deepEqual(await goneIn(named), [["Coil press", false]]);

  await at.undo();
  assert.deepEqual(await choices(), [at.pump]);
  assert.deepEqual(await goneIn(named), [["Coil press", true]]);
  assert.deepEqual(await goneIn(other), [["Feed pump", false]]);
  for (const [asset, status] of [
    [at.press, 400],
    [at.pump, 200],
  ] as const) {
    const added = await at.call(at.planner, "POST", at.base, {
      id: randomUUID(),
      ...rule("Another", asset),
    });
    assert.equal(added.status, status, added.text);
  }
});

test("its own events leave the preview, and what a rule did there leaves the list but not the count, the rows or the trail", async () => {
  const at = await plant();
  await at.change(at.press, "Coil press 2");
  await at.change(at.pump, "Feed pump 2");
  await at.runChanges(at.press, at.pump);
  const seen = async (...conditions: AutomationRuleInput["conditions"]) => {
    const { ids, unknown } = await at.previewed({ ...ANY_CHANGE, conditions });
    assert.equal(unknown, 0);
    return ids;
  };
  const first = await seen();
  assert.ok(first.has(at.press) && first.has(at.pump));
  assert.deepEqual(await at.did(at.any), [at.pump, at.press]);
  const count = async () =>
    (await at.list()).rules.find((r) => r.id === at.any)?.runs.week;
  const runs = await runsOn(at.press);
  assert.deepEqual([await count(), runs.length], [2, 1]);
  const trails = () =>
    Promise.all([
      readAuditTrail(h.pool, "asset", at.press),
      readAuditTrail(h.pool, "automation_rule", at.any),
      ...runs.map((run) =>
        readAuditTrail(h.pool, "automation_rule_run", run.id),
      ),
    ]);
  const before = await trails();

  await at.undo();
  assert.deepEqual(await seen(), new Set([at.pump]));
  assert.deepEqual(
    await seen({ kind: "asset", value: at.press }),
    new Set<string>(),
  );
  assert.deepEqual(await at.did(at.any), [at.pump]);
  assert.equal(await count(), 2);
  assert.deepEqual(await runsOn(at.press), runs);
  const [onPress, ...others] = await trails();
  assert.equal(onPress.pop()?.source, "import", "the undo itself, the last");
  assert.deepEqual([onPress, ...others], before);

  const { entries } = await at.read(
    h.admin,
    `/api/sites/${at.site}/audit?record=${at.press}`,
  );
  const [entry] = entries.filter(
    (e: { source: string }) => e.source === "Automation rule",
  );
  assert.deepEqual(
    [entry?.action, entry?.actorName, entry?.sourceBy.name, entry?.ruleId],
    [
      "Notice raised by rule “Line 3 breakdowns”",
      "Line 3 breakdowns",
      "Priya Sample",
      at.any,
    ],
  );
  const { text } = await at.call(
    h.admin,
    "POST",
    `/api/sites/${at.site}/audit/exports`,
    { record: at.press },
  );
  assert.match(text, /"Line 3 breakdowns","Rule by Priya Sample","Planner"/);
});

test("an event still waiting when the import is undone runs nothing, and one beside it runs", async () => {
  const at = await plant();
  await at.change(at.press, "Coil press 2");
  await at.change(at.pump, "Feed pump 2");
  await at.undo();
  assert.equal(await at.runChanges(at.press, at.pump), 2, "both are read");
  assert.deepEqual(await runsOn(at.press), []);
  assert.equal(await noticesOn(at.press), 0);
  assert.equal((await runsOn(at.pump)).length, 1);
  assert.equal(await noticesOn(at.pump), 1);
});

/** Holds back every writer of `table` until `count` sessions wait for a lock, then lets them all go on. */
async function holdingBack(
  table: string,
  sends: readonly (() => Promise<unknown>)[],
): Promise<unknown[]> {
  const client = await h.pool.connect();
  const sent: Promise<unknown>[] = [];
  try {
    await client.query("BEGIN");
    await client.query(`LOCK TABLE ${table} IN SHARE MODE`);
    for (const send of sends) {
      sent.push(send());
      const until = Date.now() + 10_000;
      for (let waiting = 0; waiting < sent.length; ) {
        assert.ok(Date.now() < until, `${sent.length} calls should wait`);
        const { rows } = await h.pool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        waiting = rows[0]?.n ?? 0;
      }
    }
  } finally {
    await client.query("COMMIT");
    client.release();
  }
  return Promise.all(sent);
}

test("a run and an undo at the same moment take turns, whichever is first", async () => {
  for (const [first, table, runs] of [
    ["undo", "import_batch_kept", 0],
    ["run", "automation_rule_run", 1],
  ] as const) {
    const at = await plant();
    await at.change(at.press, "Coil press 2");
    const undo = await at.imports.readyToUndo(at.batch);
    const run = () => at.runChanges(at.press);
    await holdingBack(table, first === "undo" ? [undo, run] : [run, undo]);
    assert.equal((await stateOf(at.press)).undone, true, first);
    assert.equal((await runsOn(at.press)).length, runs, first);
    assert.equal(await noticesOn(at.press), runs, first);
    assert.deepEqual(await at.did(at.any), [], first);
  }
});

test("a notice raised before the undo reaches no inbox or phone, and one already there opens nothing", async () => {
  const at = await plant();
  const inbox = createNotificationsService({ pool: h.appPool });
  const { token } = await h.signIn(at.tech);
  const registered = await at.call(
    h.bearer(token),
    "POST",
    "/api/push/device",
    { platform: "ios", token: "apns-token-0123456789abcdef" },
  );
  assert.equal(registered.status, 200, registered.text);
  const sending = () =>
    dispatchEvents(h.appPool, { enqueuePush: h.push.enqueue });
  const recordsIn = async () => {
    const list = await inbox.list(at.tech, "all", null, at.site);
    assert.ok("notifications" in list);
    return list.notifications.map((n) => n.record_id);
  };
  await sending();
  await at.change(at.press, "Coil press 2");
  await at.change(at.pump, "Feed pump 2");
  await at.runChanges(at.press, at.pump);
  const sent = await sending();
  assert.deepEqual(await recordsIn(), [at.pump, at.press]);
  const onPress = sent.find((n) => n.record_id === at.press);
  const onPump = sent.find((n) => n.record_id === at.pump);
  assert.ok(onPress && onPump);

  // Raised, and not yet sent to anyone.
  await at.addOn(
    at.planner,
    at.site,
    at.rule({
      ...ANY_CHANGE,
      name: "Tells a Manager",
      actions: [{ kind: "notify", people: [], roles: ["Manager"], crews: [] }],
    }),
  );
  const manager = (await at.member("Mona Manager", "Manager")).person;
  await at.change(at.press, "Coil press 3");
  await at.change(at.pump, "Feed pump 3");
  await at.runChanges(at.press, at.pump);

  await at.undo();
  assert.deepEqual(
    (await sending())
      .filter((n) => n.person_id === manager)
      .map((n) => n.record_id),
    [at.pump],
  );
  const { rows: told } = await h.pool.query(
    "SELECT record_id FROM notification WHERE person_id = $1",
    [manager],
  );
  assert.deepEqual(told, [{ record_id: at.pump }]);

  assert.deepEqual(await recordsIn(), [at.pump]);
  assert.equal(await inbox.get(at.tech, onPress.notification_id), null);
  const opened = await inbox.get(at.tech, onPump.notification_id);
  assert.ok(opened && "record_id" in opened);
  await h.push.dispatchReady();
  const { rows: wakes } = await h.pool.query(
    `SELECT n.record_id, w.sent_at IS NOT NULL AS sent
     FROM push_wake w JOIN notification n ON n.id = w.notification_id
     WHERE w.person_id = $1 AND n.site_id = $2 ORDER BY sent`,
    [at.tech, at.site],
  );
  assert.deepEqual(wakes, [
    { record_id: at.press, sent: false },
    { record_id: at.pump, sent: true },
  ]);
});

test("brought in again, a kept asset stays out and a removed one comes back as a new asset", async () => {
  const at = await plant();
  await at.undo();
  const again = await at.imports.bringIn(FILE);
  assert.equal(
    again.outcomes.find((o) => o.source_id === "A1")?.reason?.code,
    "kept_undone",
  );
  const fan = importedAs(again, "A3");
  assert.notEqual(fan, at.fan);
  assert.deepEqual(
    ((await at.list()).choices?.asset ?? []).map((c) => c.id).sort(),
    [at.pump, fan].sort(),
  );
  await at.change(fan, "Quench fan 2");
  await at.runChanges(fan);
  assert.deepEqual(await at.did(at.any), [fan]);
  assert.deepEqual((await at.previewed(ANY_CHANGE)).ids, new Set([fan]));
});

test("a kept asset that is brought back is offered, previewed, listed and run again", async () => {
  const at = await plant();
  const naming = at.rule({
    ...ANY_CHANGE,
    name: "Press",
    conditions: [{ kind: "asset", value: at.press }],
  });
  const named = await at.addOn(at.planner, at.site, naming);
  await at.change(at.press, "Coil press 2");
  await at.runChanges(at.press);
  await at.undo();
  assert.deepEqual(await at.did(named), []);

  // No import does this yet: bringing a kept record back waits for refresh.
  await at.edit("asset", at.press, { undone_at: null });
  const { rules, choices } = await at.list();
  assert.ok(choices?.asset?.some((choice) => choice.id === at.press));
  assert.deepEqual(
    rules.find((r) => r.id === named)?.refs.map((ref) => ref.gone),
    [false, false],
  );
  assert.deepEqual((await at.previewed(naming)).ids, new Set([at.press]));
  assert.deepEqual(await at.did(named), [at.press]);
  await at.change(at.press, "Coil press 3");
  await at.runChanges(at.press);
  assert.ok((await at.did(named)).length > 1);
});
