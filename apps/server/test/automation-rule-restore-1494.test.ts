import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createRecord, migrate, migrationsDir, withActor } from "@hum/db";
import { freshDatabase } from "@hum/db/testing";
import type { AuditFilter, AutomationRuleInput, Role } from "@hum/session";
import type { Pool } from "pg";
import { createAuditService } from "../src/audit.ts";
import { createAuthService } from "../src/auth.ts";
import {
  createRuleDraftProofs,
  createRuleDrafts,
} from "../src/automation-draft.ts";
import { createAutomationRulesService } from "../src/automation-rules.ts";
import { writePackage } from "../src/full-export-build.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { createPeopleService } from "../src/people.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import { automationPlant } from "./automation-plant.ts";
import { automationSteps } from "./automation-steps.ts";
import { unpack } from "./full-export-package.ts";
import { startServer } from "./server-process.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/** Automation rules through a full export and a restore (#1494, Import, export and restore rules 29 and 31). */

type Package = ReturnType<typeof unpack>;
type Steps = ReturnType<typeof automationSteps>;

const STATES = ["New", "On", "Paused", "Too many runs", "Author gone"] as const;

let h: SyncHarness;
let source: Package;
let identity: string;
let site: string;
let hall: string;
let planner: string;
let manager: string;
let admin: string;
let tech: string;
const ids = new Map<string, string>();
const opened: { close: () => Promise<void> }[] = [];
const unpacked: Package[] = [];

const as = <T>(pool: Pool, fn: Parameters<typeof withActor<T>>[2]) =>
  withActor(pool, planner, fn);
const raise = async (pool: Pool, title: string) =>
  (
    await as(pool, (tx) =>
      insertWorkOrder(tx, planner, site, {
        asset_id: null,
        location_id: hall,
        title,
        work_type: "breakdown",
        sub_type_id: null,
        description: null,
        estimated_hours: null,
        urgency: "normal",
      }),
    )
  ).id;
const eventOf = async (pool: Pool, record: string) => {
  const { rows } = await pool.query<{ id: string }>(
    "SELECT id FROM hum_event WHERE record_id = $1 AND kind = 'work_order_created'",
    [record],
  );
  return rows[0]?.id ?? assert.fail("no event");
};
const runs = async (pool: Pool) =>
  (
    await pool.query<{ rule: string; event: string }>(
      "SELECT rule_id AS rule, event_id AS event FROM automation_rule_run",
    )
  ).rows;
const identityOf = async (pool: Pool) => {
  const { rows } = await pool.query<{ id: string }>(
    "SELECT id FROM sync_epoch",
  );
  return rows[0]?.id ?? assert.fail("no identity");
};
const idOf = (name: (typeof STATES)[number]) =>
  ids.get(name) ?? assert.fail(name);

async function exported(pool: Pool): Promise<Package> {
  const db = await pool.connect();
  const chunks: Uint8Array[] = [];
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await writePackage(
      {
        db,
        snapshotAt: new Date(),
        madeBy: admin,
        humVersion: "0.0.0",
        async progress() {},
      },
      new WritableStream({ write: (chunk) => void chunks.push(chunk) }),
    );
  } finally {
    await db.query("ROLLBACK");
    db.release();
  }
  const made = unpack(Buffer.concat(chunks));
  unpacked.push(made);
  return made;
}

/** The files of `made` that hold `id`: with dashes or without, in any letter case. */
const holding = (made: Package, id: string) =>
  made.paths.filter((name) =>
    made
      .read(name)
      .toString("latin1")
      .toLowerCase()
      .replaceAll("-", "")
      .includes(id.replaceAll("-", "").toLowerCase()),
  );

/**
 * Loads a package in the order the restore (#1487) does, in one transaction:
 * every row as it is with ordinary triggers off, the sequences past the rows,
 * the entry that says when, on `day`, then a new identity. `reads` are the
 * engine's marks from the old database, which a package leaves out and a copy
 * of the whole database has.
 */
