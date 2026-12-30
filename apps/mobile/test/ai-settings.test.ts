import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  type AiSettingsView,
  afterFeatureSave,
  aiFeatures,
  DEFAULT_SITE_MEDIA,
  DEFAULT_SITE_REQUESTS,
  recordingDaysProblem,
  recordingDraftOf,
  roles,
  type SiteDetails,
} from "@hum/session";
import { aiApi } from "../src/ai/api.ts";
import {
  aiScreenStatus,
  answerEffect,
  lostOf,
  recordingsOf,
  recordingsSaved,
  refreshedRecordingDraft,
} from "../src/ai/model.ts";
import { previewAs } from "../src/shell/session.ts";
import { sheetGroups } from "../src/shell/sheet.ts";

// Manage › AI settings on the phone (#407).

const SERVER = "https://hum.example.test";
const SITE = "00000000-0000-4000-8000-000000000407";

function siteDetails(media: SiteDetails["media"]): SiteDetails {
  return {
    id: SITE,
    code: "DEMO",
    name: "Sample Plant",
    time_zone: "America/Chicago",
    currency: "USD",
    people: 1,
    created_at: "2026-12-01T00:00:00Z",
    created_by: null,
    roles: ["Admin"],
    may_edit: true,
    media,
    requests: DEFAULT_SITE_REQUESTS,
    requesters: 0,
  };
}

function view(overrides: Partial<AiSettingsView> = {}): AiSettingsView {
  return {
    site_id: SITE,
    install: "self_host",
    version: 3,
    mode: "own_key",
    resume_mode: null,
    status: {
      kind: "ready",
      provider: { id: "sample-ai", label: "Sample AI" },
    },
    features: Object.fromEntries(
      aiFeatures.map((f) => [f, true]),
    ) as AiSettingsView["features"],
    saved: {
      mode: "own_key",
      profile: { id: "sample-ai", label: "Sample AI" },
      secret: { last4: "3F9a" },
    },
    catalog: {
      managed: null,
      providers: [{ id: "sample-ai", label: "Sample AI" }],
      agents: [],
      local_servers: [],
    },
    import_disclosure: null,
    ...overrides,
  };
}

type Sent = { url: string; method: string; auth: string | null; body: unknown };

function recording(answer: () => Response | Promise<Response>) {
  const sent: Sent[] = [];
  const api = aiApi(SERVER, "fixture-token", {
    fetch: async (url, init) => {
      const headers = new Headers(init.headers);
      sent.push({
        url,
        method: init.method ?? "GET",
        auth: headers.get("authorization"),
        body: typeof init.body === "string" ? JSON.parse(init.body) : null,
      });
      return answer();
    },
  });
  return { api, sent };
}

describe("phone AI settings API", () => {
  it("reads the site's settings with the phone's bearer token", async () => {
    const { api, sent } = recording(() => Response.json(view()));
    const answer = await api.settings(SITE);
    assert.deepEqual(answer, { kind: "ok", value: view() });
    assert.deepEqual(sent, [
      {
        url: `${SERVER}/api/sites/${SITE}/ai`,
        method: "GET",
        auth: "Bearer fixture-token",
        body: null,
      },
    ]);
  });

  it("turns a feature off and the site off with the AI routes' bodies", async () => {
    const { api, sent } = recording(() => Response.json(view()));
    assert.equal((await api.setFeature(SITE, "ask_hum", false)).kind, "ok");
    assert.equal(
      (await api.setProvider(SITE, { version: 3, mode: "off" })).kind,
      "ok",
    );
    assert.deepEqual(
      sent.map(({ url, method, auth, body }) => [url, method, auth, body]),
      [
        [
          `${SERVER}/api/sites/${SITE}/ai/features`,
          "PATCH",
          "Bearer fixture-token",
          { feature: "ask_hum", on: false },
        ],
        [
          `${SERVER}/api/sites/${SITE}/ai/provider`,
          "POST",
          "Bearer fixture-token",
          { version: 3, mode: "off" },
        ],
      ],
    );
  });

  it("reads Hum's refusals: a setup mode from a phone, a role taken away", async () => {
    const webOnly = recording(() =>
      Response.json({ error: "web_only" }, { status: 403 }),
    );
    assert.deepEqual(
      await webOnly.api.setProvider(SITE, {
        version: 3,
        mode: "own_key",
        profile_id: "sample-ai",
      }),
      { kind: "refused", error: { error: "web_only" } },
    );
    const notAllowed = recording(() =>
      Response.json({ error: "not_allowed" }, { status: 403 }),
    );
    assert.deepEqual(await notAllowed.api.settings(SITE), {
      kind: "refused",
      error: { error: "not_allowed" },
    });
  });

  it("answers unreachable when the call never reaches Hum", async () => {
    const { api } = recording(() => {
      throw new TypeError("Network request failed");
    });
    assert.deepEqual(await api.settings(SITE), { kind: "unreachable" });
    assert.deepEqual(await api.setFeature(SITE, "ask_hum", true), {
      kind: "unreachable",
    });
  });
});

