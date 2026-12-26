import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { siteToggleRequest } from "@hum/session";
import type { Pool } from "pg";
import { createAiGateway, createAiService, parseAiConfig } from "../src/ai.ts";
import { hashPassword } from "../src/passwords.ts";
import { createReportDraftAsks } from "../src/report-draft-asks.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { copyDatabase, restoreDatabase } from "./restore-db.ts";
import {
  exported,
  fixture,
  limits,
  readArchive,
  server,
} from "./restore-fixture.ts";
import { assertQuiet, seedQuiet } from "./restore-quiet.ts";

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
