import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { updateRecord, withActor } from "@hum/db";
import { type AiMode, aiFeatures } from "@hum/session";
import {
  type AiConfig,
  createAiGateway,
  createAiService,
  parseAiConfig,
} from "../src/ai.ts";
import { createAiAcceptance } from "../src/ai-acceptance.ts";
import {
  draftImportMappings,
  matchImportSources,
} from "../src/import-ai-sources.ts";
import { csv, opened } from "./import-ai-harness.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const profile = (id: string, base_url = `https://${id}.example.test`) => ({
  id,
  label: `Sample ${id}`,
  base_url,
  check_path: "/check",
  request_path: "/run",
  no_training: true,
});

const cloud = parseAiConfig(
  {
    install: "cloud",
    managed: profile("managed"),
    providers: [profile("provider"), profile("other")],
    agents: [profile("agent")],
  },
  {
    HUM_AI_MANAGED_KEY: "managed-sample-key",
    HUM_AI_SECRET_KEY: randomBytes(32).toString("base64"),
  },
);
const selfHost = parseAiConfig(
  { local_servers: [profile("local", "http://127.0.0.1:9")] },
  { HUM_AI_SECRET_KEY: randomBytes(32).toString("base64") },
);

describe("import matching is off until an Admin turns it on (#1486)", () => {
  let h: SyncHarness;
  let sam: string;
  /** What each request asked for. A connection check isn't one. */
  let requests: string[];

  const provider: typeof fetch = async (input, init) => {
    if (String(input).endsWith("/run"))
      requests.push(JSON.parse(String(init?.body)).feature);
    return Response.json({ proposals: [] });
  };

  const on = (config: AiConfig) => ({
    ai: createAiService({ pool: h.appPool, config, fetch: provider }),
    gateway: createAiGateway({ pool: h.appPool, config, fetch: provider }),
  });

  const newSite = async () =>
    (await h.createSite(`Plant ${randomUUID().slice(0, 8)}`, [sam], ["Admin"]))
      .id;

  async function settings(config: AiConfig, site: string) {
    const view = await on(config).ai.view(sam, site);
    assert.ok(!("error" in view), JSON.stringify(view));
    return view;
  }

  async function setMode(
    config: AiConfig,
    site: string,
    mode: AiMode,
    profile_id?: string,
  ) {
    const { version } = await settings(config, site);
    const saved = await on(config).ai.setProvider(sam, site, true, {
      version,
      mode,
      ...(profile_id && { profile_id, secret: "sample-secret-value" }),
    });
    assert.ok(!("error" in saved), JSON.stringify(saved));
  }

  async function switchTo(
    config: AiConfig,
    site: string,
    feature: (typeof aiFeatures)[number],
    value: boolean,
  ) {
    const saved = await on(config).ai.setFeature(sam, site, feature, value);
    assert.ok(!("error" in saved), JSON.stringify(saved));
    return saved;
  }

  const stored = async (site: string) =>
    (
      await h.pool.query<{ id: string; features: Record<string, unknown> }>(
        "SELECT id, features FROM site_ai_setting WHERE site_id = $1",
        [site],
      )
    ).rows[0];

  /** Puts any JSON in the site's switches, as an older or hand-made row may hold. */
  async function store(site: string, features: Record<string, unknown>) {
    const row = await stored(site);
    assert.ok(row);
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_ai_setting", row.id, { features }),
    );
  }

  const match = async (config: AiConfig, site: string) =>
    matchImportSources(
      { pool: h.appPool, gateway: on(config).gateway },
      {
        person: sam,
        site,
        uploads: [
          await opened(csv("a.csv", "Name\nZorbel"), { header_row: 1 }),
        ],
      },
    );

  /** Asks for a match, and checks every reader of the switch says the same. */
  async function assertSends(config: AiConfig, site: string, sends: boolean) {
    requests = [];
    const result = await match(config, site);
    assert.ok("outcome" in result, JSON.stringify(result));
    if (sends) assert.equal(result.outcome, "proposals");
    else {
      assert.ok(result.outcome === "by_hand");
      assert.equal(result.why, "ai_off");
    }
    assert.deepEqual(requests, sends ? ["import_matching"] : []);
    const { gateway } = on(config);
    assert.equal(await gateway.ready(site, "import_matching"), sends);
    const accepted = await createAiAcceptance(h.appPool, gateway)(sam, site);
    assert.ok("features" in accepted);
    assert.equal(
      accepted.features.find(({ feature }) => feature === "import_matching")
        ?.on,
      sends,
    );
    const view = await settings(config, site);
    if (view.mode !== "off") assert.equal(view.features.import_matching, sends);
  }

  before(async () => {
    h = await startSyncHarness();
    sam = await h.person("Sam Sample");
  });
  after(() => h.close());
  beforeEach(() => {
    requests = [];
  });

  it("sends nothing from a new cloud site, while every other feature starts on", async () => {
    const site = await newSite();
    assert.equal(await stored(site), undefined);
    await assertSends(cloud, site, false);
    const { features, status } = await settings(cloud, site);
    assert.equal(status.kind, "ready");
    assert.deepEqual(
      aiFeatures.filter((feature) => !features[feature]),
      ["import_matching"],
    );
    const { gateway } = on(cloud);
    const asked = await gateway.send(site, "ask_hum", { question: "Why?" });
    assert.ok(asked.sent);
    assert.deepEqual(requests, ["ask_hum"]);
  });

  it("is on only when the stored value is exactly true", async () => {
    const site = await newSite();
    await switchTo(cloud, site, "ask_hum", false);
    for (const features of [
      {},
      { ask_hum: true, report_drafts: true },
      { ask_hum: false, report_drafts: false },
      ...[null, false, "true", "", 1, 0, [], [true], {}, { on: true }].map(
        (import_matching) => ({ import_matching }),
      ),
    ]) {
      await store(site, features);
      await assertSends(cloud, site, false);
    }
    await store(site, { import_matching: true });
    await assertSends(cloud, site, true);
  });

  it("keeps what a missing or odd value means for every other feature", async () => {
    const site = await newSite();
    await switchTo(cloud, site, "ask_hum", false);
    const others = aiFeatures.filter((f) => f !== "import_matching");
    for (const [value, expected] of [
      [undefined, true],
      [null, true],
      ["false", true],
      [0, true],
      [true, true],
      [false, false],
    ] as const) {
      await store(site, Object.fromEntries(others.map((f) => [f, value])));
      const { features } = await settings(cloud, site);
      assert.ok(
        others.every((f) => features[f] === expected),
        String(value),
      );
    }
  });

  it("stays off when a site picks, changes or switches its provider", async () => {
    const site = await newSite();
    for (const [mode, id] of [
      ["own_key", "provider"],
      ["own_key", "other"],
      ["own_agent", "agent"],
      ["off"],
      ["own_key", "provider"],
      ["off"],
      ["on"],
    ] as const) {
      await setMode(cloud, site, mode, id);
      await assertSends(cloud, site, false);
    }
    const plant = await newSite();
    await setMode(selfHost, plant, "local", "local");
    await assertSends(selfHost, plant, false);
    await setMode(selfHost, plant, "off");
    await setMode(selfHost, plant, "local", "local");
    await assertSends(selfHost, plant, false);
  });

  it("stays off when another feature is switched", async () => {
    const site = await newSite();
    for (const value of [false, true]) {
      await switchTo(cloud, site, "report_drafts", value);
      await assertSends(cloud, site, false);
    }
    assert.deepEqual((await stored(site))?.features, { report_drafts: true });
  });

  it("sends once an Admin turns it on, at that site only, until they turn it off", async () => {
    const site = await newSite();
    const other = await newSite();
    const { features } = await switchTo(cloud, site, "import_matching", true);
    assert.equal(features.import_matching, true);
    assert.deepEqual((await stored(site))?.features, { import_matching: true });
    await assertSends(cloud, site, true);
    await assertSends(cloud, other, false);

    await setMode(cloud, site, "off");
    await assertSends(cloud, site, false);
    await setMode(cloud, site, "on");
    await setMode(cloud, site, "own_key", "provider");
    await assertSends(cloud, site, true);

    await switchTo(cloud, site, "import_matching", false);
    assert.equal((await stored(site))?.features.import_matching, false);
    await assertSends(cloud, site, false);
  });

  it("leaves the whole import to do by hand while it is off", async () => {
    const result = await match(cloud, await newSite());
    const sheet = result.uploads[0]?.sheets[0];
    assert.ok(sheet?.state === "asked");
    assert.deepEqual(
      draftImportMappings(sheet, {
        kinds: ["location"],
        columns: { 0: { fields: ["location.name"] } },
      }),
      { mappings: [{ kind: "location", columns: ["name"], identify: null }] },
    );
    assert.deepEqual(requests, []);
  });
});
