import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { createRecord, migrationFiles, withActor } from "@hum/db";
import {
  type AiProviderRequest,
  aiFeatures,
  OPT_IN,
  siteToggleRequest,
} from "@hum/session";
import type { Pool } from "pg";
import { createAiGateway, createAiService, parseAiConfig } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { hashPassword } from "../src/passwords.ts";
import { createReportDraftAsks } from "../src/report-draft-asks.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { copyDatabase, restoreDatabase } from "./restore-db.ts";
import {
  before0181,
  before0182,
  before0189,
  before0200,
  before0217,
  before0221,
  before0226,
  editArchive,
  exported,
  fixture,
  limits,
  omitEmpty,
  readArchive,
  server,
} from "./restore-fixture.ts";
import { assertQuiet, seedQuiet } from "./restore-quiet.ts";
import { PASSWORD, services } from "./sync-harness.ts";

/** The one local server that never had a token. */
const NO_TOKEN = ["local", "local", "local"] as const;
const cases = [
  ["on", null, null],
  ["on", "own_key", "on"],
  ["on", "own_agent", null],
  ["on", "local", "local"],
  ["off", "own_key", "own_key"],
  ["off", "own_agent", "own_agent"],
  ["off", null, null],
  ["off", "local", "local"],
  ["own_key", "own_key", null],
  ["own_agent", "own_agent", "on"],
  ["local", "local", null],
  NO_TOKEN,
] as const;
const secrets = [
  "synthetic-key-Q7界X",
  "synthetic-token-V9川Z",
  "Q7界X",
  "V9川Z",
];
function clean(bytes: Buffer) {
  for (const value of secrets) assert.ok(!bytes.includes(value));
}
for (const pending of ["on", "local"])
  test(`AI routing survives two ZIPs and a database copy with pending work in mode ${pending}`, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "restore-policy-"));
    const first = join(dir, "first.zip");
    const sites: string[] = [];
    const expected: Record<string, unknown>[] = [];
    const personId = await fixture(first, async (pool, admin, site, local) => {
      await withActor(pool, admin, async (tx) => {
        const org = (await pool.query("SELECT id FROM organisation")).rows[0]
          .id;
        for (const entry of cases) {
          const [mode, slot, resume] = entry;
          const id = randomUUID();
          sites.push(id);
          await createRecord(tx, "site", {
            id,
            organisation_id: org,
            code: `PL${sites.length}`,
            name: `Plant ${sites.length}`,
            time_zone: "UTC",
            currency: "USD",
          });
          for (const deleted of [true, false]) {
            const secret =
              slot && entry !== NO_TOKEN
                ? secrets[slot === "local" ? 1 : 0]
                : null;
            const row = {
              site_id: id,
              mode,
              resume_mode: resume,
              slot_mode: slot,
              profile_id: slot ? "mill" : null,
              profile_label: slot ? "Mill" : null,
              secret_replaced_at: secret ? new Date("2025-01-01") : null,
            };
            const values = {
              ...row,
              features: JSON.stringify({ ask_hum: false, report_drafts: true }),
              secret,
              secret_last4: secret?.slice(-4) ?? null,
            };
            const made = await createRecord(tx, "site_ai_setting", values);
            if (deleted)
              await tx.client.query(
                "UPDATE site_ai_setting SET deleted_at=now() WHERE id=$1",
                [made.id],
              );
            expected.push({
              ...row,
              deleted,
              features: JSON.parse(values.features),
              secret: null,
              secret_last4: null,
              ...(mode === "own_key" || mode === "own_agent"
                ? { mode: "off", resume_mode: mode }
                : {}),
              ...(slot === "own_key" || slot === "own_agent"
                ? {
                    slot_mode: null,
                    profile_id: null,
                    profile_label: null,
                    secret_replaced_at: null,
                  }
                : {}),
            });
          }
        }
      });
      await seedQuiet(pool, admin, site, local);
      await withActor(pool, admin, async ({ client }) => {
        await client.query(
          pending === "on"
            ? "UPDATE site_ai_setting SET mode='on' WHERE site_id=$1"
            : "UPDATE site_ai_setting SET mode='local',slot_mode='local',profile_id='mill' WHERE site_id=$1",
          [site],
        );
        await client.query("SET LOCAL session_replication_role=replica");
        await client.query(`WITH a AS (INSERT INTO asset(site_id,location_id,name,code)
 SELECT site_id,id,'Pump','P1' FROM location RETURNING id,site_id),
 p AS (INSERT INTO pm(site_id,asset_id,title,interval_days,start_on,lead_days,code)
 SELECT site_id,id,'Check shaft',30,current_date,1,'PM1' FROM a RETURNING id,site_id)
 INSERT INTO pm_cycle_outcome(pm_id,site_id,cycle_index,due_on,ended_on,outcome)
 SELECT id,site_id,1,current_date,current_date,'early' FROM p`);
        await client.query(
          `INSERT INTO pm_ai_draft(site_id,asset_id,description,language,proposal,requested_by)
 SELECT site_id,id,'Inspect pump','en','{"fields":[]}', $1 FROM asset`,
          [admin],
        );
        await client.query(`INSERT INTO report_draft(site_id,person_id,report_id,base_revision,name,definition)
 SELECT site_id,person_id,id,0,'Unfinished','{}' FROM report`);
      });
    });
    async function verify(pool: Pool) {
      const rows = await pool.query(
        `SELECT site_id,mode,resume_mode,slot_mode,profile_id,profile_label,secret_replaced_at,features,secret,secret_last4,deleted_at IS NOT NULL AS deleted FROM site_ai_setting WHERE site_id=ANY($1) ORDER BY array_position($1::uuid[],site_id),deleted DESC`,
        [sites],
      );
      assert.deepEqual(rows.rows, expected);
      assert.equal(
        (await pool.query("SELECT FROM pm_ai_draft WHERE state='ready'"))
          .rowCount,
        1,
      );
      assert.equal((await pool.query("SELECT FROM report_draft")).rowCount, 1);
      for (const { tablename } of (
        await pool.query(
          "SELECT tablename FROM pg_tables WHERE schemaname='public'",
        )
      ).rows) {
        assert.match(tablename, /^[a-z][a-z0-9_]*$/);
        for (const { data } of (
          await pool.query(
            `SELECT row_to_json(r)::text AS data FROM "${tablename}" r`,
          )
        ).rows)
          clean(Buffer.from(data));
      }
      assert.equal(
        (
          await pool.query(
            "SELECT FROM pm_interval_look WHERE retry_at IS NULL",
          )
        ).rowCount,
        1,
      );
    }
    const passwordHash = await hashPassword("Sample restore phrase 77!");
    let path = first;
    for (let i = 0; i < 2; i++) {
      for (const bytes of (await readArchive(path)).values())
        clean(Buffer.from(bytes));
      const check = await checkRestore(path, server, limits);
      assert.ok(check.ok);
      const h = await restoreDatabase();
      t.after(() => h.close());
      const client = await h.owner.connect();
      try {
        assert.deepEqual(
          (
            await loadRestore({
              client,
              check,
              admin: { personId, passwordHash },
              restoreId: randomUUID(),
            })
          ).ok,
          true,
        );
      } finally {
        client.release();
      }
      await verify(h.app);
      if (i === 0) {
        await verify(await copyDatabase(t, h, join(dir, "copy.dump")));
        path = join(dir, "second.zip");
        await exported(h.app, personId, path);
      }
      await routes(h.app, personId, sites);
    }
  });
