import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it, type TestContext } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { type AutomationRuleInput, siteToday } from "@hum/session";
import type { Pool } from "pg";
import { createAuthService } from "../src/auth.ts";
import {
  AUTOMATION_READER,
  runAutomationRules,
} from "../src/automation-engine.ts";
import { createAutomationRulesService } from "../src/automation-rules.ts";
import { emitEvent } from "../src/events.ts";
import { settleLateReading } from "../src/meters.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { hashPassword } from "../src/passwords.ts";
import { createPeopleService } from "../src/people.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { closeRestoredList, restoredList } from "../src/restored-list.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import { automationSteps } from "./automation-steps.ts";
import { restoreDatabase } from "./restore-db.ts";
import { fixture, limits, server } from "./restore-fixture.ts";
import { PASSWORD, type SyncHarness } from "./sync-harness.ts";

// Automation rules through the restore itself (#1487) and its list of what is
// left (Import, export and restore rule 31). The rules' own part is in
// automation-rule-restore-1494.test.ts.

let dir: string;
let source: string;
const was = {
  admin: "",
  planner: "",
  mill: "",
  yard: "",
  gone: "",
  on: "",
  fresh: "",
  paused: "",
  tells: "",
  tech: "",
  invited: "",
  guest: "",
  demoted: "",
  removed: "",
  ended: "",
  heldTold: "",
  heldOwed: "",
};

const rule = (name: string, tells: string): AutomationRuleInput => ({
  name,
  event: "work_order_created",
  conditions: [{ kind: "work_type", value: "breakdown" }],
  actions: [{ kind: "notify", people: [tells], roles: [], crews: [] }],
});

const raise = (pool: Pool, by: string, site: string, title: string) =>
  withActor(pool, by, async (tx) => {
    const { rows } = await tx.client.query<{ id: string }>(
      "SELECT id FROM location WHERE site_id = $1 AND deleted_at IS NULL LIMIT 1",
      [site],
    );
    const order = await insertWorkOrder(tx, by, site, {
      asset_id: null,
      location_id: rows[0]?.id ?? assert.fail("no location"),
      title,
      work_type: "breakdown",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
    });
    return order.id;
  });

const removeRule = async (pool: Pool, by: string, site: string, id: string) => {
  const rules = createAutomationRulesService({ pool });
  const listed = await rules.list(by, site);
  assert.ok("rules" in listed);
  const version = listed.rules.find((r) => r.id === id)?.version;
  const answer = await rules.remove(by, site, id, { version });
  assert.ok(!answer || !("error" in answer), JSON.stringify(answer));
};

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "hum-rules-back-"));
  source = join(dir, "export.zip");
  await fixture(source, async (pool, admin, mill, _local, h) => {
    const steps = automationSteps(pool, pool);
    const yard = (await h.createSite("Alder Yard", [])).id;
    const gone = (await h.createSite("Gone Yard", [])).id;
    const planner = await h.person("Priya Sample");
    for (const site_id of [mill, yard, gone])
      await withActor(pool, admin, (tx) =>
        createRecord(tx, "site_member", {
          site_id,
          person_id: planner,
          roles: ["Planner"],
        }),
      );
    const on = await steps.addOn(planner, mill, rule("Breakdowns", planner));
    const fresh = await steps.add(planner, mill, rule("Never on", planner));
    const removed = await steps.add(planner, mill, rule("Removed", planner));
    await removeRule(pool, planner, mill, removed);
    const paused = await steps.addOn(admin, yard, rule("Paused", planner));
    await steps.pause(admin, yard, paused);
    await steps.addOn(admin, gone, rule("At a removed site", planner));
    // Left waiting for the engine when the export is made.
    await raise(pool, admin, mill, "Before the export");
    await withActor(pool, admin, (tx) =>
      tx.client.query("UPDATE site SET deleted_at = now() WHERE id = $1", [
        gone,
      ]),
    );
    const people = await seedPeople(pool, admin, mill, h);
    const tells = await steps.add(planner, mill, {
      ...rule("Tells people", planner),
      actions: [
        {
          kind: "notify",
          people: [people.tech, people.demoted, people.removed, people.ended],
          roles: [],
          crews: [],
        },
      ],
    });
    await loseAccess(pool, admin, people);
    Object.assign(was, { admin, planner, mill, yard, gone, on, fresh, paused });
    Object.assign(was, { tells, ...people });
    Object.assign(was, await holdReadings(pool, admin, mill));
  });
});
after(() => rm(dir, { recursive: true, force: true }));