async function restored(
  made: Package,
  reads: readonly object[] = [],
  day?: string,
) {
  const db = await freshDatabase();
  opened.push(db);
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    for (const table of Object.keys(made.about.records)) {
      const { rows } = await client.query<{ names: string }>(
        `SELECT string_agg(quote_ident(attname), ', ') AS names FROM pg_attribute
         WHERE attrelid = $1::regclass AND attnum > 0 AND NOT attisdropped
           AND attgenerated = ''`,
        [table],
      );
      await client.query(
        `INSERT INTO "${table}" (${rows[0]?.names}) OVERRIDING SYSTEM VALUE
         SELECT ${rows[0]?.names} FROM json_populate_recordset(NULL::"${table}", $1)`,
        [`[${made.lines(table).join(",")}]`],
      );
    }
    await client.query(
      `INSERT INTO hum_event_read
       SELECT * FROM json_populate_recordset(NULL::hum_event_read, $1)`,
      [JSON.stringify(reads)],
    );
    const { rows: stamped } = await client.query<{ name: string }>(
      `SELECT table_name AS name FROM information_schema.columns
       WHERE table_schema = 'public' AND column_name = 'sync_seq'`,
    );
    const highest = stamped.map(
      ({ name }) => `SELECT max(sync_seq) AS n FROM "${name}"`,
    );
    await client.query(
      `SELECT setval('hum_sync_seq', (SELECT max(n) + 1 FROM (${highest.join(" UNION ALL ")}) x), false),
              setval(pg_get_serial_sequence('audit_entry', 'id'),
                     (SELECT max(id) + 1 FROM audit_entry), false)`,
    );
    await client.query("SET LOCAL session_replication_role = origin");
    if (day) {
      await client.query("SET LOCAL hum.actor = 'system:restore'");
      await client.query(
        `INSERT INTO audit_entry (organisation_id, table_name, record_id, action,
           after_value, sync_seq, created_at, created_by)
         SELECT id, 'restore_completion', gen_random_uuid(), 'restore',
           '{"version": "0.0.0"}', nextval('hum_sync_seq'), $1, 'system:restore'
         FROM organisation`,
        [`${day}T12:00:00Z`],
      );
    }
    await client.query("UPDATE sync_epoch SET id = gen_random_uuid()");
    await client.query("COMMIT");
  } finally {
    client.release();
  }
  return db;
}

/** Every mark the engine has in the database the package came from, read or not. */
const marks = async () =>
  (
    await h.pool.query<{ read_at: Date | null }>(
      "SELECT * FROM hum_event_read WHERE reader = 'automation_rules'",
    )
  ).rows;
const waitingIn = async (pool: Pool) =>
  (await pool.query("SELECT 1 FROM hum_event_read WHERE read_at IS NULL"))
    .rowCount;

const statesIn = async (pool: Pool) =>
  (await rulesIn(pool)).map((rule) => [rule.name, rule.state.kind]);
const rulesIn = async (pool: Pool) => {
  const view = await createAutomationRulesService({ pool }).list(planner, site);
  return "error" in view ? assert.fail(view.error) : view.rules;
};

before(async () => {
  h = await startSyncHarness();
  identity = await identityOf(h.pool);
  const add = async (name: string, ...roles: Role[]) => {
    const person = await h.person(name);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: person,
        roles,
      }),
    );
    return person;
  };
  site = (await h.createSite("Example Mill", [])).id;
  planner = await add("Sample Planner", "Planner");
  manager = await add("Sample Manager", "Manager");
  admin = await add("Sample Admin", "Admin");
  tech = await add("Sample Technician", "Technician");

  hall = await as(h.pool, async (tx) => {
    const made = await createRecord(tx, "location", {
      site_id: site,
      name: "Hall",
    });
    return made.id;
  });

  const steps = automationSteps(h.appPool, h.pool);
  for (const name of STATES) {
    const rule: AutomationRuleInput = {
      name,
      event: "work_order_created",
      conditions: [{ kind: "work_type", value: "breakdown" }],
      actions: [{ kind: "notify", people: [tech], roles: [], crews: [] }],
    };
    ids.set(
      name,
      name === "New"
        ? await steps.add(planner, site, rule)
        : await steps.addOn(planner, site, rule),
    );
  }
  await steps.deliver([
    await eventOf(h.pool, await raise(h.appPool, "Belt torn")),
  ]);
  await steps.pause(planner, site, idOf("Paused"));
  for (const [name, hum_reason] of [
    ["Too many runs", "too_many_runs"],
    ["Author gone", "author_gone"],
  ] as const)
    await withActor(h.appPool, "system:automation", (tx) =>
      tx.client.query(
        `UPDATE automation_rule SET state = 'paused_by_hum', state_by = NULL,
           hum_reason = $2, state_at = now() WHERE id = $1`,
        [idOf(name), hum_reason],
      ),
    );
  // Waits for the engine when the package is made.
  await raise(h.appPool, "Seal leaks");
  source = await exported(h.pool);
});
after(async () => {
  for (const made of unpacked) made.remove();
  for (const db of opened) await db.close();
  await h?.close();
});

