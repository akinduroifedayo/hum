import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
  MAX_NAMEPLATE_PHOTO_CHARS,
  type NameplateResult,
  parseNameplateReading,
} from "@hum/session";
import {
  type AiConfig,
  createAiGateway,
  createAiService,
  NO_AI,
  parseAiConfig,
  projectPayload,
} from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { createNameplateService } from "../src/nameplate.ts";
import {
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

const MANAGED: AiConfig = parseAiConfig(
  {
    install: "cloud",
    managed: {
      id: "hum-managed",
      label: "Managed sample",
      base_url: "https://managed.example.test",
      check_path: "/check",
      request_path: "/run",
      no_training: true,
    },
  },
  { HUM_AI_MANAGED_KEY: "managed-sample-key" },
);

/** A small JPEG-shaped photo: FF D8 FF, then bytes. */
const PHOTO = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  randomBytes(900),
]).toString("base64");

const box = { x: 0.1, y: 0.2, w: 0.3, h: 0.05 };

type Reply = { status: number; body: unknown } | "unreachable";

interface NameplateFixture {
  h: SyncHarness;
  app: ReturnType<typeof createApp>;
  /** What the fake provider answers next. */
  reply: { next: Reply };
  /** Every feature request the provider received. */
  sent: Array<{ feature: string; data: Record<string, unknown> }>;
  admin: Record<string, string>;
  homeId: string;
  pump: {
    id: string;
    flow: string;
    head: string;
    seal: string;
    packing: string;
    fluid: string;
  };
}

/** The real app on a managed cloud install, its provider a fake `fetch`. */
async function nameplateFixture(): Promise<NameplateFixture> {
  const h = await startSyncHarness();
  const reply: { next: Reply } = { next: { status: 200, body: null } };
  const sent: NameplateFixture["sent"] = [];
  const fakeFetch: typeof fetch = async (_url, init) => {
    const current = reply.next;
    if (current === "unreachable") throw new TypeError("fetch failed");
    sent.push(JSON.parse(String(init?.body)));
    return Response.json(current.body, { status: current.status });
  };
  const app = appWith(h, MANAGED, fakeFetch);
  const sites = await h.appPool.query<{ id: string }>("SELECT id FROM site");
  const types = await h.pool.query<{
    id: string;
    fields: Array<{
      id: string;
      options: Array<{ id: string; label: string }>;
    }>;
  }>("SELECT id, fields FROM asset_type WHERE name = 'Pump'");
  const pump = types.rows[0];
  assert.ok(pump);
  const [flow, head, seal, fluid] = pump.fields;
  assert.ok(flow && head && seal && fluid);
  return {
    h,
    app,
    reply,
    sent,
    admin: h.bearer((await h.signIn(h.admin)).token),
    homeId: sites.rows[0]?.id ?? "",
    pump: {
      id: pump.id,
      flow: flow.id,
      head: head.id,
      seal: seal.id,
      packing: seal.options.find((o) => o.label === "Packing")?.id ?? "",
      fluid: fluid.id,
    },
  };
}

function appWith(
  h: SyncHarness,
  config: AiConfig | null,
  fetchImpl: typeof fetch = fetch,
) {
  const pool = h.appPool;
  return createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...services(pool),
      ai: createAiService({ pool, config: config ?? NO_AI, fetch: fetchImpl }),
      nameplate: createNameplateService({
        pool,
        ...(config
          ? { gateway: createAiGateway({ pool, config, fetch: fetchImpl }) }
          : {}),
      }),
    },
  });
}

