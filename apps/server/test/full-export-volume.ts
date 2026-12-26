import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createRecord, withActor } from "@hum/db";
import type { About } from "./full-export-package.ts";
import { generateWorkOrders } from "./import-fixtures/generate.ts";
import { startSyncHarness } from "./sync-harness.ts";

/**
 * Exports the large invented plant (`import-fixtures/generate.ts`, 50,000 work
 * orders) with photos, and prints how long it took and how big it is (#1466).
 * Run by hand; `docs/full-export.md` records the results.
 *
 *   node apps/server/test/full-export-volume.ts [photos] [bytes per photo]
 */

const photos = Number(process.argv[2] ?? 1000);
const photoBytes = Number(process.argv[3] ?? 400_000);
const PART = 256 * 1024;
const MB = 1024 * 1024;

const h = await startSyncHarness();
const dir = await fs.mkdtemp(path.join(os.tmpdir(), "hum-export-volume-"));
try {
  const site = (await h.createSite("Glintkiln", [])).id;
  const location = await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "location", { site_id: site, name: "Hall", code: "HALL" }),
  );
  const loading = Date.now();
  generateWorkOrders(dir);
  const titles: string[] = [];
  for (let page = 1; page <= 100; page++) {
    const csv = await fs.readFile(
      path.join(dir, "volume", `work-orders-${page}.csv`),
      "utf8",
    );
    for (const line of csv.trim().split("\n").slice(1))
      titles.push(line.split(",")[1] ?? "");
  }
  // The importer isn't built yet, so the rows and their audit entries go in as
  // the triggers would write them, past the triggers.
  const seed = await h.pool.connect();
  await seed.query(
    "SET session_replication_role = replica; SET hum.actor = 'volume'",
  );
  await seed.query(
    `INSERT INTO work_order (site_id, location_id, code, title, work_type, urgency, priority, target_from, finish_by)
     SELECT $1, $2, 'WO-' || place, title, 'inspection', 'normal', 3, now(), now()
     FROM unnest($3::text[]) WITH ORDINALITY t (title, place)`,
    [site, location.id, titles],
  );
  await seed.query(
    `INSERT INTO audit_entry (organisation_id, site_id, table_name, record_id, action, after_value, sync_seq, created_at, created_by)
     SELECT s.organisation_id, s.id, 'work_order', w.id, 'create', to_jsonb(w), 1, now(), $1
     FROM work_order w JOIN site s ON s.id = w.site_id`,
    [h.admin],
  );
  const photo = randomBytes(photoBytes);
  for (let n = 0; n < photos; n++) {
    photo.writeUInt32BE(n);
    const count = Math.ceil(photoBytes / PART);
    const media = await seed.query<{ id: string }>(
      `INSERT INTO media (id, site_id, work_order_id, kind, mime_type, byte_size, part_size, part_count, digest, verified_at)
       SELECT gen_random_uuid(), $1, w.id, 'photo', 'image/jpeg', $2, $3, $4, $5, now()
       FROM (SELECT id FROM work_order ORDER BY id OFFSET $6 LIMIT 1) w RETURNING id::text`,
      [site, photoBytes, PART, count, "0".repeat(64), n % 1000],
    );
    for (let index = 0; index < count; index++) {
      const data = photo.subarray(index * PART, (index + 1) * PART);
      await seed.query(
        "INSERT INTO media_part (site_id, media_id, part_index, byte_size, sha256, data) VALUES ($1, $2, $3, $4, $5, $6)",
        [
          site,
          media.rows[0]?.id,
          index,
          data.length,
          createHash("sha256").update(data).digest("hex"),
          data,
        ],
      );
    }
  }
  seed.release(true);
  await h.pool.query("ANALYZE");

  console.log(`loaded in ${Math.round((Date.now() - loading) / 1000)} s`);
  const before = process.memoryUsage().rss;
  let most = before;
  const watch = setInterval(() => {
    most = Math.max(most, process.memoryUsage().rss);
  }, 100);
  const started = Date.now();
  await h.fullExports.start(
    h.admin,
    { company: "Admin", site: [] },
    { siteId: site, after: null },
  );
  await h.fullExports.idle();
  const seconds = (Date.now() - started) / 1000;
  clearInterval(watch);
  const { latest } = await h.fullExports.page(h.admin);
  assert.equal(latest?.state, "ready");

  const zip = path.join(dir, "package.zip");
  const file = await h.fullExports.download(h.admin, latest?.id ?? "");
  assert.ok(file);
  await pipeline(Readable.fromWeb(file.body as never), createWriteStream(zip));
  const out = path.join(dir, "out");
  execFileSync("unzip", ["-q", zip, "-d", out]);
  const about = JSON.parse(
    await fs.readFile(path.join(out, "about.json"), "utf8"),
  ) as About;
  assert.equal(about.records.work_order?.count, titles.length);
  assert.equal(
    about.files.filter((f) => f.path.startsWith("files/photos/")).length,
    photos,
  );
  for (const f of about.files) {
    const hash = createHash("sha256");
    await pipeline(createReadStream(path.join(out, f.path)), hash);
    assert.equal(hash.digest("hex"), f.sha256, f.path);
  }
  console.log({
    work_orders: titles.length,
    audit_entries: about.records.audit_entry?.count,
    photos,
    unpacked_mb: Math.round(about.files.reduce((n, f) => n + f.bytes, 0) / MB),
    zip_mb: Math.round((latest?.byte_size ?? 0) / MB),
    estimate_mb: Math.round((latest?.needed_bytes ?? 0) / MB),
    seconds: Math.round(seconds * 10) / 10,
    memory_added_mb: Math.round((most - before) / MB),
    files_checked: about.files.length,
  });
} finally {
  await fs.rm(dir, { recursive: true, force: true });
  await h.close();
}
