import type { PoolClient } from "pg";

/**
 * What a restore brought back switched off (#1487, Import, export and restore
 * rule 31): `restore_off` has a row for each until it is settled where it
 * lives. A row never holds a password, link or key.
 */
export type OffKind = "agent" | "invitation" | "password" | "mail" | "ai";
export type Row = Record<string, unknown>;

/**
 * SQL: the row `r` of `site_ai_setting` had a key or token, which no package
 * holds. A local server's is optional, and its date is kept only with one.
 */
export const HAD_AI_KEY =
  // i18n-ignore: SQL condition
  "(r.slot_mode IN ('own_key', 'own_agent') OR r.secret_replaced_at IS NOT NULL)";
const hadAiKey = (row: Row) =>
  row.slot_mode !== "local" || row.secret_replaced_at !== null;

/**
 * Reads the package's rows for what the tables can't hold without the secret
 * they had. An older package loads before `restore_off` exists, so `mark`
 * writes it down once every migration has run.
 */
export function offSinceRestore() {
  const invited: unknown[] = [];
  const settings: { kind: OffKind; id: unknown; kept: Row }[] = [];
  return {
    read(table: string, row: Row) {
      if (row.deleted_at !== null) return;
      if (table === "login" && row.link_kind === "invite")
        invited.push(row.person_id);
      if (table === "site_mail_setting" && row.username !== null) {
        const { host, port, security, username, from_name, from_address } = row;
        settings.push({
          kind: "mail",
          id: row.site_id,
          kept: { host, port, security, username, from_name, from_address },
        });
      }
      if (
        table === "site_ai_setting" &&
        row.mode === row.slot_mode &&
        hadAiKey(row)
      )
        settings.push({
          kind: "ai",
          id: row.site_id,
          kept: {
            mode: row.mode,
            provider: { id: row.profile_id, label: row.profile_label },
          },
        });
    },

    /**
     * Before `settle` takes the keys away, in its transaction: `now()` here is
     * the moment it makes an agent read-only. Rows still open in the package
     * stay open.
     */
    async mark(c: PoolClient, admin: string) {
      await c.query(
        `DELETE FROM restore_off
         WHERE settled_at IS NOT NULL OR kind = 'password' OR record_id = $1`,
        [admin],
      );
      await c.query(
        `INSERT INTO restore_off (kind, record_id, kept)
         SELECT 'agent', a.id, CASE WHEN a.read_only_at IS NULL
           THEN jsonb_build_object('read_only_at', now()) ELSE '{}' END
         FROM agent a WHERE EXISTS (SELECT FROM agent_key k
           WHERE k.agent_id = a.id AND k.revoked_at IS NULL AND k.deleted_at IS NULL)
         ON CONFLICT (kind, record_id) DO UPDATE SET kept = excluded.kept`,
      );
      await c.query(
        `INSERT INTO restore_off (kind, record_id)
         SELECT 'invitation', unnest($1::uuid[]) ON CONFLICT DO NOTHING`,
        [invited],
      );
      await c.query(
        `INSERT INTO restore_off (kind, record_id)
         SELECT 'password', p.id FROM person p
         JOIN login l ON l.person_id = p.id AND l.deleted_at IS NULL
         WHERE p.id <> $1 AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
           AND NOT EXISTS (SELECT FROM restore_off o
             WHERE o.kind = 'invitation' AND o.record_id = p.id)`,
        [admin],
      );
      await c.query(
        `INSERT INTO restore_off (kind, record_id, kept)
         SELECT kind, id, kept FROM jsonb_to_recordset($1) AS s(kind text, id uuid, kept jsonb)
         ON CONFLICT (kind, record_id) DO UPDATE SET kept = excluded.kept`,
        [JSON.stringify(settings)],
      );
    },
  };
}

/** Settles one in the caller's transaction; what was kept, or null when it wasn't off. */
export async function settleOff(
  tx: PoolClient,
  kind: OffKind,
  id: string,
): Promise<Row | null> {
  const { rows } = await tx.query<{ kept: Row }>(
    `UPDATE restore_off SET settled_at = now()
     WHERE kind = $1 AND record_id = $2 AND settled_at IS NULL RETURNING kept`,
    [kind, id],
  );
  return rows[0]?.kept ?? null;
}
