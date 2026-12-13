import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
  type AuditEntryView,
  type AuditPage,
  MAX_NAMEPLATE_PHOTO_CHARS,
  type NameplateResult,
  parseNameplateReading,
} from "@hum/session";
import type { Change, PushResponse } from "@hum/sync";
import { createDevNameplateAi } from "../dev/fake-nameplate.ts";
import {
  type AiConfig,
  createAiGateway,
  createAiService,
  NO_AI,
  parseAiConfig,
  projectPayload,
} from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { createAssetsService } from "../src/assets.ts";
import { auditCsv } from "../src/audit.ts";
import {
  createNameplateProofs,
  createNameplateService,
} from "../src/nameplate.ts";
import { createSyncService } from "../src/sync.ts";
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
  const proofs = createNameplateProofs();
  return createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...services(pool),
      assets: createAssetsService({ pool, proofs }),
      sync: createSyncService({ pool, proofs }),
      ai: createAiService({ pool, config: config ?? NO_AI, fetch: fetchImpl }),
      nameplate: createNameplateService({
        pool,
        proofs,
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

/** Reads `photo` at the site through the API; returns the proposal. */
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
    (
      await f.h.pool.query(`SELECT to_regclass('nameplate_read') AS draft_table,
        (SELECT count(*) FROM asset) AS assets,
        (SELECT count(*) FROM audit_entry WHERE table_name = 'asset') AS asset_audits`)
    ).rows[0];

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
    assert.equal((await stored()).draft_table, null);
  });

  it("numbers the proposal without storing it, the photo or an asset", async () => {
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
    const before = await stored();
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

    assert.equal(before.draft_table, null);
    assert.deepEqual(await stored(), before);
    const [body = ""] = reading.id.split(".");
    assert.ok(!Buffer.from(body, "base64url").toString().includes(PHOTO));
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
    assert.deepEqual(await stored(), before);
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

  it("reads the current photo of a waiting flag only at a handler’s request", async () => {
    const location = await call(
      f.app,
      "POST",
      `/api/sites/${f.homeId}/locations`,
      f.admin,
      { name: "Flagged equipment bay", parent_id: null },
    );
    assert.equal(location.status, 201);
    const {
      location: { id: locationId },
    } = (await location.json()) as {
      location: { id: string };
    };
    const tech = await f.h.person("Sam Flag Raiser", "Technician");
    const techWho = f.h.bearer((await f.h.signIn(tech)).token);
    const sentBefore = f.sent.length;
    const raised = await call(
      f.app,
      "POST",
      `/api/sites/${f.homeId}/flags`,
      techWho,
      { name: "Unlisted pump", location_id: locationId, photo: PHOTO },
    );
    assert.equal(raised.status, 201, await raised.clone().text());
    const { flag } = (await raised.json()) as { flag: { id: string } };
    const path = `/api/sites/${f.homeId}/nameplate-reads`;
    const input = { flag_id: flag.id };
    assert.equal(f.sent.length, sentBefore);
    assert.equal((await call(f.app, "POST", path, techWho, input)).status, 403);
    assert.equal(f.sent.length, sentBefore);

    f.reply.next = {
      status: 200,
      body: { outcome: "unreadable", reason: "glare" },
    };
    const before = await stored();
    const reader = await call(f.app, "POST", path, f.admin, input);
    assert.equal(reader.status, 201, await reader.clone().text());
    assert.equal(f.sent.length, sentBefore + 1);
    assert.equal(f.sent.at(-1)?.data.photo, PHOTO);
    assert.deepEqual(await stored(), before);
  });
});