describe("Manage › AI settings", () => {
  const aiRows = (role: (typeof roles)[number]) =>
    sheetGroups(previewAs(role)).flatMap((g) =>
      g.rows.flatMap((r) =>
        r.kind === "screen" && r.id === "ai" ? [{ group: g.id, r }] : [],
      ),
    );

  it("is the last Manage row for an Admin but for Automation rules (#412)", () => {
    const manage = sheetGroups(previewAs("Admin")).find(
      (g) => g.id === "manage",
    );
    const [last, automation] = manage?.rows.slice(-2) ?? [];
    assert.equal(
      automation?.kind === "screen" ? automation.id : null,
      "automation",
    );
    assert.equal(last?.kind, "screen");
    assert.equal(last?.kind === "screen" ? last.id : null, "ai");
    assert.equal(last?.label, "AI settings");
    assert.equal(aiRows("Admin").length, 1);
  });

  // A Manager reads the features and how often drafts are kept (#525).
  it("is offered to a Manager and to no other role", () => {
    assert.equal(aiRows("Manager").length, 1);
    for (const role of roles.filter((r) => r !== "Admin" && r !== "Manager"))
      assert.deepEqual(aiRows(role), [], role);
  });
});

describe("AI settings screen model", () => {
  const loaded = { kind: "loaded" as const, view: view() };

  it("edits only online with the settings loaded", () => {
    assert.deepEqual(aiScreenStatus(loaded, "answered", "online"), {
      editable: true,
      notice: null,
    });
    assert.deepEqual(aiScreenStatus(loaded, "unreachable", "online"), {
      editable: false,
      notice: "no-connection",
    });
    assert.deepEqual(aiScreenStatus(loaded, "answered", "offline"), {
      editable: false,
      notice: "no-connection",
    });
    assert.deepEqual(aiScreenStatus({ kind: "loading" }, "asking", "online"), {
      editable: false,
      notice: null,
    });
    assert.deepEqual(aiScreenStatus({ kind: "failed" }, "answered", "online"), {
      editable: false,
      notice: "load-error",
    });
    assert.deepEqual(
      aiScreenStatus({ kind: "failed" }, "unreachable", "online"),
      { editable: false, notice: "no-connection" },
    );
    assert.deepEqual(
      aiScreenStatus({ kind: "refused" }, "answered", "online"),
      { editable: false, notice: "refused" },
    );
  });

  it("turns each refusal into what the screen does", () => {
    const refused = (error: string) =>
      answerEffect({ kind: "refused", error: { error } as never });
    assert.equal(answerEffect({ kind: "unreachable" }), "no_connection");
    assert.equal(refused("signed_out"), "signed_out");
    assert.equal(refused("session_ended"), "signed_out");
    assert.equal(refused("not_allowed"), "refused");
    assert.equal(refused("not_found"), "refused");
    assert.equal(refused("settings_changed"), "stale");
    assert.equal(refused("web_only"), "web_only");
    assert.equal(refused("bad_request"), "error");
    assert.equal(
      lostOf({ kind: "refused", error: { error: "session_ended" } }),
      "session_ended",
    );
    assert.equal(
      lostOf({ kind: "refused", error: { error: "not_allowed" } }),
      null,
    );
    assert.equal(lostOf({ kind: "unreachable" }), null);
  });

  it("keeps a provider Hum couldn't reach unreachable after a feature save", () => {
    const unreachable = view({
      status: {
        kind: "unavailable",
        reason: "unreachable",
        provider: { id: "sample-ai", label: "Sample AI" },
      },
    });
    const next = view({ features: { ...view().features, ask_hum: false } });
    assert.deepEqual(afterFeatureSave(unreachable, next), {
      ...next,
      status: unreachable.status,
    });
    assert.deepEqual(afterFeatureSave(view(), next), next);
    assert.deepEqual(afterFeatureSave(null, next), next);
  });

  it("reads the site's recordings from the sites list, refused when it's gone", () => {
    const site = siteDetails({
      ...DEFAULT_SITE_MEDIA,
      recording_keep: "forever",
    });
    assert.deepEqual(
      recordingsOf(
        { kind: "ok", value: { sites: [site], may_create: true } },
        SITE,
      ),
      { kind: "loaded", saved: site.media },
    );
    assert.deepEqual(
      recordingsOf(
        { kind: "ok", value: { sites: [], may_create: true } },
        SITE,
      ),
      { kind: "effect", effect: "refused" },
    );
    assert.deepEqual(recordingsOf({ kind: "unreachable" }, SITE), {
      kind: "effect",
      effect: "no_connection",
    });
  });

  it("shows current server settings after reconnect when there are no edits", () => {
    const saved = {
      ...DEFAULT_SITE_MEDIA,
      recording_keep: "forever" as const,
      recording_keep_days: 30,
    };
    assert.deepEqual(
      refreshedRecordingDraft(
        recordingDraftOf(DEFAULT_SITE_MEDIA),
        DEFAULT_SITE_MEDIA,
        saved,
      ),
      recordingDraftOf(saved),
    );
  });

  it("keeps only the fields edited locally when a fresh site read arrives", () => {
    const before = recordingDraftOf(DEFAULT_SITE_MEDIA);
    const saved = {
      ...DEFAULT_SITE_MEDIA,
      recording_keep: "forever" as const,
      language: "es" as const,
    };
    assert.deepEqual(
      refreshedRecordingDraft(
        { ...before, days: "x" },
        DEFAULT_SITE_MEDIA,
        saved,
      ),
      { ...before, days: "x", language: "es" },
    );
    assert.deepEqual(
      refreshedRecordingDraft(
        { ...before, language: "fr" },
        DEFAULT_SITE_MEDIA,
        saved,
      ),
      { ...recordingDraftOf(saved), language: "fr" },
    );
  });

  it("shows refused days under the field and other refusals as effects", () => {
    const media = { ...DEFAULT_SITE_MEDIA, recording_keep_days: 30 };
    assert.deepEqual(
      recordingsSaved({
        kind: "ok",
        value: siteDetails(media),
      }),
      { kind: "saved", saved: media },
    );
    assert.deepEqual(
      recordingsSaved({
        kind: "refused",
        error: {
          error: "invalid_setting",
          field: "recording_keep_days",
          problem: "bad_days",
        },
      }),
      { kind: "days", text: recordingDaysProblem() },
    );
    assert.deepEqual(
      recordingsSaved({ kind: "refused", error: { error: "not_allowed" } }),
      { kind: "effect", effect: "refused" },
    );
    assert.deepEqual(recordingsSaved({ kind: "unreachable" }), {
      kind: "effect",
      effect: "no_connection",
    });
  });
});

describe("AI settings stay online only", () => {
  it("imports neither the device store nor its outbox", () => {
    const dir = new URL("../src/ai/", import.meta.url);
    const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f));
    assert.ok(files.includes("AiSettingsScreen.tsx"));
    for (const file of files) {
      const source = readFileSync(new URL(file, dir), "utf8");
      const specifiers = [
        ...source.matchAll(/(?:from|import)\s*\(?\s*"([^"]+)"/g),
      ].map((m) => m[1] ?? "");
      for (const spec of specifiers)
        assert.doesNotMatch(
          spec,
          /^@hum\/sync|(^|\/)sync\/|store|outbox|sqlite|async-storage|file-system/,
          `${file} imports ${spec}`,
        );
      assert.doesNotMatch(source, /\bDeviceStore\b/, file);
    }
  });
});