async function routes(pool: Pool, admin: string, sites: string[]) {
  const profile = (base_url: string) => ({
    id: "mill",
    label: "Mill",
    base_url,
    request_path: "/run",
    check_path: "/check",
    no_training: true,
  });
  const cloud = parseAiConfig(
    { install: "cloud", managed: profile("https://managed.example.test") },
    { HUM_AI_MANAGED_KEY: "invented-managed" },
  );
  const local = parseAiConfig(
    { install: "self_host", local_servers: [profile("http://127.0.0.1:8080")] },
    { HUM_AI_SECRET_KEY: Buffer.alloc(32, 42).toString("base64") },
  );
  const calls: string[] = [];
  const authorization: boolean[] = [];
  const fake: typeof fetch = async (input, init) => {
    calls.push(String(input));
    authorization.push(new Headers(init?.headers).has("authorization"));
    return Response.json({});
  };
  const ask = {
    request: "Pumps by downtime",
    earlier: [],
    chart: null,
    picked: { measure: null, asset_type: null },
  };
  const id = (mode: string, slot: string | null) => {
    const site = sites[cases.findIndex(([m, s]) => m === mode && s === slot)];
    assert.ok(site);
    return site;
  };
  const model = id("local", "local"),
    on = id("on", "own_key"),
    open = sites[cases.indexOf(NO_TOKEN)];
  assert.ok(open);
  for (const config of [cloud, local]) {
    const gateway = createAiGateway({ pool, config, fetch: fake });
    await assertQuiet(pool, gateway);
    const bare = (
      await pool.query(
        "SELECT id FROM site WHERE NOT EXISTS (SELECT FROM site_ai_setting WHERE site_id=site.id) LIMIT 1",
      )
    ).rows[0].id;
    assert.equal(await gateway.ready(bare, "report_drafts"), config === cloud);
    assert.deepEqual(calls, []);
    // It had a token, which no package holds: Hum may not ask it without one.
    assert.equal(await gateway.ready(model, "report_drafts"), false);
    assert.equal(await gateway.ready(open, "report_drafts"), config === local);
    assert.equal(await gateway.ready(on, "report_drafts"), config === cloud);
    const service = createReportDraftAsks({ pool, gateway });
    for (const mode of ["own_agent", "own_key"]) {
      assert.deepEqual(await service.ask(admin, id(mode, mode), ask), {
        kind: "none",
        reason: "ai_off",
      });
    }
    await service.ask(admin, model, ask);
    await service.ask(admin, config === cloud ? open : on, ask);
    assert.deepEqual(calls, []);
    await service.ask(admin, config === cloud ? on : open, ask);
    assert.deepEqual(calls, [
      config === cloud
        ? "https://managed.example.test/run"
        : "http://127.0.0.1:8080/run",
    ]);
    assert.deepEqual(authorization, [config === cloud]);
    authorization.length = 0;
    calls.length = 0;
  }
  const missing = createAiGateway({
    pool,
    config: parseAiConfig({ install: "self_host" }, {}),
    fetch: fake,
  });
  assert.equal(await missing.ready(model, "report_drafts"), false);
  assert.deepEqual(await missing.send(model, "report_drafts", {}), {
    sent: false,
    reason: "unavailable",
  });
  const settings = createAiService({ pool, config: cloud, fetch: fake });
  for (const mode of ["own_key", "own_agent"]) {
    const view = await settings.view(admin, id(mode, mode));
    assert.ok("mode" in view);
    assert.equal(view.resume_mode, mode);
    assert.equal(siteToggleRequest(view, true), null);
  }
  const off = await settings.view(admin, id("off", null));
  assert.ok("mode" in off);
  assert.equal(off.resume_mode, "on");
  assert.deepEqual(siteToggleRequest(off, true), {
    version: off.version,
    mode: "on",
  });
  assert.deepEqual(calls, []);
}

