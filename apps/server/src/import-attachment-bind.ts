import { createHash, randomUUID } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  setAuditContext,
  updateRecord,
} from "@hum/db";
import { MEDIA_PART_BYTES, partCountOf, titleFromFileName } from "@hum/session";
import type { Pool } from "pg";
import { readNewDocument } from "./documents.ts";
import {
  attachmentEntries,
  basename,
  type Entry,
} from "./import-attachment-reader.ts";
import {
  inspectSelection,
  type Selection,
  StageFailure,
  scope,
} from "./import-attachment-stage.ts";

type Preview = Awaited<ReturnType<typeof inspectSelection>>;
type Link = {
  position: number;
  document: string;
  version: string;
  owner: string;
};
type History = { digest: string; links: Link[]; report: Preview["plan"] };

async function batchFor(tx: ActorTx, site: string, batch: string) {
  const { rows } = await tx.client.query<{
    file_name: string;
    created_by: string;
    attachments: History | null;
  }>(
    `SELECT file_name,created_by,attachments FROM import_batch
 WHERE id=$1 AND site_id=$2 AND deleted_at IS NULL AND undone_at IS NULL FOR UPDATE`,
    [batch, site],
  );
  const row = rows[0];
  if (!row) throw new StageFailure(404);
  return row;
}

async function writeParts(
  tx: ActorTx,
  entry: Entry,
  links: Link[],
  preview: Preview,
  site: string,
) {
  const buffer = Buffer.alloc(Math.min(entry.size, MEDIA_PART_BYTES));
  let used = 0,
    index = 0,
    total = 0;
  async function flush() {
    const data = buffer.subarray(0, used);
    const sha256 = createHash("sha256").update(data).digest("hex");
    for (const link of links) {
      preview.check();
      await createRecord(tx, "document_part", {
        site_id: site,
        organisation_id: preview.access.organisation_id,
        version_id: link.version,
        part_index: index,
        byte_size: used,
        sha256,
        data,
      });
    }
    index++;
    used = 0;
  }
  await entry.read(async (bytes) => {
    total += bytes.length;
    if (total > entry.size) throw new StageFailure(409);
    for (let at = 0; at < bytes.length; ) {
      const n = Math.min(buffer.length - used, bytes.length - at);
      buffer.set(bytes.subarray(at, at + n), used);
      at += n;
      used += n;
      if (used === buffer.length) await flush();
    }
  });
  if (total !== entry.size) throw new StageFailure(409);
  if (used) await flush();
  // The ordinary database verification trigger checks part count and digest.
  for (const link of links)
    await updateRecord(tx, "document_version", link.version, {
      verified_at: new Date(),
    });
}

/** Call after inserting batch rows in the writer's transaction. Row keys are
 * decimal outcome positions. Resolve all owners from that batch, never the request. */
