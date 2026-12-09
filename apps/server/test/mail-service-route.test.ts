import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { freshDatabase } from "@hum/db/testing";
import type pg from "pg";
import { startServer } from "./server-process.ts";

// The running server answers Settings › Mail service (#413): the routes in
// app.ts are only there when index.ts hands them a mail setup.
describe("the running server's mail service", () => {
  let appPool: pg.Pool;
  let close = async () => {};
  before(async () => {
    ({ appPool, close } = await freshDatabase());
  });
  after(() => close());

  it("asks for a sign-in instead of answering not found", async () => {
    const server = startServer(appPool.options.connectionString ?? "", {
      HUM_MAIL_SECRET_KEY: randomBytes(32).toString("base64"),
    });
    try {
      const base = await server.listening;
      const url = `${base}/api/sites/${randomUUID()}/mail-service`;
      assert.equal((await fetch(url)).status, 401);
      assert.equal((await fetch(`${url}/waiting`)).status, 401);
    } finally {
      server.child.kill("SIGTERM");
      await server.exited;
    }
  });
});
