import {
  type AuthError,
  type Client,
  isClient,
  isDeviceId,
  normalisePassword,
  type SessionView,
  type SetupRequest,
} from "@hum/session";
import {
  ProtocolError,
  type PullResponse,
  type PushResponse,
  parsePullRequest,
  parsePushRequest,
} from "@hum/sync";
import { type Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { csrf } from "hono/csrf";
import type { Pool } from "pg";
import type { AuthService, Identity } from "./auth.ts";
import type { DatabaseCheck, HealthResponse } from "./health.ts";
import type { SyncService } from "./sync.ts";

export const SESSION_COOKIE = "hum_session";
// Browsers cap cookie lifetimes near 400 days; the server ends idle sessions.
const COOKIE_MAX_AGE = 400 * 24 * 60 * 60;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function createDatabaseCheck(pool: Pool): DatabaseCheck {
  return async () => {
    const result = await pool.query<{ version: string }>(
      "SELECT version() AS version",
    );
    const version = result.rows[0]?.version;
    if (!version) throw new Error("SELECT version() returned no rows");
    return { version };
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function field(body: unknown, ...path: string[]): string {
  let value: unknown = body;
  for (const key of path) value = isObject(value) ? value[key] : undefined;
  return typeof value === "string" ? value : "";
}

async function readBody(c: Context): Promise<unknown> {
  return c.req.json().catch(() => undefined);
}

/** The client kind and device id every sign-in and first run carries. */
function readDevice(
  body: unknown,
): { client: Client; device_id: string } | AuthError {
  const client = field(body, "client");
  const deviceId = field(body, "device_id");
  if (!isClient(client))
    return { error: "invalid", field: "client", problem: "bad_client" };
  if (!isDeviceId(deviceId))
    return { error: "invalid", field: "device_id", problem: "bad_device_id" };
  return { client, device_id: deviceId.toLowerCase() };
}

function bearer(c: Context): string | undefined {
  const match = /^Bearer (\S+)$/.exec(c.req.header("authorization") ?? "");
  return match?.[1];
}

function credential(c: Context): string | undefined {
  return bearer(c) ?? getCookie(c, SESSION_COOKIE);
}

function deny(c: Context, error: AuthError, status: 400 | 401 | 409 | 429) {
  return c.json(error, status);
}

/** Answers with the session view, plus the token for a phone or a cookie for web. */
function signedIn(
  c: Context,
  client: Client,
  token: string,
  view: SessionView,
) {
  if (client === "phone") return c.json({ ...view, token });
  const url = new URL(c.req.url);
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure: !(url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname)),
    maxAge: COOKIE_MAX_AGE,
  });
  return c.json(view);
}

export function createApp({
  checkDatabase,
  services,
}: {
  checkDatabase: DatabaseCheck;
  /** Without them, only the health routes exist. */
  services?: { auth: AuthService; sync: SyncService };
}) {
  const app = new Hono();

  for (const path of ["/health", "/api/health"]) {
    app.get(path, async (c) => {
      const body = await checkHealth(checkDatabase);
      return c.json(body, body.ok ? 200 : 503);
    });
  }

  if (!services) return app;
  const { auth, sync } = services;

  app.use("/api/*", csrf());
  app.use("/api/*", async (c, next) => {
    if (
      c.req.method !== "GET" &&
      c.req.method !== "HEAD" &&
      !/^application\/json\b/i.test(c.req.header("content-type") ?? "")
    )
      return c.json({ error: "unsupported_media_type" }, 415);
    await next();
  });

  async function identify(
    c: Context,
  ): Promise<
    { ok: true; identity: Identity } | { ok: false; error: AuthError }
  > {
    const token = credential(c);
    if (!token) return { ok: false, error: { error: "signed_out" } };
    const found = await auth.authenticate(token);
    return found.ok ? found : { ok: false, error: { error: found.error } };
  }

  app.get("/api/setup", async (c) =>
    c.json({ state: await auth.setupState() }),
  );

  app.post("/api/setup", async (c) => {
    const body = await readBody(c);
    const device = readDevice(body);
    if ("error" in device) return deny(c, device, 400);
    const { client, device_id } = device;
    const request: SetupRequest = {
      organisation: { name: field(body, "organisation", "name") },
      admin: {
        name: field(body, "admin", "name"),
        email: field(body, "admin", "email"),
        password: normalisePassword(field(body, "admin", "password")),
      },
      site: {
        name: field(body, "site", "name"),
        code: field(body, "site", "code"),
        time_zone: field(body, "site", "time_zone"),
        currency: field(body, "site", "currency"),
      },
      client,
      device_id,
    };
    const result = await auth.setup(request);
    if (result.ok) return signedIn(c, client, result.token, result.view);
    if (result.error === "already_set_up")
      return deny(c, { error: "already_set_up" }, 409);
    return deny(
      c,
      { error: "invalid", field: result.field, problem: result.problem },
      400,
    );
  });

  app.post("/api/auth/sign-in", async (c) => {
    const body = await readBody(c);
    const device = readDevice(body);
    if ("error" in device) return deny(c, device, 400);
    const { client, device_id } = device;
    const result = await auth.signIn({
      email: field(body, "email"),
      password: normalisePassword(field(body, "password")),
      client,
      device_id,
    });
    if (result.ok) return signedIn(c, client, result.token, result.view);
    return result.error === "paused"
      ? deny(c, { error: "paused" }, 429)
      : deny(c, { error: "wrong_details" }, 401);
  });

  app.post("/api/auth/sign-out", async (c) => {
    const token = credential(c);
    if (token) await auth.signOut(token);
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    return c.body(null, 204);
  });

  app.get("/api/session", async (c) => {
    const who = await identify(c);
    if (!who.ok) return deny(c, who.error, 401);
    return c.json(await auth.view(who.identity.person_id));
  });

  const syncRoute = <T>(
    parse: (body: unknown) => T,
    run: (who: Identity, request: T) => Promise<unknown>,
  ) =>
    async function handle(c: Context) {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      let request: T;
      try {
        request = parse(await c.req.json());
      } catch (err) {
        if (err instanceof ProtocolError || err instanceof SyntaxError)
          return c.json({ error: err.message }, 400);
        throw err;
      }
      return c.json(await run(who.identity, request));
    };

  app.post(
    "/api/sync/push",
    syncRoute(
      parsePushRequest,
      async (who, { changes }): Promise<PushResponse> => ({
        receipts: await sync.push(who, changes),
      }),
    ),
  );
  app.post(
    "/api/sync/pull",
    syncRoute(
      parsePullRequest,
      (who, request): Promise<PullResponse> => sync.pull(who, request),
    ),
  );

  return app;
}

async function checkHealth(
  checkDatabase: DatabaseCheck,
): Promise<HealthResponse> {
  const base = {
    service: "hum-server",
    server: "reachable",
    checkedAt: new Date().toISOString(),
  } as const;
  try {
    const { version } = await checkDatabase();
    return {
      ...base,
      ok: true,
      database: "reachable",
      postgresVersion: version,
    };
  } catch (err) {
    return {
      ...base,
      ok: false,
      database: "unreachable",
      postgresVersion: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
