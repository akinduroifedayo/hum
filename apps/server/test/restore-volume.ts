/** Linux, invented data only. node apps/server/test/restore-volume.ts [photos] */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrationFiles } from "@hum/db";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { restoreDatabase } from "./restore-db.ts";

import { generate } from "./restore-volume-source.ts";

const count = Number(process.argv[2] ?? 256);
const dir = await mkdtemp(join(tmpdir(), "hum-load-volume-"));
const path = join(dir, "package.zip");

try {
  const personId = await generate(path, count);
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