test("a package holds every rule, run and event whole, and nowhere the identity of the install that made it", async () => {
  assert.deepEqual(
    source
      .records("automation_rule")
      .map((r) => [r.name, r.state])
      .sort(),
    [
      ["Author gone", "paused_by_hum"],
      ["New", "new"],
      ["On", "on"],
      ["Paused", "paused"],
      ["Too many runs", "paused_by_hum"],
    ],
  );
  assert.equal(source.records("automation_rule_run").length, 4);
  const on = source.records("automation_rule").find((r) => r.name === "On");
  assert.ok(on.switch_id && on.previewed && Number(on.state_seq) > 0);
  const events = source
    .records("hum_event")
    .filter((e) => e.kind === "work_order_created");
  assert.deepEqual(events.map((e) => e.rules_on.length).sort(), [1, 4]);
  for (const event of events) {
    assert.ok(event.rules_on.includes(on.switch_id));
    assert.equal(event.facts.record.work_type, "breakdown");
  }
  const entries = source
    .records("audit_entry")
    .filter((e) => e.table_name === "automation_rule");
  assert.ok(entries.length >= 12);
  assert.ok(entries.every((e) => "state_seq" in e.after_value));

  assert.ok(holding(source, on.switch_id).length >= 3, "the search finds ids");
  assert.equal(await identityOf(h.pool), identity);
  assert.deepEqual(holding(source, identity), []);
});

test("after a restore every rule is off, only an Admin switches one on, and it runs for later events alone", async () => {
  const copied = await marks();
  const unread = copied.filter((mark) => mark.read_at === null).length;
  assert.ok(unread > 0);
  for (const reads of [[], copied]) {
    const db = await restored(source, reads);
    const off = STATES.map((name) => [name, "restored"]);
    assert.deepEqual(await statesIn(db.appPool), off);
    assert.deepEqual(
      (
        await db.pool.query("SELECT state FROM automation_rule ORDER BY name")
      ).rows.map((r) => r.state),
      ["paused_by_hum", "new", "on", "paused", "paused_by_hum"],
      "the row keeps what it said",
    );
    assert.equal(
      await waitingIn(db.pool),
      reads.length ? unread : 0,
      "loading an event hands it to no reader",
    );

    const before = await runs(db.pool);
    const steps: Steps = automationSteps(db.appPool, db.pool);
    const on = idOf("On");
    const { rows: old } = await db.pool.query<{ id: string }>(
      "SELECT id FROM hum_event ORDER BY created_at",
    );
    // Even one handed over by hand runs nothing.
    await db.pool.query(
      `INSERT INTO hum_event_read (event_id, reader, ready_at)
       SELECT id, 'automation_rules', now() FROM hum_event
       ON CONFLICT DO NOTHING`,
    );
    await steps.deliver(old.map((e) => e.id));

    for (const id of ids.values())
      await steps.edit(planner, site, id, { name: `Edited ${id.slice(0, 8)}` });
    await steps.edit(manager, site, on, { name: "On", conditions: [] });
    await steps.reorder(planner, site, [...ids.values()].reverse());
    assert.ok(
      (await rulesIn(db.appPool)).every((r) => r.state.kind === "restored"),
    );
    const early = await eventOf(db.pool, await raise(db.appPool, "Early"));
    await steps.deliver([early]);
    assert.deepEqual(await runs(db.pool), before);

    const rules = createAutomationRulesService({ pool: db.appPool });
    const rule = (await rulesIn(db.appPool)).find((r) => r.id === on);
    assert.ok(rule);
    const preview = await rules.preview(planner, site, rule);
    assert.ok("key" in preview);
    const asked = { version: rule.version, preview_key: preview.key };
    for (const by of [planner, manager])
      assert.deepEqual(await rules.switchOn(by, site, on, asked), {
        error: "admin_only",
      });
    assert.deepEqual(
      await rules.switchOn(admin, site, on, { version: rule.version }),
      { error: "preview_needed" },
    );
    await steps.switchOn(admin, site, on);
    assert.deepEqual(
      (await rulesIn(db.appPool))
        .filter((r) => r.state.kind !== "restored")
        .map((r) => [r.id, r.state.kind]),
      [[on, "on"]],
    );
    const late = await eventOf(db.pool, await raise(db.appPool, "Late"));
    await steps.deliver([...old.map((e) => e.id), early, late]);
    assert.deepEqual(
      (await runs(db.pool)).filter(
        (run) => !before.some((b) => b.event === run.event),
      ),
      [{ rule: on, event: late }],
    );
    await dispatchEvents(db.appPool);
    const told = await db.pool.query(
      `SELECT DISTINCT person_id FROM notification_item
       WHERE event_id IN (SELECT id FROM hum_event WHERE caused_by_rule = $1)`,
      [on],
    );
    assert.deepEqual(told.rows, [{ person_id: tech }]);

    const again = await exported(db.pool);
    assert.deepEqual(holding(again, await identityOf(db.pool)), []);
    const third = await restored(again);
    assert.ok(
      (await rulesIn(third.appPool)).every((r) => r.state.kind === "restored"),
    );
  }
});

