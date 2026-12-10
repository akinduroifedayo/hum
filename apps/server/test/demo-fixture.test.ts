import assert from "node:assert/strict";
import { type ChildProcess, execFile, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { withActor } from "@hum/db";
import { freshDatabase } from "@hum/db/testing";

/**
 * The milestone 2 work check demo (#179): `HUM_FIXTURE=demo pnpm dev:fixture`
 * against a real server on a fresh database, the way the verify-hum launcher
 * runs it, and what the journey's first steps read from it.
 */

const run = promisify(execFile);
const root = fileURLToPath(new URL("../../../", import.meta.url));
const fixturePassword = /const password = "([^"]+)"/.exec(
  fs.readFileSync(path.join(root, "scripts/dev-fixture.mjs"), "utf8"),
)?.[1] as string;

const freePort = () =>
  new Promise<number>((done, fail) => {
    const probe = net.createServer();
    probe.once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const port = (probe.address() as net.AddressInfo).port;
      probe.close(() => done(port));
    });
  });

describe("the work check demo", () => {
  let db: Awaited<ReturnType<typeof freshDatabase>>;
  let server: ChildProcess | undefined;
  let url = "";
  let site = "";
  let motor = "";
  let printed = "";
  let env: NodeJS.ProcessEnv = {};

  const fixture = () =>
    run("node", [path.join(root, "scripts", "dev-fixture.mjs")], {
      cwd: root,
      env: { ...env, HUM_FIXTURE: "demo" },
      timeout: 120_000,
    });
  const signIn = async (email: string) => {
    const res = await fetch(`${url}/api/auth/sign-in`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email,
        password: fixturePassword,
        client: "phone",
        device_id: crypto.randomUUID(),
      }),
    });
    assert.equal(res.status, 200, `sign-in ${email}`);
    return ((await res.json()) as { token: string }).token;
  };
  const get = async (token: string | null, route: string) => {
    const res = await fetch(`${url}${route}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    assert.equal(res.status, 200, route);
    return res.json();
  };
  const count = async (sql: string, params: unknown[]) =>
    (await db.pool.query<{ n: number }>(sql, params)).rows[0]?.n;

  before(async () => {
    db = await freshDatabase();
    const port = await freePort();
    url = `http://127.0.0.1:${port}`;
    const superUrl = (db.pool.options as { connectionString: string })
      .connectionString;
    const appUrl = (db.appPool.options as { connectionString: string })
      .connectionString;
    const base = { ...process.env };
    delete base.NODE_TEST_CONTEXT;
    server = spawn("node", ["src/index.ts"], {
      cwd: path.join(root, "apps/server"),
      env: {
        ...base,
        DATABASE_URL: appUrl,
        PORT: String(port),
        HOST: "127.0.0.1",
        HUM_DEV_FAKE_AI: "1",
        HUM_DEV_FAKE_AI_DELAY_MS: "0",
      },
      stdio: "ignore",
    });
    for (let i = 0; ; i++) {
      const ok = await fetch(`${url}/health`).then(
        (r) => r.ok,
        () => false,
      );
      if (ok) break;
      if (i > 150) throw new Error("server did not start");
      await new Promise((r) => setTimeout(r, 200));
    }
    env = { ...base, HUM_URL: url, DATABASE_URL: superUrl };
    printed = (await fixture()).stdout;
    const found = await db.pool.query<{ site: string; motor: string }>(
      `SELECT s.id AS site, a.id AS motor FROM site s
       JOIN asset a ON a.site_id = s.id AND a.name = 'Drive Motor M-304'
       WHERE s.code = 'D02'`,
    );
    site = found.rows[0]?.site as string;
    motor = found.rows[0]?.motor as string;
  });

  after(async () => {
    server?.kill("SIGTERM");
    await db?.close();
  });

  it("prints the M-304 QR link, and the label opens the no-account report form", async () => {
    const link = /(\/q\/[al][A-Za-z0-9_-]{22})\b/.exec(printed)?.[1];
    assert.ok(link, printed);
    const label = (await get(null, `/api/public/labels/${link.slice(3)}`)) as {
      outcome: string;
    };
    assert.equal(label.outcome, "form");
  });

  it("gives D02 the Motor bearing check template, which a Planner can apply", async () => {
    const priya = await signIn("priya.nair@example.test");
    const answer = JSON.stringify(
      await get(priya, `/api/sites/${site}/checklist-templates`),
    );
    assert.match(answer, /Motor bearing check/);
    assert.match(answer, /Bearing temperature after a 5 minute run/);
  });

  it("puts the M-304 bearing replacement PDF on the motor, uploaded and kept on phones", async () => {
    const dana = await signIn("dana.reyes@example.test");
    assert.match(
      JSON.stringify(await get(dana, `/api/assets/${motor}/documents`)),
      /M-304 bearing replacement/,
    );
    const doc = await db.pool.query<{
      keep_on_phones: boolean;
      verified: boolean;
      mime_type: string;
    }>(
      `SELECT d.keep_on_phones, v.verified_at IS NOT NULL AS verified, v.mime_type
       FROM document d JOIN document_version v ON v.document_id = d.id
       WHERE d.asset_id = $1 AND d.title = 'M-304 bearing replacement'`,
      [motor],
    );
    assert.deepEqual(doc.rows, [
      { keep_on_phones: true, verified: true, mime_type: "application/pdf" },
    ]);
  });

  it("gives the contractor guest their own job: Scheduled on a weekday Day shift for Crew A, led by Dana", async () => {
    const job = (
      await db.pool.query<{
        status: string;
        crew: string | null;
        shift: string | null;
        day: string | null;
        dow: number;
        lead: string | null;
      }>(
        `SELECT w.status, c.name AS crew, sh.name AS shift,
                w.scheduled_day::text AS day,
                extract(isodow FROM w.scheduled_day)::int AS dow,
                (SELECT l.email FROM login l WHERE l.person_id = w.lead_id) AS lead
         FROM work_order w
         LEFT JOIN site_crew c ON c.id = w.crew_id
         LEFT JOIN site_shift sh ON sh.id = w.scheduled_shift_id
         WHERE w.site_id = $1 AND w.asset_id = $2 AND w.title = 'M-304 coupling guard refit'`,
        [site, motor],
      )
    ).rows;
    assert.equal(job.length, 1);
    assert.equal(job[0]?.status, "scheduled");
    assert.equal(job[0]?.crew, "Crew A");
    assert.equal(job[0]?.shift, "Day shift");
    assert.ok((job[0]?.dow ?? 7) <= 5, `weekday, got ${job[0]?.day}`);
    assert.equal(job[0]?.lead, "dana.reyes@example.test");
  });

  it("can run again without adding anything twice", async () => {
    await fixture();
    assert.equal(
      await count(
        "SELECT count(*)::int AS n FROM checklist_template WHERE site_id = $1 AND name = 'Motor bearing check'",
        [site],
      ),
      1,
    );
    assert.equal(
      await count(
        "SELECT count(*)::int AS n FROM document WHERE asset_id = $1 AND title = 'M-304 bearing replacement'",
        [motor],
      ),
      1,
    );
    assert.equal(
      await count(
        "SELECT count(*)::int AS n FROM work_order WHERE site_id = $1 AND title = 'M-304 coupling guard refit'",
        [site],
      ),
      1,
    );
  });

  it("finishes the upload and Keep on phones when a run stopped after adding the document", async () => {
    // A run that stopped right after POST /api/documents: the row and its
    // version exist, nothing uploaded, not kept on phones.
    const old = await db.pool.query<{
      byte_size: number;
      part_size: number;
      digest: string;
    }>(
      `SELECT v.byte_size, v.part_size, v.digest FROM document d
       JOIN document_version v ON v.document_id = d.id
       WHERE d.asset_id = $1 AND d.title = 'M-304 bearing replacement'`,
      [motor],
    );
    const file = old.rows[0];
    assert.ok(file);
    const admin = await db.pool.query<{ id: string }>(
      "SELECT id FROM person WHERE company_role = 'Admin' ORDER BY created_at LIMIT 1",
    );
    await withActor(db.pool, admin.rows[0]?.id as string, (tx) =>
      tx.client.query(
        "UPDATE document SET archived_at = now() WHERE asset_id = $1 AND title = 'M-304 bearing replacement'",
        [motor],
      ),
    );
    const priya = await signIn("priya.nair@example.test");
    const made = await fetch(`${url}/api/documents`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${priya}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        owner: { kind: "asset", id: motor },
        title: "M-304 bearing replacement",
        file: {
          version_id: crypto.randomUUID(),
          file_name: "m-304-bearing-replacement.pdf",
          mime_type: "application/pdf",
          byte_size: Number(file.byte_size),
          part_size: Number(file.part_size),
          part_count: 1,
          digest: file.digest,
        },
      }),
    });
    assert.equal(made.status, 201);

    await fixture();
    const doc = await db.pool.query<{
      keep_on_phones: boolean;
      verified: boolean;
    }>(
      `SELECT d.keep_on_phones, v.verified_at IS NOT NULL AS verified
       FROM document d JOIN document_version v ON v.document_id = d.id
       WHERE d.asset_id = $1 AND d.title = 'M-304 bearing replacement'
         AND d.archived_at IS NULL`,
      [motor],
    );
    assert.deepEqual(doc.rows, [{ keep_on_phones: true, verified: true }]);
  });
});
