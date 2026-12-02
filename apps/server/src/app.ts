import { Hono } from "hono";
import type { Pool } from "pg";
import type { DatabaseCheck, HealthResponse } from "./health.ts";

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

export function createApp({ checkDatabase }: { checkDatabase: DatabaseCheck }) {
  const app = new Hono();

  for (const path of ["/health", "/api/health"]) {
    app.get(path, async (c) => {
      const body = await checkHealth(checkDatabase);
      return c.json(body, body.ok ? 200 : 503);
    });
  }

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
