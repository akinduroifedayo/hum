import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { httpTransport, TransportError } from "@hum/sync/device";
import { authApi } from "../src/auth/api.ts";
import { server as serverCopy } from "../src/auth/copy.ts";
import { credentialFetch, mayCarryCredentials } from "../src/auth/server.ts";

describe("which servers the phone sends a password or token to", () => {
  it("sends over https to any server", () => {
    assert.equal(mayCarryCredentials("https://hum.example.test", false), true);
    assert.equal(mayCarryCredentials("https://10.0.0.5:4000", false), true);
  });

  it("sends over plain http only to this phone itself in a release build", () => {
    for (const server of [
      "http://localhost:4000",
      "http://127.0.0.1:4000",
      "http://127.8.9.10",
      "http://[::1]:4000",
      "HTTP://LOCALHOST",
    ])
      assert.equal(mayCarryCredentials(server, false), true, server);
    for (const server of [
      "http://10.0.2.2:4000",
      "http://192.168.1.20:4000",
      "http://hum.example.test",
      "http://localhost.example.test",
      "http://127.0.0.1.example.test",
      "http://127.0.0.1@hum.example.test",
      "http://hum.example.test\\@127.0.0.1",
      "http://128.0.0.1",
      "http://127.0.0.256",
      "http://[::2]",
      "ftp://127.0.0.1",
      "hum.example.test",
    ])
      assert.equal(mayCarryCredentials(server, false), false, server);
  });

  it("sends over plain http anywhere in a development build, for pnpm dev:mobile on the LAN", () => {
    assert.equal(mayCarryCredentials("http://192.168.1.20:4000", true), true);
    assert.equal(mayCarryCredentials("ftp://192.168.1.20", true), false);
  });
});

describe("a release build and a plain http server address", () => {
  const SERVER = "http://hum.example.test";
  function network() {
    const sent: { path: string; init: RequestInit }[] = [];
    const fetch = async (url: string, init: RequestInit) => {
      sent.push({ path: new URL(url).pathname, init });
      return url.endsWith("/api/setup") && init.method === "GET"
        ? Response.json({ state: "ready" })
        : new Response(null, { status: 204 });
    };
    return { sent, fetch };
  }

  it("sends no password or token from the sign-in client", async () => {
    const net = network();
    const api = authApi(SERVER, { fetch: net.fetch });
    const answers = [
      await api.signIn({
        email: "dana@example.test",
        password: "quiet-flow-test-7319",
        client: "phone",
        device_id: "d-1",
      }),
      await api.setup({
        organisation: { name: "Northfield Foods", units: "us" },
        admin: {
          name: "Dana Reyes",
          email: "dana@example.test",
          password: "quiet-flow-test-7319",
        },
        site: {
          name: "Dallas Plant 02",
          code: "D02",
          time_zone: "America/Chicago",
          currency: "USD",
        },
        client: "phone",
        device_id: "d-1",
      }),
      await api.session("t-1"),
      await api.signOut("t-1"),
    ];
    assert.deepEqual(
      net.sent.map((s) => s.path),
      [],
    );
    assert.deepEqual(
      answers.map((a) => a.kind),
      ["unreachable", "unreachable", "unreachable", "unreachable"],
    );
  });

  it("still asks whether the server is set up, which carries nothing secret", async () => {
    const net = network();
    const answer = await authApi(SERVER, { fetch: net.fetch }).setupState();
    assert.deepEqual(answer, { kind: "ok", value: "ready" });
    assert.deepEqual(
      net.sent.map((s) => s.path),
      ["/api/setup"],
    );
  });

  it("sends to a loopback server over http", async () => {
    const net = network();
    await authApi("http://127.0.0.1:4000", { fetch: net.fetch }).session("t-1");
    assert.equal(net.sent.length, 1);
  });

  it("sends no bearer token from sync, which sees a dropped connection", async () => {
    const net = network();
    const transport = httpTransport({
      baseUrl: SERVER,
      token: () => "t-1",
      fetch: credentialFetch(SERVER, false, net.fetch),
    });
    await assert.rejects(
      transport.pull({ cursors: {} }),
      (err) => err instanceof TransportError && err.status === undefined,
    );
    assert.deepEqual(net.sent, []);
  });

  it("explains it under the server field in the style of the unreachable line", () => {
    assert.equal(
      serverCopy.insecure("http://hum.example.test"),
      "Hum can’t sign in at http://hum.example.test because the connection isn’t secure. Check the address with your admin.",
    );
  });
});
