import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type { Pool } from "pg";
import { createAiGateway, createAiService, parseAiConfig } from "../src/ai.ts";
import { createCloseOutDrafts } from "../src/close-out-draft.ts";
import { hashPassword } from "../src/passwords.ts";
import { sweepIntervalProposals } from "../src/pm-interval-look.ts";
import { createReportDraftAsks } from "../src/report-draft-asks.ts";
import { createReportSummariser } from "../src/report-summary.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { restoreDatabase } from "./restore-db.ts";
import { fixture, limits, server } from "./restore-fixture.ts";
import { assertQuiet, seedQuiet } from "./restore-quiet.ts";

// What waits for AI at a site whose local server lost its token (#1487). The
// same work at a server that never had one is sent, so each wait is real.
const TOKEN = "synthetic-old-token-Zq7K";
const config = parseAiConfig(
  {
    install: "self_host",
    local_servers: [
      {
        id: "shed",
        label: "Sample shed",
        base_url: "http://127.0.0.1:9",
        check_path: "/check",
        request_path: "/ask",
        no_training: true,
      },
    ],
  },
  { HUM_AI_SECRET_KEY: Buffer.alloc(32, 7).toString("base64") },
);
const sha256 = (data: Buffer | string) =>
  createHash("sha256").update(data).digest("hex");

/** With the record rules off: rows only time or a crash makes. */
const planted = (pool: Pool, by: string, sql: string, values: unknown[] = []) =>
  withActor(pool, by, async ({ client }) => {
    await client.query("SET LOCAL session_replication_role=replica");
    await client.query(sql, values);
  });

/** A recorded work order, a report, and two PMs with three finished cycles each. */
async function seedWork(pool: Pool, admin: string, site: string) {
  await withActor(pool, admin, async (tx) => {
    const { rows } = await tx.client.query("SELECT id FROM work_order");
    const data = Buffer.from("invented recording");
    const media = await createRecord(tx, "media", {
      id: randomUUID(),
      site_id: site,
      work_order_id: rows[0].id,
      kind: "recording",
      mime_type: "audio/mp4",
      byte_size: data.length,
      part_size: 262144,
      part_count: 1,
      digest: sha256(Buffer.from(sha256(data), "hex")),
      duration_ms: 1200,
    });
    await createRecord(tx, "media_part", {
      site_id: site,
      media_id: media.id,
      part_index: 0,
      byte_size: data.length,
      sha256: sha256(data),
      data,
    });
    await updateRecord(tx, "media", media.id, { verified_at: new Date() });
  });
  await planted(
    pool,
    admin,
    `WITH a AS (INSERT INTO asset(site_id,location_id,name,code)
       SELECT site_id,id,'Pump','P1' FROM location RETURNING id,site_id,location_id),
     p AS (INSERT INTO pm(site_id,asset_id,title,interval_days,start_on,lead_days,code)
       SELECT site_id,id,title,30,current_date-100,1,title FROM a, unnest(ARRAY['PM1','PM2']) title RETURNING id,site_id,title),
     v AS (INSERT INTO pm_version(site_id,pm_id,number,snapshot,created_by_name)
       SELECT site_id,id,1,'{"interval_days":30}','Mo Reed' FROM p RETURNING id,pm_id),
     w AS (INSERT INTO work_order(site_id,code,asset_id,location_id,title,work_type,urgency,priority,target_from,finish_by,status,pm_id,pm_version_id,pm_version,pm_cycle_index,pm_due_on,pm_tolerance_days,pm_cycle_ended)
       SELECT a.site_id,p.title||'-'||n,a.id,a.location_id,p.title||' '||n,'preventive','normal',3,now(),now(),'closed',p.id,v.id,1,n,current_date-100+30*n,3,true
       FROM a,p JOIN v ON v.pm_id=p.id, generate_series(1,3) n RETURNING id,title,site_id)
     INSERT INTO pm_cycle_outcome(pm_id,site_id,cycle_index,due_on,ended_on,work_order_id,outcome)
       SELECT p.id,p.site_id,n,current_date-100+30*n,current_date-100+30*n,w.id,'on_time'
       FROM p, generate_series(1,3) n, w WHERE w.title=p.title||' '||n`,
  );
  await planted(
    pool,
    admin,
    `INSERT INTO report_draft(site_id,person_id,report_id,base_revision,name,definition)
     SELECT site_id,person_id,id,0,'Unfinished','{}' FROM report`,
  );
}