function call(
  app: ReturnType<typeof createApp>,
  method: string,
  path: string,
  credentials: Record<string, string>,
  body?: unknown,
) {
  return app.request(`http://hum.test${path}`, {
    method,
    headers: { "content-type": "application/json", ...credentials },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** Reads `photo` at the site through the API; returns the stored reading. */
async function readPlate(f: NameplateFixture, siteId = f.homeId) {
  const res = await call(
    f.app,
    "POST",
    `/api/sites/${siteId}/nameplate-reads`,
    f.admin,
    { photo: PHOTO },
  );
  assert.equal(res.status, 201, await res.clone().text());
  const body = (await res.json()) as { reading: unknown };
  return parseNameplateReading(body.reading);
}

describe("the nameplate reading payload", () => {
  it("lets only the photo run past the text cap, up to its own", () => {
    const long = "A".repeat(20_001);
    assert.equal(projectPayload("nameplate_reading", { photo: long }).ok, true);
    assert.deepEqual(
      projectPayload("nameplate_reading", {
        photo: "A".repeat(MAX_NAMEPLATE_PHOTO_CHARS + 1),
      }),
      { ok: false, field: "photo" },
    );
    assert.deepEqual(
      projectPayload("nameplate_reading", { asset_types: [long] }),
      { ok: false, field: "asset_types" },
    );
    assert.deepEqual(projectPayload("ask_hum", { question: long }), {
      ok: false,
      field: "question",
    });
  });
});

describe("reading a nameplate photo (#178)", () => {
  let f: NameplateFixture;
  before(async () => {
    f = await nameplateFixture();
  });
  after(() => f.h.close());

  const availability = async (
    app = f.app,
    credentials = f.admin,
    siteId = f.homeId,
  ) => {
    const res = await call(
      app,
      "GET",
      `/api/sites/${siteId}/nameplate-reads/availability`,
      credentials,
    );
    return { status: res.status, body: await res.json() };
  };
  const post = (app = f.app, body: unknown = { photo: PHOTO }) =>
    call(app, "POST", `/api/sites/${f.homeId}/nameplate-reads`, f.admin, body);
  const stored = async () =>
    (await f.h.pool.query("SELECT 1 FROM nameplate_read")).rowCount;

  it("answers AI off with no destination, none configured, the site off or the feature off, and sends nothing", async () => {
    assert.deepEqual(await availability(), {
      status: 200,
      body: { reading: true },
    });
    const offApps = [
      appWith(f.h, null),
      appWith(f.h, NO_AI),
      appWith(f.h, parseAiConfig({ install: "cloud" }, {})),
    ];
    for (const app of offApps) {
      assert.deepEqual(await availability(app), {
        status: 200,
        body: { reading: false },
      });
      const res = await post(app);
      assert.equal(res.status, 409);
      assert.deepEqual(await res.json(), { error: "ai_off" });
    }
    const toggle = (on: boolean) =>
      call(f.app, "PATCH", `/api/sites/${f.homeId}/ai/features`, f.admin, {
        feature: "nameplate_reading",
        on,
      });
    assert.equal((await toggle(false)).status, 200);
    assert.deepEqual((await availability()).body, { reading: false });
    assert.equal((await post()).status, 409);
    assert.equal((await toggle(true)).status, 200);
    assert.equal(f.sent.length, 0);
    assert.equal(await stored(), 0);
  });

  it("numbers what Hum read, moves what doesn't fit the type to Also on the plate, and keeps no photo", async () => {
    const { pump } = f;
    f.reply.next = {
      status: 200,
      body: {
        outcome: "read",
        asset_type_id: pump.id,
        fields: [
          { key: `field:${pump.seal}`, value: "packing", box },
          { key: "serial_number", value: " SP40-0193 ", box },
          { key: "make", value: "Sample Pump Works", box },
          { key: `field:${pump.flow}`, value: "1,200 L/min", box },
          { key: `field:${pump.head}`, value: "about forty", box },
          { key: `field:${randomUUID()}`, value: "IP55", box },
          { key: "model", value: "SP-40", box },
        ],
        not_read: [{ key: `field:${pump.fluid}`, reason: "worn" }],
        also_on_plate: ["50 Hz"],
      },
    };
    const reading = await readPlate(f);
    const expected: NameplateResult = {
      outcome: "read",
      fields: [
        { n: 1, key: "asset_type", value: pump.id, box: null },
        { n: 2, key: "make", value: "Sample Pump Works", box },
        { n: 3, key: "model", value: "SP-40", box },
        { n: 4, key: "serial_number", value: "SP40-0193", box },
        { n: 5, key: `field:${pump.flow}`, value: 1200, box },
        { n: 6, key: `field:${pump.seal}`, value: pump.packing, box },
      ],
      not_read: [
        { n: 7, key: `field:${pump.fluid}`, reason: "worn", box: null },
      ],
      also_on_plate: ["50 Hz", "about forty", "IP55"],
    };
    assert.deepEqual(reading.result, expected);
    assert.equal(reading.site_id, f.homeId);

    const request = f.sent.at(-1);
    assert.ok(request);
    assert.equal(request.feature, "nameplate_reading");
    assert.equal(request.data.photo, PHOTO);
    const types = (request.data.asset_types as string[]).map((t) =>
      JSON.parse(t),
    );
    const pumpLine = types.find((t) => t.id === pump.id);
    assert.equal(pumpLine.name, "Pump");
    assert.deepEqual(pumpLine.fields[0], {
      id: pump.flow,
      label: "Flow rate",
      kind: "number",
      unit: "L/min",
    });
    assert.ok(pumpLine.fields[2].options.includes("Packing"));

    const row = await f.h.pool.query<{ result: unknown; created_by: string }>(
      "SELECT * FROM nameplate_read WHERE id = $1",
      [reading.id],
    );
    assert.deepEqual(row.rows[0]?.result, expected);
    assert.equal(row.rows[0]?.created_by, f.h.admin);
    assert.doesNotMatch(
      JSON.stringify(row.rows),
      new RegExp(PHOTO.slice(0, 40).replace(/[+/]/g, "\\$&")),
    );
  });

  it("keeps a photo Hum couldn’t read, and a read with nothing in it as no plate", async () => {
    f.reply.next = {
      status: 200,
      body: { outcome: "unreadable", reason: "glare" },
    };
    assert.deepEqual((await readPlate(f)).result, {
      outcome: "unreadable",
      reason: "glare",
    });
    f.reply.next = {
      status: 200,
      body: {
        outcome: "read",
        fields: [{ key: "make", value: "  ", box }],
        not_read: [],
        also_on_plate: [],
      },
    };
    assert.deepEqual((await readPlate(f)).result, {
      outcome: "unreadable",
      reason: "no_plate",
    });
  });

  it("answers read_failed and stores nothing for a malformed answer, an error status or no provider", async () => {
    const before = await stored();
    const read = {
      outcome: "read",
      fields: [{ key: "make", value: "Sample", box }],
      not_read: [],
      also_on_plate: [],
    };
    const failures: Reply[] = [
      { status: 200, body: { ...read, extra: true } },
      {
        status: 200,
        body: {
          ...read,
          fields: [{ key: "make", value: "S", box: { ...box, w: 2 } }],
        },
      },
      {
        status: 200,
        body: { ...read, fields: [{ key: "brand", value: "S", box }] },
      },
      {
        status: 200,
        body: { ...read, not_read: [{ key: "make", reason: "glare" }] },
      },
      { status: 200, body: { outcome: "unreadable", reason: "dark" } },
      { status: 200, body: "not json at all" },
      { status: 500, body: read },
      "unreachable",
    ];
    for (const reply of failures) {
      f.reply.next = reply;
      const res = await post();
      assert.equal(res.status, 502, JSON.stringify(reply));
      assert.deepEqual(await res.json(), { error: "read_failed" });
    }
    assert.equal(await stored(), before);
  });

  it("refuses a person who may not add assets at the site", async () => {
    const viewer = await f.h.person("Vera Viewer");
    const outsider = await f.h.person("Otto Outside");
    const site = await f.h.createSite("Viewer Plant", [viewer]);
    for (const [person, siteId, status] of [
      [viewer, site.id, 403],
      [outsider, site.id, 404],
    ] as const) {
      const who = f.h.bearer((await f.h.signIn(person)).token);
      assert.equal((await availability(f.app, who, siteId)).status, status);
      const res = await call(
        f.app,
        "POST",
        `/api/sites/${siteId}/nameplate-reads`,
        who,
        { photo: PHOTO },
      );
      assert.equal(res.status, status);
    }
  });

  it("refuses a photo that isn’t a JPEG or is too large", async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]).toString(
      "base64",
    );
    for (const [body, status, error] of [
      [{ photo: png }, 400, "photo_invalid"],
      [{ photo: `${PHOTO.slice(0, -4)}*abc` }, 400, "photo_invalid"],
      [{ photo: 42 }, 400, "photo_invalid"],
      [{ photo: PHOTO, note: "x" }, 400, "bad_request"],
      [
        { photo: `/9j/${"A".repeat(MAX_NAMEPLATE_PHOTO_CHARS)}` },
        413,
        "photo_too_large",
      ],
      [
        { photo: `/9j/${"A".repeat(MAX_NAMEPLATE_PHOTO_CHARS * 2)}` },
        413,
        "photo_too_large",
      ],
    ] as const) {
      const res = await post(f.app, body);
      assert.equal(res.status, status);
      assert.deepEqual(await res.json(), { error });
    }
  });
});
