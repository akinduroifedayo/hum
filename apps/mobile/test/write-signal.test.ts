import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { httpTransport } from "@hum/sync/device";
import { assetTypesApi } from "../src/asset-types/api.ts";
import {
  credentialFetch,
  humReplies,
  humWrites,
  observeWrites,
} from "../src/auth/server.ts";
import { peopleApi } from "../src/people/api.ts";

// A record's Activity used to load again only when each screen passed and
// bumped a `version` (#232, #247, #254). Now every write Hum answers moves
// `humWrites`, which `AuditAccess.writes` carries to every Activity.

const SERVER = "https://hum.northfieldfoods.example";
const OWEN = "00000000-0000-4000-8000-0000000000c1";
const SITE = "00000000-0000-4000-8000-000000000d02";
const TYPE = "00000000-0000-4000-8000-0000000000a1";

const answering =
  (status: number, body: unknown = {}) =>
  async (_url: string | URL | Request, _init?: RequestInit) =>
    Response.json(body, { status });

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

async function moved(run: () => Promise<unknown>): Promise<number> {
  const before = humWrites.current();
  await run();
  return humWrites.current() - before;
}

describe("the write signal (auth/server.ts)", () => {
  it("moves when Hum answers a write, refused or not", async () => {
    const send = observeWrites(answering(409, { error: "roles_changed" }));
    assert.equal(await moved(() => send(SERVER, { method: "PATCH" })), 1);
  });

  it("stays put for a read and with no connection", async () => {
    assert.equal(
      await moved(() => observeWrites(answering(200))(SERVER, {})),
      0,
    );
    const dropped = observeWrites(async () => {
      throw new TypeError("Network request failed");
    });
    assert.equal(
      await moved(() =>
        dropped(SERVER, { method: "POST" }).catch(() => undefined),
      ),
      0,
    );
  });

  it("tells subscribers, and stops once they leave", async () => {
    let told = 0;
    const leave = humWrites.subscribe(() => told++);
    const send = observeWrites(answering(200));
    await send(SERVER, { method: "POST" });
    leave();
    await send(SERVER, { method: "POST" });
    assert.equal(told, 1);
  });
});

describe("every way the phone writes moves it", () => {
  it("a role change through the people API (#254)", async () => {
    globalThis.fetch = answering(200, { person: null });
    assert.equal(
      await moved(() =>
        peopleApi(SERVER, "t").changeRoles(OWEN, {
          scope: "company",
          role: "Manager",
          from: null,
        }),
      ),
      1,
    );
  });

  it("a saved asset type field (#247), but not reading the type", async () => {
    globalThis.fetch = answering(200, {});
    const api = assetTypesApi(SERVER, "t", SITE);
    assert.equal(
      await moved(() =>
        api.change(TYPE, 4, {
          kind: "move-field",
          fieldId: "f-stroke",
          direction: "up",
        }),
      ),
      1,
    );
    assert.equal(await moved(() => api.detail(TYPE)), 0);
  });

  it("a sync push from the outbox (#232: state, move, retire, restore)", async () => {
    globalThis.fetch = answering(200, { receipts: [] });
    const transport = httpTransport({
      baseUrl: SERVER,
      token: () => "t",
      fetch: credentialFetch(SERVER, false),
    });
    assert.equal(
      await moved(() => transport.push({ changes: [] }).catch(() => undefined)),
      1,
    );
  });
});

// Any reply from Hum, a read or an error status included, tells the phone
// store that Hum was reachable, so work made before it isn't marked made
// offline (#396). No connection tells it nothing.
describe("the reply signal (auth/server.ts)", () => {
  it("tells a server's subscribers about every reply from it, reads and errors included, and nothing with no connection", async () => {
    let told = 0;
    const stop = humReplies.subscribe(SERVER, () => {
      told += 1;
    });
    await observeWrites(answering(200))(`${SERVER}/api/session`, {});
    await observeWrites(answering(503))(`${SERVER}/api/sync/push`, {
      method: "POST",
    });
    await observeWrites(async () => {
      throw new TypeError("Network request failed");
    })(SERVER, {}).catch(() => undefined);
    stop();
    await observeWrites(answering(200))(SERVER, {});
    assert.equal(told, 2);
  });

  it("ignores replies from another server, even one whose address starts the same or sits under it", async () => {
    let told = 0;
    const stop = humReplies.subscribe(SERVER, () => {
      told += 1;
    });
    await observeWrites(answering(200))(
      "https://hum.oldplant.example/api/session",
      {},
    );
    await observeWrites(answering(200))(`${SERVER}.evil.example/api`, {});
    // Another Hum on the same host under a path: its API isn't `${SERVER}/api/`.
    await observeWrites(answering(200))(`${SERVER}/old-hum/api/session`, {});
    stop();
    assert.equal(told, 0);
  });
});