/** Two readings that wait for a review: an older Hum told of one as it was held, and this one still owes the other. */
const holdReadings = (pool: Pool, by: string, site_id: string) =>
  withActor(pool, by, async (tx) => {
    const location = await createRecord(tx, "location", {
      site_id,
      name: "Press hall",
    });
    const { id: asset_id } = await createRecord(tx, "asset", {
      site_id,
      location_id: location.id,
      name: "Sample Press",
    });
    const meter = await createRecord(tx, "meter", {
      site_id,
      asset_id,
      name: "Cycles",
      kind: "counter",
      unit: "cycles",
    });
    const hold = async (value: number, recorded_owed: true | null) =>
      (
        await createRecord(tx, "meter_reading", {
          id: randomUUID(),
          site_id,
          meter_id: meter.id,
          value,
          source: "typed",
          recorded_at: new Date(Date.now() - 3_600_000 + value),
          held: true,
          recorded_owed,
        })
      ).id as string;
    const heldTold = await hold(10, null);
    await emitEvent(tx, {
      kind: "meter_reading_recorded",
      siteId: site_id,
      recordId: heldTold,
    });
    return { heldTold, heldOwed: await hold(11, true) };
  });

type People = Record<
  "tech" | "invited" | "guest" | "demoted" | "removed" | "ended",
  string
>;

const ok = <T extends object>(answer: T): Exclude<T, { error: unknown }> => {
  assert.ok(!("error" in answer), JSON.stringify(answer));
  return answer as Exclude<T, { error: unknown }>;
};

/** Technicians at the site, one of them only invited, and a contractor guest who has signed in. */
async function seedPeople(
  pool: Pool,
  admin: string,
  site_id: string,
  h: SyncHarness,
): Promise<People> {
  const service = createPeopleService({
    pool,
    auth: createAuthService({ pool }),
  });
  const invited = ok(
    await service.add(admin, {
      name: "Ivy Sample",
      email: "ivy.sample@example.test",
      company_role: null,
      sites: [{ site_id, roles: ["Technician"] }],
    }),
  );
  const guest = ok(
    await service.inviteGuest(admin, site_id, {
      name: "Gus Sample",
      email: "gus.sample@example.test",
      ends_on: "2099-01-01",
    }),
  );
  const { token } = guest.link;
  assert.ok((await service.useLink(token, PASSWORD, "phone", "one")).ok);
  const technician = async (name: string) => {
    const person_id = await h.person(name);
    await withActor(pool, admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id,
        person_id,
        roles: ["Technician"],
      }),
    );
    return person_id;
  };
  return {
    tech: await technician("Tess Sample"),
    demoted: await technician("Dee Sample"),
    removed: await technician("Rae Sample"),
    ended: await technician("Eli Sample"),
    invited: invited.person.id,
    guest: guest.guest.id,
  };
}

/** What each lost before the export: a role with an inbox, the site, or all access. */
const loseAccess = (pool: Pool, admin: string, people: People) =>
  withActor(pool, admin, async (tx) => {
    await tx.client.query(
      "UPDATE site_member SET roles = '{Requester}' WHERE person_id = $1",
      [people.demoted],
    );
    await tx.client.query(
      "UPDATE site_member SET deleted_at = now() WHERE person_id = $1",
      [people.removed],
    );
    await updateRecord(tx, "person", people.ended, {
      access_ended_at: new Date(),
      access_ended_by: admin,
    });
  });

