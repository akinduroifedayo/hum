import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  parseAiSettingsView,
  parseSiteDetails,
  parseSitesView,
  type Role,
  roles,
} from "@hum/session";
import { createAiService, parseAiConfig } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import {
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// Manage › AI settings on the phone (#407): what a phone's bearer token may
// read and change through the AI routes and the sites API, and that every
// role but Admin is refused and changes nothing.

const GOOD_KEY = "sk-sample-provider-key-4C2b";
const PASSWORD = "sample password for tests";

describe("phone AI settings (#407)", () => {
  let h: SyncHarness;
  let app: ReturnType<typeof createApp>;
  let siteId: string;
  const phone = new Map<Role, Record<string, string>>();
  const emails = new Map<Role, string>();

  const fakeFetch: typeof fetch = async (input, init) => {
    const auth = new Headers(init?.headers).get("authorization");
    const ok = auth === `Bearer ${GOOD_KEY}`;
    if (String(input).endsWith("/check"))
      return new Response(null, { status: ok ? 200 : 401 });
    return Response.json({ draft: "sample" }, { status: ok ? 200 : 401 });
  };

  async function call(
    credentials: Record<string, string>,
    method: string,
    path: string,
    body?: unknown,
  ) {
    const res = await app.request(`http://hum.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...credentials },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  }
  const admin = () => phone.get("Admin") ?? {};
  const settings = async () => {
    const res = await call(admin(), "GET", `/api/sites/${siteId}/ai`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseAiSettingsView(res.body);
  };
  /** The site's recording settings as the phone reads them, from the sites list. */
  const media = async () => {
    const res = await call(admin(), "GET", "/api/sites");
    assert.equal(res.status, 200);
    const found = parseSitesView(res.body).sites.find((s) => s.id === siteId);
    assert.ok(found, "site missing from the Admin's list");
    return found.media;
  };

  before(async () => {
    h = await startSyncHarness();
    const config = parseAiConfig(
      {
        install: "self_host",
        providers: [
          {
            id: "sample-ai",
            label: "Sample AI",
            base_url: "https://provider.example.test/v1",
            check_path: "/check",
            request_path: "/run",
            no_training: true,
          },
        ],
      },
      { HUM_AI_SECRET_KEY: randomBytes(32).toString("base64") },
    );
    const { auth, sync, ...rest } = services(h.appPool);
    app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        auth,
        sync,
        ...rest,
        ai: createAiService({ pool: h.appPool, config, fetch: fakeFetch }),
      },
    });
    const site = await h.createSite("Phone AI Plant", []);
    siteId = site.id;
    for (const role of roles) {
      const name = `${role} Phone`;
      const person = await h.person(name);
      emails.set(
        role,
        `${name.toLowerCase().replace(/\W+/g, ".")}@example.test`,
      );
      await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, "site_member", {
          site_id: siteId,
          person_id: person,
          roles: [role],
        }),
      );
      phone.set(role, h.bearer((await h.signIn(person)).token));
    }
  });
  after(() => h.close());

  it("lets a site Admin's phone read the settings and switch a feature", async () => {
    const view = await settings();
    assert.equal(view.site_id, siteId);
    assert.equal(view.mode, "off");
    assert.equal(view.features.ask_hum, true);
    const res = await call(
      admin(),
      "PATCH",
      `/api/sites/${siteId}/ai/features`,
      {
        feature: "ask_hum",
        on: false,
      },
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(parseAiSettingsView(res.body).features.ask_hum, false);
    assert.equal((await settings()).features.ask_hum, false);
  });

  it("turns the site off from a phone, but leaves provider setup to the web", async () => {
    // Set up an own key in the browser first, as an Admin would.
    const signed = await h.auth.signIn({
      email: emails.get("Admin") ?? "",
      password: PASSWORD,
      client: "web",
      device_id: randomUUID(),
    });
    assert.ok(signed.ok);
    const web = { cookie: `hum_session=${signed.token}` };
    const before = await settings();
    const setup = {
      version: before.version,
      mode: "own_key",
      profile_id: "sample-ai",
      secret: GOOD_KEY,
    };
    const fromPhone = await call(
      admin(),
      "POST",
      `/api/sites/${siteId}/ai/provider`,
      setup,
    );
    assert.deepEqual(fromPhone, { status: 403, body: { error: "web_only" } });
    const fromWeb = await call(
      web,
      "POST",
      `/api/sites/${siteId}/ai/provider`,
      setup,
    );
    assert.equal(fromWeb.status, 200, JSON.stringify(fromWeb.body));
    const on = await settings();
    assert.equal(on.mode, "own_key");

    const off = await call(
      admin(),
      "POST",
      `/api/sites/${siteId}/ai/provider`,
      {
        version: on.version,
        mode: "off",
      },
    );
    assert.equal(off.status, 200, JSON.stringify(off.body));
    const view = parseAiSettingsView(off.body);
    assert.equal(view.mode, "off");
    assert.deepEqual(view.status, { kind: "off" });
    assert.equal(view.resume_mode, "own_key");
    assert.equal(view.saved?.profile.id, "sample-ai");
  });

  it("saves recording retention from a phone through the sites API", async () => {
    const forever = await call(admin(), "PATCH", `/api/sites/${siteId}`, {
      recording_keep: "forever",
    });
    assert.equal(forever.status, 200, JSON.stringify(forever.body));
    assert.equal((await media()).recording_keep, "forever");

    const until = await call(admin(), "PATCH", `/api/sites/${siteId}`, {
      recording_keep: "until_confirmed",
    });
    assert.equal(until.status, 200, JSON.stringify(until.body));
    assert.equal(
      parseSiteDetails(until.body).media.recording_keep,
      "until_confirmed",
    );
    assert.equal((await media()).recording_keep, "until_confirmed");

    const days = await call(admin(), "PATCH", `/api/sites/${siteId}`, {
      recording_keep: "days",
      recording_keep_days: 30,
    });
    assert.equal(days.status, 200, JSON.stringify(days.body));
    const saved = await media();
    assert.equal(saved.recording_keep, "days");
    assert.equal(saved.recording_keep_days, 30);
  });

  it("refuses every other role on the AI routes and retention, changing nothing", async () => {
    const view = await settings();
    const kept = await media();
    for (const role of roles.filter((r) => r !== "Admin")) {
      const credentials = phone.get(role) ?? {};
      const read = await call(credentials, "GET", `/api/sites/${siteId}/ai`);
      assert.deepEqual(
        read,
        { status: 403, body: { error: "not_allowed" } },
        `${role} GET /ai`,
      );
      const feature = await call(
        credentials,
        "PATCH",
        `/api/sites/${siteId}/ai/features`,
        { feature: "ask_hum", on: true },
      );
      assert.deepEqual(
        feature,
        { status: 403, body: { error: "not_allowed" } },
        `${role} PATCH /ai/features`,
      );
      const off = await call(
        credentials,
        "POST",
        `/api/sites/${siteId}/ai/provider`,
        { version: view.version, mode: "off" },
      );
      assert.deepEqual(
        off,
        { status: 403, body: { error: "not_allowed" } },
        `${role} POST /ai/provider`,
      );
      const keep = await call(credentials, "PATCH", `/api/sites/${siteId}`, {
        recording_keep: "forever",
      });
      assert.deepEqual(
        keep,
        { status: 403, body: { error: "not_allowed" } },
        `${role} PATCH recording_keep`,
      );
    }
    assert.deepEqual(await settings(), view);
    assert.deepEqual(await media(), kept);
  });
});
