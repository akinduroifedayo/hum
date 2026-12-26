import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import { writePackage } from "../src/full-export-build.ts";
import { sha256 } from "./full-export-package.ts";
import { startSyncHarness } from "./sync-harness.ts";
export const server = { version: "v1.10.0", migrations: [] as string[] };
export const limits = {
  metadataBytes: 8 * 1024 ** 2,
  entries: 10000,
  expandedBytes: 128 * 1024 ** 2,
  indexedRows: 10000,
  lineBytes: 2 * 1024 ** 2,
};
export const part = 65536;
export const manual = randomBytes(part * 3 + 13);
export const flagPhoto = Buffer.concat([
  Buffer.from([255, 216, 255]),
  randomBytes(61),
]);
export const photo = randomBytes(part * 10 + 13);
export const partial = randomBytes(part);

export async function fixture(path: string) {
  let admin: string;
  const h = await startSyncHarness();
  try {
    admin = h.admin;
    const ended = await h.person("Ena Past", "Admin");
    const local = await h.person("Ivo West");
    const site_id = (await h.createSite("Tinmill", [local], ["Admin"])).id;
    const { organisation_id } =
      (
        await h.pool.query<{ organisation_id: string }>(
          "SELECT organisation_id FROM site WHERE id=$1",
          [site_id],
        )
      ).rows[0] ?? {};
    assert.ok(organisation_id);
    await withActor(h.pool, h.admin, async (tx) => {
      await updateRecord(tx, "person", ended, {
        access_ended_at: new Date(),
        access_ended_by: admin,
      });
      const location = await createRecord(tx, "location", {
        site_id,
        name: 'Room "B"\nwest',
        code: "B",
      });
      const doc = await createRecord(tx, "document", {
        id: randomUUID(),
        organisation_id,
        site_id,
        location_id: location.id,
        title: "Room manual",
      });
      const chunks = Array.from(
        { length: Math.ceil(manual.length / part) },
        (_, i) => manual.subarray(i * part, (i + 1) * part),
      );
      const version = await createRecord(tx, "document_version", {
        id: randomUUID(),
        organisation_id,
        site_id,
        document_id: doc.id,
        file_name: "Room.PDF",
        mime_type: "application/pdf",
        byte_size: manual.length,
        part_size: part,
        part_count: chunks.length,
        digest: sha256(
          Buffer.concat(chunks.map((b) => Buffer.from(sha256(b), "hex"))),
        ),
      });
      for (const [part_index, data] of chunks.entries())
        await createRecord(tx, "document_part", {
          organisation_id,
          site_id,
          version_id: version.id,
          part_index,
          byte_size: data.length,
          sha256: sha256(data),
          data,
        });
      await updateRecord(tx, "document_version", version.id, {
        verified_at: new Date(),
        number: 1,
      });
      await createRecord(tx, "equipment_flag_photo", {
        site_id,
        data: flagPhoto.toString("base64"),
      });
      const order = await createRecord(tx, "work_order", {
        site_id,
        location_id: location.id,
        title: "Check pin",
        work_type: "inspection",
        urgency: "normal",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(),
      });
      for (const kind of ["photo", "partial", "deleted"]) {
        const data =
          kind === "photo"
            ? photo
            : kind === "partial"
              ? Buffer.concat([randomBytes(part), partial])
              : randomBytes(700);
        const pieces = Array.from(
          { length: Math.ceil(data.length / part) },
          (_, i) => data.subarray(i * part, (i + 1) * part),
        );
        const recording = kind === "deleted";
        const media = await createRecord(tx, "media", {
          id: randomUUID(),
          site_id,
          work_order_id: order.id,
          kind: recording ? "recording" : "photo",
          mime_type: recording ? "audio/mp4" : "image/jpeg",
          byte_size: data.length,
          part_size: part,
          part_count: pieces.length,
          digest: sha256(
            Buffer.concat(pieces.map((b) => Buffer.from(sha256(b), "hex"))),
          ),
          ...(recording && { duration_ms: 1200 }),
        });
        for (const [part_index, data] of pieces.entries()) {
          if (kind === "partial" && part_index === 0) continue;
          await createRecord(tx, "media_part", {
            site_id,
            media_id: media.id,
            part_index,
            byte_size: data.length,
            sha256: sha256(data),
            data,
          });
        }
        if (kind !== "partial")
          await updateRecord(tx, "media", media.id, {
            verified_at: new Date(),
          });
        if (recording) {
          await updateRecord(tx, "media", media.id, {
            purged_at: new Date(),
            purge_reason: "deleted",
          });
          await tx.client.query(
            "UPDATE media_part SET data = NULL WHERE media_id = $1",
            [media.id],
          );
          await removeRecord(tx, "media", media.id);
        }
      }
    });
    const db = await h.pool.connect();
    try {
      await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const applied = await db.query<{ name: string }>(
        "SELECT name FROM schema_migration",
      );
      server.migrations = applied.rows.map((row) => row.name);
      const chunks: Uint8Array[] = [];
      await writePackage(
        {
          db,
          snapshotAt: new Date(),
          madeBy: admin,
          humVersion: "1.9",
          async progress() {},
        },
        new WritableStream({
          write(b) {
            chunks.push(b);
          },
        }),
      );
      await writeFile(path, Buffer.concat(chunks));
    } finally {
      db.release(true);
    }
  } finally {
    await h.close();
  }
  return admin;
}
