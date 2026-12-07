import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import {
  type ActorTx,
  createRecord,
  type Organisation,
  type RecordFields,
  readAuditTrail,
  removeRecord,
  type Site,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// Invented sample data only.
const PLANNER = "person:pat-planner";
const STOREKEEPER = "person:sam-storekeeper";
const TECHNICIAN = "person:tess-technician";
const PART = 64 * 1024;

interface Document extends RecordFields {
  organisation_id: string;
  site_id: string | null;
  title: string;
  archived_at: Date | null;
  archived_by: string | null;
}
interface DocumentVersion extends RecordFields {
  organisation_id: string;
  site_id: string | null;
  number: number | null;
  verified_at: Date | null;
}
interface DocumentNote extends RecordFields {
  site_id: string | null;
  settled_at: Date | null;
  settled_by_version_id: string | null;
}

const refused = (promise: Promise<unknown>, message: string) =>
  assert.rejects(promise, (err: Error) => {
    assert.equal(err.message, message);
    return true;
  });

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest();

/** A file cut into parts, with the digest the upload contract names. */
function fileOf(byteSize: number, partSize = PART) {
  const bytes = new Uint8Array(byteSize).map((_, i) => i % 251);
  const parts: Buffer[] = [];
  for (let at = 0; at < byteSize; at += partSize)
    parts.push(Buffer.from(bytes.subarray(at, at + partSize)));
  const digest = createHash("sha256")
    .update(Buffer.concat(parts.map(sha)))
    .digest("hex");
  return { byteSize, partSize, parts, digest };
}

describe("documents: the database's rules (#172)", () => {
  let pool: pg.Pool;
  let appPool: pg.Pool;
  let close = async () => {};
  let org: Organisation;
  let north: Site;
  let south: Site;
  let northLine: { id: string };
  let southLine: { id: string };
  let motor: { id: string };
  let motorType: { id: string };

  const write = <T>(fn: (tx: ActorTx) => Promise<T>, actor = PLANNER) =>
    withActor(appPool, actor, fn);

  const addDocument = (
    owner: Record<string, unknown>,
    actor = PLANNER,
    title = "Drive-end bearing assembly",
  ) =>
    write(
      (tx) =>
        createRecord<Document>(tx, "document", {
          id: randomUUID(),
          organisation_id: org.id,
          title,
          ...owner,
        }),
      actor,
    );

  const addVersion = (
    documentId: string,
    file = fileOf(PART + 10),
    actor = PLANNER,
  ) =>
    write(
      (tx) =>
        createRecord<DocumentVersion>(tx, "document_version", {
          id: randomUUID(),
          organisation_id: org.id,
          document_id: documentId,
          file_name: "drive-end-bearing.pdf",
          mime_type: "application/pdf",
          byte_size: file.byteSize,
          part_size: file.partSize,
          part_count: file.parts.length,
          digest: file.digest,
        }),
      actor,
    );

  const putParts = (
    version: DocumentVersion,
    file: ReturnType<typeof fileOf>,
    actor = PLANNER,
    which = file.parts.map((_, i) => i),
  ) =>
    write(async (tx) => {
      for (const i of which) {
        const data = file.parts[i] as Buffer;
        await createRecord(tx, "document_part", {
          organisation_id: org.id,
          version_id: version.id,
          part_index: i,
          byte_size: data.length,
          sha256: sha(data).toString("hex"),
          data,
        });
      }
    }, actor);

  const verify = (
    version: DocumentVersion,
    actor = PLANNER,
    verifiedAt = new Date(),
  ) =>
    write(
      (tx) =>
        updateRecord<DocumentVersion>(tx, "document_version", version.id, {
          verified_at: verifiedAt,
        }),
      actor,
    );

  /** A document with one verified version on `owner`. */
  const uploaded = async (owner: Record<string, unknown>) => {
    const document = await addDocument(owner);
    const file = fileOf(PART + 10);
    const version = await addVersion(document.id, file);
    await putParts(version, file);
    return { document, version: await verify(version) };
  };

  before(async () => {
    ({ pool, appPool, close } = await freshDatabase());
    await withActor(pool, PLANNER, async (tx) => {
      org = await createRecord<Organisation>(tx, "organisation", {
        name: "Example Foods Ltd",
      });
      north = await createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "North Plant",
        code: "NP",
        time_zone: "America/Chicago",
        currency: "USD",
      });
      south = await createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "South Plant",
        code: "SP",
        time_zone: "America/Chicago",
        currency: "USD",
      });
      northLine = await createRecord(tx, "location", {
        site_id: north.id,
        name: "Line 3",
      });
      southLine = await createRecord(tx, "location", {
        site_id: south.id,
        name: "Line 9",
      });
      motorType = await createRecord(tx, "asset_type", {
        organisation_id: org.id,
        name: "Sample motor",
      });
      motor = await createRecord(tx, "asset", {
        site_id: north.id,
        location_id: northLine.id,
        asset_type_id: motorType.id,
        name: "Drive Motor M-304",
      });
    });
  });
  after(() => close());

  it("a document belongs to exactly one live owner in its own scope", async () => {
    const onAsset = await addDocument({
      site_id: north.id,
      asset_id: motor.id,
    });
    assert.equal(onAsset.site_id, north.id);
    await addDocument({ site_id: north.id, location_id: northLine.id });
    const onType = await addDocument({ asset_type_id: motorType.id });
    assert.equal(onType.site_id, null);

    await assert.rejects(
      addDocument({
        site_id: north.id,
        asset_id: motor.id,
        location_id: northLine.id,
      }),
      /document_one_owner/,
    );
    await refused(
      addDocument({ site_id: south.id, asset_id: motor.id }),
      "document_owner_missing",
    );
    await refused(
      addDocument({ site_id: north.id, location_id: southLine.id }),
      "document_owner_missing",
    );
    await assert.rejects(
      addDocument({ site_id: north.id, asset_type_id: motorType.id }),
      /document_scope|document_owner_missing/,
    );
  });

  it("an asset type's document is organisation-wide in the audit trail", async () => {
    const onType = await addDocument({ asset_type_id: motorType.id });
    const trail = await readAuditTrail(pool, "document", onType.id);
    assert.equal(trail.length, 1);
    const entry = await pool.query<{
      organisation_id: string;
      site_id: string | null;
    }>(
      "SELECT organisation_id, site_id FROM audit_entry WHERE table_name = 'document' AND record_id = $1",
      [onType.id],
    );
    assert.deepEqual(entry.rows[0], { organisation_id: org.id, site_id: null });
  });

  it("the owner never changes and nothing is removed", async () => {
    const doc = await addDocument({ site_id: north.id, asset_id: motor.id });
    await refused(
      write((tx) =>
        updateRecord(tx, "document", doc.id, {
          asset_id: null,
          location_id: northLine.id,
        }),
      ),
      "document_fixed",
    );
    await refused(
      write((tx) => removeRecord(tx, "document", doc.id)),
      "document_kept",
    );
    await assert.rejects(
      appPool.query("DELETE FROM document WHERE id = $1", [doc.id]),
    );
  });

  it("archiving stamps who and when, and an archived document changes no further", async () => {
    const { document, version } = await uploaded({
      site_id: north.id,
      asset_id: motor.id,
    });
    const archived = await write(
      (tx) =>
        updateRecord<Document>(tx, "document", document.id, {
          archived_at: new Date("2000-01-01"),
        }),
      STOREKEEPER,
    );
    assert.equal(archived.archived_by, STOREKEEPER);
    assert.ok((archived.archived_at as Date).getFullYear() > 2000);
    await refused(
      write((tx) =>
        updateRecord(tx, "document", document.id, { title: "Renamed" }),
      ),
      "document_archived",
    );
    await refused(
      write((tx) =>
        updateRecord(tx, "document", document.id, { archived_at: null }),
      ),
      "document_archived",
    );
    await refused(addVersion(document.id), "document_archived");
    await refused(
      write((tx) =>
        createRecord(tx, "document_note", {
          organisation_id: org.id,
          document_id: document.id,
          version_id: version.id,
          note: "Too late",
        }),
      ),
      "document_archived",
    );
  });

  it("refuses a file larger than the owner's limit: the site's, or the smallest site's for an asset type", async () => {
    const limit = (site: Site, bytes: number) =>
      write((tx) =>
        updateRecord(tx, "site", site.id, { max_file_bytes: bytes }),
      );
    await limit(south, 5 * PART);
    await limit(north, 8 * PART);
    try {
      const onAsset = await addDocument({
        site_id: north.id,
        asset_id: motor.id,
      });
      await addVersion(onAsset.id, fileOf(8 * PART));
      await refused(
        addVersion(onAsset.id, fileOf(8 * PART + 1)),
        "file_too_large",
      );
      const onType = await addDocument({ asset_type_id: motorType.id });
      await addVersion(onType.id, fileOf(5 * PART));
      await refused(
        addVersion(onType.id, fileOf(5 * PART + 1)),
        "file_too_large",
      );
    } finally {
      await limit(south, 104857600);
      await limit(north, 104857600);
    }
  });

  it("only the author verifies, once every part is in and the digest matches, and numbers follow the verify order", async () => {
    const doc = await addDocument({ site_id: north.id, asset_id: motor.id });
    const file = fileOf(2 * PART + 7);
    const first = await addVersion(doc.id, file);
    const second = await addVersion(doc.id, file);
    assert.equal(first.number, null);
    assert.equal(first.site_id, north.id);

    await putParts(first, file, PLANNER, [0, 1]);
    await refused(verify(first), "document_parts_missing");
    await refused(
      putParts(first, file, STOREKEEPER, [2]),
      "document_version_unknown",
    );
    await putParts(first, file, PLANNER, [2]);
    await refused(verify(first, STOREKEEPER), "document_version_fixed");

    await putParts(second, file);
    assert.equal((await verify(second)).number, 1);
    const firstDone = await verify(first);
    assert.equal(firstDone.number, 2);

    await refused(
      write((tx) =>
        updateRecord(tx, "document_version", first.id, {
          file_name: "other.pdf",
        }),
      ),
      "document_version_fixed",
    );
    assert.ok(firstDone.verified_at);
    const changedAt = new Date(firstDone.verified_at.getTime() + 1);
    await refused(verify(first, PLANNER, changedAt), "document_version_fixed");
    await refused(
      putParts(first, file, PLANNER, [0]),
      "document_version_fixed",
    );
  });

  it("refuses a part at the wrong index or length, and a digest that does not match", async () => {
    const doc = await addDocument({ site_id: north.id, asset_id: motor.id });
    const file = fileOf(PART + 10);
    const version = await addVersion(doc.id, {
      ...file,
      digest: "0".repeat(64),
    });
    const data = file.parts[1] as Buffer;
    const part = (index: number, bytes: Buffer) =>
      write((tx) =>
        createRecord(tx, "document_part", {
          organisation_id: org.id,
          version_id: version.id,
          part_index: index,
          byte_size: bytes.length,
          sha256: sha(bytes).toString("hex"),
          data: bytes,
        }),
      );
    await refused(part(2, data), "part_out_of_range");
    await refused(part(0, data), "part_size_wrong");
    await putParts(version, file);
    await refused(verify(version), "document_digest_mismatch");
  });

  it("a part's bytes never reach the audit trail", async () => {
    const doc = await addDocument({ site_id: north.id, asset_id: motor.id });
    const file = fileOf(PART + 10);
    const version = await addVersion(doc.id, file);
    await putParts(version, file, PLANNER, [0]);
    const entry = await pool.query<{ after_value: { data: string } }>(
      `SELECT e.after_value FROM audit_entry e JOIN document_part p ON p.id = e.record_id
       WHERE e.table_name = 'document_part' AND p.version_id = $1`,
      [version.id],
    );
    assert.equal(entry.rows[0]?.after_value.data, "[redacted]");
  });

  it("a note goes on a verified version, and a new verified version settles every open note", async () => {
    const { document, version } = await uploaded({
      site_id: north.id,
      asset_id: motor.id,
    });
    const note = (text: string, versionId = version.id) =>
      write(
        (tx) =>
          createRecord<DocumentNote>(tx, "document_note", {
            organisation_id: org.id,
            document_id: document.id,
            version_id: versionId,
            note: text,
          }),
        TECHNICIAN,
      );
    const one = await note("The detail for the end shield is missing.");
    const two = await note("Torque values are from the old bearing.");
    assert.equal(one.site_id, north.id);
    await assert.rejects(note("   padded   "), /document_note_note_check/);

    const file = fileOf(PART + 3);
    const next = await addVersion(document.id, file);
    await refused(
      note("Not yet uploaded", next.id),
      "document_version_unknown",
    );
    await putParts(next, file);
    const done = await verify(next);
    assert.equal(done.number, 2);

    const notes = await pool.query<DocumentNote>(
      "SELECT * FROM document_note WHERE id = ANY ($1::uuid[]) ORDER BY created_at",
      [[one.id, two.id]],
    );
    for (const row of notes.rows) {
      assert.equal(row.settled_by_version_id, next.id);
      assert.ok(row.settled_at);
      assert.equal(row.updated_by, PLANNER);
    }
    const trail = await readAuditTrail(pool, "document_note", one.id);
    assert.deepEqual(
      trail.map((e) => e.action),
      ["create", "update"],
    );
    await refused(
      write((tx) =>
        updateRecord(tx, "document_note", one.id, { note: "Changed" }),
      ),
      "document_note_fixed",
    );
  });
});