test("a restored install's server leaves every rule off until an Admin switches each on, and runs nothing that came with it", async (t) => {
  const db = await restored(source, await marks());
  const before = await runs(db.pool);
  const server = startServer(db.appPool.options.connectionString ?? "");
  t.after(async () => {
    server.child.kill("SIGKILL");
    await server.exited;
  });
  await server.listening;
  const idle = async () => {
    for (const end = Date.now() + 20_000; await waitingIn(db.pool); ) {
      assert.ok(Date.now() < end, server.output().stderr);
      await delay(50);
    }
  };
  await idle();
  assert.deepEqual(await runs(db.pool), before);

  const { rows: old } = await db.pool.query(
    "SELECT id, version, state, hum_reason, state_seq FROM automation_rule ORDER BY id",
  );
  const people = createPeopleService({
    pool: db.appPool,
    auth: createAuthService({ pool: db.appPool }),
  });
  const moved = await people.changeRoles(admin, planner, {
    scope: "site",
    site_id: site,
    from: ["Planner"],
    roles: ["Technician"],
  });
  assert.ok(!("error" in moved), JSON.stringify(moved));
  const ended = await people.endAccess(admin, planner);
  assert.ok(!("error" in ended), JSON.stringify(ended));
  assert.deepEqual(
    (
      await db.pool.query(
        "SELECT id, version, state, hum_reason, state_seq FROM automation_rule ORDER BY id",
      )
    ).rows,
    old,
    "their author's access ending leaves them as they were",
  );
  assert.equal(
    (
      await db.pool.query(
        "SELECT 1 FROM hum_event WHERE kind = 'automation_rule_paused'",
      )
    ).rowCount,
    0,
  );

  const steps = automationSteps(db.appPool, db.pool);
  const waiting = new Set<string>(ids.values());
  for (const id of ids.values()) {
    assert.deepEqual(
      new Set(
        (await steps.rules(admin, site))
          .filter((r) => r.state.kind === "restored")
          .map((r) => r.id),
      ),
      waiting,
    );
    await steps.switchOn(admin, site, id);
    waiting.delete(id);
    // Unread again, so a rule just switched on meets every event that came.
    await db.pool.query(
      "UPDATE hum_event_read SET read_at = NULL, ready_at = now()",
    );
    await idle();
    assert.deepEqual(await runs(db.pool), before);
  }
  const late = await eventOf(db.pool, await raise(db.appPool, "Late"));
  await idle();
  assert.deepEqual(
    (await runs(db.pool))
      .filter((run) => !before.some((b) => b.event === run.event))
      .map((run) => `${run.event} ${run.rule}`)
      .sort(),
    [...ids.values()].map((id) => `${late} ${id}`).sort(),
  );
  assert.equal((await runs(db.pool)).length, before.length + STATES.length);
});

