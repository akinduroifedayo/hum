import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import pg from "pg";
import { startEphemeralPostgres } from "../../../scripts/postgres.mjs";
import { createApp, createDatabaseCheck } from "../src/app.ts";
import type { HealthResponse } from "../src/health.ts";

describe("GET /health with a reachable database", () => {
  let pool: pg.Pool;
  let stopPostgres = () => {};

  before(async () => {
    let databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
      const postgres = await startEphemeralPostgres();
      databaseUrl = postgres.databaseUrl;
      stopPostgres = postgres.stop;
    }
    pool = new pg.Pool({ connectionString: databaseUrl });
  });

  after(async () => {
    await pool.end();
    stopPostgres();
  });

  for (const path of ["/health", "/api/health"]) {
    it(`${path} returns 200 with the Postgres version`, async () => {
      const app = createApp({ checkDatabase: createDatabaseCheck(pool) });
      const res = await app.request(path);
      const body = (await res.json()) as HealthResponse;

      assert.equal(res.status, 200);
      assert.equal(body.ok, true);
      assert.equal(body.service, "hum-server");
      assert.equal(body.server, "reachable");
      assert.equal(body.database, "reachable");
      assert.match(body.postgresVersion ?? "", /^PostgreSQL \d+/);
      assert.ok(!Number.isNaN(Date.parse(body.checkedAt)));
      assert.equal(body.error, undefined);
    });
  }
});

describe("GET /health with an unreachable database", () => {
  it("returns 503 and names the failure", async () => {
    const app = createApp({
      checkDatabase: () => Promise.reject(new Error("connect ECONNREFUSED")),
    });
    const res = await app.request("/api/health");
    const body = (await res.json()) as HealthResponse;

    assert.equal(res.status, 503);
    assert.equal(body.ok, false);
    assert.equal(body.server, "reachable");
    assert.equal(body.database, "unreachable");
    assert.equal(body.postgresVersion, null);
    assert.equal(body.error, "connect ECONNREFUSED");
  });
});
