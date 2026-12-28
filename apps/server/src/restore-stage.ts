import { isDeepStrictEqual } from "node:util";
import {
  applyMigrations,
  ensureMigrationTable,
  MIGRATE_LOCK,
  migrationFiles,
} from "@hum/db";
import pg from "pg";
import { SETUP_LOCK } from "./auth.ts";
import { EXPORT_RECORDS, LEFT_OUT } from "./full-export-records.ts";
import type { RestoreFailure } from "./restore-manifest.ts";

export const ident = pg.escapeIdentifier;
export type Refused =
  | RestoreFailure
  | {
      kind:
        | "not_clean"
        | "not_migrated"
        | "wrong_owner"
        | "wrong_grants"
        | "busy"
        | "admin_not_eligible"
        | "invalid_data";
    };

export class LoadRefusal extends Error {
  failure: Refused;
  constructor(failure: Refused) {
    super(failure.kind);
    this.failure = failure;
  }
}
export function insist(
  value: unknown,
  kind: Exclude<Refused, RestoreFailure>["kind"] = "invalid_data",
): asserts value {
  if (!value) throw new LoadRefusal({ kind });
}

// Compare while each schema is named public. OIDs and physical column order
// can differ when a lower numbered migration landed later.
async function structure(c: pg.PoolClient) {
  return (
    await c.query(`
    WITH relations AS (SELECT * FROM pg_class WHERE relnamespace='public'::regnamespace)
    SELECT item::text FROM (
      SELECT jsonb_build_array('relation',relname,relkind,reloptions,relrowsecurity,relforcerowsecurity,relpersistence) item FROM relations
      UNION ALL SELECT jsonb_build_array('column',r.relname,a.attname,format_type(a.atttypid,a.atttypmod),a.attcollation,a.attnotnull,a.attidentity,a.attgenerated,a.attstorage,pg_get_expr(d.adbin,d.adrelid))
        FROM relations r JOIN pg_attribute a ON a.attrelid=r.oid LEFT JOIN pg_attrdef d ON d.adrelid=r.oid AND d.adnum=a.attnum
        WHERE a.attnum>0 AND NOT a.attisdropped
      UNION ALL SELECT jsonb_build_array('constraint',conrelid::regclass::text,conname,pg_get_constraintdef(oid),convalidated) FROM pg_constraint WHERE connamespace='public'::regnamespace
      UNION ALL SELECT jsonb_build_array('index',pg_get_indexdef(i.indexrelid),i.indisvalid) FROM pg_index i JOIN relations r ON r.oid=i.indrelid
      UNION ALL SELECT jsonb_build_array('trigger',pg_get_triggerdef(t.oid),t.tgenabled) FROM pg_trigger t JOIN relations r ON r.oid=t.tgrelid WHERE NOT t.tgisinternal
      UNION ALL SELECT jsonb_build_array('function',CASE WHEN prokind<>'a' THEN pg_get_functiondef(oid) END) FROM pg_proc WHERE pronamespace='public'::regnamespace
      UNION ALL SELECT jsonb_build_array('sequence',r.relname,to_jsonb(s)-'seqrelid',d.refobjid::regclass::text,a.attname)
        FROM pg_sequence s JOIN relations r ON r.oid=s.seqrelid
        LEFT JOIN pg_depend d ON d.classid='pg_class'::regclass AND d.objid=r.oid AND d.deptype IN ('a','i')
        LEFT JOIN pg_attribute a ON a.attrelid=d.refobjid AND a.attnum=d.refobjsubid
      UNION ALL SELECT jsonb_build_array('policy',tablename,policyname,permissive,roles,cmd,qual,with_check) FROM pg_policies WHERE schemaname='public'
      UNION ALL SELECT jsonb_build_array('rule',tablename,rulename,definition) FROM pg_rules WHERE schemaname='public'
      UNION ALL SELECT jsonb_build_array('object',pg_describe_object(classid,objid,objsubid)) FROM pg_depend
        WHERE refclassid='pg_namespace'::regclass AND refobjid='public'::regnamespace
    ) objects ORDER BY item::text COLLATE "C"`)
  ).rows;
}

