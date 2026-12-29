import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { migrationFiles, updateRecord, withActor } from "@hum/db";
import {
  type ImportFact,
  type ImportReport,
  parseImportAsk,
  parseImportReport,
  parseWorkOrderDetail,
  parseWorkOrdersView,
} from "@hum/session";
import type { PullResponse, ServerRow } from "@hum/sync";
import type { Pool } from "pg";
import { createAiService, parseAiConfig } from "../src/ai.ts";
import { summaryFacts } from "../src/import-ask-facts.ts";
import { hashPassword } from "../src/passwords.ts";
import { signedInPurchasing } from "../src/purchasing.ts";
import { loadRestore } from "../src/restore-load.ts";
import { csv, disclosureAt } from "./import-ai-harness.ts";
import { seedAutomation } from "./restore-automation.ts";
import { restoreDatabase } from "./restore-db.ts";
import { exported, server } from "./restore-fixture.ts";
import { importsAt, startImports } from "./restore-imports.ts";
import { seedLivePrograms } from "./restore-live-programs.ts";
import { comparePlant, readersOf } from "./restore-proof/compare.ts";
import { disconnect, problemsAfter } from "./restore-proof/faults.ts";
import { seedImports } from "./restore-proof/imports.ts";
import { seedOldWork } from "./restore-proof/old-work.ts";
import { seedPartRefresh } from "./restore-proof/part-refresh.ts";
import { DECISIONS, ISSUED_TEXT, seedUpkeep } from "./restore-proof/upkeep.ts";
import {
  checkFirstWeek,
  firstWeekRecord,
  seedFirstWeek,
} from "./restore-proof-first-week.ts";
import { PASSWORD, startSyncHarness } from "./sync-harness.ts";

// Keep row identity, provenance, rejected cells and the actual record behind the link.
// Transaction ids belong to the cluster that loaded the rows.
async function evidence(db: Pool, site: string | null) {
  const records = (
    await db.query(
      `
    SELECT to_jsonb(b) - 'sync_txid' AS batch, to_jsonb(r) - 'sync_txid' AS outcome,
           to_jsonb(l) - 'sync_txid' AS location
    FROM import_batch b JOIN import_batch_row r ON r.batch_id=b.id
    LEFT JOIN location l ON l.id=r.record_id WHERE ($1::uuid IS NULL OR b.site_id=$1) ORDER BY b.number,r.position`,
      [site],
    )
  ).rows;
  const audit = (
    await db.query(
      `SELECT id,table_name,record_id,source_id,source_name,source_by_id FROM audit_entry WHERE source='import'
       AND ($1::uuid IS NULL OR source_id IN (SELECT id FROM import_batch WHERE site_id=$1)) ORDER BY id`,
      [site],
    )
  ).rows;
  return { records, audit };
}

function answered(body: unknown) {
  const answer = parseImportAsk(body);
  assert.ok(answer.outcome === "answered", JSON.stringify(answer));
  return answer.facts;
}

test("restore keeps import evidence without rerunning Ask Hum or Summary (#1508)", (t) =>
  proveRestore(t, false));

test("the invented plant keeps import rows, proposal decisions and Ask Hum evidence (#1507, #1508)", (t) =>
  proveRestore(t, true));

test("one export restores 20 imports, first-week progress and automation history without replay (#1508)", (t) =>
  proveRestore(t, true, true));

