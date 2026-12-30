import { assetTypeDrawings } from "@hum/session";
import type { Pool, PoolClient } from "pg";

type Db = Pool | PoolClient;

/** A type an import may give a new asset. */
export interface ImportAssetType {
  id: string;
  name: string;
  /** Archived, or it needs details an import can't give. */
  usable: boolean;
}

interface Row extends ImportAssetType {
  starter_key: string | null;
}

/** The asset types of the site's company. */
async function typesAt(db: Db, siteId: string): Promise<Row[]> {
  const { rows } = await db.query<Row>(
    `SELECT t.id, t.name, t.starter_key,
            t.deleted_at IS NULL AND NOT EXISTS (
              SELECT 1 FROM jsonb_array_elements(t.fields) f
              WHERE f -> 'removedAt' = 'null'::jsonb AND f -> 'required' = 'true'::jsonb
            ) AS usable
     FROM asset_type t JOIN site s ON s.organisation_id = t.organisation_id
     WHERE s.id = $1 ORDER BY t.id`,
    [siteId],
  );
  return rows;
}

export async function importAssetTypes(
  db: Db,
  siteId: string,
): Promise<Map<string, ImportAssetType>> {
  return new Map(
    (await typesAt(db, siteId)).map(({ id, name, usable }) => [
      id,
      { id, name, usable },
    ]),
  );
}

/** The types Hum ships that the company still uses under Hum's own name, by their number. */
export async function liveStarterTypes(
  db: Db,
  siteId: string,
): Promise<{ id: string; name: string; starter: string }[]> {
  return (await typesAt(db, siteId)).flatMap(
    ({ id, name, usable, starter_key }) => {
      const shipped = assetTypeDrawings.find((d) => d.id === starter_key);
      return usable && shipped?.name === name
        ? [{ id, name, starter: shipped.id }]
        : [];
    },
  );
}