test("no setting a self-hosted Hum saved switches on Hum's AI in a cloud one", async (t) => {
  const path = join(await mkdtemp(join(tmpdir(), "restore-ai-")), "from.zip");
  const profile = (id: string, base_url = "https://mill.example.test") => ({
    id,
    label: "Mill",
    base_url,
    request_path: "/run",
    check_path: "/check",
    no_training: true,
  });
  const home = parseAiConfig(
    {
      install: "self_host",
      providers: [profile("key")],
      agents: [profile("agent")],
      local_servers: [profile("local", "http://127.0.0.1:8080")],
    },
    { HUM_AI_SECRET_KEY: Buffer.alloc(32, 42).toString("base64") },
  );
  type Choice = Omit<AiProviderRequest, "version">;
  const own_key: Choice = { mode: "own_key", profile_id: "key", secret: "k1" };
  const own_agent: Choice = {
    mode: "own_agent",
    profile_id: "agent",
    secret: "a1",
  };
  const local: Choice = { mode: "local", profile_id: "local" };
  const off: Choice = { mode: "off" };
  // What an Admin chose, in order. The first only changed a feature's switch.
  const chosen: Choice[][] = [
    [],
    [own_key],
    [own_agent],
    [local],
    [{ ...local, secret: "l1" }],
    [own_key, off],
    [own_agent, off],
    [local, off],
    [own_key, off, own_agent],
    [own_key, off, local],
    [local, off, own_key],
    [own_key, off, local, off],
  ];
  const sites: string[] = [];
  const person = await fixture(path, async (pool, admin) => {
    const org = (await pool.query("SELECT id FROM organisation")).rows[0].id;
    const ai = createAiService({
      pool,
      config: home,
      fetch: async () => Response.json({}),
    });
    for (const choices of chosen) {
      const id = randomUUID();
      sites.push(id);
      await withActor(pool, admin, (tx) =>
        createRecord(tx, "site", {
          id,
          organisation_id: org,
          code: `PL${sites.length}`,
          name: `Plant ${sites.length}`,
          time_zone: "UTC",
          currency: "USD",
        }),
      );
      if (!choices.length)
        assert.ok("mode" in (await ai.setFeature(admin, id, "ask_hum", false)));
      let version = 0;
      for (const choice of choices) {
        const saved = await ai.setProvider(admin, id, true, {
          ...choice,
          version,
        });
        assert.ok("mode" in saved, JSON.stringify(saved));
        version = saved.version;
      }
    }
    const made = await pool.query(
      "SELECT DISTINCT mode FROM site_ai_setting WHERE site_id=ANY($1) ORDER BY 1",
      [sites],
    );
    assert.deepEqual(
      made.rows.map(({ mode }) => mode),
      ["local", "off", "own_agent", "own_key"],
    );
  });
  const pool = await restoreInto(t, path, person);
  const anonymous = sites[chosen.findIndex((steps) => steps.at(-1) === local)];
  assert.ok(anonymous);
  const headers: boolean[] = [];
  const selfHosted = createAiGateway({
    pool,
    config: home,
    fetch: async (_, init) => {
      headers.push(new Headers(init?.headers).has("authorization"));
      return Response.json({});
    },
  });
  assert.ok((await selfHosted.send(anonymous, "report_drafts", {})).sent);
  assert.deepEqual(headers, [false]);

  const calls: string[] = [];
  const cloud = {
    pool,
    config: parseAiConfig(
      { install: "cloud", managed: profile("managed") },
      { HUM_AI_MANAGED_KEY: "invented-managed" },
    ),
    fetch: (async (input) => {
      calls.push(String(input));
      return Response.json({});
    }) as typeof fetch,
  };
  const gateway = createAiGateway(cloud);
  for (const [i, site] of sites.entries())
    for (const feature of aiFeatures) {
      const name = `${JSON.stringify(chosen[i])} ${feature}`;
      assert.equal(await gateway.ready(site, feature), false, name);
      assert.equal((await gateway.send(site, feature, {})).sent, false, name);
    }
  assert.deepEqual(calls, []);

  const [switched = ""] = sites;
  const ai = createAiService(cloud);
  const seen = await ai.view(person, switched);
  assert.ok("mode" in seen && seen.mode === "off");
  const on = siteToggleRequest(seen, true);
  assert.ok(on);
  await ai.setProvider(person, switched, true, on);
  assert.equal(await gateway.ready(switched, "report_drafts"), true);
});

