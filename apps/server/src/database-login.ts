import type pg from "pg";

const LOGIN_QUERY = `
  SELECT
    current_user AS login,
    r.rolsuper AS superuser,
    r.rolcreaterole AS create_role,
    EXISTS (
      SELECT 1 FROM pg_namespace n
      WHERE n.nspname = 'public' AND pg_has_role(n.nspowner, 'MEMBER')
      UNION ALL
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND pg_has_role(c.relowner, 'MEMBER')
      UNION ALL
      SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND pg_has_role(p.proowner, 'MEMBER')
    ) AS owner,
    current_setting('server_version_num')::int >= 150000 AS has_parameter_grants
  FROM pg_roles r
  WHERE r.rolname = current_user
`;

/**
 * Why the server must not run as the login `pool` connects with, as a
 * sentence saying what to change, or null when the login is safe.
 */
export async function databaseLoginProblem(
  pool: pg.Pool,
): Promise<string | null> {
  const { rows } = await pool.query(LOGIN_QUERY);
  const row = rows[0];
  // Postgres 15 added grants on settings; before it only a superuser may
  // set session_replication_role, which switches triggers off.
  const replication =
    row.has_parameter_grants &&
    (
      await pool.query(
        "SELECT has_parameter_privilege('session_replication_role', 'SET') AS ok",
      )
    ).rows[0].ok;

  const reason = row.superuser
    ? "is a superuser"
    : row.owner
      ? "owns the schema, tables or functions in public (or is a member of a role that does)"
      : row.create_role
        ? "can create roles"
        : replication
          ? "may set session_replication_role"
          : null;
  if (!reason) return null;
  return (
    `Hum won't start: its database login "${row.login}" ${reason}, so it could switch off the audit trail. ` +
    "Set DATABASE_URL to a login that is not a superuser and owns nothing, with only SELECT, INSERT and UPDATE on the tables and USAGE on the sequences. " +
    'README.md, "Host Hum yourself", shows how.'
  );
}
