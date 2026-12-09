import type { MainPhotoKind } from "@hum/session";
import type { Pool, PoolClient } from "pg";

/**
 * An asset's main photo as Hum serves it (#298): only the photo the asset
 * names now, verified and still kept. Callers check who may see it first.
 */
export interface MainPhotoFile {
  kind: MainPhotoKind;
  id: string;
  mime_type: string;
  byte_size: number;
  digest: string;
}

type Db = Pool | PoolClient;

/**
 * SQL for work photo `m`'s number among its work order's photos (#298), so two
 * from one order read apart. Counted in the order they were added, removed
 * ones included, so a number never shifts. Comment photos don't count.
 */
export const workPhotoNumber = (m: string): string =>
  `(SELECT count(*)::int FROM media x
     WHERE x.work_order_id = ${m}.work_order_id AND x.site_id = ${m}.site_id
       AND x.kind = 'photo' AND x.comment_id IS NULL
       AND (x.created_at, x.id) <= (${m}.created_at, ${m}.id))`;

/** The asset's main photo, or null when it has none or `photoId` isn't it any more. */
export async function mainPhotoFile(
  db: Db,
  assetId: string,
  photoId?: string,
): Promise<MainPhotoFile | null> {
  const res = await db.query<{
    kind: MainPhotoKind;
    id: string | null;
    mime_type: string;
    byte_size: string;
    digest: string;
  }>(
    `SELECT a.main_photo ->> 'kind' AS kind, coalesce(m.id, v.id)::text AS id,
            coalesce(m.mime_type, v.mime_type) AS mime_type,
            coalesce(m.byte_size, v.byte_size) AS byte_size,
            coalesce(m.digest, v.digest) AS digest
     FROM asset a
     LEFT JOIN media m ON a.main_photo ->> 'kind' = 'media'
       AND m.id = (a.main_photo ->> 'id')::uuid AND m.verified_at IS NOT NULL
       AND m.comment_id IS NULL AND m.purged_at IS NULL AND m.deleted_at IS NULL
     LEFT JOIN document_version v ON a.main_photo ->> 'kind' = 'document_version'
       AND v.id = (a.main_photo ->> 'id')::uuid AND v.verified_at IS NOT NULL
       AND v.deleted_at IS NULL AND EXISTS (
         SELECT 1 FROM document d
         WHERE d.id = v.document_id AND d.asset_id = a.id
           AND d.site_id = a.site_id AND d.archived_at IS NULL
           AND d.deleted_at IS NULL
       )
     WHERE a.id = $1::uuid AND a.deleted_at IS NULL AND a.main_photo IS NOT NULL`,
    [assetId],
  );
  const row = res.rows[0];
  if (!row?.id || (photoId !== undefined && row.id !== photoId)) return null;
  return {
    kind: row.kind,
    id: row.id,
    mime_type: row.mime_type,
    byte_size: Number(row.byte_size),
    digest: row.digest,
  };
}

/** The file's bytes, or null when its stored parts no longer add up to it. */
export async function readMainPhoto(
  db: Db,
  file: MainPhotoFile,
): Promise<Uint8Array | null> {
  const res = await db.query<{ data: Buffer }>(
    file.kind === "media"
      ? `SELECT data FROM media_part
         WHERE media_id = $1 AND data IS NOT NULL ORDER BY part_index`
      : "SELECT data FROM document_part WHERE version_id = $1 ORDER BY part_index",
    [file.id],
  );
  const bytes = Buffer.concat(res.rows.map((r) => r.data));
  return bytes.byteLength === file.byte_size ? new Uint8Array(bytes) : null;
}