export async function bindAttachments(
  pool: Pool,
  tx: ActorTx,
  site: string,
  batch: string,
  input: Selection,
  digest: string,
): Promise<History> {
  const row = await batchFor(tx, site, batch);
  if (row.created_by !== tx.actor) throw new StageFailure(403);
  if (row.attachments) {
    await scope(tx.client, tx.actor, site, true);
    if (row.attachments.digest !== digest) throw new StageFailure(409);
    return row.attachments;
  }
  const preview = await inspectSelection(pool, tx.actor, site, input, {
    client: tx.client,
    batch,
  });
  if (preview.digest !== digest) throw new StageFailure(409);
  const { role, organisation_id } = preview.access;
  const owners = await tx.client.query<{
    position: number;
    kind: string;
    record_id: string;
  }>(
    `SELECT r.position,coalesce(r.kind,b.kind) kind,r.record_id
 FROM import_batch_row r JOIN import_batch b ON b.id=r.batch_id
 WHERE r.site_id=$1 AND r.batch_id=$2 AND r.result='new'`,
    [site, batch],
  );
  const byPosition = new Map(owners.rows.map((o) => [String(o.position), o]));
  await setAuditContext(tx, {
    role,
    source: {
      kind: "import",
      id: batch,
      name: row.file_name,
      by: { personId: tx.actor, role },
    },
  });
  const targets = new Map<string, Link[]>();
  const links: Link[] = [];
  let bytes = 0;
  for (const match of preview.plan.matched) {
    const owner = byPosition.get(match.row);
    const { path, size, description } = match.file;
    const name = basename(path);
    if (!owner || !name || !["location", "asset"].includes(owner.kind))
      throw new StageFailure(409);
    bytes += size;
    if (bytes > preview.budget.expandedBytes) throw new StageFailure(413);
    const version = randomUUID();
    const checked = readNewDocument({
      owner: { kind: owner.kind, id: owner.record_id },
      title: titleFromFileName(name) || name.slice(0, 200),
      file: {
        version_id: version,
        file_name: name,
        mime_type: description.mime,
        byte_size: size,
        part_size: MEDIA_PART_BYTES,
        part_count: partCountOf(size, MEDIA_PART_BYTES),
        digest: match.file.digest,
      },
    });
    if ("error" in checked) throw new StageFailure(409);
    const document = randomUUID();
    const common = { site_id: site, organisation_id };
    await createRecord(tx, "document", {
      ...common,
      id: document,
      [`${owner.kind}_id`]: owner.record_id,
      kind: "technical",
      safety: false,
      title: checked.title,
    });
    const { version_id, ...fields } = checked.file;
    await createRecord(tx, "document_version", {
      ...common,
      ...fields,
      id: version_id,
      document_id: document,
    });
    const link = {
      position: owner.position,
      owner: owner.record_id,
      document,
      version,
    };
    links.push(link);
    const group = targets.get(path) ?? [];
    group.push(link);
    targets.set(path, group);
  }
  for await (const entry of attachmentEntries(preview.source, preview.budget)) {
    const group = targets.get(entry.path);
    if (!group) continue;
    if (
      entry.invalid ||
      !entry.size ||
      entry.size > preview.budget.maxFileBytes
    )
      throw new StageFailure(409);
    await writeParts(tx, entry, group, preview, site);
    targets.delete(entry.path);
  }
  if (targets.size) throw new StageFailure(409);
  // PostgreSQL jsonb cannot represent NUL or unpaired surrogate code units
  // in rejected labels. Preserve their position without losing the batch.
  const report = JSON.parse(
    JSON.stringify(preview.plan, (_, value) =>
      typeof value === "string"
        ? Buffer.from(value).toString().replaceAll("\0", "�")
        : value,
    ),
  );
  const history = { digest, links, report };
  await updateRecord(tx, "import_batch", batch, {
    attachments: JSON.stringify(history),
  });
  await preview.claim();
  return history;
}

/** Archive only untouched imported documents. Return the IDs the dependency
 * planner may exclude when checking whether a record can go away. */
export async function undoAttachments(
  tx: ActorTx,
  site: string,
  batch: string,
) {
  const row = await batchFor(tx, site, batch);
  const { role } = await scope(tx.client, tx.actor, site, true);
  if (!row.attachments) return [];
  await setAuditContext(tx, {
    role,
    source: {
      kind: "import",
      id: batch,
      name: row.file_name,
      by: { personId: tx.actor, role },
    },
  });
  const archived: string[] = [];
  for (const link of row.attachments.links) {
    const found = await tx.client.query(
      `SELECT d.archived_at,d.version FROM document d
     JOIN import_batch_row r ON r.batch_id=$1 AND r.position=$2 AND r.record_id=coalesce(d.asset_id,d.location_id)
     JOIN document_version v ON v.document_id=d.id AND v.id=$3
     WHERE d.site_id=$4 AND d.id=$5 AND r.result='new'
     AND EXISTS(SELECT FROM audit_entry a WHERE a.record_id=d.id AND a.table_name='document' AND a.source='import' AND a.source_id=$1)
     FOR UPDATE OF d`,
      [batch, link.position, link.version, site, link.document],
    );
    const doc = found.rows[0];
    if (!doc) throw new StageFailure(409);
    const later = await tx.client.query(
      `SELECT FROM document_version WHERE document_id=$1 AND id<>$2 UNION ALL SELECT FROM document_note WHERE document_id=$1 LIMIT 1`,
      [link.document, link.version],
    );
    if (later.rowCount) continue;
    if (!doc.archived_at) {
      if (doc.version !== 1) continue;
      await updateRecord(tx, "document", link.document, {
        archived_at: new Date(),
        archived_by: tx.actor,
      });
    }
    archived.push(link.document);
  }
  return archived;
}