async function objectAccess(c: pg.PoolClient) {
  return (
    await c.query(`WITH relations AS (SELECT * FROM pg_class WHERE relnamespace='public'::regnamespace)
    SELECT item::text FROM (
      SELECT jsonb_build_array('relation',relname,relowner,relacl::text) item FROM relations
      UNION ALL SELECT jsonb_build_array('column',r.relname,a.attname,a.attacl::text)
        FROM relations r JOIN pg_attribute a ON a.attrelid=r.oid WHERE a.attnum>0 AND NOT a.attisdropped AND a.attacl IS NOT NULL
      UNION ALL SELECT jsonb_build_array('function',oid::regprocedure::text,proowner,proacl::text)
        FROM pg_proc WHERE pronamespace='public'::regnamespace
    ) objects ORDER BY item::text COLLATE "C"`)
  ).rows;
}

async function grants(c: pg.PoolClient) {
  const roles = await c.query<{ owner: string; app: string }>(`
    SELECT current_user AS owner,r.rolname AS app
    FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a JOIN pg_roles r ON r.oid=a.grantee
    WHERE d.defaclnamespace='public'::regnamespace AND d.defaclrole=current_user::regrole
    AND d.defaclobjtype IN ('r','S') AND NOT a.is_grantable
    AND NOT (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolbypassrls)
    AND r.rolcanlogin AND NOT pg_has_role(r.oid,current_user::regrole,'MEMBER')
    AND NOT has_parameter_privilege(r.oid,'session_replication_role','SET')
    AND NOT has_database_privilege(r.oid,current_database(),'CREATE')
    AND NOT has_schema_privilege(r.oid,'public','CREATE')
    AND has_schema_privilege(r.oid,'public','USAGE')
    GROUP BY r.rolname HAVING array_agg(d.defaclobjtype::text||a.privilege_type ORDER BY (d.defaclobjtype::text||a.privilege_type) COLLATE "C")
      =ARRAY['SSELECT','SUSAGE','rINSERT','rSELECT','rUPDATE']`);
  const role = roles.rows[0];
  insist(role && roles.rowCount === 1, "wrong_grants");
  const unsafe = await c.query(
    `SELECT FROM pg_class r
    WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p','S')
    AND (relowner<>current_user::regrole OR CASE WHEN relkind='S' THEN
      NOT has_sequence_privilege($1::name,r.oid,'USAGE') OR NOT has_sequence_privilege($1::name,r.oid,'SELECT')
      OR has_sequence_privilege($1::name,r.oid,'UPDATE')
    ELSE NOT has_table_privilege($1::name,r.oid,'SELECT')
      OR NOT has_table_privilege($1::name,r.oid,'INSERT')
      OR NOT has_table_privilege($1::name,r.oid,'UPDATE')
      OR has_table_privilege($1::name,r.oid,'DELETE,TRUNCATE,TRIGGER,REFERENCES')
    END) LIMIT 1`,
    [role.app],
  );
  insist(!unsafe.rowCount, "wrong_grants");
  const schema = await c.query<{
    owner: string;
    grantee: string | null;
    privilege: string;
    grantable: boolean;
  }>(`
    SELECT pg_get_userbyid(nspowner) AS owner,r.rolname AS grantee,a.privilege_type AS privilege,a.is_grantable AS grantable
    FROM pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) WITH ORDINALITY a
    LEFT JOIN pg_roles r ON r.oid=a.grantee
    WHERE n.nspname='public' AND nspowner IN ('pg_database_owner'::regrole,current_user::regrole)
    ORDER BY a.ordinality`);
  const owner = schema.rows[0]?.owner;
  insist(owner, "wrong_grants");
  const statements = [`CREATE SCHEMA public AUTHORIZATION ${ident(owner)}`];
  for (const { grantee, privilege, grantable } of schema.rows) {
    insist(
      !grantable &&
        (privilege === "USAGE" || privilege === "CREATE") &&
        (grantee === owner ||
          grantee === role.owner ||
          (privilege === "USAGE" &&
            (grantee === null || grantee === role.app))),
      "wrong_grants",
    );
    statements.push(
      // i18n-ignore: SQL privileges from the catalog
      `GRANT ${privilege} ON SCHEMA public TO ${grantee === null ? "PUBLIC" : ident(grantee)}`,
    );
  }
  const defaults = await c.query<{
    creator: string;
    kind: string;
    grantee: string;
    privilege: string;
    grantable: boolean;
  }>(`
    SELECT pg_get_userbyid(defaclrole) creator,defaclobjtype kind,pg_get_userbyid(a.grantee) grantee,
      a.privilege_type privilege,a.is_grantable grantable
    FROM pg_default_acl CROSS JOIN LATERAL aclexplode(defaclacl) a
    WHERE defaclnamespace='public'::regnamespace`);
  for (const {
    creator,
    kind,
    grantee,
    privilege,
    grantable,
  } of defaults.rows) {
    insist(
      !grantable &&
        creator === role.owner &&
        grantee === role.app &&
        ((kind === "r" && ["SELECT", "INSERT", "UPDATE"].includes(privilege)) ||
          (kind === "S" && ["USAGE", "SELECT"].includes(privilege))),
      "wrong_grants",
    );
    statements.push(
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${ident(creator)} IN SCHEMA public GRANT ${privilege} ON ${kind === "r" ? "TABLES" : "SEQUENCES"} TO ${ident(grantee)}`,
    );
  }
  return { app: ident(role.app), recreate: statements.join(";\n") };
}

async function schemaAccess(c: pg.PoolClient) {
  return (
    await c.query(`SELECT nspowner,nspacl::text,defaclrole,defaclobjtype,defaclacl::text
    FROM pg_namespace LEFT JOIN pg_default_acl ON defaclnamespace=pg_namespace.oid
    WHERE nspname='public' ORDER BY defaclrole,defaclobjtype`)
  ).rows;
}

export async function stage(c: pg.PoolClient, names: readonly string[]) {
  await c.query(
    "SET LOCAL lock_timeout='3s'; SET LOCAL search_path=public,pg_temp; SET LOCAL TIME ZONE 'UTC'; SET LOCAL DateStyle='ISO, YMD'",
  );
  for (const key of [MIGRATE_LOCK, SETUP_LOCK])
    await c.query("SELECT pg_advisory_xact_lock($1)", [key]);
  insist(
    (
      await c.query(`SELECT 1 FROM pg_database WHERE datname=current_database()
    AND EXISTS(SELECT FROM pg_roles WHERE rolname=current_user AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls)) AND datdba=current_user::regrole AND current_user=session_user AND pg_has_role('pg_database_owner','MEMBER')`)
    ).rowCount,
    "wrong_owner",
  );
  insist(
    !(
      await c.query(
        "SELECT 1 FROM pg_namespace WHERE nspname='hum_before_restore'",
      )
    ).rowCount,
    "not_clean",
  );
  insist(
    (await c.query("SELECT to_regnamespace('public') AS id")).rows[0].id,
    "not_migrated",
  );
  const tables = (
    await c.query<{ name: string }>(
      "SELECT relname AS name FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p') ORDER BY relname",
    )
  ).rows.map((r) => r.name);
  insist(tables.includes("schema_migration"), "not_migrated");
  await c.query(
    `LOCK TABLE ${tables.map(ident).join(",")} IN SHARE ROW EXCLUSIVE MODE`,
  );
  const files = migrationFiles();
  const applied = (
    await c.query<{ name: string }>(
      'SELECT name FROM schema_migration ORDER BY name COLLATE "C"',
    )
  ).rows.map((r) => r.name);
  insist(isDeepStrictEqual(files, applied), "not_migrated");
  insist(
    tables.every(
      (t) => Object.hasOwn(EXPORT_RECORDS, t) || Object.hasOwn(LEFT_OUT, t),
    ),
    "not_clean",
  );
  insist(
    tables.length ===
      Object.keys(EXPORT_RECORDS).length + Object.keys(LEFT_OUT).length,
    "not_migrated",
  );
  // A reader's registration is not data. What waits for one still is.
  const empty = tables
    .filter(
      (t) =>
        !["schema_migration", "sync_epoch", "hum_event_reader"].includes(t),
    )
    .map((t) => `NOT EXISTS(SELECT FROM ${ident(t)})`);
  insist(
    (
      await c.query(
        // i18n-ignore: SQL conjunction
        `SELECT 1 WHERE (SELECT count(*) FROM sync_epoch)=1 AND ${empty.join(" AND ")}`,
      )
    ).rowCount,
    "not_clean",
  );
  const { app, recreate } = await grants(c);
  const access = await schemaAccess(c);
  const snapshot = await structure(c);
  const permissions = await objectAccess(c);
  await c.query(`ALTER SCHEMA public RENAME TO hum_before_restore;
    REVOKE ALL ON SCHEMA hum_before_restore FROM PUBLIC,${app};
    REVOKE ALL ON ALL TABLES IN SCHEMA hum_before_restore FROM PUBLIC,${app};
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA hum_before_restore FROM PUBLIC,${app};
    ${recreate}`);
  insist(isDeepStrictEqual(access, await schemaAccess(c)), "wrong_grants");
  await ensureMigrationTable(c);
  const subset = new Set(names);
  insist(subset.size === names.length && names.every((n) => files.includes(n)));
  const compare = async () => {
    insist(isDeepStrictEqual(snapshot, await structure(c)), "not_clean");
    insist(
      isDeepStrictEqual(access, await schemaAccess(c)) &&
        isDeepStrictEqual(permissions, await objectAccess(c)),
      "wrong_grants",
    );
  };
  // Compare a full fresh schema even for an older export. Undo just the
  // reference build before constructing the package's historical layout.
  const older = subset.size < files.length;
  if (older) await c.query("SAVEPOINT reference_schema");
  await applyMigrations(c, new Set(files));
  await compare();
  if (older) {
    await c.query(
      "ROLLBACK TO reference_schema; RELEASE SAVEPOINT reference_schema",
    );
    await applyMigrations(c, subset);
  }
  const keys = (
    await c.query<{ name: string; table_name: string; definition: string }>(`
    SELECT conname AS name,relname AS table_name,pg_get_constraintdef(k.oid) AS definition FROM pg_constraint k
      JOIN pg_class r ON r.oid=k.conrelid WHERE k.connamespace='public'::regnamespace AND contype='f'`)
  ).rows;
  // These two INSERT guards only validate the incoming row. They do not
  // read other records, require a live actor, write history or change NEW.
  const triggers = (
    await c.query<{ name: string; table_name: string }>(`
    SELECT tgname AS name,relname AS table_name FROM pg_trigger JOIN pg_class ON pg_class.oid=tgrelid
    WHERE relnamespace='public'::regnamespace AND NOT tgisinternal AND tgenabled='O'
    AND (relname,tgname) NOT IN (('site_shift','hum_a_site_shift_rules'),('asset_type','hum_a_asset_type_rules'))`)
  ).rows;
  const toggle = (action: "ENABLE" | "DISABLE") =>
    triggers
      .map(
        (t) =>
          `ALTER TABLE ${ident(t.table_name)} ${action} TRIGGER ${ident(t.name)};`,
      )
      .join("\n");
  await c.query(
    toggle("DISABLE") +
      keys
        .map(
          (k) =>
            `ALTER TABLE ${ident(k.table_name)} DROP CONSTRAINT ${ident(k.name)};`,
        )
        .join("\n") +
      "ALTER TABLE document_part ALTER COLUMN data DROP NOT NULL; ALTER TABLE equipment_flag_photo ALTER COLUMN data DROP NOT NULL",
  );
  return {
    async forward() {
      await c.query(
        "ALTER TABLE document_part ALTER COLUMN data SET NOT NULL; ALTER TABLE equipment_flag_photo ALTER COLUMN data SET NOT NULL;" +
          keys
            .map(
              (k) =>
                `ALTER TABLE ${ident(k.table_name)} ADD CONSTRAINT ${ident(k.name)} ${k.definition};`,
            )
            .join("\n") +
          toggle("ENABLE") +
          "SET CONSTRAINTS ALL IMMEDIATE",
      );
      await applyMigrations(c, new Set(files.filter((n) => !subset.has(n))));
      await c.query("SET CONSTRAINTS ALL IMMEDIATE");
    },
    // Keep this install's registrations. A migration may have added some again.
    async keepReaders() {
      await c.query(`INSERT INTO hum_event_reader(name,created_at)
        SELECT name,created_at FROM hum_before_restore.hum_event_reader
        ON CONFLICT(name) DO UPDATE SET created_at=excluded.created_at`);
    },
    compare,
  };
}