const managed = {
  id: "managed",
  label: "Hum AI",
  base_url: "https://managed.example.test",
  request_path: "/run",
  check_path: "/check",
  no_training: true,
};
const installs = {
  cloud: parseAiConfig(
    { install: "cloud", managed },
    { HUM_AI_MANAGED_KEY: "invented-managed" },
  ),
  self_host: parseAiConfig({ install: "self_host" }, {}),
};

async function restoreInto(t: TestContext, path: string, personId: string) {
  const check = await checkRestore(path, server, limits);
  assert.ok(check.ok);
  const h = await restoreDatabase();
  t.after(() => h.close());
  const client = await h.owner.connect();
  try {
    const passwordHash = await hashPassword("Sample restore phrase 77!");
    const admin = { personId, passwordHash };
    const restoreId = randomUUID();
    assert.ok((await loadRestore({ client, check, admin, restoreId })).ok);
  } finally {
    client.release();
  }
  return h.app;
}

test("no session from before a full export is restored reads or saves the AI settings", async (t) => {
  const migrations = server.migrations;
  t.after(() => {
    server.migrations = migrations;
  });
  const dir = await mkdtemp(join(tmpdir(), "restore-ai-session-"));
  const path = join(dir, "export.zip");
  const tokens = { web: "", phone: "" };
  let site = "";
  let calls = 0;
  const ask = async (pool: Pool, client: "web" | "phone") => {
    const app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        ...services(pool),
        ai: createAiService({
          pool,
          config: installs.self_host,
          fetch: async () => {
            calls++;
            return Response.json({});
          },
        }),
      },
    });
    const origin = "http://hum.test";
    const answers = [];
    for (const [method, rest, body] of [
      ["GET", "", undefined],
      ["PATCH", "/features", { feature: "ask_hum", on: false }],
    ] as const) {
      const res = await app.request(`${origin}/api/sites/${site}/ai${rest}`, {
        method,
        headers: {
          origin,
          "content-type": "application/json",
          ...(client === "web"
            ? { cookie: `hum_session=${tokens.web}` }
            : { authorization: `Bearer ${tokens.phone}` }),
        },
        ...(body && { body: JSON.stringify(body) }),
      });
      const { error } = (await res.json()) as { error?: string };
      answers.push([res.status, error]);
    }
    return answers;
  };
  const person = await fixture(path, async (pool, admin, _, __, h) => {
    const found = await pool.query("SELECT id FROM site WHERE code='HOME'");
    site = found.rows[0].id;
    for (const client of ["web", "phone"] as const) {
      const signed = await services(pool).auth.signIn({
        email: "ada@example.test",
        password: PASSWORD,
        client,
        device_id: randomUUID(),
      });
      assert.ok(signed.ok);
      assert.equal(signed.view.person.id, admin);
      tokens[client] = signed.token;
      assert.deepEqual(await ask(h.appPool, client), [
        [200, undefined],
        [200, undefined],
      ]);
    }
  });
  const pool = await restoreInto(t, path, person);
  for (const client of ["web", "phone"] as const)
    assert.deepEqual(await ask(pool, client), [
      [401, "signed_out"],
      [401, "signed_out"],
    ]);
  assert.equal(calls, 0);
});

