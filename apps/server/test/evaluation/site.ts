import { randomBytes, randomUUID } from "node:crypto";
import { migrate } from "@hum/db";
import { dropDatabase } from "@hum/db/testing";
import pg from "pg";
import { ensureAppLogin } from "../../../../scripts/postgres.mjs";
import { createApp } from "../../src/app.ts";
import {
  createPurchasingService,
  signedInPurchasing,
} from "../../src/purchasing.ts";
import { services } from "../sync-harness.ts";
import { digestOf } from "./digest.ts";
import type { ProfileName } from "./profiles.ts";
import { type Counts, type Records, seedEvaluation } from "./seed.ts";
import {
  EVALUATION_NOW,
  EVALUATION_VERSION,
  PASSWORD,
  type PersonKey,
  people,
  type SiteKey,
  sites,
} from "./world.ts";

/**
 * The evaluation database and its login (#1808): made new by every reset, and
 * dropped only when this file made them. Each is marked with PostgreSQL's own
 * comment, so nothing in Hum's tables says what the copy is for. Logins belong
 * to the whole server, so the login needs its own proof.
 */
const KIND = "hum-evaluation-site";
const LOGIN_KIND = "hum-evaluation-login";
const NAME = /^hum_eval_[a-z0-9_]{1,40}$/;
/** The same for every command, so one never locks out another that is open. */
const APP_PASSWORD = "hum-eval-app";
const TOKEN = /^[0-9a-f]{32}$/;
const LOCAL = new Set(["localhost", "127.0.0.1", "::1"]);

interface Mark {
  kind: typeof KIND;
  version: number;
  profile: ProfileName;
  state: "building" | "ready";
  /** The same as on the login made with it. */
  token: string;
  digest?: string;
  /**
   * Kept here and not in a table, so no route, sync or export can send it. It
   * lists every planted record alike, so it gives away no question or answer.
   */
  records?: Records;
}

interface LoginMark {
  kind: typeof LOGIN_KIND;
  database: string;
  /** The login's own number, so the comment proves nothing on another one. */
  oid: number;
  token: string;
}

export interface Target {
  /** A database on the server to use, such as `postgres`. Never written to. */
  serverUrl: string;
  name: string;
}

export class RefusedTarget extends Error {
  constructor(why: string) {
    super(`Refused, nothing was changed: ${why}`);
  }
}

export const databaseName = (profile: ProfileName) =>
  `hum_eval_${profile.replace("-", "_")}`;

export function urlOf({ serverUrl, name }: Target): string {
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  return url.toString();
}

/** Connects to the server only once the target's name and host are safe. */
async function connect({ serverUrl, name }: Target): Promise<pg.Client> {
  if (!NAME.test(name))
    throw new RefusedTarget(
      `${name} is not an evaluation database. Its name must start with hum_eval_.`,
    );
  const client = new pg.Client({ connectionString: serverUrl });
  // `client.host` is where pg will really go, after `?host=` and PGHOST.
  if (!LOCAL.has(client.host))
    throw new RefusedTarget(`${client.host} is not this computer.`);
  await client.connect();
  return client;
}

/** The mark on the database, or null when there is no such database. */
async function readMark(admin: pg.Client, name: string): Promise<Mark | null> {
  const { rows } = await admin.query<{ mark: string | null }>(
    `SELECT shobj_description(oid, 'pg_database') AS mark
     FROM pg_database WHERE datname = $1`,
    [name],
  );
  if (!rows[0]) return null;
  const mark = parsed<Mark>(rows[0].mark);
  if (mark?.kind !== KIND)
    throw new RefusedTarget(
      `${name} exists, but the evaluation reset did not make it.`,
    );
  return mark as Mark;
}

const setMark = (admin: pg.Client, name: string, mark: Mark) =>
  admin.query(
    `COMMENT ON DATABASE ${admin.escapeIdentifier(name)} IS ${admin.escapeLiteral(JSON.stringify(mark))}`,
  );

const appRole = (name: string) => `${name}_app`;

/** What a comment of ours holds. Anything else reads as nothing. */
function parsed<T>(comment: string | null): Partial<T> | null {
  try {
    return JSON.parse(comment ?? "null");
  } catch {
    return null;
  }
}