test("what rules did and what was done to them reads the same after a restore, with the names there were", async () => {
  const at = await automationPlant(h, "Second Mill");
  const reader = (await at.member("Mona Manager", "Manager")).person;
  const crew = await at.make("site_crew", { site_id: at.site, name: "Crew B" });
  const kept = await at.addOn(
    at.planner,
    at.site,
    at.rule({
      name: "Kept",
      actions: [
        { kind: "notify", people: [at.tech], roles: [], crews: [crew] },
      ],
    }),
  );
  const gone = await at.addOn(
    at.planner,
    at.site,
    at.rule({ name: "Removed" }),
  );
  const order = await at.raise();
  await at.run([order]);
  const rules = createAutomationRulesService({ pool: h.appPool });
  await at.change(at.planner, at.site, kept, { name: "Kept, renamed" });
  await at.edit("person", at.planner, { name: "Priya Renamed" });
  await at.remove("site_member", at.plannerRole);
  const removed = (await at.rules(reader, at.site)).find((r) => r.id === gone);
  assert.ok(removed);
  assert.ok("rules" in (await rules.remove(reader, at.site, gone, removed)));

  const told = async (pool: Pool) => {
    const audit = createAuditService({ pool });
    const page = async (filter: AuditFilter) => {
      const read = await audit.page(reader, at.site, filter);
      return "error" in read ? assert.fail(read.error) : read.entries;
    };
    const service = createAutomationRulesService({ pool });
    const view = await service.list(reader, at.site);
    assert.ok("rules" in view);
    return {
      rules: view.rules.map(({ id, name, author, runs }) => ({
        id,
        name,
        author,
        runs,
      })),
      did: await service.runs(reader, at.site, kept, null, 50),
      removed: await service.runs(reader, at.site, gone, null, 50),
      activity: await page({ table: "work_order", record: order }),
      kept: await page({ record: kept }),
      gone: await page({ record: gone }),
      trail: await page({ source: "Automation rule" }),
    };
  };
  const was = await told(h.appPool);
  assert.deepEqual(
    was.rules.map((r) => [r.name, r.author.name, r.runs.week]),
    [["Kept, renamed", "Priya Renamed", 1]],
  );
  assert.ok("runs" in was.did && was.did.runs.length === 1);
  assert.deepEqual(was.removed, { error: "not_found" });
  assert.deepEqual(was.trail.map((e) => [e.action, e.sourceBy?.name]).sort(), [
    ["Notice raised by rule “Kept”", "Priya Sample"],
    ["Notice raised by rule “Removed”", "Priya Sample"],
  ]);

  const made = await exported(h.pool);
  assert.deepEqual(holding(made, identity), []);
  const db = await restored(made, [], "2026-12-24");
  const now = await told(db.appPool);
  assert.deepEqual(now, was);
  assert.deepEqual(
    (
      await db.pool.query(
        "SELECT deleted_at IS NOT NULL AS removed FROM automation_rule WHERE id = $1",
        [gone],
      )
    ).rows,
    [{ removed: true }],
  );
  const list = await createAutomationRulesService({ pool: db.appPool }).list(
    reader,
    at.site,
  );
  assert.ok("rules" in list);
  assert.deepEqual(
    list.rules.map((r) => r.state),
    [{ kind: "restored", at: "2026-12-24" }],
  );
  for (const id of [identity, await identityOf(db.pool)])
    assert.ok(!JSON.stringify([was, now, list]).includes(id));
});

