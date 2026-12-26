import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import {
  type ActorTx,
  type AuditContext,
  createRecord,
  type NamedSource,
  type Organisation,
  type RecordFields,
  readAuditTrail,
  type Site,
  setAuditContext,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { dropDatabase, freshDatabase } from "../src/testing.ts";

// What made each change (#1464). Invented sample data only.

const SETUP = "system:test-setup";
const RULES = "system:automation-rules";

const person = (tx: ActorTx, organisation_id: string, name: string) =>
  createRecord<RecordFields>(tx, "person", { organisation_id, name }).then(
    (p) => p.id,
  );

const company = (tx: ActorTx, name: string) =>
  createRecord<Organisation>(tx, "organisation", { name }).then((o) => o.id);

const plant = (tx: ActorTx, organisation_id: string) =>
  createRecord<Site>(tx, "site", {
    organisation_id,
    name: "Sample Plant",
    code: "S1",
    time_zone: "UTC",
    currency: "EUR",
  }).then((s) => s.id);

async function program(
  tx: ActorTx,
  organisation_id: string,
  name: string,
  fields: Record<string, unknown> = {},
) {
  const id = await person(tx, organisation_id, name);
  await createRecord(tx, "agent", { id, organisation_id, ...fields });
  return id;
}

describe("the source of a change (#1464)", () => {
  let pool: pg.Pool;
  let close = async () => {};
  let org = "";
  let otherOrg = "";
  let site = "";
  let planner = "";
  let outsider = "";
  let bot = "";
  let meterBridge = "";
  let renames = 0;

  before(async () => {
    ({ pool, close } = await freshDatabase());
    await withActor(pool, SETUP, async (tx) => {
      org = await company(tx, "Example Foods Ltd");
      otherOrg = await company(tx, "Sample Mills");
      planner = await person(tx, org, "Pia Sample");
      outsider = await person(tx, otherOrg, "Max Sample");
      site = await plant(tx, org);
      bot = await program(tx, org, "Parts Bot");
      meterBridge = await program(tx, org, "Meter Bridge", {
        kind: "integration",
      });
    });
  });
  after(() => close());

  /** The entry one site rename leaves, made by `actor` in this context. */
  async function entryBy(
    actor: string,
    context: AuditContext = {},
    settings: Record<string, string> = {},
  ) {
    await withActor(pool, actor, async (tx) => {
      await setAuditContext(tx, context);
      for (const [name, value] of Object.entries(settings))
        await tx.client.query("SELECT set_config($1, $2, true)", [name, value]);
      await updateRecord(tx, "site", site, { name: `Plant ${++renames}` });
    });
    const entry = (await readAuditTrail(pool, "site", site)).at(-1);
    assert.ok(entry);
    return entry;
  }

  const rule = (
    by: Partial<NamedSource["by"]> = {},
    name = "Hot bearing on Line 3",
  ): NamedSource => ({
    kind: "automation_rule",
    id: randomUUID(),
    name,
    by: {
      personId: planner,
      role: { role: "Planner", company: false },
      ...by,
    },
  });

  it("names an integration's change its own, an agent's and a person's as before", async () => {
    for (const [actor, source, name] of [
      [meterBridge, "integration", "Meter Bridge"],
      [bot, "agent", "Parts Bot"],
      [planner, "person", "Pia Sample"],
      ["system:sample", "person", null],
    ] as const) {
      const entry = await entryBy(actor);
      assert.equal(entry.source, source);
      assert.equal(entry.actor_name, name);
      assert.equal(entry.source_id, null);
    }
  });

  it("tells programs with the same name apart by what each one is", async () => {
    const [agentTwin, integrationTwin] = await withActor(
      pool,
      SETUP,
      async (tx) => [
        await program(tx, org, "Shift Log"),
        await program(tx, org, "Shift Log", { kind: "integration" }),
      ],
    );
    assert.equal((await entryBy(agentTwin as string)).source, "agent");
    assert.equal(
      (await entryBy(integrationTwin as string)).source,
      "integration",
    );
  });

  it("keeps an integration's grant rows as it does an agent's", async () => {
    const entry = await entryBy(
      meterBridge,
      {},
      { "hum.grant_actions": "recordMeterReadings" },
    );
    assert.deepEqual(
      (entry as unknown as { grant_actions: string[] }).grant_actions,
      ["recordMeterReadings"],
    );
  });

  it("takes only the two kinds, and never changes one", async () => {
    await assert.rejects(
      withActor(pool, SETUP, (tx) =>
        program(tx, org, "Odd Bot", { kind: "connector" }),
      ),
      /agent_kind_check/,
    );
    await assert.rejects(
      withActor(pool, SETUP, (tx) =>
        updateRecord(tx, "agent", bot, { kind: "integration" }),
      ),
      /agent_fixed/,
    );
  });

  it("names the automation rule and its author, kept as they were", async () => {
    const source = rule();
    const entry = await entryBy(RULES, { source });
    assert.equal(entry.source, "automation_rule");
    assert.equal(entry.created_by, RULES);
    assert.equal(entry.actor_name, null);
    assert.equal(entry.source_id, source.id);
    assert.equal(entry.source_name, "Hot bearing on Line 3");
    assert.equal(entry.source_by_id, planner);
    assert.equal(entry.source_by_name, "Pia Sample");
    assert.equal(entry.source_by_role, "Planner");
    assert.equal(entry.source_by_company_role, false);

    await withActor(pool, SETUP, (tx) =>
      updateRecord(tx, "person", planner, { name: "Pia Renamed" }),
    );
    const kept = (await readAuditTrail(pool, "site", site)).find(
      (e) => e.id === entry.id,
    );
    assert.deepEqual(kept, entry);
    await withActor(pool, SETUP, (tx) =>
      updateRecord(tx, "person", planner, { name: "Pia Sample" }),
    );
  });

  it("names the import batch and who ran it, and still takes one with no batch", async () => {
    const named = await entryBy(planner, {
      source: {
        kind: "import",
        id: randomUUID(),
        name: "assets-sample.csv",
        by: { personId: planner, role: { role: "Admin", company: true } },
      },
    });
    assert.equal(named.source, "import");
    assert.equal(named.source_name, "assets-sample.csv");
    assert.equal(named.source_by_name, "Pia Sample");
    assert.equal(named.source_by_role, "Admin");
    assert.equal(named.source_by_company_role, true);

    const bare = await entryBy(planner, { source: "import" });
    assert.equal(bare.source, "import");
    assert.equal(bare.source_id, null);
  });

  it("refuses a rule with no name or author, or one who isn't a person of the company", async () => {
    const refused = /audit_entry_source_(named|name_check)/;
    await assert.rejects(
      entryBy(RULES, {}, { "hum.source": "automation_rule" }),
      refused,
    );
    await assert.rejects(entryBy(RULES, { source: rule({}, " ") }), refused);
    for (const personId of [outsider, bot, randomUUID()])
      await assert.rejects(
        entryBy(RULES, { source: rule({ personId }) }),
        refused,
      );
  });

  it("never carries a rule's name onto Hum's own write, or a later source", async () => {
    const own = await entryBy(
      RULES,
      { source: rule() },
      { "hum.source": "hum" },
    );
    assert.equal(own.source, "hum");
    assert.equal(own.source_name, null);

    await withActor(pool, planner, async (tx) => {
      await setAuditContext(tx, { source: rule() });
      await setAuditContext(tx, { source: "import" });
      await updateRecord(tx, "site", site, { name: `Plant ${++renames}` });
    });
    const later = (await readAuditTrail(pool, "site", site)).at(-1);
    assert.equal(later?.source, "import");
    assert.equal(later?.source_id, null);

    const bare = await entryBy(
      planner,
      { source: rule() },
      { "hum.source": "import" },
    );
    assert.equal(bare.source, "import");
    assert.equal(bare.source_name, null);
  });

  it("leaves nothing behind for the next transaction on the same connection", async () => {
    const client = await pool.connect();
    const one = { connect: async () => client } as unknown as typeof pool;
    const release = client.release;
    client.release = () => {};
    try {
      for (const context of [{ source: rule() }, {}])
        await withActor(one, planner, async (tx) => {
          await setAuditContext(tx, context);
          await updateRecord(tx, "site", site, { name: `Plant ${++renames}` });
        });
    } finally {
      client.release = release;
      client.release();
    }
    const [ruled, plain] = (await readAuditTrail(pool, "site", site)).slice(-2);
    assert.equal(ruled?.source, "automation_rule");
    assert.equal(plain?.source, "person");
    assert.equal(plain?.source_id, null);
  });

  it("ignores a source an insert supplies", async () => {
    const forged = await withActor(pool, planner, async (tx) => {
      const { rows } = await tx.client.query(
        `INSERT INTO audit_entry (organisation_id, site_id, table_name, record_id,
           action, after_value, sync_seq, created_at, created_by, source,
           source_id, source_name, source_by_id, source_by_name)
         VALUES ($1, $2, 'site', $2, 'update', '{}', 0, now(), 'x',
           'automation_rule', $2, 'Forged rule', $3, 'Forged name')
         RETURNING source, source_id, source_name, source_by_id, source_by_name`,
        [org, site, planner],
      );
      return rows[0];
    });
    assert.deepEqual(forged, {
      source: "person",
      source_id: null,
      source_name: null,
      source_by_id: null,
      source_by_name: null,
    });
  });
});

describe("a database from before #1464", () => {
  const name = `hum_test_${randomBytes(6).toString("hex")}`;
  let pool: pg.Pool;
  let close = async () => {};
  let older: pg.Pool;
  let dir = "";

  before(async () => {
    ({ pool, close } = await freshDatabase());
    await pool.query(`CREATE DATABASE ${name}`);
    const url = new URL(
      (pool as unknown as { options: { connectionString: string } }).options
        .connectionString,
    );
    url.pathname = `/${name}`;
    older = new pg.Pool({ connectionString: url.toString() });
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
    for (const file of fs.readdirSync(migrationsDir))
      if (file.endsWith(".sql") && file < "0162")
        fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
    await migrate(older, dir);
  });
  after(async () => {
    await older.end();
    await dropDatabase(pool, name);
    fs.rmSync(dir, { recursive: true, force: true });
    await close();
  });

  it("keeps every program an agent and every entry as it was", async () => {
    const { site, bot } = await withActor(older, SETUP, async (tx) => {
      const org = await company(tx, "Example Foods Ltd");
      return {
        site: await plant(tx, org),
        bot: await program(tx, org, "Parts Bot"),
      };
    });
    await withActor(older, bot, async (tx) => {
      await tx.client.query(
        "SELECT set_config('hum.grant_actions', 'editAssets', true)",
      );
      await updateRecord(tx, "site", site, { name: "Plant A" });
    });
    await withActor(older, bot, async (tx) => {
      await setAuditContext(tx, { source: "import" });
      await updateRecord(tx, "site", site, { name: "Plant B" });
    });
    const read = async () =>
      (
        await older.query<{ row: Record<string, unknown> }>(
          "SELECT to_jsonb(e) AS row FROM audit_entry e ORDER BY id",
        )
      ).rows.map((r) => r.row);
    const was = await read();

    await migrate(older);

    const now = await read();
    assert.equal(now.length, was.length);
    was.forEach((entry, i) => {
      for (const [key, value] of Object.entries(entry))
        assert.deepEqual(now[i]?.[key], value, key);
      assert.equal(now[i]?.source_id, null);
    });
    const { rows } = await older.query("SELECT kind FROM agent");
    assert.deepEqual(rows, [{ kind: "agent" }]);

    await withActor(older, bot, (tx) =>
      updateRecord(tx, "site", site, { name: "Plant C" }),
    );
    assert.equal(
      (await readAuditTrail(older, "site", site)).at(-1)?.source,
      "agent",
    );
  });
});