/** The mark on the login, or null when there is no login of that name. */
async function readLogin(
  admin: pg.Client,
  name: string,
): Promise<LoginMark | null> {
  const role = appRole(name);
  const { rows } = await admin.query<{ oid: number; mark: string | null }>(
    `SELECT oid, shobj_description(oid, 'pg_authid') AS mark
     FROM pg_roles WHERE rolname = $1`,
    [role],
  );
  if (!rows[0]) return null;
  const mark = parsed<LoginMark>(rows[0].mark);
  if (
    mark?.kind !== LOGIN_KIND ||
    mark.database !== name ||
    mark.oid !== rows[0].oid ||
    !TOKEN.test(mark.token ?? "")
  )
    throw new RefusedTarget(
      `the login ${role} exists, and nothing proves the evaluation reset made it. See "A login it can't prove" in docs/evaluation-site.md.`,
    );
  return mark as LoginMark;
}

/** Both marks, read before anything is changed. Either may be missing. */
async function readBoth(admin: pg.Client, name: string) {
  const mark = await readMark(admin, name);
  const login = await readLogin(admin, name);
  if (mark && login && mark.token !== login.token)
    throw new RefusedTarget(
      `${name} and the login ${login.database}_app were not made together.`,
    );
  return { mark, login };
}

/**
 * A copy carries this name until it is marked, and again while it is dropped.
 * It is on the login before the copy is made, so a reset cut short is known.
 */
const unfinished = (token: string) => `hum_eval_${token}`;

const rename = (admin: pg.Client, from: string, to: string) =>
  admin.query(
    `ALTER DATABASE ${admin.escapeIdentifier(from)} RENAME TO ${admin.escapeIdentifier(to)}`,
  );

/** Drops our database and our login, or refuses and leaves both. */
async function drop(admin: pg.Client, target: Target) {
  const { name } = target;
  const role = admin.escapeIdentifier(appRole(name));
  const { mark, login } = await readBoth(admin, name);
  // A second connection, as no database can be dropped inside a transaction.
  const held = await connect(target);
  try {
    await held.query("BEGIN");
    if (login) {
      // Nobody can replace the login once it is changed here. Then it is read
      // again, and a refusal takes the change back.
      await held.query(`ALTER ROLE ${role} NOLOGIN`);
      const now = await readLogin(held, name);
      if (now?.oid !== login.oid)
        throw new RefusedTarget(`the login ${appRole(name)} was replaced.`);
    }
    const token = login?.token ?? randomBytes(16).toString("hex");
    if (login) await dropDatabase(admin, unfinished(token));
    if (mark) {
      try {
        // PostgreSQL renames only a database nobody is connected to, and turns
        // away whoever was still arriving. So the drop cuts nobody off.
        await rename(admin, name, unfinished(token));
      } catch (error) {
        // object_in_use
        if ((error as { code?: string }).code !== "55006") throw error;
        throw new RefusedTarget(
          `${name} is in use. Stop Hum, then reset again.`,
        );
      }
      await dropDatabase(admin, unfinished(token));
    }
    if (login) await held.query(`DROP ROLE ${role}`);
    await held.query("COMMIT");
  } finally {
    // Ending it takes back whatever was not committed.
    await held.end();
  }
}

/** Makes the login, marked in the same step. Fails if the name is taken. */
async function makeLogin(admin: pg.Client, name: string, token: string) {
  const role = admin.escapeIdentifier(appRole(name));
  await admin.query("BEGIN");
  try {
    await admin.query(`CREATE ROLE ${role} NOLOGIN`);
    const { rows } = await admin.query<{ oid: number }>(
      "SELECT oid FROM pg_roles WHERE rolname = $1",
      [appRole(name)],
    );
    const mark = {
      kind: LOGIN_KIND,
      database: name,
      oid: rows[0]?.oid ?? 0,
      token,
    } satisfies LoginMark;
    await admin.query(
      `COMMENT ON ROLE ${role} IS ${admin.escapeLiteral(JSON.stringify(mark))}`,
    );
    await admin.query("COMMIT");
  } catch (error) {
    await admin.query("ROLLBACK");
    throw error;
  }
}

export interface ResetResult {
  digest: string;
  counts: Counts;
  seconds: number;
}