test("what a person decided about a drafted rule is in the package, and reads and answers the same after a restore (#1505)", async () => {
  const at = await automationPlant(h, "Third Mill");
  const reader = (await at.member("Mona Manager", "Manager")).person;
  const proofs = createRuleDraftProofs();
  const on = (pool: Pool) => {
    const rules = createAutomationRulesService({ pool });
    const gateway = {
      ready: async () => false,
      send: () => assert.fail("a decision sends nothing"),
    };
    return { rules, drafts: createRuleDrafts({ gateway, rules, proofs }) };
  };
  const here = on(h.appPool);
  const drafted = at.rule({ name: "Drafted" });
  const open = {
    field: "conditions",
    kind: "location",
    said: "Line 9",
    reason: "not_found",
  } as const;
  const confirm = {
    proof: proofs.seal(at.planner, at.site, drafted, []),
    rule: { ...drafted, id: randomUUID() },
    preview_key: "",
  };
  const reject = {
    proof: proofs.seal(at.planner, at.site, drafted, [open]),
    rule: null,
  };
  const preview = await here.rules.preview(at.planner, at.site, drafted);
  assert.ok("key" in preview);
  confirm.preview_key = preview.key;
  for (const body of [confirm, reject])
    assert.ok(
      "decision" in (await here.drafts.decide(at.planner, at.site, body)),
    );

  const made = await exported(h.pool);
  const rows = made
    .records("automation_rule_draft_decision")
    .sort((a, b) => (a.decision < b.decision ? -1 : 1));
  assert.deepEqual(
    rows.map((r) => [r.decision, r.rule_id, r.drafted_name, r.unsettled]),
    [
      ["accepted", confirm.rule.id, "Drafted", []],
      [
        "rejected",
        null,
        "Drafted",
        [{ field: "conditions", kind: "location", reason: "not_found" }],
      ],
    ],
  );
  for (const { proof } of [confirm, reject])
    assert.deepEqual(holding(made, proof), []);

  const db = await restored(made);
  const trail = async (pool: Pool) => {
    const read = await createAuditService({ pool }).page(reader, at.site, {});
    assert.ok("entries" in read);
    return read.entries.filter((e) => e.action.startsWith("Rule draft"));
  };
  const was = await trail(h.appPool);
  assert.equal(was.length, 2);
  assert.deepEqual(await trail(db.appPool), was);
  const there = on(db.appPool);
  const before = await rulesOf(db.pool);
  for (const [body, decision] of [
    [confirm, "accepted"],
    [reject, "rejected"],
  ] as const) {
    const again = await there.drafts.decide(at.planner, at.site, body);
    assert.ok("decision" in again && again.decision === decision);
    assert.deepEqual(
      again.rules.map((r) => r.state.kind),
      ["restored"],
    );
  }
  assert.deepEqual(await rulesOf(db.pool), before);
});
const rulesOf = async (pool: Pool) =>
  (
    await pool.query(
      `SELECT (SELECT count(*) FROM automation_rule) AS rules,
              (SELECT count(*) FROM automation_rule_draft_decision) AS decisions,
              (SELECT count(*) FROM audit_entry) AS entries`,
    )
  ).rows;

test("a rule from before its state had a number is off", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-0193-"));
  try {
    for (const file of fs.readdirSync(migrationsDir))
      if (file < "0193")
        fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
    const db = await freshDatabase(dir);
    opened.push(db);
    const { at, person } = await withActor(
      db.pool,
      "system:sample",
      async (tx) => {
        const { id: organisation_id } = await createRecord(tx, "organisation", {
          name: "Example Foods",
        });
        const person = (
          await createRecord(tx, "person", {
            organisation_id,
            name: "Sample Admin",
            company_role: "Admin",
          })
        ).id;
        const at = (
          await createRecord(tx, "site", {
            organisation_id,
            name: "Example Mill",
            code: "P01",
            time_zone: "UTC",
            currency: "EUR",
          })
        ).id;
        await createRecord(tx, "automation_rule", {
          site_id: at,
          position: 1,
          name: "On before",
          event: "work_order_created",
          conditions: "[]",
          actions:
            '[{"kind":"notify","people":[],"roles":["Manager"],"crews":[]}]',
          author_id: person,
          state: "on",
          state_at: new Date(),
          state_by: person,
          switch_id: randomUUID(),
          previewed: "x",
          install_id: await identityOf(db.pool),
        });
        return { at, person };
      },
    );
    await migrate(db.pool);
    const view = await createAutomationRulesService({ pool: db.appPool }).list(
      person,
      at,
    );
    assert.ok("rules" in view);
    assert.deepEqual(
      view.rules.map((r) => r.state),
      [{ kind: "restored", at: null }],
    );
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});