async function plantSource(t: TestContext, automation: boolean) {
  const h = await startSyncHarness(
    automation ? { purchasing: { policy: signedInPurchasing } } : {},
  );
  t.after(() => h.close());
  const checkAutomation = automation ? await seedAutomation(h) : null;
  const programs = automation ? await seedLivePrograms(h) : null;
  const { id: site } = await h.createSite("Glint Mill", []);
  const tannery = await seedImports(h);
  const shed = await seedUpkeep(h);
  const photo = {
    id: randomUUID(),
    bytes: Buffer.from("OW Invented posts photo"),
  };
  const walk = await seedOldWork(h, photo);
  const store = await h.createSite("OW Spindle Store", []);
  const parts = await seedPartRefresh(h.appPool, h.admin, store.id);
  const other = await h.person("Lia Mill", "Admin");
  const week = await seedFirstWeek(h.app, (await h.signIn(h.admin)).token);
  const record = await firstWeekRecord(h.pool);
  assert.equal(record.owner, h.admin);
  assert.equal(record.site, week.list.site_id);
  assert.equal(record.report, week.report);
  // Rebuild the facts from every finished report, including undone imports.
  const sites: {
    id: string;
    reports: { report: ImportReport; facts: ImportFact[] }[];
  }[] = [];
  for (const [id, expected] of [
    [tannery, 7],
    [shed.site, 5],
    [walk.site, 4],
    [parts.site, 3],
  ] as const) {
    const api = await importsAt(
      h.appPool,
      id,
      PASSWORD,
      randomUUID(),
      undefined,
      shed.ai,
    );
    const batches = await api.list();
    assert.equal(batches.length, expected);
    const reports = [];
    for (const batch of batches) {
      const report = await api.report(batch.id);
      const facts = summaryFacts(report);
      assert.ok(facts);
      reports.push({ report, facts });
    }
    sites.push({ id, reports });
  }
  return {
    app: h.appPool,
    pool: h.pool,
    site,
    admin: h.admin,
    seal: parts.seal,
    checkAutomation,
    programs,
    weekId: record.id,
    closed: walk.closed,
    async checkHistory(copy: Pool) {
      // The order must still open the issued copy even though the PM now uses
      // a replacement procedure. Keep the original spaces and line endings.
      const issued = await copy.query(
        `SELECT p.switched_off, p.switched_off_reason, o.number,
            (SELECT array_agg(state) FROM hum_pm_import_procedures(p.id)) AS approvals,
            string_agg(x.data, ''::bytea ORDER BY x.part_index) AS bytes
         FROM pm p JOIN work_order w ON w.pm_id=p.id
         JOIN document d ON d.work_order_id=w.id
         JOIN document_version c ON c.id=d.issued_version_id
         JOIN document_version o ON o.id=c.copied_from_id
         JOIN document_part x ON x.version_id=o.id
         WHERE p.id=$1 AND w.site_id=$2 GROUP BY p.id,w.id,o.id`,
        [shed.issued, shed.site],
      );
      assert.deepEqual(issued.rows, [
        {
          switched_off: true,
          switched_off_reason:
            "A replacement for an imported safety procedure was approved",
          number: 1,
          approvals: ["approved"],
          bytes: Buffer.from(ISSUED_TEXT),
        },
      ]);
      for (const sql of [
        "SELECT to_jsonb(d) AS made FROM import_proposal_decision d WHERE site_id=$1",
        "SELECT after_value AS made FROM audit_entry WHERE site_id=$1 AND table_name='import_proposal_decision' AND action='create'",
      ]) {
        const decisions = await copy.query({
          text: `SELECT made->>'target',made->>'about',made->>'decision',made->'used'
          FROM (${sql}) history ORDER BY (made->>'target') COLLATE "C", (made->>'about') COLLATE "C"`,
          values: [shed.site],
          rowMode: "array",
        });
        assert.deepEqual(decisions.rows, DECISIONS);
      }
    },
    async check(copy: Pool, password: string) {
      await checkFirstWeek(copy, h.admin, other, password, week);
      assert.deepEqual(await firstWeekRecord(copy), record);
      assert.deepEqual(
        (
          await copy.query(
            "SELECT switched_off, switched_off_reason FROM pm WHERE id=$1",
            [shed.waiting],
          )
        ).rows,
        [{ switched_off: true, switched_off_reason: "import" }],
      );
      for (const { id, reports } of sites) {
        const restored = await importsAt(
          copy,
          id,
          password,
          randomUUID(),
          undefined,
          shed.ai,
        );
        assert.deepEqual(
          (await restored.list()).map((b) => b.id),
          reports.map(({ report }) => report.id),
        );
        for (const { report, facts } of reports) {
          const read = await restored.report(report.id);
          assert.deepEqual(read.outcomes, report.outcomes);
          assert.deepEqual(read.counts, report.counts);
          assert.deepEqual(summaryFacts(read), facts);
          if (report.id === walk.again) {
            const orders = facts.find((f) => f.id === "new.work_order");
            assert.ok(orders?.about === "records");
            assert.deepEqual(
              orders.links.find((l) => l.record_id === walk.closed)?.rows,
              [
                { source: "walk-work.csv", row: 4 },
                { source: "walk-work.csv", row: 5 },
              ],
            );
          }
        }
        if (id === parts.site) await parts.check(copy, restored);
        if (id === walk.site) {
          await checkWalk(restored, walk);
          assert.deepEqual(
            (
              await copy.query("SELECT work_order_id FROM media WHERE id=$1", [
                photo.id,
              ])
            ).rows,
            [{ work_order_id: walk.cancelled }],
          );
          assert.deepEqual(
            await restored.open(`/api/media/${photo.id}/content`),
            photo.bytes,
          );
        }
        if (id === shed.site) {
          assert.deepEqual(
            await restored.call(
              `/api/sites/${id}/imports/proposals`,
              shed.question,
            ),
            shed.answer,
          );
        }
      }
      assert.equal(shed.sent.length, 1);
    },
  };
}

