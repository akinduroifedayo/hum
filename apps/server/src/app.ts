import {
  ProtocolError,
  type PullResponse,
  type PushResponse,
  parsePullRequest,
  parsePushRequest,
} from "@hum/sync";
import { type Context, Hono } from "hono";
import type { Pool } from "pg";
import type { DatabaseCheck, HealthResponse } from "./health.ts";
import type { Identify, Identity } from "./identity.ts";
import type { SyncService } from "./sync.ts";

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

export function createApp({
  checkDatabase,
  sync,
  identify,
}: {
  checkDatabase: DatabaseCheck;
  sync?: SyncService;
  /** Without one, the sync routes answer 401. */
  identify?: Identify;
}) {
  const app = new Hono();

  for (const path of ["/health", "/api/health"]) {
    app.get(path, async (c) => {
      const body = await checkHealth(checkDatabase);
      return c.json(body, body.ok ? 200 : 503);
    });
  }

  const syncRoute = <T>(
    parse: (body: unknown) => T,
    run: (service: SyncService, who: Identity, request: T) => Promise<unknown>,
  ) =>
    async function handle(c: Context) {
      const who = identify?.(c.req.raw.headers);
      if (!who) return c.json({ error: "unauthorized" }, 401);
      if (!sync) return c.json({ error: "sync is not configured" }, 503);
      let request: T;
      try {
        request = parse(await c.req.json());
      } catch (err) {
        if (err instanceof ProtocolError || err instanceof SyntaxError)
          return c.json({ error: err.message }, 400);
        throw err;
      }
      return c.json(await run(sync, who, request));
    };

  app.post(
    "/api/sync/push",
    syncRoute(
      parsePushRequest,
      async (service, who, { changes }): Promise<PushResponse> => ({
        receipts: await service.push(who, changes),
      }),
    ),
  );
  app.post(
    "/api/sync/pull",
    syncRoute(
      parsePullRequest,
      (service, who, request): Promise<PullResponse> =>
        service.pull(who, request),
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