describe("adding an asset from a nameplate reading (#178)", () => {
  let f: NameplateFixture;
  let locationId: string;
  let reading: string;
  before(async () => {
    f = await nameplateFixture();
    const res = await call(
      f.app,
      "POST",
      `/api/sites/${f.homeId}/locations`,
      f.admin,
      { name: "Pump room", parent_id: null },
    );
    assert.equal(res.status, 201, await res.clone().text());
    locationId = ((await res.json()) as { location: { id: string } }).location
      .id;
    const { pump } = f;
    f.reply.next = {
      status: 200,
      body: {
        outcome: "read",
        asset_type_id: pump.id,
        fields: [
          { key: "make", value: "Sample Pump Works", box },
          { key: "serial_number", value: "SP40-0193", box },
          { key: `field:${pump.flow}`, value: "1200", box },
          { key: `field:${pump.seal}`, value: "Packing", box },
        ],
        not_read: [{ key: `field:${pump.fluid}`, reason: "worn" }],
        also_on_plate: ["50 Hz"],
      },
    };
    reading = (await readPlate(f)).id;
  });
  after(() => f.h.close());

  /** What Hum read, as the person saw it in the form. */
  const asRead = () => ({
    name: "Feed pump",
    location_id: locationId,
    asset_type_id: f.pump.id,
    make: "Sample Pump Works",
    serial_number: "SP40-0193",
    field_values: { [f.pump.flow]: 1200, [f.pump.seal]: f.pump.packing },
  });

  const add = async (body: unknown, who = f.admin) => {
    const res = await call(
      f.app,
      "POST",
      `/api/sites/${f.homeId}/assets`,
      who,
      body,
    );
    return { status: res.status, body: (await res.json()) as never };
  };

  const added = async (body: unknown) => {
    const res = await add(body);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const { asset } = res.body as {
      asset: { id: string; nameplate_ai: unknown };
    };
    const page = await call(
      f.app,
      "GET",
      `/api/sites/${f.homeId}/audit?table=asset&record=${asset.id}`,
      f.admin,
    );
    const { entries } = (await page.json()) as AuditPage;
    const entry = entries.find((e) => e.created);
    assert.ok(entry);
    return { asset, entry };
  };

  const fieldOf = (entry: AuditEntryView, name: string) =>
    entry.fields.find((field) => field.name === name);

  it("keeps each field as confirmed when it was added as read, with Hum never the actor", async () => {
    const { asset, entry } = await added({
      ...asRead(),
      nameplate: { reading_id: reading, cleared: false },
    });
    const { pump } = f;
    const ledger = asset.nameplate_ai as { reading_id: string };
    assert.match(ledger.reading_id, /^[0-9a-f-]{36}$/);
    assert.deepEqual(asset.nameplate_ai, {
      reading_id: ledger.reading_id,
      fields: [
        { key: "asset_type", read: pump.id, decision: "confirmed" },
        { key: "make", read: "Sample Pump Works", decision: "confirmed" },
        { key: "serial_number", read: "SP40-0193", decision: "confirmed" },
        { key: `field:${pump.flow}`, read: 1200, decision: "confirmed" },
        {
          key: `field:${pump.seal}`,
          read: pump.packing,
          decision: "confirmed",
        },
        { key: `field:${pump.fluid}`, read: null, decision: "left_empty" },
      ],
    });
    assert.equal(entry.action, "Added from a nameplate photo");
    assert.equal(entry.actorId, f.h.admin);
    assert.equal(entry.actorName, "Ada Admin");
    assert.equal(entry.source, "Person");
    assert.deepEqual(entry.ai, {
      line: "Hum read 5 fields and couldn’t read 1. Ada confirmed all 5 as read.",
      summary: "Hum read 5 · couldn’t read 1 · confirmed 5",
    });
    assert.deepEqual(
      entry.fields.filter((field) => field.nameplate !== "also"),
      [
        {
          name: "Asset type",
          before: null,
          after: "Pump",
          nameplate: "confirmed",
        },
        {
          name: "Make",
          before: null,
          after: "Sample Pump Works",
          nameplate: "confirmed",
        },
        {
          name: "Serial number",
          before: null,
          after: "SP40-0193",
          format: "code",
          nameplate: "confirmed",
        },
        {
          name: "Flow rate",
          before: null,
          after: "1200",
          nameplate: "confirmed",
        },
        {
          name: "Seal type",
          before: null,
          after: "Packing",
          nameplate: "confirmed",
        },
      ],
    );
    assert.deepEqual(fieldOf(entry, "Name"), {
      name: "Name",
      before: null,
      after: "Feed pump",
      nameplate: "also",
    });
    assert.equal(fieldOf(entry, "Location")?.nameplate, "also");
    assert.equal(fieldOf(entry, "Type values"), undefined);
    const csv = auditCsv([entry], "UTC", false);
    assert.match(csv, /"Seal type","Packing","Packing","Confirmed",""\r\n/);
    assert.match(csv, /"Name","","Feed pump","",""\r\n/);

    const detail = await call(f.app, "GET", `/api/assets/${asset.id}`, f.admin);
    assert.deepEqual(
      ((await detail.json()) as { asset: { nameplate_ai: unknown } }).asset
        .nameplate_ai,
      asset.nameplate_ai,
    );
  });

  it("works out edited and typed from the saved values, whatever the client claims", async () => {
    const { pump } = f;
    const { asset, entry } = await added({
      ...asRead(),
      make: "Sample Pump Co",
      field_values: {
        [pump.flow]: 1250,
        [pump.seal]: pump.packing,
        [pump.fluid]: "Cooling water",
      },
      nameplate: { reading_id: reading, cleared: false },
    });
    const decisions = (
      asset.nameplate_ai as { fields: Array<{ decision: string }> }
    ).fields.map((field) => field.decision);
    assert.deepEqual(decisions, [
      "confirmed",
      "edited",
      "confirmed",
      "edited",
      "confirmed",
      "typed",
    ]);
    assert.equal(
      entry.ai?.line,
      "Hum read 5 fields and couldn’t read 1. Ada confirmed 3 as read, edited 2 and typed 1.",
    );
    assert.deepEqual(fieldOf(entry, "Make"), {
      name: "Make",
      before: "Sample Pump Works",
      after: "Sample Pump Co",
      nameplate: "edited",
    });
    assert.deepEqual(fieldOf(entry, "Flow rate"), {
      name: "Flow rate",
      before: "1200",
      after: "1250",
      nameplate: "edited",
    });
    assert.deepEqual(fieldOf(entry, "Fluid"), {
      name: "Fluid",
      before: null,
      after: "Cooling water",
      nameplate: "typed",
    });
    const csv = auditCsv([entry], "UTC", false);
    assert.match(csv, /"Flow rate","1200","1250","Edited",""\r\n/);
    assert.match(csv, /"Fluid","","Cooling water","",""\r\n/);
  });

  it("marks every read field cleared after Clear what Hum read", async () => {
    const { asset, entry } = await added({
      name: "Feed pump 2",
      location_id: locationId,
      make: "Typed Make",
      nameplate: { reading_id: reading, cleared: true },
    });
    const ledger = asset.nameplate_ai as {
      fields: Array<{ decision: string }>;
    };
    assert.deepEqual(
      ledger.fields.map((field) => field.decision),
      ["cleared", "cleared", "cleared", "cleared", "cleared", "left_empty"],
    );
    assert.equal(
      entry.ai?.line,
      "Hum read 5 fields and couldn’t read 1. Ada cleared them and typed the values.",
    );
    assert.deepEqual(fieldOf(entry, "Make"), {
      name: "Make",
      before: "Sample Pump Works",
      after: "Typed Make",
      nameplate: "cleared",
    });
    assert.deepEqual(fieldOf(entry, "Seal type"), {
      name: "Seal type",
      before: "Packing",
      after: null,
      nameplate: "cleared",
    });
    assert.match(
      auditCsv([entry], "UTC", false),
      /"Seal type","Packing","","Cleared",""\r\n/,
    );
  });

  it("refuses forged readings and readings from another person or site", async () => {
    const other = await f.h.person("Olu Other", "Admin");
    const otherWho = f.h.bearer((await f.h.signIn(other)).token);
    f.reply.next = {
      status: 200,
      body: { outcome: "unreadable", reason: "glare" },
    };
    const theirs = await call(
      f.app,
      "POST",
      `/api/sites/${f.homeId}/nameplate-reads`,
      otherWho,
      { photo: PHOTO },
    );
    assert.equal(theirs.status, 201);
    const theirReading = ((await theirs.json()) as { reading: { id: string } })
      .reading.id;
    const away = await f.h.createSite("Away Plant", []);
    const elsewhere = (await readPlate(f, away.id)).id;
    const count = async () =>
      (await f.h.pool.query("SELECT 1 FROM asset")).rowCount;
    const before = await count();
    const tampered = (reading.startsWith("x") ? "y" : "x") + reading.slice(1);
    for (const reading_id of [
      theirReading,
      elsewhere,
      tampered,
      "forged.proof",
    ]) {
      const res = await add({
        ...asRead(),
        nameplate: { reading_id, cleared: false },
      });
      assert.equal(res.status, 409);
      assert.deepEqual(res.body, { error: "nameplate_read_not_found" });
    }
    for (const nameplate of [
      { reading_id: reading },
      { reading_id: "not-an-id", cleared: false },
      { reading_id: reading, cleared: "no" },
      { reading_id: reading, cleared: false, decisions: [] },
      null,
    ]) {
      const res = await add({ ...asRead(), nameplate });
      assert.equal(res.status, 400, JSON.stringify(nameplate));
    }
    assert.equal(await count(), before);
  });

  function phoneCreate(
    fields: Change["fields"],
    nameplate?: Change["nameplate"],
  ): Change {
    return {
      change_id: randomUUID(),
      record_id: randomUUID(),
      table: "asset",
      site_id: f.homeId,
      op: "create",
      fields,
      base: {},
      made_at: new Date().toISOString(),
      made_offline: true,
      ...(nameplate ? { nameplate } : {}),
    };
  }

  async function push(change: Change) {
    const res = await call(f.app, "POST", "/api/sync/push", f.admin, {
      changes: [change],
    });
    assert.equal(res.status, 200, await res.clone().text());
    const { receipts } = (await res.json()) as PushResponse;
    assert.equal(receipts.length, 1);
    return receipts[0];
  }

  it("applies a confirmed phone create once and audits the reviewed values", async () => {
    const change = phoneCreate(
      { ...asRead(), make: "Sample Pump Workshop" },
      { reading_id: reading, cleared: false },
    );
    const applied = await push(change);
    assert.equal(applied?.outcome, "applied");
    assert.deepEqual(await push(change), { ...applied, replayed: true });

    const res = await call(
      f.app,
      "GET",
      `/api/sites/${f.homeId}/audit?table=asset&record=${change.record_id}`,
      f.admin,
    );
    // The type's default PM copies are an entry of their own (#527).
    const entries = ((await res.json()) as AuditPage).entries.filter(
      (e) => e.table === "asset",
    );
    assert.equal(entries.length, 1);
    const [entry] = entries;
    assert.ok(entry);
    assert.equal(entry.action, "Added from a nameplate photo");
    assert.equal(fieldOf(entry, "Make")?.nameplate, "edited");
    assert.equal(fieldOf(entry, "Serial number")?.nameplate, "confirmed");
  });

  it("refuses a proof it cannot verify and a client-supplied ledger, and still accepts a manual offline create", async () => {
    const unavailable = phoneCreate(asRead(), {
      reading_id: createNameplateProofs().seal(f.h.admin, f.homeId, {
        outcome: "unreadable",
        reason: "no_plate",
      }),
      cleared: false,
    });
    const supplied = phoneCreate({ ...asRead(), nameplate_ai: {} });
    for (const [change, reason, detail] of [
      [unavailable, "invalid", "nameplate_read_not_found"],
      [supplied, "field_not_writable", "nameplate_ai"],
    ] as const) {
      const result = await push(change);
      assert.equal(result?.outcome, "refused");
      if (result?.outcome !== "refused") throw new Error("Expected refusal");
      assert.equal(result.reason, reason);
      assert.equal(result.detail, detail);
      assert.equal(
        (
          await f.h.pool.query("SELECT 1 FROM asset WHERE id = $1", [
            change.record_id,
          ])
        ).rowCount,
        0,
      );
    }
    const manual = phoneCreate(asRead());
    assert.equal((await push(manual))?.outcome, "applied");
    const { rows } = await f.h.pool.query(
      "SELECT nameplate_ai FROM asset WHERE id = $1",
      [manual.record_id],
    );
    assert.deepEqual(rows, [{ nameplate_ai: null }]);
  });

  it("keeps a plain add as Added in its location, with no ledger and no AI line", async () => {
    const { asset, entry } = await added({
      name: "Spare pump",
      location_id: locationId,
      make: "Sample Pump Works",
    });
    assert.equal(asset.nameplate_ai, null);
    assert.equal(entry.action, "Added in Pump room");
    assert.equal(entry.ai, undefined);
    assert.ok(entry.fields.every((field) => field.nameplate === undefined));
  });

  it("never lets anyone change an asset's ledger afterwards", async () => {
    const { asset } = await added({
      ...asRead(),
      name: "Feed pump 3",
      nameplate: { reading_id: reading, cleared: false },
    });
    await assert.rejects(
      f.h.pool.query("UPDATE asset SET nameplate_ai = NULL WHERE id = $1", [
        asset.id,
      ]),
      /asset_nameplate_ai_kept/,
    );
  });
});

