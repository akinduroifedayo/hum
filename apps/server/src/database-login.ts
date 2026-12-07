import { t } from "@hum/i18n/server";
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
    ? t("server.database-login.databaseLoginProblem.reason")
    : row.owner
      ? t("server.database-login.databaseLoginProblem.reason.2")
      : row.create_role
        ? t("server.database-login.databaseLoginProblem.reason.3")
        : replication
          ? "may set session_replication_role"
          : null;
  if (!reason) return null;
  return (
    t("server.database-login.databaseLoginProblem", {
      login: row.login,
      reason,
    }) +
    t("server.database-login.databaseLoginProblem.2") +
    t("server.database-login.databaseLoginProblem.3")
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
      t("server.database-login.CAUSES.notAnswering.line", { at }) +
      t("server.database-login.CAUSES.notAnswering.line.2"),
  },
  unreadableUrl: {
    codes: ["ERR_INVALID_URL"],
    line: () => t("server.database-login.CAUSES.unreadableUrl.line"),
  },
  wrongPassword: {
    codes: ["28P01"],
    line: (_, at) =>
      t("server.database-login.CAUSES.wrongPassword.line", { at }),
  },
  loginRefused: {
    codes: ["28000"],
    line: (_, at) =>
      t("server.database-login.CAUSES.loginRefused.line", { at }) +
      t("server.database-login.CAUSES.loginRefused.line.2"),
  },
  unknownDatabase: {
    codes: ["3D000"],
    line: (where, at) =>
      t("server.database-login.CAUSES.unknownDatabase.line", {
        database: where.database,
        at,
      }) + t("server.database-login.CAUSES.unknownDatabase.line.2"),
  },
  stillStarting: {
    codes: ["57P03"],
    line: (_, at) =>
      t("server.database-login.CAUSES.stillStarting.line", { at }) +
      t("server.database-login.CAUSES.stillStarting.line.2"),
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
  if (cause)
    return t("server.database-login.databaseUnreachableMessage", {
      line: cause.line(where, at),
    });
  // pg's server messages and Node's socket errors carry no password.
  return t("server.database-login.databaseUnreachableMessage.2", {
    at,
    database: where.database,
    error: code ? `${code}: ${message}` : message,
  });
}
