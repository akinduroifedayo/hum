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
import type { DeliverySend } from "../src/delivery-log.ts";
import { createNotificationsService } from "../src/notification-inbox.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { automationPlant } from "./automation-plant.ts";
import { importedAs, importSteps } from "./import-steps.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/**
 * What rules make of an asset or a location whose import was undone (#1478,
 * #1494). The undo removes what it can. It keeps a Retired asset, and the
 * asset and location of the same import that it sits under, all hidden. The
 * asset above is still in service, so only the undo can be what takes it away
 * here.
 */

let h: SyncHarness;

before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

const FILE =
  "A1,Coil press,Line 3,\nA2,Coil pump,Line 3,Coil press\nA3,Quench fan,Line 3,\n";
/** `FILE`, with a location that the undo keeps because `Old lathe` is Retired in it. */
const BOTH = {
  location: "H1,Press hall,\n",
  asset: `${FILE}A4,Old lathe,Press hall,\n`,
};
const PLACES = "L1,Paint bay,\nL2,Paint booth,Paint bay\n";
type Watched = Pick<AutomationRuleInput, "event" | "conditions">;
const ANY_CHANGE: Watched = { event: "asset_changed", conditions: [] };
const ANY_PLACE: Watched = { event: "location_changed", conditions: [] };

/**
 * A plant with a rule on any changed asset and one on any changed location,
 * and two imports. Their undo keeps `press` and `hall`, and removes `fan` and
 * `bay`.
 * `pump` and `line` were never imported.
 */
async function plant() {
  const at = await automationPlant(h);
  const imports = await importSteps(h, at.site);
  const places = await imports.bringIn(PLACES, "location");
  const batch = await imports.bringInBoth(BOTH);
  const press = importedAs(batch, "A1");
  const fan = importedAs(batch, "A3");
  const bay = importedAs(places, "L1");
  const hall = importedAs(batch, "H1");
  await imports.retire(importedAs(batch, "A2"));
  await imports.retire(importedAs(batch, "A4"));
  const base = `/api/sites/${at.site}/automation-rules`;
  const tableOf = (id: string) =>
    [bay, hall, at.line].includes(id) ? "location" : "asset";
  return {
    ...at,
    base,
    imports,
    places,
    batch,
    press,
    fan,
    bay,
    hall,
    /** What the undo removed or keeps hidden. */
    gone: [press, fan, hall, bay],
    tableOf,
    change: (id: string, name: string) =>
      at.edit(tableOf(id), id, { name }, at.planner),
    any: await at.addOn(at.planner, at.site, at.rule(ANY_CHANGE)),
    anyPlace: await at.addOn(
      at.planner,
      at.site,
      at.rule({ ...ANY_PLACE, name: "Any location" }),
    ),
    /** Hands the engine the latest change of each. Returns how many it read. */
    async runChanges(...records: string[]) {
      let read = 0;
      for (const id of records)
        read += await at.run([id], `${tableOf(id)}_changed`);
      return read;
    },
    async undo() {
      await imports.undo(batch);
      await imports.undo(places);
      const inService = { state: "in_service" };
      assert.deepEqual(await stateOf("asset", press), {
        ...inService,
        undone: true,
        removed: false,
      });
      assert.deepEqual(await stateOf("asset", fan), {
        ...inService,
        undone: false,
        removed: true,
      });
      assert.deepEqual(await stateOf("location", bay), {
        undone: false,
        removed: true,
      });
      assert.deepEqual(await stateOf("location", hall), {
        undone: true,
        removed: false,
      });
    },
    list: async () => parseAutomationRules(await at.read(at.planner, base)),
    async previewed({ event, conditions }: Watched) {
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

const stateOf = async (table: "asset" | "location", id: string) =>
  (
    await h.pool.query(
      `SELECT deleted_at IS NOT NULL AS removed
              , undone_at IS NOT NULL AS undone ${table === "asset" ? ", state" : ""}
       FROM ${table} WHERE id = $1`,
      [id],
    )
  ).rows[0];
const runsOn = async (record: string) =>
  (
    await h.pool.query(
      "SELECT * FROM automation_rule_run WHERE record_id = $1",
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

test("an asset or location an undo took is no choice, a rule that names it says it is gone, and one beside it stays", async () => {
  const at = await plant();
  const rule = (name: string, id: string) =>
    at.rule({
      ...(at.tableOf(id) === "asset" ? ANY_CHANGE : ANY_PLACE),
      name,
      conditions: [{ kind: at.tableOf(id), value: id }],
    });
  const naming = new Map<string, string>();
  for (const id of [...at.gone, at.pump, at.line])
    naming.set(id, await at.addOn(at.planner, at.site, rule(`On ${id}`, id)));
  const choices = async () => {
    const { choices } = await at.list();
    return [...(choices?.asset ?? []), ...(choices?.location ?? [])]
      .map((choice) => choice.id)
      .filter((id) => id !== importedAs(at.places, "L2"))
      .sort();
  };
  const goneIn = async (id: string) =>
    (await at.list()).rules
      .find((r) => r.id === naming.get(id))
      ?.refs.filter((ref) => ref.kind === at.tableOf(id))
      .map((ref) => [ref.name, ref.gone]);
  assert.deepEqual(await choices(), [...at.gone, at.pump, at.line].sort());
  assert.deepEqual(await goneIn(at.press), [["Coil press", false]]);
  assert.deepEqual(await goneIn(at.fan), [["Quench fan", false]]);
  assert.deepEqual(await goneIn(at.bay), [["Paint bay", false]]);
  assert.deepEqual(await goneIn(at.hall), [["Press hall", false]]);

  await at.undo();
  assert.deepEqual(await choices(), [at.pump, at.line].sort());
  assert.deepEqual(await goneIn(at.press), [["Coil press", true]]);
  assert.deepEqual(await goneIn(at.fan), [["Quench fan", true]]);
  assert.deepEqual(await goneIn(at.bay), [["Paint bay", true]]);
  assert.deepEqual(await goneIn(at.hall), [["Press hall", true]]);
  assert.deepEqual(await goneIn(at.pump), [["Feed pump", false]]);
  assert.deepEqual(await goneIn(at.line), [["Line 3", false]]);
  for (const [id, status] of [
    [at.press, 400],
    [at.fan, 400],
    [at.bay, 400],
    [at.hall, 400],
    [at.pump, 200],
    [at.line, 200],
  ] as const) {
    const added = await at.call(at.planner, "POST", at.base, {
      id: randomUUID(),
      ...rule("Another", id),
    });
    assert.equal(added.status, status, added.text);
  }
});

test("its own events leave the preview, and what a rule did there leaves the list but not the count, the rows or the trail", async () => {
  const at = await plant();
  const { gone } = at;
  const all = [...gone, at.pump, at.line];
  for (const id of all) await at.change(id, "Changed once");
  await at.runChanges(...all);
  const seen = async (rule: Watched) => {
    const { ids, unknown } = await at.previewed(rule);
    assert.equal(unknown, 0);
    return ids;
  };
  const only = (id: string): Watched => ({
    ...(at.tableOf(id) === "asset" ? ANY_CHANGE : ANY_PLACE),
    conditions: [{ kind: at.tableOf(id), value: id }],
  });
  const first = new Set([
    ...(await seen(ANY_CHANGE)),
    ...(await seen(ANY_PLACE)),
  ]);
  for (const id of all) assert.ok(first.has(id));
  assert.deepEqual(await at.did(at.any), [at.pump, at.fan, at.press]);
  assert.deepEqual(await at.did(at.anyPlace), [at.line, at.bay, at.hall]);
  const counts = async () => {
    const { rules } = await at.list();
    return [at.any, at.anyPlace].map(
      (id) => rules.find((r) => r.id === id)?.runs.week,
    );
  };
  const runs = (await Promise.all(gone.map(runsOn))).flat();
  assert.deepEqual([await counts(), runs.length], [[3, 3], 4]);
  const kept = () =>
    Promise.all([
      readAuditTrail(h.pool, "automation_rule", at.any),
      readAuditTrail(h.pool, "automation_rule", at.anyPlace),
      ...runs.map((run) =>
        readAuditTrail(h.pool, "automation_rule_run", run.id),
      ),
    ]);
  const trailsOn = () =>
    Promise.all(gone.map((id) => readAuditTrail(h.pool, at.tableOf(id), id)));
  const before = [await kept(), await trailsOn()];

  await at.undo();
  assert.deepEqual(await seen(ANY_CHANGE), new Set([at.pump]));
  assert.deepEqual(await seen(ANY_PLACE), new Set([at.line]));
  for (const id of gone)
    assert.deepEqual(await seen(only(id)), new Set<string>());
  assert.deepEqual(await at.did(at.any), [at.pump]);
  assert.deepEqual(await at.did(at.anyPlace), [at.line]);
  assert.deepEqual(await counts(), [3, 3]);
  assert.deepEqual((await Promise.all(gone.map(runsOn))).flat(), runs);
  const onGone = await trailsOn();
  for (const trail of onGone)
    assert.equal(trail.pop()?.source, "import", "the undo itself, the last");
  assert.deepEqual([await kept(), onGone], before);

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

test("an event still waiting when the import is undone runs nothing, and one beside it runs, on a Retired asset too", async () => {
  const at = await plant();
  const scrapped = await at.make("asset", {
    site_id: at.site,
    name: "Old fan",
    location_id: at.line,
  });
  const { gone } = at;
  const here = [at.pump, at.line, scrapped];
  for (const id of [...gone, ...here]) await at.change(id, "Changed once");
  await at.imports.retire(scrapped);
  assert.equal((await stateOf("asset", scrapped)).state, "retired");
  await at.undo();
  assert.equal(await at.runChanges(...gone, ...here), 7, "all are read");
  for (const id of gone) {
    assert.deepEqual(await runsOn(id), []);
    assert.equal(await noticesOn(id), 0);
  }
  for (const id of here) {
    assert.equal((await runsOn(id)).length, 1);
    assert.equal(await noticesOn(id), 1);
  }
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

for (const which of ["press", "fan", "hall", "bay"] as const)
  test(`a run and an undo at the same moment take turns, whichever is first: ${which}`, async () => {
    for (const [first, table, runs] of [
      ["undo", "import_batch_kept", 0],
      ["run", "automation_rule_run", 1],
    ] as const) {
      const at = await plant();
      const id = at[which];
      await at.change(id, "Changed once");
      // Only the latest import can be undone.
      if (which === "bay") await at.imports.undo(at.batch);
      const undo = await at.imports.readyToUndo(
        which === "bay" ? at.places : at.batch,
      );
      const run = () => at.runChanges(id);
      await holdingBack(table, first === "undo" ? [undo, run] : [run, undo]);
      const after = await stateOf(at.tableOf(id), id);
      const kept = which === "press" || which === "hall";
      assert.equal(kept ? after.undone : after.removed, true);
      assert.equal((await runsOn(id)).length, runs, first);
      assert.equal(await noticesOn(id), runs, first);
      const rule = at.tableOf(id) === "location" ? at.anyPlace : at.any;
      assert.deepEqual(await at.did(rule), [], first);
    }
  });

test("a notice raised before the undo reaches no inbox or phone, and one already there opens nothing", async () => {
  const at = await plant();
  const { gone } = at;
  const here = [at.pump, at.line];
  const changeAll = async (name: string) => {
    for (const id of [...gone, ...here]) await at.change(id, name);
    await at.runChanges(...gone, ...here);
  };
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
    return list.notifications.map((n) => n.record_id).sort();
  };
  await sending();
  await changeAll("Changed once");
  const sent = await sending();
  assert.deepEqual(await recordsIn(), [...gone, ...here].sort());

  // Raised, and not yet sent to anyone.
  for (const rule of [ANY_CHANGE, ANY_PLACE])
    await at.addOn(
      at.planner,
      at.site,
      at.rule({
        ...rule,
        name: `Tells a Manager: ${rule.event}`,
        actions: [
          { kind: "notify", people: [], roles: ["Manager"], crews: [] },
        ],
      }),
    );
  const manager = (await at.member("Mona Manager", "Manager")).person;
  await changeAll("Changed twice");

  await at.undo();
  assert.deepEqual(
    (await sending())
      .filter((n) => n.person_id === manager)
      .map((n) => n.record_id)
      .sort(),
    [...here].sort(),
  );
  const { rows: told } = await h.pool.query(
    "SELECT record_id FROM notification WHERE person_id = $1 ORDER BY record_id",
    [manager],
  );
  assert.deepEqual(
    told.map((n) => n.record_id),
    [...here].sort(),
  );

  assert.deepEqual(await recordsIn(), [...here].sort());
  for (const id of [...gone, ...here]) {
    const notice = sent.find((n) => n.record_id === id);
    assert.ok(notice);
    const opened = await inbox.get(at.tech, notice.notification_id);
    if (gone.includes(id)) assert.equal(opened, null);
    else assert.ok(opened && "record_id" in opened);
  }
  await h.push.dispatchReady();
  const { rows: wakes } = await h.pool.query(
    `SELECT n.record_id, w.sent_at IS NOT NULL AS sent
     FROM push_wake w JOIN notification n ON n.id = w.notification_id
     WHERE w.person_id = $1 AND n.site_id = $2`,
    [at.tech, at.site],
  );
  assert.deepEqual(
    new Map(wakes.map((w) => [w.record_id, w.sent])),
    new Map([...gone, ...here].map((id) => [id, here.includes(id)])),
  );
});

test("the delivery log keeps the name of a kept asset, as of a removed one, and links to neither", async () => {
  const at = await plant();
  const { token } = await h.signIn(at.tech);
  const registered = await at.call(
    h.bearer(token),
    "POST",
    "/api/push/device",
    { platform: "ios", token: "apns-token-abcdef0123456789" },
  );
  assert.equal(registered.status, 200, registered.text);
  const assets = [at.press, at.fan, at.pump];
  for (const id of assets) await at.change(id, "Changed once");
  await at.runChanges(...assets);
  await dispatchEvents(h.appPool, { enqueuePush: h.push.enqueue });
  await h.push.dispatchReady();
  const { rows: codes } = await h.pool.query<{ code: string }>(
    "SELECT code FROM asset WHERE id = ANY($1::uuid[]) ORDER BY array_position($1::uuid[], id)",
    [assets],
  );
  const links = async () => {
    const log = await at.read(h.admin, `/api/sites/${at.site}/delivery-log`);
    const linked = new Map(
      log.entries.flatMap(({ record }: { record: DeliverySend["record"] }) =>
        record ? [[record.code, record.target?.id ?? null]] : [],
      ),
    );
    return codes.map(({ code }) => linked.get(code));
  };
  assert.deepEqual(await links(), assets);
  await at.undo();
  assert.deepEqual(await links(), [null, null, at.pump]);
});

test("brought in again, a kept asset is back, a removed one is a new asset, and neither runs a rule until someone changes it", async () => {
  const at = await plant();
  await at.undo();
  const again = await at.imports.bringIn(FILE);
  assert.equal(importedAs(again, "A1"), at.press);
  assert.deepEqual(await stateOf("asset", at.press), {
    state: "in_service",
    undone: false,
    removed: false,
  });
  const fan = importedAs(again, "A3");
  assert.notEqual(fan, at.fan);
  assert.deepEqual(
    ((await at.list()).choices?.asset ?? []).map((c) => c.id).sort(),
    [at.press, at.pump, fan].sort(),
  );
  const { rows: raised } = await h.pool.query(
    "SELECT kind FROM hum_event WHERE record_id = ANY($1::uuid[]) AND kind = 'asset_changed'",
    [[at.press, fan]],
  );
  assert.deepEqual(raised, [], "the import is quiet");
  await at.change(fan, "Quench fan 2");
  await at.runChanges(fan);
  assert.deepEqual(await at.did(at.any), [fan]);
  // `A2` was retired before the undo, by a person, and is back too.
  assert.deepEqual(
    (await at.previewed(ANY_CHANGE)).ids,
    new Set([fan, importedAs(again, "A2")]),
  );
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

  const again = await at.imports.bringIn(FILE);
  assert.equal(importedAs(again, "A1"), at.press);
  assert.equal((await stateOf("asset", at.press)).undone, false);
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
