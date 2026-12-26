/** Linux, invented data only. node apps/server/test/restore-volume.ts [photos] */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { createRecord, migrationFiles, withActor } from "@hum/db";
import { writePackage } from "../src/full-export-build.ts";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { sha256 } from "./full-export-package.ts";
import { restoreDatabase } from "./restore-db.ts";
import { startSyncHarness } from "./sync-harness.ts";

const count = Number(process.argv[2] ?? 256);
const dir = await mkdtemp(join(tmpdir(), "hum-load-volume-"));
const path = join(dir, "package.zip");

async function generate() {
  const h = await startSyncHarness();
  try {
    const site_id = (await h.createSite("Copper Mill", [])).id;
    await withActor(h.pool, h.admin, async (tx) => {
      const location = await createRecord(tx, "location", {
        site_id,
        name: "Pump house",
        code: "PUMP",
      });
      const order = await createRecord(tx, "work_order", {
        site_id,
        location_id: location.id,
        title: "Test valves",
        work_type: "inspection",
        urgency: "normal",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(),
      });
      await tx.client.query(
        `INSERT INTO hum_event(organisation_id,site_id,kind,record_table,record_id,actor,source,payload,dispatched_at)
        SELECT organisation_id,id,'work_order_changed','work_order',$1,$2,'person',
          jsonb_build_object('note',repeat('a',$3)),now() FROM site WHERE id=$4`,
        [order.id, h.admin, 2 * 1024 ** 2 - 2048, site_id],
      );
      const data = randomBytes(4 * 1024 * 1024);
      const hash = sha256(data);
      await tx.client.query(
        `INSERT INTO media(id,site_id,work_order_id,kind,mime_type,byte_size,part_size,part_count,digest)
 SELECT gen_random_uuid(),$1,$2,'photo','image/jpeg',$3::integer,$3::integer,1,$4 FROM generate_series(1,$5)`,
        [
          site_id,
          order.id,
          data.length,
          sha256(Buffer.from(hash, "hex")),
          count,
        ],
      );
      await tx.client.query(
        `INSERT INTO media_part(site_id,media_id,part_index,byte_size,sha256,data)
 SELECT site_id,id,0,byte_size,$1,$2 FROM media`,
        [hash, data],
      );
      await tx.client.query("UPDATE media SET verified_at=now()");
    });
    const db = await h.pool.connect();
    try {
      await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await writePackage(
        {
          db,
          madeBy: h.admin,
          humVersion: "1.9",
          snapshotAt: new Date(),
          async progress() {},
        },
        Writable.toWeb(createWriteStream(path, { mode: 0o600 })),
      );
    } finally {
      db.release(true);
    }
    return h.admin;
  } finally {
    await h.close();
  }
}
try {
  const personId = await generate();
  const bytes = (await stat(path)).size;
  const start = Date.now();
  const check = await checkRestore(
    path,
    { version: "1.9", migrations: migrationFiles() },
    {
      entries: count + 512,
      indexedRows: count * 10 + 1000,
      metadataBytes: 64 * 1024 ** 2,
      lineBytes: 2 * 1024 ** 2,
      expandedBytes: bytes * 2,
    },
  );
  assert.ok(check.ok);
  const checkMs = Date.now() - start;
  const h = await restoreDatabase();
  const client = await h.owner.connect();
  try {
    const pid = (await client.query("SELECT pg_backend_pid() pid")).rows[0].pid;
    const passwordHash = await hashPassword(randomUUID());
    let peak = process.memoryUsage.rss();
    const sample = setInterval(() => {
      peak = Math.max(peak, process.memoryUsage.rss());
    }, 25).unref();
    const from = Date.now();
    let longestLine = 0;
    const result = await loadRestore({
      client,
      check: {
        ...check,
        replay(consumer) {
          return check.replay({
            ...consumer,
            record(table, line) {
              longestLine = Math.max(longestLine, Buffer.byteLength(line));
              return consumer.record(table, line);
            },
          });
        },
      },
      admin: { personId, passwordHash },
      restoreId: randomUUID(),
    });
    clearInterval(sample);
    const loadMs = Date.now() - from;
    assert.ok(result.ok);
    const status = await readFile(`/proc/${pid}/status`, "utf8");
    const backendKiB = Number(/^VmHWM:\s+(\d+)/m.exec(status)?.[1]);
    assert.ok(backendKiB > 0);
    assert.equal(result.files, count);
    const part = (
      await client.query(
        "SELECT max(octet_length(data)) AS size FROM media_part",
      )
    ).rows[0].size;

    assert.equal(part, 4194304);
    assert.ok(longestLine > 2 * 1024 ** 2 - 4096);
    console.log({
      bytes,
      part,
      longestLine,
      checkMs,
      loadMs,
      ...result,
      loaderPeakKiB: Math.ceil(peak / 1024),
      backendKiB,
    });
  } finally {
    client.release();
    await h.close();
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
