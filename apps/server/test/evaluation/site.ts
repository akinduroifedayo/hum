import { randomUUID } from "node:crypto";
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
 * The evaluation database (#1808): made new by every reset, and dropped only
 * when this file made it. The mark is PostgreSQL's own comment on the
 * database, so nothing in Hum's tables says what the copy is for.
 */
const KIND = "hum-evaluation-site";
const NAME = /^hum_eval_[a-z0-9_]{1,40}$/;
/** The same for every command, so one never locks out another that is open. */
const APP_PASSWORD = "hum-eval-app";
const LOCAL = new Set(["localhost", "127.0.0.1", "::1"]);

interface Mark {
  kind: typeof KIND;
  version: number;
  profile: ProfileName;
  state: "building" | "ready";
  digest?: string;
  /**
   * Kept here and not in a table, so no route, sync or export can send it. It
   * lists every planted record alike, so it gives away no question or answer.
   */
  records?: Records;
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
  let mark: Partial<Mark> | null = null;
  try {
    mark = JSON.parse(rows[0].mark ?? "null");
  } catch {}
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

async function drop(admin: pg.Client, name: string) {
  // A command that just finished takes a moment to let go. A running Hum
  // doesn't, and is never cut off.
  for (let tries = 0; await inUse(admin, name); tries++) {
    if (tries === 20)
      throw new RefusedTarget(`${name} is in use. Stop Hum, then reset again.`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  await dropDatabase(admin, name);
  await admin.query(`DROP ROLE IF EXISTS ${appRole(name)}`);
}

async function inUse(admin: pg.Client, name: string): Promise<boolean> {
  const { rowCount } = await admin.query(
    `SELECT 1 FROM pg_stat_activity
     WHERE datname = $1 AND backend_type = 'client backend'`,
    [name],
  );
  return rowCount !== 0;
}

const appRole = (name: string) => `${name}_app`;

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
    await readMark(admin, target.name);
    await drop(admin, target.name);
    await admin.query(
      `CREATE DATABASE ${admin.escapeIdentifier(target.name)} TEMPLATE template0`,
    );
    const mark = { kind: KIND, version: EVALUATION_VERSION, profile } as const;
    await setMark(admin, target.name, { ...mark, state: "building" });
    const owner = new pg.Pool({ connectionString: urlOf(target) });
    try {
      // Migrating an empty database gives it its own `sync_epoch`, so a phone
      // that synced the last copy knows this is another install.
      await migrate(owner);
    } finally {
      await owner.end();
    }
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

/** Drops an evaluation database, under the same refusals as a reset. */
export async function removeEvaluationSite(target: Target): Promise<void> {
  const admin = await connect(target);
  try {
    if (await readMark(admin, target.name)) await drop(admin, target.name);
  } finally {
    await admin.end();
  }
}

/** Opens a seeded copy behind Hum's real app, with no AI attached. */
export async function openEvaluationSite(target: Target) {
  const admin = await connect(target);
  let mark: Mark | null;
  try {
    mark = await readMark(admin, target.name);
  } finally {
    await admin.end();
  }
  if (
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

async function open(target: Target) {
  const url = urlOf(target);
  const role = appRole(target.name);
  await ensureAppLogin(url, role, APP_PASSWORD);
  const appUrl = new URL(url);
  appUrl.username = role;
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