async function checkWalk(
  api: Awaited<ReturnType<typeof importsAt>>,
  walk: Awaited<ReturnType<typeof seedOldWork>>,
) {
  const { site, hidden, cancelled, closed } = walk;
  const listed = parseWorkOrdersView(
    await api.call(`/api/sites/${site}/work-orders`),
  );
  assert.ok(listed);
  assert.ok(!listed.work_orders.some((w) => w.id === hidden));
  assert.equal(
    listed.work_orders.find((w) => w.id === cancelled)?.status,
    "cancelled",
  );
  const detail = parseWorkOrderDetail(
    await api.call(`/api/work-orders/${closed}`),
  );
  assert.equal(detail?.work_order.status, "closed");
  const days = {
    created_on: "2024-02-01",
    due: "2024-02-20",
    started_on: "2024-02-05",
    completed_on: "2024-02-06",
    closed_on: "2024-02-09",
    closed_there: true,
  };
  assert.deepEqual(detail.work_order.imported, { source_id: "W-3", ...days });
  assert.deepEqual(
    detail.imported_history?.lines.map((l) => [l.remedy, l.time_taken]),
    [
      ["Cut a new key", "3 h 20"],
      ["Pinned Ω", "about 1"],
    ],
  );

  const live = new Map<string, ServerRow>();
  let cursor: string | undefined;
  for (let pageNumber = 0; ; pageNumber++) {
    assert.ok(pageNumber < 100);
    const pull = (await api.call("/api/sync/pull", {
      cursors: cursor ? { [site]: cursor } : {},
    })) as PullResponse;
    const page = pull.pages.find((p) => p.site_id === site);
    assert.ok(page);
    for (const { table, row } of page.rows) {
      if (table !== "work_order") continue;
      if (row.deleted_at) live.delete(row.id);
      else live.set(row.id, row);
    }
    if (!page.more) break;
    cursor = page.cursor;
  }
  assert.ok(!live.has(hidden));
  assert.equal(live.get(cancelled)?.status, "cancelled");
  assert.deepEqual(live.get(closed)?.imported, days);
}

async function millSource(t: TestContext) {
  const source = await restoreDatabase();
  t.after(() => source.close());
  return {
    app: source.app,
    pool: source.app,
    ...(await startImports(source.app)),
    check: null,
  };
}

