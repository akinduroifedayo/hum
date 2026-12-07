// i18n-ignore-file: start-up messages for whoever hosts Hum, printed to the server log before it serves anyone
import pg from "pg";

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

/** Where DATABASE_URL points, safe to print: never the login or password. */
export type DatabaseLocation = { host: string; port: number; database: string };

/**
 * pg's own reading of the connection string, without connecting. A string
 * pg can't read gives an empty location; the connect error says why.
 */
export function databaseLocation(connectionString: string): DatabaseLocation {
  try {
    const client = new pg.Client({ connectionString });
    return {
      host: client.host,
      port: client.port,
      database: client.database ?? "",
    };
  } catch {
    return { host: "", port: 0, database: "" };
  }
}

type Cause = {
  /** pg SQLSTATEs or Node error codes that mean this cause. */
  codes: string[];
  /** Also matches an error with no code whose message does. */
  message?: RegExp;
  line: (where: DatabaseLocation, at: string) => string;
};

const CAUSES: Record<string, Cause> = {
  notAnswering: {
    codes: [
      "ECONNREFUSED",
      "ETIMEDOUT",
      "EHOSTUNREACH",
      "ENETUNREACH",
      "ECONNRESET",
      "ENOTFOUND",
      "EAI_AGAIN",
    ],
    // pg's connectionTimeoutMillis error carries no code.
    message: /timeout/i,
    line: (_, at) =>
      `the database at ${at} did not answer, and Hum exits because it can't confirm its database login is safe. ` +
      "Check that PostgreSQL is running and that DATABASE_URL's host and port are right.",
  },
  unreadableUrl: {
    codes: ["ERR_INVALID_URL"],
    line: () =>
      "DATABASE_URL is not a connection URL it can read. Check it has the form postgres://login:password@host:port/database.",
  },
  wrongPassword: {
    codes: ["28P01"],
    line: (_, at) =>
      `the database at ${at} refused the password for its login. Check the password in DATABASE_URL.`,
  },
  loginRefused: {
    codes: ["28000"],
    line: (_, at) =>
      `the database at ${at} refused its login (the role doesn't exist or pg_hba.conf doesn't allow it). ` +
      "Check the login in DATABASE_URL and the server's pg_hba.conf.",
  },
  unknownDatabase: {
    codes: ["3D000"],
    line: (where, at) =>
      `the database "${where.database}" doesn't exist on ${at}. ` +
      'Create it or fix the name in DATABASE_URL; README.md, "Host Hum yourself", shows how.',
  },
  stillStarting: {
    codes: ["57P03"],
    line: (_, at) =>
      `PostgreSQL at ${at} is still starting up. Hum exits and should be restarted by its host; ` +
      'README.md, "Host Hum yourself", has the restart policy.',
  },
};

function errorCode(err: unknown): string | undefined {
  const { code, errors } = (err ?? {}) as { code?: unknown; errors?: unknown };
  if (typeof code === "string") return code;
  // Node's connect can reject with an AggregateError, one per address tried.
  if (Array.isArray(errors)) return errorCode(errors[0]);
  return undefined;
}

/**
 * Why the server could not check its database login, as one plain line.
 * It names host:port and the database at most, never a login or password.
 */
export function databaseUnreachableMessage(
  err: unknown,
  where: DatabaseLocation,
): string {
  const code = errorCode(err);
  const message = err instanceof Error ? err.message : String(err);
  const at = `${where.host}:${where.port}`;
  const cause = Object.values(CAUSES).find((c) =>
    code ? c.codes.includes(code) : c.message?.test(message),
  );
  if (cause) return `Hum won't start: ${cause.line(where, at)}`;
  // pg's server messages and Node's socket errors carry no password.
  return (
    `Hum won't start: it could not check its database login on ${at}, database "${where.database}" ` +
    `(${code ? `${code}: ` : ""}${message}).`
  );
}
