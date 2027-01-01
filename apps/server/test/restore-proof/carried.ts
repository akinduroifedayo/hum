import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mediaDigest, sha256 } from "@hum/sync";
import type pg from "pg";
import { createApp } from "../../src/app.ts";
import { checkRestore } from "../../src/restore-reader.ts";
import { editArchive, limits, replace, server } from "../restore-fixture.ts";
import { services } from "../sync-harness.ts";
import { carriedSafety, failureRulings } from "./equipment.ts";

/** Each carried safety document as stored: its record, its issued copy and the approved original. */
async function records(pool: pg.Pool) {
  const { rows } = await pool.query(
    `SELECT to_jsonb(d) - 'sync_txid' AS document, to_jsonb(c) - 'sync_txid' AS copy,
       to_jsonb(o) - 'sync_txid' AS original
     FROM document_version c JOIN document d ON d.id = c.document_id
     JOIN document_version o ON o.id = c.copied_from_id
     WHERE c.id = ANY($1) ORDER BY c.id`,
    [(await carriedSafety(pool)).map(({ version_id }) => version_id)],
  );
  return rows;
}

async function partsOf(pool: pg.Pool, version: string) {
  const { rows } = await pool.query<{ data: Buffer }>(
    "SELECT data FROM document_part WHERE version_id = $1 ORDER BY part_index",
    [version],
  );
  return rows.map(({ data }) => data);
}

/**
 * The work orders that carry the lockout still do on `restored`, and Hum opens
 * the approved original's own bytes from each. It signs in there, so give it a
 * copy of the restored install.
 */
export async function assertCarriedSafety(
  source: pg.Pool,
  restored: pg.Pool,
  admin: { id: string; password: string },
) {
  const carried = await carriedSafety(source);
  assert.equal(carried.length, 2);
  assert.deepEqual(await carriedSafety(restored), carried);
  const rulings = await failureRulings(source);
  assert.ok(rulings[0]?.length, "the plant holds a corrected failure");
  assert.deepEqual(await failureRulings(restored), rulings);
  const stored = await records(restored);
  assert.deepEqual(stored, await records(source));
  for (const { document, copy, original } of stored) {
    assert.ok(document.safety && copy.approved_by && copy.approved_at);
    for (const field of [
      "digest",
      "approved_by",
      "approved_at",
      "approved_by_name",
      "approved_role",
    ])
      assert.equal(copy[field], original[field], field);
  }

  const api = services(restored);
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: api,
  });
  const { rows } = await restored.query<{ email: string }>(
    "SELECT email FROM login WHERE person_id = $1",
    [admin.id],
  );
  const signedIn = await api.auth.signIn({
    email: rows[0]?.email ?? "",
    password: admin.password,
    client: "phone",
    device_id: randomUUID(),
  });
  assert.ok(signedIn.ok);
  const headers = { authorization: `Bearer ${signedIn.token}` };
  for (const row of carried) {
    assert.deepEqual(await partsOf(restored, row.version_id), []);
    const parts = await partsOf(restored, row.original_id);
    assert.deepEqual(parts, await partsOf(source, row.original_id));
    const digest = mediaDigest(parts.map((data) => sha256(data)));
    const path = `/api/work-orders/${row.work_order_id}/documents`;
    const listed = await app.request(path, { headers });
    assert.equal(listed.status, 200);
    const shown = JSON.stringify(await listed.json());
    assert.ok(shown.includes(row.version_id) && shown.includes(digest));
    const opened = await app.request(
      `/api/document-versions/${row.version_id}/content`,
      { headers },
    );
    assert.equal(opened.status, 200);
    assert.equal(opened.headers.get("etag"), `"${digest}"`);
    assert.deepEqual(
      Buffer.from(await opened.arrayBuffer()),
      Buffer.concat(parts),
    );
  }
}

type Edit = Parameters<typeof editArchive>[2];
type Row = Record<string, unknown>;

/**
 * What Hum says of this plant's own package once the lockout's original is
 * damaged. It refuses each before it opens a database, so nothing is loaded.
 */
export async function carriedSafetyRefusals(
  source: pg.Pool,
  archive: Map<string, Uint8Array>,
  folder: () => Promise<string>,
) {
  const [carried] = await carriedSafety(source);
  assert.ok(carried);
  const { original_id, version_id } = carried;
  const file = `files/documents/${original_id}.pdf`;
  assert.ok(archive.has(file));
  const { rows } = await source.query<{ id: string }>(
    `SELECT id FROM document_version WHERE approved_at IS NOT NULL
       AND copied_from_id IS NULL AND id <> $1 ORDER BY id LIMIT 1`,
    [original_id],
  );
  const other = rows[0]?.id;
  assert.ok(other);
  const versions =
    (change: (rows: Row[]) => Row[]): Edit =>
    (about, files) => {
      const meta = about.records.document_version;
      assert.ok(meta);
      const kept = change(
        Buffer.from(files.get(meta.path) ?? [])
          .toString()
          .trimEnd()
          .split("\n")
          .map((line) => JSON.parse(line)),
      );
      meta.count = kept.length;
      const lines = kept.map((row) => `${JSON.stringify(row)}\n`);
      replace(about, files, meta.path, lines.join(""));
    };
  const refused = async (edit: Edit) => {
    const path = await editArchive(archive, await folder(), edit);
    const result = await checkRestore(path, server, limits);
    return result.ok ? "accepted" : result.failure;
  };
  return {
    file,
    unchanged: await refused(() => {}),
    "bytes missing": await refused((_, files) => {
      files.delete(file);
    }),
    "bytes altered": await refused((_, files) => {
      const bytes = Buffer.from(files.get(file) ?? []);
      bytes[9] = (bytes[9] ?? 0) ^ 1;
      files.set(file, bytes);
    }),
    "record missing": await refused(
      versions((rows) => rows.filter(({ id }) => id !== original_id)),
    ),
    "copy of another original": await refused(
      versions((rows) =>
        rows.map((row) =>
          row.id === version_id ? { ...row, copied_from_id: other } : row,
        ),
      ),
    ),
  };
}