async function proveRestore(
  t: TestContext,
  plant: boolean,
  automation = false,
) {
  const jobs: string[] = [];
  const provider = createServer(async (req, res) => {
    if (req.url === "/check") return void res.end();
    let body = "";
    for await (const chunk of req) body += chunk;
    const { data } = JSON.parse(body);
    jobs.push(data.question);
    res.end(
      JSON.stringify({
        facts: data.sources.map((s: string) => JSON.parse(s).id),
      }),
    );
  });
  await new Promise<void>((done) => provider.listen(0, "127.0.0.1", done));
  t.after(() => {
    provider.closeAllConnections();
    provider.close();
  });
  const address = provider.address();
  assert.ok(address && typeof address !== "string");
  const config = parseAiConfig(
    {
      local_servers: [
        {
          id: "mill",
          label: "Mill model",
          base_url: `http://127.0.0.1:${address.port}`,
          check_path: "/check",
          request_path: "/run",
          no_training: true,
        },
      ],
    },
    { HUM_AI_SECRET_KEY: randomBytes(32).toString("base64") },
  );
  const source = await (plant ? plantSource(t, automation) : millSource(t));
  const { site, admin } = source;
  const scope = plant ? site : null;
  const ai = createAiService({ pool: source.app, config });
  const on = await ai.setProvider(admin, site, true, {
    version: 0,
    mode: "local",
    profile_id: "mill",
  });
  assert.ok(!("error" in on), JSON.stringify(on));
  await ai.setFeature(admin, site, "import_matching", true);
  const api = await importsAt(
    source.app,
    site,
    PASSWORD,
    randomUUID(),
    undefined,
    { config, fetch },
  );
  const root = `/api/sites/${site}/imports`;
  const file = csv("bays.csv", "ID,Name\nB1,Glint Bay\nB2,\n");
  const sheet = { sheet: null, header_row: 1 };
  const selection = {
    ...sheet,
    mappings: [{ kind: "location", columns: [null, "name"], identify: 0 }],
  };
  const input = { files: [{ ...file, sources: [selection] }] };
  const { digest } = await api.preview(input);
  const disclosure = await disclosureAt(source.app, config, admin, site);
  const review = answered(
    await api.call(`${root}/ask`, {
      question: "Which rows have errors?",
      disclosure,
      open: [],
      files: [{ ...file, sources: [sheet] }],
      plan: { digest, sources: [[selection]] },
    }),
  );
  const missing = review.find((f) => f.id === "error.missing");
  assert.ok(missing?.about === "records");
  assert.deepEqual(
    missing.links.map((l) => l.rows),
    [[{ source: "bays.csv", row: 3 }]],
  );
  const request = { ...input, id: randomUUID(), digest };
  const report = parseImportReport(await api.call(root, request, 201));
  assert.deepEqual(
    report.outcomes.map((r) => [r.source_id, r.result]),
    [
      ["B1", "new"],
      ["B2", "error"],
    ],
  );
  const path = `${root}/${report.id}/summary`;
  const summary = answered(await api.call(path, { disclosure }));
  const facts = summaryFacts(report);
  assert.ok(facts);
  const failed = summary.find((f) => f.id === "error.missing");
  assert.ok(failed?.about === "records");
  assert.equal(failed.count, 1);
  assert.deepEqual(failed.links, missing.links);
  const created = summary.find((f) => f.id === "new.location");
  assert.ok(created?.about === "records");
  assert.equal(created.count, 1);
  assert.deepEqual(created.links, [
    {
      position: 0,
      record_id: report.outcomes[0]?.record_id,
      rows: [{ source: "bays.csv", row: 2 }],
    },
  ]);
  assert.equal(jobs.length, 2);
  assert.match(jobs[0] ?? "", /^import_review\./);
  assert.equal(jobs[1], "import_summary");
  const saved = await evidence(source.app, scope);
  assert.equal(saved.records.length, 2);
  assert.equal(saved.records[0].location.name, "Glint Bay");
  assert.deepEqual(
    saved.audit.map((row) => [
      row.table_name,
      row.record_id,
      row.source_id,
      row.source_by_id,
    ]),
    [
      ["import_batch", report.id, report.id, admin],
      ["location", report.outcomes[0]?.record_id, report.id, admin],
    ],
  );

  server.migrations = migrationFiles();
  const dir = await mkdtemp(join(tmpdir(), "hum-ask-"));
  const check = await exported(source.pool, admin, join(dir, "mill.zip"));
  const target = await restoreDatabase();
  t.after(() => target.close());
  const readers = await readersOf(target.app);
  const client = await target.owner.connect();
  const password = "Fresh mill phrase 87!";
  try {
    const result = await loadRestore({
      client,
      check,
      restoreId: randomUUID(),
      admin: { personId: admin, passwordHash: await hashPassword(password) },
    });
    assert.ok(result.ok, JSON.stringify(result));
  } finally {
    client.release();
  }

  if (source.check) {
    assert.equal(
      (await source.pool.query("SELECT FROM import_batch")).rowCount,
      17 + 3,
    );
    await comparePlant(source.pool, target.app, readers);
    assert.equal(jobs.length, 2);
    // Change only one preserved field on a disposable copy before any sign-in.
    await disconnect(target.app);
    await disconnect(target.owner);
    await disconnect(target.admin);
    const { ids, problems } = await problemsAfter(
      target,
      source.pool,
      readers,
      `UPDATE work_order_import SET closed_on = '2024-02-10'
       WHERE source_id='W-3' AND closed_on='2024-02-09'
         AND work_order_id IN (SELECT id FROM work_order WHERE deleted_at IS NULL)
       RETURNING id`,
    );
    assert.deepEqual(problems, [`work_order_import id=${ids.id}: closed_on`]);
    const balance = await problemsAfter(
      target,
      source.pool,
      readers,
      `UPDATE part_site_cost SET stock_value=stock_value+0.0001
       WHERE part_id='${source.seal}' AND stock_value=20 RETURNING id`,
    );
    assert.deepEqual(balance.problems, [
      `part_site_cost id=${balance.ids.id}: stock_value`,
    ]);
    if (source.checkAutomation) {
      const visibility = await problemsAfter(
        target,
        source.pool,
        readers,
        `UPDATE first_week_list SET hidden=false WHERE id='${source.weekId}' AND hidden RETURNING id`,
      );
      assert.deepEqual(visibility.problems, [
        `first_week_list id=${source.weekId}: hidden`,
      ]);
      const origin = await problemsAfter(
        target,
        source.pool,
        readers,
        `UPDATE work_order_import SET history=replace(history::text,'about 1','about 2')::jsonb
         WHERE work_order_id='${source.closed}' AND source_id='W-3' AND history::text LIKE '%about 1%' RETURNING id`,
      );
      assert.deepEqual(origin.problems, [
        `work_order_import id=${origin.ids.id}: history`,
      ]);
      assert.ok(source.programs);
      await source.programs.checkAuthor(target.app, readers);
      await source.checkHistory(target.app);
      await source.checkAutomation(target, readers);
      await source.programs.checkOff(target.app);
      assert.equal(jobs.length, 2);
    }
    await source.check(target.app, password);
  }
  const restored = await importsAt(
    target.app,
    site,
    password,
    randomUUID(),
    undefined,
    { config, fetch },
  );
  assert.deepEqual(
    (await restored.list()).map((batch) => batch.id),
    [report.id],
  );
  const read = await restored.report(report.id);
  assert.deepEqual(read, { ...report, before_restore: true, undo_first: null });
  assert.deepEqual(await restored.look(report.id), {
    state: "unavailable",
    before_restore: true,
  });
  assert.deepEqual(
    parseImportReport(await restored.call(root, request, 201)),
    read,
  );
  assert.deepEqual(
    await restored.call(root, { ...request, digest: "0".repeat(64) }, 409),
    { error: "id_taken" },
  );
  assert.deepEqual(await evidence(target.app, scope), saved);

  // #1498 answers are transient. Rebuild counts and links locally from the report.
  assert.deepEqual(summaryFacts(read), facts);
  // Negative control: lose the rejected row but keep the totals.
  assert.equal(
    summaryFacts({ ...read, outcomes: read.outcomes.slice(0, 1) }),
    null,
  );
  assert.equal(jobs.length, 2);

  // Only a fresh, explicit request should contact the configured provider.
  const fresh = await disclosureAt(target.app, config, admin, site);
  assert.deepEqual(
    answered(await restored.call(path, { disclosure: fresh })),
    summary,
  );
  assert.deepEqual(jobs.slice(2), ["import_summary"]);
  assert.deepEqual(await evidence(target.app, scope), saved);

  if (source.check && !source.checkAutomation) {
    // Sign-ins have added sessions. Require the specific visibility difference.
    const { id } = await firstWeekRecord(target.app);
    await withActor(target.app, admin, (tx) =>
      updateRecord(tx, "first_week_list", id, { hidden: false }),
    );
    await assert.rejects(
      comparePlant(source.pool, target.app, readers),
      new RegExp(`first_week_list id=${id}: [^\n]*\\bhidden\\b`),
    );
  }
}
