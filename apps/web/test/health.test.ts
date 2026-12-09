import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { HealthResponse } from "@hum/server/health";
import { fetchHealth, summarizeHealth } from "../src/health.ts";

const checkedAt = "2026-01-01T00:00:00.000Z";

function respondWith(body: unknown, status: number): typeof fetch {
  return async () => Response.json(body, { status });
}

describe("health state", () => {
  it("reports server and database reachable with a short Postgres version", async () => {
    const body: HealthResponse = {
      ok: true,
      service: "hum-server",
      server: "reachable",
      database: "reachable",
      postgresVersion:
        "PostgreSQL 16.4 on aarch64-apple-darwin23.4.0, compiled by clang",
      checkedAt,
    };
    const summary = summarizeHealth(await fetchHealth(respondWith(body, 200)));

    assert.equal(summary.server, "Reachable");
    assert.equal(summary.database, "Reachable (PostgreSQL 16.4)");
    assert.equal(summary.message, "Server and database are both up.");
  });

  it("reports the database unreachable when the server answers 503", async () => {
    const body: HealthResponse = {
      ok: false,
      service: "hum-server",
      server: "reachable",
      database: "unreachable",
      postgresVersion: null,
      checkedAt,
      error: "connect ECONNREFUSED",
    };
    const summary = summarizeHealth(await fetchHealth(respondWith(body, 503)));

    assert.equal(summary.server, "Reachable");
    assert.equal(summary.database, "Unreachable");
    assert.match(summary.message, /can’t reach the database/);
    assert.match(summary.message, /ECONNREFUSED/);
  });

  it("reports the server unreachable on a network error", async () => {
    const failingFetch: typeof fetch = async () => {
      throw new TypeError("Failed to fetch");
    };
    const summary = summarizeHealth(await fetchHealth(failingFetch));

    assert.equal(summary.server, "Unreachable");
    assert.equal(summary.database, "Unknown");
    assert.match(summary.message, /Failed to fetch/);
  });

  it("reports the server unreachable when the dev proxy answers without a health body", async () => {
    const proxyError: typeof fetch = async () =>
      new Response("proxy error", { status: 502 });
    const summary = summarizeHealth(await fetchHealth(proxyError));

    assert.equal(summary.server, "Unreachable");
    assert.match(summary.message, /HTTP 502/);
  });

  it("shows a checking state before the first answer", () => {
    assert.equal(summarizeHealth({ status: "checking" }).server, "Checking...");
  });
});
