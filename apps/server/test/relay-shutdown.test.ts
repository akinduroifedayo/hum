import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { shutdownRelay } from "../src/relay-shutdown.ts";

/** A server whose one route waits for `release` before it touches the pool. */
async function relayStandIn() {
  const events: string[] = [];
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let poolOpen = true;
  const server = http.createServer(async (_req, res) => {
    events.push("request");
    await held;
    // The wake's install lookup: it needs the pool still open.
    events.push(poolOpen ? "lookup" : "lookup after pool closed");
    res.end("sent");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const pool = {
    async end() {
      poolOpen = false;
      events.push("pool closed");
    },
  };
  const http2 = { close: () => events.push("http2 closed") };
  return { server, port, pool, http2, events, release: () => release() };
}

function get(port: number): Promise<string> {
  return new Promise((resolve, reject) => {
    http
      .get({ port, host: "127.0.0.1", agent: false }, (res) => {
        let body = "";
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => resolve(body));
      })
      .on("error", reject);
  });
}

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("relay shutdown", () => {
  it("lets a wake already in flight finish before it closes the pool", async () => {
    const s = await relayStandIn();
    const answer = get(s.port);
    while (!s.events.includes("request")) await tick(5);
    const exits: number[] = [];
    shutdownRelay({
      server: s.server,
      http2: s.http2,
      pool: s.pool,
      deadlineMs: 5_000,
      exit: (code) => exits.push(code),
    });
    await tick(20);
    s.release();
    assert.equal(await answer, "sent");
    while (!s.events.includes("pool closed")) await tick(5);
    assert.deepEqual(s.events, [
      "request",
      "lookup",
      "http2 closed",
      "pool closed",
    ]);
    while (exits.length === 0) await tick(5);
    assert.deepEqual(exits, [0]);
  });

  it("exits at the deadline when a request never finishes", async () => {
    const s = await relayStandIn();
    const answer = get(s.port).catch(() => "dropped");
    while (!s.events.includes("request")) await tick(5);
    const exits: number[] = [];
    shutdownRelay({
      server: s.server,
      http2: s.http2,
      pool: s.pool,
      deadlineMs: 100,
      exit: (code) => exits.push(code),
    });
    await tick(40);
    assert.deepEqual(exits, []);
    while (exits.length === 0) await tick(10);
    assert.deepEqual(exits, [0]);
    s.release();
    s.server.closeAllConnections();
    await answer;
  });
});