for (const lost of [true, false])
  test(`waiting work at a local server that ${lost ? "lost its" : "never had a"} token`, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "hum-ai-waiting-"));
    const path = join(dir, "export.zip");
    let site = "";
    const admin = await fixture(path, async (pool, by, id, local) => {
      site = id;
      await seedQuiet(pool, by, id, local);
      await seedWork(pool, by, id);
      await planted(
        pool,
        by,
        `UPDATE site_ai_setting SET mode='local',slot_mode='local',profile_id='shed',profile_label='Sample shed',
           secret=$1, secret_last4=$2, secret_replaced_at=$3`,
        lost
          ? [TOKEN, TOKEN.slice(-4), new Date("2025-01-01")]
          : [null, null, null],
      );
    });
    const h = await restoreDatabase();
    t.after(() => h.close());
    const check = await checkRestore(path, server, limits);
    assert.ok(check.ok, JSON.stringify(check));
    const client = await h.owner.connect();
    try {
      const result = await loadRestore({
        client,
        check,
        restoreId: randomUUID(),
        admin: {
          personId: admin,
          passwordHash: await hashPassword("Glintmill red pin 2026!"),
        },
      });
      assert.ok(result.ok, JSON.stringify(result));
    } finally {
      client.release();
    }
    const pool = h.app;
    const calls: { url: string; feature: string; authorized: boolean }[] = [];
    const fake: typeof fetch = async (input, init) => {
      calls.push({
        url: String(input),
        feature: init?.body ? JSON.parse(String(init.body)).feature : "check",
        authorized: new Headers(init?.headers).has("authorization"),
      });
      return Response.json({});
    };
    const gateway = createAiGateway({ pool, config, fetch: fake });
    const drafts = createCloseOutDrafts({ pool, gateway });
    await assertQuiet(pool, gateway);
    assert.deepEqual(calls, []);

    // Since the restore: PM1's check came due, PM2's waits for a retry, and a
    // restart cut a close-out draft off.
    const { rows } = await pool.query("SELECT id,title FROM pm ORDER BY title");
    const [due, retry] = rows;
    await planted(
      h.admin,
      admin,
      "DELETE FROM pm_interval_look WHERE pm_id=$1",
      [due.id],
    );
    await planted(
      h.admin,
      admin,
      "UPDATE pm_interval_look SET retry_at=now()-interval '1 hour',tries=1 WHERE pm_id=$1",
      [retry.id],
    );
    await planted(
      h.admin,
      admin,
      `UPDATE closeout_draft SET state='drafting',failed_reason=NULL,updated_at=now()-interval '1 day',
         source_media_id=m.id,source_digest=m.digest
       FROM media m WHERE m.kind='recording' AND m.deleted_at IS NULL`,
    );
    const saved = await pool.query("SELECT * FROM report_draft");

    assert.equal(await sweepIntervalProposals(pool, gateway, new Date()), 0);
    assert.equal(await drafts.sweep(), 1);
    await drafts.idle();
    assert.equal(
      await createReportSummariser(gateway)(
        { siteId: site, name: "Daily", results: [] },
        AbortSignal.timeout(10_000),
      ),
      null,
    );
    await createReportDraftAsks({ pool, gateway }).ask(admin, site, {
      request: "Pumps by downtime",
      earlier: [],
      chart: null,
      picked: { measure: null, asset_type: null },
    });
    const sent = (feature: string) => ({
      url: "http://127.0.0.1:9/ask",
      feature,
      authorized: false,
    });
    assert.deepEqual(
      calls,
      lost
        ? []
        : [
            "pm_interval_proposals",
            "pm_interval_proposals",
            "structured_close_out",
            "ask_hum",
            "report_drafts",
          ].map(sent),
    );

    // Nothing reads as answered: no proposal, and the drafts are still there.
    assert.equal(
      (await pool.query("SELECT FROM pm_interval_proposal")).rowCount,
      0,
    );
    assert.deepEqual(
      (await pool.query("SELECT * FROM report_draft")).rows,
      saved.rows,
    );
    assert.equal(saved.rowCount, 1);
    const draft = async () =>
      (
        await pool.query(
          "SELECT id,state,failed_reason,proposal FROM closeout_draft",
        )
      ).rows[0];
    const { id: order, ...left } = await draft();
    assert.deepEqual(left, {
      state: "failed",
      failed_reason: lost ? "unreachable" : "malformed",
      proposal: null,
    });
    if (!lost) return;

    // As with AI off, that cycle isn't looked at again. The next one is.
    assert.equal(await sweepIntervalProposals(pool, gateway, new Date()), 0);
    assert.deepEqual(
      (await pool.query("SELECT retry_at FROM pm_interval_look")).rows,
      [{ retry_at: null }, { retry_at: null }],
    );
    assert.deepEqual(await drafts.retry(admin, order), {
      error: "work_order_closeout_draft_ai_off",
    });
    assert.deepEqual(calls, []);

    const settings = createAiService({ pool, config, fetch: fake });
    const before = await settings.view(admin, site);
    assert.ok("mode" in before);
    assert.ok(
      "mode" in
        (await settings.setProvider(admin, site, true, {
          version: before.version,
          mode: "local",
          profile_id: "shed",
        })),
    );
    calls.length = 0;
    assert.deepEqual(await drafts.retry(admin, order), { ok: true });
    await drafts.idle();
    await planted(
      h.admin,
      admin,
      `INSERT INTO pm_cycle_outcome(pm_id,site_id,cycle_index,due_on,ended_on,work_order_id,outcome,created_by)
       SELECT pm_id,site_id,4,current_date,current_date,work_order_id,'on_time',created_by
       FROM pm_cycle_outcome WHERE pm_id=$1 AND cycle_index=3`,
      [due.id],
    );
    await sweepIntervalProposals(pool, gateway, new Date());
    assert.deepEqual(calls, [
      sent("structured_close_out"),
      sent("pm_interval_proposals"),
    ]);
  });