/** Replaces the evaluation database with a new one, and seeds it. */
export async function resetEvaluationSite(
  target: Target,
  profile: ProfileName,
): Promise<ResetResult> {
  const started = performance.now();
  const admin = await connect(target);
  try {
    await drop(admin, target);
    const token = randomBytes(16).toString("hex");
    await makeLogin(admin, target.name, token);
    const making = unfinished(token);
    await admin.query(
      `CREATE DATABASE ${admin.escapeIdentifier(making)} TEMPLATE template0`,
    );
    const mark = {
      kind: KIND,
      version: EVALUATION_VERSION,
      profile,
      token,
    } as const;
    await setMark(admin, making, { ...mark, state: "building" });
    await rename(admin, making, target.name);
    const owner = new pg.Pool({ connectionString: urlOf(target) });
    try {
      // Migrating an empty database gives it its own `sync_epoch`, so a phone
      // that synced the last copy knows this is another install.
      await migrate(owner);
    } finally {
      await owner.end();
    }
    await readBoth(admin, target.name);
    await ensureAppLogin(urlOf(target), appRole(target.name), APP_PASSWORD);
    const site = await open(target);
    try {
      const { counts, records } = await seedEvaluation(site, profile);
      await site.owner.query("ANALYZE");
      const digest = await digestOf(site.owner);
      await setMark(admin, target.name, {
        ...mark,
        state: "ready",
        digest,
        records,
      });
      const seconds = (performance.now() - started) / 1000;
      return { digest, counts, seconds };
    } finally {
      await site.close();
    }
  } finally {
    await admin.end();
  }
}

/** Drops an evaluation database and its login, under the same refusals as a reset. */
export async function removeEvaluationSite(target: Target): Promise<void> {
  const admin = await connect(target);
  try {
    await drop(admin, target);
  } finally {
    await admin.end();
  }
}

/** Opens a seeded copy behind Hum's real app, with no AI attached. */
export async function openEvaluationSite(target: Target) {
  const admin = await connect(target);
  let made: Awaited<ReturnType<typeof readBoth>>;
  try {
    made = await readBoth(admin, target.name);
  } finally {
    await admin.end();
  }
  const { mark, login } = made;
  if (
    !login ||
    mark?.state !== "ready" ||
    mark.version !== EVALUATION_VERSION ||
    !mark.records
  )
    throw new Error(
      `${target.name} is not ready at version ${EVALUATION_VERSION}. Reset it first.`,
    );
  return {
    ...(await open(target)),
    seeded: { ...mark, records: mark.records },
  };
}

/** Only connects: the reset set the login up, and nothing here changes it. */
async function open(target: Target) {
  const url = urlOf(target);
  const appUrl = new URL(url);
  appUrl.username = appRole(target.name);
  appUrl.password = APP_PASSWORD;
  const owner = new pg.Pool({ connectionString: url });
  // The app runs as Hum's ordinary login, which can't go past the triggers.
  const pool = new pg.Pool({ connectionString: appUrl.toString() });
  const now = () => Date.parse(EVALUATION_NOW);
  const purchasing = createPurchasingService({
    pool,
    policy: signedInPurchasing,
    now: () => new Date(now()),
  });
  // `ai` is left out: every answer comes from Hum's records.
  const made = services(pool, undefined, undefined, now, undefined, purchasing);
  const app = createApp({
    checkDatabase: async () => ({ version: "evaluation" }),
    services: { ...made, purchasing },
  });
  const request = async (path: string, init?: RequestInit) =>
    app.request(`http://hum.test/api${path}`, init);

  return {
    app,
    auth: made.auth,
    owner,
    pool,
    request,
    /** Signs in over HTTP, as a browser (a cookie) or a phone (a token). */
    async signIn(person: PersonKey, client: Client = "phone") {
      const response = await request("/auth/sign-in", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://hum.test",
        },
        body: JSON.stringify({
          email: people[person].email,
          password: PASSWORD,
          client,
          device_id: randomUUID(),
        }),
      });
      if (!response.ok)
        throw new Error(
          `sign-in as ${person} failed: ${await response.text()}`,
        );
      const { token } = (await response.json()) as { token?: string };
      const cookie = response.headers
        .getSetCookie()
        .map((each) => each.split(";")[0])
        .join("; ");
      const headers: Record<string, string> =
        client === "phone"
          ? { authorization: `Bearer ${token}` }
          : { cookie, origin: "http://hum.test" };
      const call = (path: string, init: RequestInit = {}) =>
        request(path, { ...init, headers: { ...headers, ...init.headers } });
      return {
        token,
        get: call,
        send: (method: string, path: string, body: unknown) =>
          call(path, {
            method,
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
      };
    },
    async siteId(key: SiteKey): Promise<string> {
      const { rows } = await owner.query<{ id: string }>(
        "SELECT id FROM site WHERE code = $1",
        [sites[key].code],
      );
      if (!rows[0]) throw new Error(`no site ${key}`);
      return rows[0].id;
    },
    async close() {
      await pool.end();
      await owner.end();
    },
  };
}

export type Client = "web" | "phone";
export type EvaluationSite = Awaited<ReturnType<typeof open>>;
export type OpenedSite = Awaited<ReturnType<typeof openEvaluationSite>>;
export type SignedIn = Awaited<ReturnType<EvaluationSite["signIn"]>>;
