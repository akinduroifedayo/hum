import { createHash, randomUUID } from "node:crypto";
import { type ActorTx, createRecord, updateRecord } from "@hum/db";
import {
  MAX_DOCUMENT_TITLE,
  MEDIA_PART_BYTES,
  partCountOf,
  titleFromFileName,
} from "@hum/session";
import { readNewDocument } from "./documents.ts";
import { basename, type Entry } from "./import-attachment-reader.ts";
import {
  AttachmentFailure,
  type MatchedFiles,
} from "./import-attachment-stage.ts";

/** One document a batch attached, for its undo. */
interface Link {
  document: string;
  version: string;
}

/** Writes one file's parts to every version that holds it, reading it once. */
async function writeParts(
  tx: ActorTx,
  entry: Entry,
  versions: readonly string[],
  scope: { site_id: string; organisation_id: string },
) {
  const buffer = Buffer.alloc(Math.min(entry.size, MEDIA_PART_BYTES));
  let used = 0,
    index = 0;
  async function flush() {
    const data = buffer.subarray(0, used);
    const sha256 = createHash("sha256").update(data).digest("hex");
    for (const version_id of versions)
      await createRecord(tx, "document_part", {
        ...scope,
        version_id,
        part_index: index,
        byte_size: used,
        sha256,
        data,
      });
    index++;
    used = 0;
  }
  await entry.read(async (bytes) => {
    for (let at = 0; at < bytes.length; ) {
      const n = Math.min(buffer.length - used, bytes.length - at);
      buffer.set(bytes.subarray(at, at + n), used);
      at += n;
      used += n;
      if (used === buffer.length) await flush();
    }
  });
  if (used) await flush();
  // The ordinary database trigger checks the part count, size and digest.
  for (const version of versions)
    await updateRecord(tx, "document_version", version, {
      verified_at: new Date(),
    });
}

/**
 * Attaches the matched files to the batch's new and refreshed records, and keeps what came
 * of every file with it. Runs in the import's own transaction, after its rows
 * are in: each owner is read from them. A kind that a later import brings in
 * joins here once `document` can belong to it.
 */
export async function bindAttachments(
  tx: ActorTx,
  scope: { site_id: string; organisation_id: string },
  batch: string,
  files: MatchedFiles,
): Promise<void> {
  const owners = await tx.client.query<{
    position: number;
    kind: string;
    record_id: string;
  }>(
    `SELECT r.position,coalesce(r.kind,b.kind) kind,r.record_id
 FROM import_batch_row r JOIN import_batch b ON b.id=r.batch_id
 WHERE r.site_id=$1 AND r.batch_id=$2 AND r.result IN ('new','refreshed')`,
    [scope.site_id, batch],
  );
  const byPosition = new Map(owners.rows.map((o) => [o.position, o]));
  const versions = new Map<string, string[]>();
  const links: Link[] = [];
  for (const { row, file } of files.matched) {
    const owner = byPosition.get(row);
    const { path, size, description, digest } = file;
    const name = basename(path);
    if (!owner || !name || !["location", "asset"].includes(owner.kind))
      throw new Error(`import ${batch} has no record for a matched file`);
    const checked = readNewDocument({
      owner: { kind: owner.kind, id: owner.record_id },
      title:
        titleFromFileName(name) || name.slice(0, MAX_DOCUMENT_TITLE).trim(),
      file: {
        version_id: randomUUID(),
        file_name: name,
        mime_type: description.mime,
        byte_size: size,
        part_size: MEDIA_PART_BYTES,
        part_count: partCountOf(size, MEDIA_PART_BYTES),
        digest,
      },
    });
    if ("error" in checked)
      throw new Error(`import ${batch} matched a file Hum doesn't take`);
    const document = randomUUID();
    await createRecord(tx, "document", {
      ...scope,
      id: document,
      [`${owner.kind}_id`]: owner.record_id,
      kind: "technical",
      safety: false,
      title: checked.title,
    });
    const { version_id, ...fields } = checked.file;
    await createRecord(tx, "document_version", {
      ...scope,
      ...fields,
      id: version_id,
      document_id: document,
    });
    links.push({ document, version: version_id });
    versions.set(path, [...(versions.get(path) ?? []), version_id]);
  }
  for await (const entry of files.entries(new Set(versions.keys()))) {
    const group = versions.get(entry.path);
    if (!group) continue;
    await writeParts(tx, entry, group, scope);
    versions.delete(entry.path);
  }
  if (versions.size) throw new AttachmentFailure("gone");
  // PostgreSQL jsonb cannot represent NUL or unpaired surrogate code units
  // in rejected labels. Preserve their position without losing the batch.
  const history = JSON.stringify({ links, report: files.report }, (_, value) =>
    typeof value === "string"
      ? Buffer.from(value).toString().replaceAll("\0", "�")
      : value,
  );
  await updateRecord(tx, "import_batch", batch, { attachments: history });
}