/** The export, restored into an empty Hum. */
async function restoredHum(t: TestContext) {
  const h = await restoreDatabase();
  const client = await h.owner.connect();
  t.after(async () => {
    client.release();
    await h.close();
  });
  const check = await checkRestore(source, server, limits);
  assert.ok(check.ok, JSON.stringify(check));
  const restoreId = randomUUID();
  const result = await loadRestore({
    client,
    check,
    admin: {
      personId: was.admin,
      passwordHash: await hashPassword("Glintmill red pin 2026!"),
    },
    restoreId,
  });
  assert.ok(result.ok, JSON.stringify(result));
  return { h, restoreId };
}

it("brings every rule back off, counts them until they are settled, and runs none for what came before", async (t) => {
  const { h, restoreId } = await restoredHum(t);
  const { admin, planner, mill, yard } = was;
  const rules = createAutomationRulesService({ pool: h.app });
  const steps = automationSteps(h.app, h.owner);
  const left = async () => {
    const list = await restoredList(h.app);
    return list && [list.remaining.automations, list.sites.automations];
  };
  const runs = async () =>
    (
      await h.owner.query<{ id: string }>(
        "SELECT rule_id AS id FROM automation_rule_run",
      )
    ).rows.map((row) => row.id);

  // Not the removed one, nor the one at a removed site.
  const codes = await h.owner.query<{ id: string }>(
    "SELECT id FROM site WHERE id = ANY($1) ORDER BY code, id",
    [[mill, yard]],
  );
  assert.deepEqual(await left(), [4, codes.rows.map((s) => s.id)]);

  // Each rule's own list agrees, and dates it by the restore's own entry.
  const zone = await h.owner.query<{ time_zone: string }>(
    "SELECT time_zone FROM site WHERE id = $1",
    [mill],
  );
  const today = siteToday(new Date(), zone.rows[0]?.time_zone ?? "UTC");
  for (const site of [mill, yard])
    for (const { state } of await steps.rules(admin, site))
      assert.deepEqual(state, { kind: "restored", at: today });

  // The engine is registered, was handed no old event, and starts nothing.
  const { rows: readers } = await h.owner.query(
    "SELECT name FROM hum_event_reader",
  );
  assert.deepEqual(readers, [{ name: AUTOMATION_READER }]);
  assert.equal(await runAutomationRules(h.app), 0);
  const early = await raise(h.app, admin, mill, "While the rules are off");
  assert.ok((await runAutomationRules(h.app)) > 0);
  assert.deepEqual(await runs(), []);

  // Only an Admin switches one on; then it runs for new events alone.
  const held = (await steps.rules(planner, mill)).find((r) => r.id === was.on);
  assert.ok(held);
  const preview = await rules.preview(planner, mill, held);
  assert.ok("key" in preview);
  const ask = { version: held.version, preview_key: preview.key };
  assert.deepEqual(await rules.switchOn(planner, mill, was.on, ask), {
    error: "admin_only",
  });
  await steps.switchOn(admin, mill, was.on);
  assert.equal((await left())?.[0], 3);
  await raise(h.app, admin, mill, "After it is on");
  assert.ok((await runAutomationRules(h.app)) > 0);
  assert.deepEqual(await runs(), [was.on]);
  const { rows: again } = await h.owner.query(
    `SELECT 1 FROM automation_rule_run WHERE record_id = $1`,
    [early],
  );
  assert.equal(again.length, 0);

  // Removing one settles it too, and a site with none left goes.
  await removeRule(h.app, admin, mill, was.fresh);
  await removeRule(h.app, admin, mill, was.tells);
  assert.deepEqual(await left(), [1, [yard]]);
  await steps.switchOn(admin, yard, was.paused);
  assert.equal((await restoredList(h.app))?.remaining.automations ?? 0, 0);

  assert.equal(await closeRestoredList(h.app, restoreId), true);
  assert.equal(await restoredList(h.app), null);
});