test("a site without AI settings takes the default of the Hum it is restored into", async (t) => {
  const migrations = server.migrations;
  t.after(() => {
    server.migrations = migrations;
  });
  server.migrations = migrationFiles();
  const dir = await mkdtemp(join(tmpdir(), "restore-ai-default-"));
  const current = join(dir, "current.zip");
  const person = await fixture(current);
  const archive = await readArchive(current);
  const older = await editArchive(archive, dir, (m, files) => {
    omitEmpty(m, files, "sync_era");
    before0200(m, files);
    before0181(m, files);
    before0182(m, files);
    before0189(m, files);
    before0217(m, files);
    before0221(m, files);
    before0226(m, files);
    m.hum.migrations = m.hum.migrations.filter((name) => name < "0179");
    delete m.left_out.restore_completion;
  });
  const packages = { current, older };
  for (const [name, path] of Object.entries(packages))
    await t.test(name, async (t) => {
      const pool = await restoreInto(t, path, person);
      const { rows: sites } = await pool.query<{ id: string }>(
        "SELECT id FROM site WHERE deleted_at IS NULL",
      );
      assert.ok(sites.length);
      for (const [install, config] of Object.entries(installs)) {
        const cloud = install === "cloud";
        const ai = createAiService({
          pool,
          config,
          fetch: async () => Response.json({}),
        });
        const gateway = createAiGateway({
          pool,
          config,
          fetch: async () => assert.fail("nothing is sent"),
        });
        for (const { id } of sites) {
          const view = await ai.view(person, id);
          assert.ok("mode" in view);
          assert.deepEqual(
            [view.mode, view.status.kind],
            cloud ? ["on", "ready"] : ["off", "off"],
          );
          for (const feature of aiFeatures)
            assert.equal(
              await gateway.ready(id, feature),
              cloud && !OPT_IN.has(feature),
              feature,
            );
        }
      }
      const rows = await pool.query("SELECT FROM site_ai_setting");
      assert.equal(rows.rowCount, 0);
    });
});

test("AI feature switches come back as they were stored, known here or not", async (t) => {
  const stored: Record<string, boolean>[] = [
    ...aiFeatures.map((feature) => ({ [feature]: false })),
    { import_matching: true },
    { import_matching: false, ask_hum: true },
    {},
  ];
  const sites = stored.map(() => randomUUID());
  const path = join(await mkdtemp(join(tmpdir(), "restore-ai-")), "from.zip");
  const person = await fixture(path, async (pool, admin) => {
    const org = (await pool.query("SELECT id FROM organisation")).rows[0].id;
    await withActor(pool, admin, async (tx) => {
      for (const [i, id] of sites.entries()) {
        await createRecord(tx, "site", {
          id,
          organisation_id: org,
          code: `FE${i}`,
          name: `Plant ${i}`,
          time_zone: "UTC",
          currency: "USD",
        });
        await createRecord(tx, "site_ai_setting", {
          site_id: id,
          mode: "on",
          features: JSON.stringify(stored[i]),
        });
      }
    });
  });
  const pool = await restoreInto(t, path, person);
  const { rows } = await pool.query(
    `SELECT features FROM site_ai_setting
     ORDER BY array_position($1::uuid[], site_id)`,
    [sites],
  );
  assert.deepEqual(
    rows.map(({ features }) => features),
    stored,
  );
  const gateway = createAiGateway({
    pool,
    config: installs.cloud,
    fetch: async () => assert.fail("nothing is sent"),
  });
  for (const [i, site] of sites.entries())
    for (const feature of aiFeatures)
      assert.equal(
        await gateway.ready(site, feature),
        // One a site opts in to stays off until an Admin turns it on (#1486).
        OPT_IN.has(feature)
          ? stored[i]?.[feature] === true
          : stored[i]?.[feature] !== false,
        `${JSON.stringify(stored[i])} ${feature}`,
      );
});