describe("the development nameplate fake", () => {
  let f: NameplateFixture;
  before(async () => {
    f = await nameplateFixture();
  });
  after(() => f.h.close());

  /** A JPEG start and a start-of-frame segment saying how wide it is. */
  const jpegOf = (width: number) => {
    const frame = Buffer.alloc(19);
    frame.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08]);
    frame.writeUInt16BE(300, 7);
    frame.writeUInt16BE(width, 9);
    return frame.toString("base64");
  };

  it("reads a wide photo as a sample motor plate and a narrow one as unreadable, with no key or network", async () => {
    const dev = createDevNameplateAi({ HUM_DEV_FAKE_AI_DELAY_MS: "0" });
    const app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        ...services(f.h.appPool),
        nameplate: createNameplateService({
          pool: f.h.appPool,
          gateway: createAiGateway({ pool: f.h.appPool, ...dev }),
        }),
      },
    });
    const read = async (width: number) => {
      const res = await call(
        app,
        "POST",
        `/api/sites/${f.homeId}/nameplate-reads`,
        f.admin,
        { photo: jpegOf(width) },
      );
      assert.equal(res.status, 201, await res.clone().text());
      return parseNameplateReading(
        ((await res.json()) as { reading: unknown }).reading,
      ).result;
    };
    const plate = await read(1200);
    assert.equal(plate.outcome, "read");
    if (plate.outcome !== "read") return;
    assert.deepEqual(
      plate.fields.slice(0, 3).map((field) => field.key),
      ["asset_type", "make", "model"],
    );
    assert.equal(plate.fields.length, 6);
    assert.deepEqual(
      plate.not_read.map((field) => [field.n, field.key]),
      [
        [4, "serial_number"],
        [8, plate.not_read[1]?.key],
      ],
    );
    assert.deepEqual(plate.also_on_plate, [
      "17.8 A",
      "60 Hz",
      "SF 1.15",
      "IP55",
    ]);
    assert.deepEqual(await read(300), {
      outcome: "unreadable",
      reason: "out_of_focus",
    });
    assert.deepEqual(await read(500), {
      outcome: "unreadable",
      reason: "no_plate",
    });
  });
});
