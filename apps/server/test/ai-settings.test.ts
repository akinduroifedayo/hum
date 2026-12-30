import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  type AiFeature,
  aiFeatures,
  parseAiSettingsError,
  parseAiSettingsView,
} from "@hum/session";
import { SYNC_REGISTRY } from "@hum/sync";
import {
  type AiConfig,
  AiConfigError,
  createAiGateway,
  createAiService,
  loadAiConfig,
  openSecret,
  parseAiConfig,
  projectPayload,
  sealSecret,
} from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { createAuditService } from "../src/audit.ts";
import { disclosureAt, NO_DISCLOSURE } from "./import-ai-harness.ts";
import {
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

const GOOD_KEY = "sk-sample-provider-key-3F9a";
const AGENT_TOKEN = "agent-sample-token-77Qz";
const SECRET_KEY = randomBytes(32).toString("base64");

const profile = (
  id: string,
  label: string,
  base: string,
  check = "/check",
) => ({
  id,
  label,
  base_url: base,
  check_path: check,
  request_path: "/run",
  no_training: true,
});

interface Seen {
  url: string;
  method: string;
  authorization: string | null;
  body: string | null;
}

describe("AI settings (#164, AI rules 8 and 11)", () => {
  let h: SyncHarness;
  let local: http.Server;
  let localUrl: string;
  const seen: Seen[] = [];
  const localSeen: Seen[] = [];
  let config: AiConfig;
  let gateway: ReturnType<typeof createAiGateway>;
  let app: ReturnType<typeof createApp>;
  let adaWeb: Record<string, string>;
  let adaPhone: Record<string, string>;
  let homeId: string;

  /** Stands in for remote https providers; anything else reaches the local server. */
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (!url.startsWith("https://")) return fetch(input, init);
    const headers = new Headers(init?.headers);
    seen.push({
      url,
      method: init?.method ?? "GET",
      authorization: headers.get("authorization"),
      body: typeof init?.body === "string" ? init.body : null,
    });
    const auth = headers.get("authorization");
    const ok =
      auth === `Bearer ${GOOD_KEY}` ||
      auth === `Bearer ${AGENT_TOKEN}` ||
      url.startsWith("https://managed.example.test");
    if (url.endsWith("/check"))
      return new Response(null, { status: ok ? 200 : 401 });
    return Response.json({ draft: "sample" }, { status: ok ? 200 : 401 });
  };

  function appFor(aiConfig: AiConfig) {
    const { auth, sync, ...rest } = services(h.appPool);
    return createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        auth,
        sync,
        ...rest,
        audit: createAuditService({ pool: h.appPool }),
        ai: createAiService({
          pool: h.appPool,
          config: aiConfig,
          fetch: fakeFetch,
        }),
      },
    });
  }

  function call(
    method: string,
    path: string,
    credentials: Record<string, string>,
    body?: unknown,
    on = app,
  ) {
    return on.request(`http://hum.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...credentials },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async function settings(credentials = adaWeb, siteId = homeId, on = app) {
    const res = await call(
      "GET",
      `/api/sites/${siteId}/ai`,
      credentials,
      undefined,
      on,
    );
    assert.equal(res.status, 200, await res.clone().text());
    return parseAiSettingsView(await res.json());
  }

  async function web(email: string) {
    const result = await h.auth.signIn({
      email,
      password: "sample password for tests",
      client: "web",
      device_id: randomUUID(),
    });
    assert.ok(result.ok);
    return { cookie: `hum_session=${result.token}` };
  }

  const provider = (body: unknown, credentials = adaWeb) =>
    call("POST", `/api/sites/${homeId}/ai/provider`, credentials, body);

  before(async () => {
    h = await startSyncHarness();
    local = http.createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        localSeen.push({
          url: req.url ?? "",
          method: req.method ?? "",
          authorization: req.headers.authorization ?? null,
          body: body || null,
        });
        if (req.url === "/moved") {
          res.writeHead(302, { location: `${localUrl}/check` });
          res.end();
        } else if (req.url === "/check") {
          res.writeHead(200).end();
        } else {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ draft: "local" }));
        }
      });
    });
    await new Promise<void>((done) => local.listen(0, "127.0.0.1", done));
    localUrl = `http://127.0.0.1:${(local.address() as AddressInfo).port}`;
    config = parseAiConfig(
      {
        install: "self_host",
        providers: [
          profile("sample-ai", "Sample AI", "https://provider.example.test/v1"),
        ],
        agents: [
          profile("plant-agent", "Plant agent", "https://agent.example.test"),
        ],
        local_servers: [
          profile("plant-model", "Plant model server", localUrl),
          profile("moved-model", "Moved model server", localUrl, "/moved"),
        ],
      },
      { HUM_AI_SECRET_KEY: SECRET_KEY },
    );
    app = appFor(config);
    gateway = createAiGateway({ pool: h.appPool, config, fetch: fakeFetch });
    adaWeb = await web("ada@example.test");
    adaPhone = h.bearer((await h.signIn(h.admin)).token);
    const sites = await h.appPool.query<{ id: string }>("SELECT id FROM site");
    homeId = sites.rows[0]?.id ?? "";
  });
  after(async () => {
    local.close();
    await h.close();
  });

  it("starts Off on self-host with every feature on but import matching, and nothing saved", async () => {
    const view = await settings();
    assert.equal(view.mode, "off");
    assert.deepEqual(view.status, { kind: "off" });
    assert.equal(view.version, 0);
    assert.equal(view.saved, null);
    assert.deepEqual(
      aiFeatures.filter((f) => !view.features[f]),
      ["import_matching"],
    );
    assert.deepEqual(
      view.catalog.providers.map((p) => p.label),
      ["Sample AI"],
    );
    const text = JSON.stringify(view);
    assert.doesNotMatch(text, /example\.test|127\.0\.0\.1|\/check|\/run/);
    const sent = await gateway.send(homeId, "ask_hum", { question: "Why?" });
    assert.deepEqual(sent, { sent: false, reason: "site_off" });
    assert.equal(seen.length + localSeen.length, 0);
  });

  it("starts On on Hum Cloud, and says so plainly while no managed provider is set", async () => {
    const cloud = appFor(parseAiConfig({ install: "cloud" }, {}));
    const view = await settings(adaWeb, homeId, cloud);
    assert.equal(view.mode, "on");
    assert.deepEqual(view.status, {
      kind: "unavailable",
      reason: "not_configured",
      provider: null,
    });
    const managed = parseAiConfig(
      {
        install: "cloud",
        managed: profile(
          "hum-managed",
          "Managed sample",
          "https://managed.example.test",
        ),
      },
      { HUM_AI_MANAGED_KEY: "managed-sample-key" },
    );
    const ready = await settings(adaWeb, homeId, appFor(managed));
    assert.deepEqual(ready.status, {
      kind: "ready",
      provider: { id: "hum-managed", label: "Managed sample" },
    });
    assert.doesNotMatch(JSON.stringify(ready), /managed-sample-key/);
  });

  it("never routes an unknown site to the cloud default", async () => {
    const cloud = parseAiConfig(
      {
        install: "cloud",
        managed: profile(
          "managed",
          "Managed sample",
          "https://managed.example.test",
        ),
      },
      { HUM_AI_MANAGED_KEY: "managed-sample-key" },
    );
    const ai = createAiGateway({
      pool: h.appPool,
      config: cloud,
      fetch: fakeFetch,
    });
    seen.length = 0;
    assert.deepEqual(
      await ai.send(randomUUID(), "ask_hum", { question: "Why?" }),
      {
        sent: false,
        reason: "site_missing",
      },
    );
    assert.equal(seen.length, 0);
  });

  it("shows an unavailable approved provider after a body-free connection check", async () => {
    const cloud = parseAiConfig(
      {
        install: "cloud",
        managed: profile(
          "down",
          "Unavailable sample",
          "https://unavailable.example.test",
        ),
      },
      { HUM_AI_MANAGED_KEY: "managed-sample-key" },
    );
    seen.length = 0;
    const current = await settings(adaWeb, homeId, appFor(cloud));
    assert.deepEqual(current.status, {
      kind: "unavailable",
      reason: "unreachable",
      provider: { id: "down", label: "Unavailable sample" },
    });
    assert.deepEqual(
      seen.map(({ method, body }) => ({ method, body })),
      [{ method: "GET", body: null }],
    );
  });

  it("prevents a new provider request from starting after a concurrent Off saves", {
    timeout: 10_000,
  }, async () => {
    const cloud = parseAiConfig(
      {
        install: "cloud",
        managed: profile(
          "managed",
          "Managed sample",
          "https://managed.example.test",
        ),
      },
      { HUM_AI_MANAGED_KEY: "managed-sample-key" },
    );
    const site = await h.createSite("Concurrency Plant", []);
    const wire = new EventEmitter();
    const arrived = once(wire, "arrived");
    let calls = 0;
    const ai = createAiGateway({
      pool: h.appPool,
      config: cloud,
      fetch: async () => {
        calls++;
        const release = once(wire, "release");
        wire.emit("arrived");
        await release;
        return Response.json({ draft: "sample" });
      },
    });
    const sending = ai.send(site.id, "ask_hum", { question: "Why?" });
    await arrived;
    const turnOff = call(
      "POST",
      `/api/sites/${site.id}/ai/provider`,
      adaWeb,
      { version: 0, mode: "off" },
      appFor(cloud),
    );
    try {
      let waiting = false;
      for (let attempt = 0; attempt < 100 && !waiting; attempt++) {
        const locks = await h.pool.query(
          `SELECT 1 FROM pg_locks
           WHERE locktype = 'advisory' AND NOT granted
             AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
        );
        waiting = locks.rowCount !== 0;
        if (!waiting) await delay(20);
      }
      assert.equal(waiting, true, "Off waits for the already-started request");
    } finally {
      wire.emit("release");
      await Promise.all([sending, turnOff]);
    }
    assert.equal((await turnOff).status, 200);
    assert.deepEqual(
      await ai.send(site.id, "ask_hum", { question: "Why again?" }),
      {
        sent: false,
        reason: "site_off",
      },
    );
    assert.equal(calls, 1);
  });

  it("is for an Admin at the site, checked on every read and write", async () => {
    const vic = await h.person("Vic Viewer");
    const other = await h.createSite("Other Plant", [vic], ["Admin"]);
    await h.createSite("Viewer Plant", [vic], ["Viewer"]);
    const vicPhone = h.bearer((await h.signIn(vic)).token);
    const refused = await call("GET", `/api/sites/${homeId}/ai`, vicPhone);
    assert.equal(refused.status, 404);
    const viewerSite = await h.appPool.query<{ id: string }>(
      "SELECT id FROM site WHERE name = 'Viewer Plant'",
    );
    const viewerId = viewerSite.rows[0]?.id ?? "";
    const notAdmin = await call("GET", `/api/sites/${viewerId}/ai`, vicPhone);
    assert.equal(notAdmin.status, 403);
    assert.deepEqual(parseAiSettingsError(await notAdmin.json()), {
      error: "not_allowed",
    });
    const write = await call(
      "PATCH",
      `/api/sites/${viewerId}/ai/features`,
      vicPhone,
      {
        feature: "ask_hum",
        on: false,
      },
    );
    assert.equal(write.status, 403);
    const own = await call(
      "PATCH",
      `/api/sites/${other.id}/ai/features`,
      vicPhone,
      {
        feature: "pm_drafts",
        on: false,
      },
    );
    assert.equal(own.status, 200);
    assert.equal((await settings()).features.pm_drafts, true);
    const signedOut = await call("GET", `/api/sites/${homeId}/ai`, {});
    assert.equal(signedOut.status, 401);
  });

  it("saves each feature switch alone, so two Admins' switches both stay", async () => {
    const bea = await h.person("Bea Admin", "Admin");
    const beaWeb = await web("bea.admin@example.test");
    const [a, b] = await Promise.all([
      call("PATCH", `/api/sites/${homeId}/ai/features`, adaWeb, {
        feature: "ask_hum",
        on: false,
      }),
      call("PATCH", `/api/sites/${homeId}/ai/features`, beaWeb, {
        feature: "week_drafts",
        on: false,
      }),
    ]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    const view = await settings();
    assert.equal(view.features.ask_hum, false);
    assert.equal(view.features.week_drafts, false);
    assert.equal(view.features.triage_suggestions, true);
    assert.ok(bea);
    const bad = await call(
      "PATCH",
      `/api/sites/${homeId}/ai/features`,
      adaWeb,
      {
        feature: "everything",
        on: false,
      },
    );
    assert.equal(bad.status, 400);
  });

  it("sets up an own key from the browser only, checking the connection first", async () => {
    const before = await settings();
    const setup = {
      version: before.version,
      mode: "own_key",
      profile_id: "sample-ai",
    };

    const phone = await provider({ ...setup, secret: GOOD_KEY }, adaPhone);
    assert.equal(phone.status, 403);
    assert.deepEqual(await phone.json(), { error: "web_only" });

    const missing = await provider(setup);
    assert.deepEqual(await missing.json(), {
      error: "invalid",
      field: "secret",
      problem: "required",
    });

    const urlGiven = await provider({
      ...setup,
      secret: GOOD_KEY,
      base_url: "https://x.test",
    });
    assert.equal(urlGiven.status, 400);

    const unknown = await provider({
      ...setup,
      profile_id: "made-up",
      secret: GOOD_KEY,
    });
    assert.deepEqual(await unknown.json(), {
      error: "invalid",
      field: "profile_id",
      problem: "not_available",
    });

    seen.length = 0;
    const wrong = await provider({
      ...setup,
      secret: "sk-wrong-sample-key-0000",
    });
    assert.equal(wrong.status, 422);
    assert.deepEqual(await wrong.json(), {
      error: "check_failed",
      provider: "Sample AI",
    });
    assert.equal((await settings()).version, before.version, "nothing saved");
    assert.deepEqual(
      seen.map((s) => [s.method, s.url, s.body]),
      [["GET", "https://provider.example.test/v1/check", null]],
    );

    const res = await provider({ ...setup, secret: GOOD_KEY });
    assert.equal(res.status, 200, await res.clone().text());
    const text = await res.text();
    assert.doesNotMatch(text, new RegExp(GOOD_KEY));
    const view = parseAiSettingsView(JSON.parse(text));
    assert.equal(view.mode, "own_key");
    assert.deepEqual(view.status, {
      kind: "ready",
      provider: { id: "sample-ai", label: "Sample AI" },
    });
    assert.deepEqual(view.saved?.secret, { last4: "3F9a" });

    const stored = await h.pool.query<{ secret: string }>(
      "SELECT secret FROM site_ai_setting WHERE site_id = $1",
      [homeId],
    );
    assert.doesNotMatch(stored.rows[0]?.secret ?? "", /sk-sample/);
    const trail = await h.pool.query<{ entry: string }>(
      "SELECT row_to_json(e)::text AS entry FROM audit_entry e WHERE table_name = 'site_ai_setting'",
    );
    assert.ok(trail.rows.length > 0);
    for (const { entry } of trail.rows) {
      assert.doesNotMatch(entry, /sk-sample|3F9a|v1:/);
    }

    const stale = await provider({ ...setup, secret: GOOD_KEY });
    assert.equal(stale.status, 409);
    assert.deepEqual(await stale.json(), { error: "settings_changed" });
  });

  it("shows each change in the site's audit trail with the key only as Replaced", async () => {
    const res = await call(
      "GET",
      `/api/sites/${homeId}/audit?kind=Settings`,
      adaWeb,
    );
    assert.equal(res.status, 200, await res.clone().text());
    const page = (await res.json()) as {
      entries: Array<{
        table: string;
        action: string;
        fields: Array<Record<string, unknown>>;
      }>;
    };
    const ai = page.entries.filter((e) => e.action === "AI settings changed");
    assert.ok(ai.length >= 2);
    assert.ok(ai.every((e) => e.table === "site"));
    const fields = ai.flatMap((e) => e.fields);
    assert.ok(
      fields.some((f) => f.name === "API key" && f.after === "Replaced"),
    );
    assert.ok(
      fields.some(
        (f) =>
          f.name === "AI mode" && f.before === "Off" && f.after === "Own key",
      ),
    );
    assert.ok(
      fields.some((f) => f.name === "AI provider" && f.after === "Sample AI"),
    );
    assert.ok(
      fields.some(
        (f) => f.name === "Ask Hum" && f.before === "On" && f.after === "Off",
      ),
    );
    assert.doesNotMatch(JSON.stringify(page), /sk-sample|3F9a|redacted/);
  });

  it("keeps both later switches when an older client saves an original one", async () => {
    const site = await h.createSite("Sample Press Shop", []);
    const path = `/api/sites/${site.id}/ai`;
    for (const [feature, on, who] of [
      ["import_matching", true, adaWeb],
      ["rule_drafts", false, adaPhone],
      ["ask_hum", false, adaWeb],
      ["week_drafts", false, adaPhone],
    ] as const) {
      const saved = await call("PATCH", `${path}/features`, who, {
        feature,
        on,
      });
      assert.equal(saved.status, 200);
    }
    const read = await call("GET", path, adaWeb);
    const { features } = parseAiSettingsView(await read.json());
    assert.equal(features.import_matching, true);
    assert.equal(features.rule_drafts, false);
    assert.equal(features.ask_hum, false);
    assert.equal(features.week_drafts, false);
  });

  it("shows import matching going from Off to On in the audit trail, and back", async () => {
    const site = await h.createSite("Import Plant", []);
    for (const on of [true, false]) {
      const res = await call(
        "PATCH",
        `/api/sites/${site.id}/ai/features`,
        adaWeb,
        { feature: "import_matching", on },
      );
      assert.equal(res.status, 200, await res.clone().text());
      const view = parseAiSettingsView(await res.json());
      assert.equal(view.features.import_matching, on);
    }
    const res = await call(
      "GET",
      `/api/sites/${site.id}/audit?kind=Settings`,
      adaWeb,
    );
    const page = (await res.json()) as {
      entries: { action: string; fields: Record<string, unknown>[] }[];
    };
    assert.deepEqual(
      page.entries
        .filter(({ action }) => action === "AI settings changed")
        .flatMap(({ fields }) => fields)
        .filter(({ name }) => name === "Import matching")
        .map(({ before, after }) => `${before} to ${after}`),
      ["On to Off", "Off to On"],
    );
  });

  it("sends only a feature's listed fields, and nothing for a feature that is off", async () => {
    seen.length = 0;
    const off = await gateway.send(homeId, "ask_hum", { question: "Why?" });
    assert.deepEqual(off, { sent: false, reason: "feature_off" });
    const extra = await gateway.send(homeId, "triage_suggestions", {
      request_text: "Pump 4 is loud",
      password_hash: "x",
    });
    assert.deepEqual(extra, {
      sent: false,
      reason: "refused_field",
      field: "password_hash",
    });
    const record = await gateway.send(homeId, "triage_suggestions", {
      place: { id: "a", name: "Pump 4", serial_number: "S-1" },
    });
    assert.equal(record.sent, false);
    assert.equal(seen.length, 0, "nothing left the server");

    const sent = await gateway.send(homeId, "triage_suggestions", {
      request_text: "Pump 4 is loud",
      place: "Pump 4 · Line 2",
    });
    assert.equal(sent.sent, true);
    assert.deepEqual(
      seen.map((s) => [s.method, s.url, s.authorization]),
      [["POST", "https://provider.example.test/v1/run", `Bearer ${GOOD_KEY}`]],
    );
    assert.deepEqual(JSON.parse(seen[0]?.body ?? ""), {
      feature: "triage_suggestions",
      data: { request_text: "Pump 4 is loud", place: "Pump 4 · Line 2" },
    });
  });

  it("sends a request that rests on a further feature only when both are on and its person may use both (#1498)", async () => {
    const cloud = parseAiConfig(
      {
        install: "cloud",
        managed: profile(
          "managed",
          "Managed sample",
          "https://managed.example.test",
        ),
      },
      { HUM_AI_MANAGED_KEY: "managed-sample-key" },
    );
    const planner = await h.person("Pia Planner");
    const { id: site } = await h.createSite(
      "Both Plant",
      [planner],
      ["Planner"],
    );
    const bodies: string[] = [];
    const ai = createAiGateway({
      pool: h.appPool,
      config: cloud,
      fetch: async (_, init) => {
        bodies.push(String(init?.body));
        return Response.json({});
      },
    });
    const switchTo = (feature: AiFeature, on: boolean) =>
      createAiService({ pool: h.appPool, config: cloud }).setFeature(
        h.admin,
        site,
        feature,
        on,
      );
    const question = { question: "Why?" };
    const both = async (person?: string, disclosure?: string) =>
      ai.send(
        site,
        "ask_hum",
        question,
        undefined,
        person,
        disclosure ?? (await disclosureAt(h.appPool, cloud, h.admin, site)),
        ["import_matching"],
      );
    const off = { sent: false, reason: "feature_off" };
    assert.deepEqual(await both(h.admin), off, "never stored");
    await switchTo("import_matching", true);
    await switchTo("ask_hum", false);
    assert.deepEqual(await both(h.admin), off, "only the further one on");
    await switchTo("ask_hum", true);
    for (const person of [undefined, planner, randomUUID()])
      assert.deepEqual(await both(person), {
        sent: false,
        reason: "not_allowed",
      });
    assert.deepEqual(await both(h.admin, NO_DISCLOSURE), {
      sent: false,
      reason: "changed",
    });
    assert.deepEqual(bodies, []);
    assert.equal((await both(h.admin)).sent, true);
    await switchTo("import_matching", false);
    assert.deepEqual(await both(h.admin), off, "switched off");
    assert.equal(bodies.length, 1);

    // Ask Hum anywhere else needs neither the other switch nor a person.
    assert.equal((await ai.send(site, "ask_hum", question)).sent, true);
    const sent = JSON.stringify({ feature: "ask_hum", data: question });
    assert.deepEqual(bodies, [sent, sent]);
  });

  it("turning the site Off keeps its destination and switches, and On again reuses them", async () => {
    let view = await settings();
    const offRes = await provider(
      { version: view.version, mode: "off" },
      adaPhone,
    );
    assert.equal(offRes.status, 200);
    view = parseAiSettingsView(await offRes.json());
    assert.deepEqual(view.status, { kind: "off" });
    assert.equal(view.saved?.profile.id, "sample-ai");
    assert.equal(view.features.ask_hum, false);
    seen.length = 0;
    assert.deepEqual(
      await gateway.send(homeId, "pm_drafts", { manual_pages: "p. 4" }),
      {
        sent: false,
        reason: "site_off",
      },
    );
    assert.equal(seen.length, 0);

    const on = await provider({ version: view.version, mode: "on" });
    assert.deepEqual(await on.json(), {
      error: "invalid",
      field: "mode",
      problem: "not_available",
    });

    const back = await provider({
      version: view.version,
      mode: "own_key",
      profile_id: "sample-ai",
    });
    assert.equal(back.status, 200, await back.clone().text());
    view = parseAiSettingsView(await back.json());
    assert.equal(view.status.kind, "ready");
    assert.equal(
      seen[0]?.authorization,
      `Bearer ${GOOD_KEY}`,
      "the saved key was checked",
    );
  });

  it("sets up an own agent and a local model server; refuses redirects", async () => {
    let view = await settings();
    const agent = await provider({
      version: view.version,
      mode: "own_agent",
      profile_id: "plant-agent",
      secret: AGENT_TOKEN,
    });
    assert.equal(agent.status, 200, await agent.clone().text());
    view = parseAiSettingsView(await agent.json());
    assert.equal(view.saved?.mode, "own_agent");

    localSeen.length = 0;
    const moved = await provider({
      version: view.version,
      mode: "local",
      profile_id: "moved-model",
    });
    assert.deepEqual(await moved.json(), {
      error: "check_failed",
      provider: "Moved model server",
    });

    const res = await provider({
      version: view.version,
      mode: "local",
      profile_id: "plant-model",
    });
    assert.equal(res.status, 200, await res.clone().text());
    view = parseAiSettingsView(await res.json());
    assert.deepEqual(view.status, {
      kind: "ready",
      provider: { id: "plant-model", label: "Plant model server" },
    });
    assert.equal(view.saved?.secret, null, "no token is needed");
    assert.deepEqual(
      localSeen.map((s) => [s.method, s.url, s.body, s.authorization]),
      [
        ["GET", "/moved", null, null],
        ["GET", "/check", null, null],
      ],
    );
    const sent = await gateway.send(homeId, "pm_drafts", {
      manual_pages: "p. 4",
    });
    assert.equal(sent.sent, true);
    assert.equal(localSeen.at(-1)?.url, "/run");
  });

  it("reports a destination the operator removed, and sends nothing to it", async () => {
    const without = parseAiConfig(
      { install: "self_host", providers: [] },
      { HUM_AI_SECRET_KEY: SECRET_KEY },
    );
    const view = await settings(adaWeb, homeId, appFor(without));
    assert.deepEqual(view.status, {
      kind: "unavailable",
      reason: "profile_removed",
      provider: { id: "plant-model", label: "Plant model server" },
    });
    const sent = await createAiGateway({
      pool: h.appPool,
      config: without,
      fetch: fakeFetch,
    }).send(homeId, "pm_drafts", { manual_pages: "p. 4" });
    assert.deepEqual(sent, { sent: false, reason: "unavailable" });
  });

  it("keeps AI settings off every phone: not a synced table", () => {
    const synced: readonly string[] = SYNC_REGISTRY.map((t) => t.table);
    assert.ok(!synced.includes("site_ai_setting"));
  });
});

describe("AI catalog and sealed secrets", () => {
  const key = randomBytes(32);
  const env = { HUM_AI_SECRET_KEY: key.toString("base64") };
  const good = profile(
    "sample-ai",
    "Sample AI",
    "https://provider.example.test",
  );

  it("tells an install the file states from the default", () => {
    for (const [raw, install, stated] of [
      [{}, "self_host", null],
      [{ install: "self_host" }, "self_host", "self_host"],
      [{ install: "cloud" }, "cloud", "cloud"],
    ] as const) {
      const config = parseAiConfig(raw, {});
      assert.deepEqual(
        [config.install, config.statement],
        [install, { stated }],
      );
    }
    assert.deepEqual(loadAiConfig({}).statement, { stated: null });
  });

  it("loads only no-training destinations at addresses the operator set", () => {
    const refused = [
      { providers: [{ ...good, no_training: false }] },
      { providers: [{ ...good, no_training: undefined }] },
      { providers: [{ ...good, base_url: "http://provider.example.test" }] },
      {
        providers: [
          { ...good, base_url: "https://user:pw@provider.example.test" },
        ],
      },
      { providers: [{ ...good, check_path: "https://elsewhere.test/check" }] },
      { providers: [{ ...good, training_path: "/fine-tune" }] },
      { providers: [good, good] },
      {
        install: "cloud",
        local_servers: [profile("m", "M", "http://10.0.0.2:8080")],
      },
      { local_servers: [profile("m", "M", "https://model.example.test")] },
      { local_servers: [profile("m", "M", "http://192.0.2.10")] },
      { install: "self_host", managed: good },
      { install: "cloud", managed: good },
    ];
    for (const raw of refused)
      assert.throws(
        () => parseAiConfig(raw, env),
        AiConfigError,
        JSON.stringify(raw),
      );
    assert.throws(
      () => parseAiConfig({ providers: [good] }, {}),
      AiConfigError,
    );
    const loaded = parseAiConfig(
      { local_servers: [profile("m", "Model", "http://10.0.0.2:8080/")] },
      env,
    );
    assert.equal(loaded.localServers[0]?.base_url, "http://10.0.0.2:8080");
  });

  it("opens a sealed key only for the site, mode and profile it was sealed for", () => {
    const where = {
      siteId: randomUUID(),
      mode: "own_key" as const,
      profileId: "sample-ai",
    };
    const sealed = sealSecret(key, where, "sk-sample");
    assert.equal(openSecret(key, where, sealed), "sk-sample");
    assert.throws(() =>
      openSecret(key, { ...where, siteId: randomUUID() }, sealed),
    );
    assert.throws(() =>
      openSecret(key, { ...where, profileId: "other" }, sealed),
    );
    assert.throws(() =>
      openSecret(key, { ...where, mode: "own_agent" }, sealed),
    );
  });

  it("projects every feature's listed fields and nothing else", () => {
    assert.deepEqual(projectPayload("ask_hum", { question: "Why?" }), {
      ok: true,
      data: { question: "Why?" },
    });
    assert.deepEqual(
      projectPayload("ask_hum", { question: "Why?", token: "t" }),
      {
        ok: false,
        field: "token",
      },
    );
    assert.deepEqual(
      projectPayload("pm_drafts", { manual_pages: [{ page: 1 }] }),
      {
        ok: false,
        field: "manual_pages",
      },
    );
  });
});
