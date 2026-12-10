#!/usr/bin/env node
/**
 * The milestone 2 work check demo (#179): what the base fixture's company,
 * Northfield Foods, needs on top so the whole journey runs on a clean
 * install. Every name, email and file is made up.
 *
 *   HUM_FIXTURE=demo HUM_DEV_FAKE_AI=1 pnpm dev:fixture
 *   node scripts/dev-fixture-demo.mjs        (again later; safe to repeat)
 *
 * It adds, at Dallas Plant 02:
 * - the checklist template "Motor bearing check" (three steps)
 * - the technical document "M-304 bearing replacement" (a one-page PDF) on
 *   Drive Motor M-304, kept on phones
 * and prints the link the M-304 QR label opens (`/q/<token>`), which the
 * journey starts from. The journey itself is the walk-through in
 * .agents/skills/verify-hum/features/m2-journey.md.
 */

import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { createRecord, withActor } = await import("../packages/db/src/index.ts");
const { labelToken } = await import("../packages/session/src/labels.ts");

const server = process.env.HUM_URL ?? "http://localhost:4000";
const databaseUrl =
  process.env.DATABASE_URL ?? "postgres://hum@127.0.0.1:54329/hum_dev";

const password = /const password = "([^"]+)"/.exec(
  fs.readFileSync(new URL("./dev-fixture.mjs", import.meta.url), "utf8"),
)?.[1];

export const DEMO = {
  asset: "Drive Motor M-304",
  template: "Motor bearing check",
  templateSteps: [
    ["pass_fail", "Lock out and tag the motor", true],
    ["reading", "Bearing temperature after a 5 minute run", true],
    ["note", "Anything unusual about the bearing or shaft", false],
  ],
  document: "M-304 bearing replacement",
  documentLines: [
    "M-304 bearing replacement (synthetic sample)",
    "1. Lock out and tag the drive motor at the Line 3 panel.",
    "2. Remove the fan cover and pull the drive end bearing.",
    "3. Fit the new 6309-2RS bearing and refit the cover.",
    "4. Run for 5 minutes and read the bearing temperature.",
  ],
};

/** A one-page PDF that shows `lines`, with a correct cross-reference table. */
export function samplePdf(lines) {
  const text = lines
    .map((line, i) => {
      const safe = line.replace(/[\\()]/g, (c) => `\\${c}`);
      return `BT /F1 12 Tf 56 ${760 - i * 22} Td (${safe}) Tj ET`;
    })
    .join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const at of offsets) out += `${String(at).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out);
}

async function api(path, { token, body, method = "POST", raw, headers } = {}) {
  const res = await fetch(`${server}${path}`, {
    method,
    headers: {
      "content-type": raw ? "application/octet-stream" : "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { text };
  }
  return { status: res.status, json };
}

async function tokenFor(email) {
  const res = await api("/api/auth/sign-in", {
    body: {
      email,
      password,
      client: "phone",
      device_id: "0b0a7c4e-5eed-4ba7-8c0d-17900000d3e0",
    },
  });
  if (res.status !== 200 || !res.json?.token)
    throw new Error(`sign-in for ${email} failed: ${res.status}`);
  return res.json.token;
}

const one = async (client, sql, params) =>
  (await client.query(sql, params)).rows[0];

/** Seeds the demo extras and returns what the walk-through needs. */
export async function seedDemo(pool) {
  const found = await one(
    pool,
    `SELECT p.id AS admin, s.id AS site
     FROM person p JOIN site s ON s.organisation_id = p.organisation_id
     WHERE p.company_role = 'Admin' AND s.code = 'D02' AND s.deleted_at IS NULL
     ORDER BY p.created_at LIMIT 1`,
  );
  if (!found) throw new Error("run pnpm dev:fixture first (no D02 site)");
  const { admin, site } = found;
  const motor = await one(
    pool,
    "SELECT id FROM asset WHERE site_id = $1 AND name = $2",
    [site, DEMO.asset],
  );
  if (!motor) throw new Error(`run pnpm dev:fixture first (no ${DEMO.asset})`);

  await withActor(pool, admin, async (tx) => {
    const there = await one(
      tx.client,
      "SELECT 1 FROM checklist_template WHERE site_id = $1 AND lower(name) = lower($2)",
      [site, DEMO.template],
    );
    if (!there)
      await createRecord(tx, "checklist_template", {
        site_id: site,
        name: DEMO.template,
        steps: JSON.stringify(
          DEMO.templateSteps.map(([kind, title, required]) => ({
            section: "",
            title,
            kind,
            required,
            reading_min: kind === "reading" ? 20 : null,
            reading_max: kind === "reading" ? 80 : null,
            reading_unit: kind === "reading" ? "°C" : null,
          })),
        ),
      });
  });

  // The document goes through Hum's own upload, as Priya (Planner) adds it.
  const doc = await one(
    pool,
    `SELECT id FROM document WHERE asset_id = $1 AND title = $2 AND archived_at IS NULL`,
    [motor.id, DEMO.document],
  );
  if (!doc) {
    const priya = await tokenFor("priya.nair@example.test");
    const bytes = samplePdf(DEMO.documentLines);
    const partHash = createHash("sha256").update(bytes).digest();
    const made = await api("/api/documents", {
      token: priya,
      body: {
        owner: { kind: "asset", id: motor.id },
        title: DEMO.document,
        file: {
          version_id: randomUUID(),
          file_name: "m-304-bearing-replacement.pdf",
          mime_type: "application/pdf",
          byte_size: bytes.length,
          part_size: 64 * 1024,
          part_count: 1,
          digest: createHash("sha256").update(partHash).digest("hex"),
        },
      },
    });
    if (made.status !== 201)
      throw new Error(
        `adding ${DEMO.document}: ${made.status} ${JSON.stringify(made.json)}`,
      );
    const { document_id, version_id } = made.json;
    const part = await api(`/api/document-versions/${version_id}/parts/0`, {
      method: "PUT",
      token: priya,
      raw: bytes,
      headers: { "x-hum-part-sha256": partHash.toString("hex") },
    });
    if (part.status !== 200 || !part.json?.verified_at)
      throw new Error(`uploading ${DEMO.document}: ${part.status}`);
    const keep = await api(`/api/documents/${document_id}/keep-on-phones`, {
      method: "PUT",
      token: priya,
      body: { keep: true },
    });
    if (keep.status !== 200)
      throw new Error(`keeping ${DEMO.document} on phones: ${keep.status}`);
  }

  const qr = `/q/${labelToken({ kind: "asset", id: motor.id })}`;
  console.log(
    `Demo at D02: checklist template "${DEMO.template}", document ` +
      `"${DEMO.document}" on ${DEMO.asset} (kept on phones). ` +
      `The ${DEMO.asset} QR label opens ${qr} on the web app.`,
  );
  return { site, motor: motor.id, qr };
}

export async function runDemo() {
  if (!password) throw new Error("cannot read the fixture password");
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    return await seedDemo(pool);
  } finally {
    await pool.end();
  }
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])
)
  await runDemo();