it("counts someone who only has to set a new password after a restore, and nobody who lost access", async (t) => {
  const { h } = await restoredHum(t);
  const { admin, planner, mill, tech } = was;
  const rules = createAutomationRulesService({ pool: h.app });
  const people = createPeopleService({
    pool: h.app,
    auth: createAuthService({ pool: h.app }),
  });
  const seen = async () => {
    const view = await rules.list(planner, mill);
    assert.ok("rules" in view && view.choices);
    const { refs } =
      view.rules.find((r) => r.id === was.tells) ?? assert.fail("no rule");
    return {
      gone: refs
        .filter((ref) => ref.gone)
        .map((ref) => ref.id)
        .sort(),
      name: refs.find((ref) => ref.id === tech)?.name,
      offered: new Set(view.choices.person.map((c) => c.id)),
    };
  };
  const { rows: without } = await h.owner.query(
    "SELECT 1 FROM login WHERE person_id = $1 AND password_hash IS NULL",
    [tech],
  );
  assert.equal(without.length, 1, "the restore took the password");

  const lost = [was.demoted, was.removed, was.ended].sort();
  const back = await seen();
  assert.deepEqual(back.gone, lost);
  assert.ok(back.offered.has(tech));
  for (const id of [...lost, was.invited, was.guest]) {
    assert.ok(!back.offered.has(id));
    assert.deepEqual(
      await rules.add(planner, mill, { id: randomUUID(), ...rule("No", id) }),
      { error: "invalid", field: "actions" },
    );
  }

  // Naming them gives them the notice their role already did, and no more.
  const steps = automationSteps(h.app, h.owner);
  await steps.addOn(admin, mill, rule("Tells Tess", tech));
  await raise(h.app, admin, mill, "After the restore");
  await runAutomationRules(h.app);
  await dispatchEvents(h.app);
  const told = await h.owner.query<{ id: string }>(
    "SELECT person_id AS id FROM notification WHERE kind = 'automation_rule_notice'",
  );
  assert.deepEqual(told.rows, [{ id: tech }]);

  // Their new password, and the name they give with it, change nothing else.
  const { link } = ok(await people.issueLink(admin, tech));
  assert.deepEqual((await seen()).gone, lost);
  const used = await people.useLink(
    link.token,
    "Winter grain mill 43!",
    "phone",
    "one",
    "Tess Renamed",
  );
  assert.ok(used.ok, JSON.stringify(used));
  const settled = await seen();
  assert.deepEqual(settled.gone, lost);
  assert.equal(settled.name, "Tess Renamed");

  ok(await people.endAccess(admin, tech));
  const later = await seen();
  assert.deepEqual(later.gone, [...lost, tech].sort());
  assert.ok(!later.offered.has(tech));
});

it("tells of a reading that was held through a restore once, when it is accepted (#1502, Event rule 2)", async (t) => {
  const { h } = await restoredHum(t);
  const { admin, mill, heldTold, heldOwed } = was;
  const told = async (id: string) =>
    (
      await h.owner.query<{ kind: string; value: unknown }>(
        `SELECT kind, changes -> 0 -> 'fields' -> 'value' AS value FROM hum_event
         WHERE record_id = $1 ORDER BY kind DESC`,
        [id],
      )
    ).rows;
  const kinds = async (id: string) => (await told(id)).map((e) => e.kind);
  assert.deepEqual(await kinds(heldTold), ["meter_reading_recorded"]);
  assert.deepEqual(await kinds(heldOwed), []);

  // The second time finds each accepted already.
  for (const id of [heldTold, heldOwed, heldTold, heldOwed])
    await withActor(h.app, admin, (tx) =>
      settleLateReading(tx, mill, id, null),
    );
  const both = ["meter_reading_recorded", "meter_reading_confirmed"];
  assert.deepEqual(await kinds(heldTold), both);
  assert.deepEqual(await kinds(heldOwed), both);
  assert.deepEqual((await told(heldOwed))[0]?.value, {
    before: null,
    after: 11,
  });
});
