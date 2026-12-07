import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AiSettingsView,
  aiFeatures,
  DEFAULT_SITE_MEDIA,
  type SiteMediaSettings,
} from "@hum/session";
import { createAiApi } from "../src/ai-api.ts";
import { aiCopy } from "../src/ai-copy.ts";
import {
  aiFailureEffect,
  aiFeatureRows,
  aiModeRows,
  aiSetupReducer,
  aiSummary,
  initialAiSetup,
  languageLabel,
  languageOptions,
  maySaveSetup,
  recordingChanges,
  recordingDraftOf,
  savedSecretLine,
  setupRequest,
  siteToggleRequest,
} from "../src/ai-model.ts";
import { assertNoBannedTerms } from "./glossary.ts";

const SITE = "00000000-0000-4000-8000-000000000164";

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
      providers: [
        { id: "sample-ai", label: "Sample AI" },
        { id: "other-ai", label: "Other AI" },
      ],
      agents: [],
      local_servers: [{ id: "plant-model", label: "Plant model server" }],
    },
    ...overrides,
  };
}

describe("AI settings overview (#164)", () => {
  it("turns a site back on with its last mode, even when it has an older saved key", () => {
    assert.deepEqual(siteToggleRequest(view(), false), {
      version: 3,
      mode: "off",
    });
    assert.deepEqual(
      siteToggleRequest(
        view({ install: "cloud", mode: "off", resume_mode: "on" }),
        true,
      ),
      { version: 3, mode: "on" },
    );
    assert.deepEqual(
      siteToggleRequest(view({ mode: "off", resume_mode: "own_key" }), true),
      { version: 3, mode: "own_key", profile_id: "sample-ai" },
    );
    assert.equal(siteToggleRequest(view({ mode: "off" }), true), null);
  });

  it("names the mode and provider, and why nothing is sent", () => {
    assert.deepEqual(aiSummary(view()), {
      mode: "Own key",
      provider: "Sample AI",
      note: null,
    });
    assert.equal(
      aiSummary(view({ mode: "off", status: { kind: "off" } })).note,
      aiCopy.manualWork,
    );
    const cloud = aiSummary(
      view({
        install: "cloud",
        mode: "on",
        status: {
          kind: "unavailable",
          reason: "not_configured",
          provider: null,
        },
      }),
    );
    assert.deepEqual(cloud, {
      mode: "On",
      provider: "None",
      note: aiCopy.notConfigured,
    });
  });

  it("lists what each feature sends now, and nothing while it or the site is off", () => {
    const rows = aiFeatureRows(
      view({ features: { ...view().features, ask_hum: false } }),
    );
    assert.equal(rows.length, 7);
    const ask = rows.find((r) => r.feature === "ask_hum");
    assert.equal(ask?.detail, aiCopy.sendsNothingOff);
    const triage = rows.find((r) => r.feature === "triage_suggestions");
    assert.equal(
      triage?.detail,
      "Sends request text, request photos, and asset and location.",
    );
    const off = aiFeatureRows(view({ mode: "off", status: { kind: "off" } }));
    assert.ok(
      off.every(
        (r) => !r.on && !r.editable && r.detail === aiCopy.sendsNothingSite,
      ),
    );
    const onAgain = aiFeatureRows(
      view({ features: { ...view().features, ask_hum: false } }),
    );
    assert.equal(onAgain.find((r) => r.feature === "ask_hum")?.on, false);
    assert.equal(
      onAgain.find((r) => r.feature === "triage_suggestions")?.on,
      true,
    );
  });
});

describe("AI provider setup", () => {
  it("marks the chosen mode Selected, and Local model or On where the install can't run it", () => {
    const self = aiModeRows(view(), "own_key");
    assert.deepEqual(
      self.map((r) => [r.mode, r.trailing]),
      [
        ["on", "cloud_only"],
        ["own_key", "selected"],
        ["own_agent", "set_up"],
        ["local", "set_up"],
        ["off", "choose"],
      ],
    );
    const cloud = aiModeRows(view({ install: "cloud" }), "on");
    assert.equal(
      cloud.find((r) => r.mode === "local")?.trailing,
      "self_host_only",
    );
    assert.equal(cloud.find((r) => r.mode === "on")?.trailing, "selected");
  });

  it("shows only the saved key's last four, and Replace asks for a new one", () => {
    const v = view();
    let state = aiSetupReducer(initialAiSetup(v), {
      type: "choose",
      mode: "own_key",
    });
    assert.equal(state.open, "own_key");
    assert.deepEqual(savedSecretLine(v, "own_key", state.drafts.own_key), {
      prefix: "Key ending in",
      last4: "3F9a",
    });
    assert.deepEqual(setupRequest(v, state), {
      ok: true,
      request: { version: 3, mode: "own_key", profile_id: "sample-ai" },
    });
    state = aiSetupReducer(state, { type: "replace", mode: "own_key" });
    assert.equal(savedSecretLine(v, "own_key", state.drafts.own_key), null);
    assert.deepEqual(setupRequest(v, state), {
      ok: false,
      errors: { secret: "Enter the API key." },
    });
    state = aiSetupReducer(initialAiSetup(v), {
      type: "choose",
      mode: "own_key",
    });
    state = aiSetupReducer(state, {
      type: "edit",
      mode: "own_key",
      field: "profileId",
      value: "other-ai",
    });
    assert.equal(savedSecretLine(v, "own_key", state.drafts.own_key), null);
  });

  it("asks for each field with the design's messages; the local token is optional", () => {
    const v = view({ saved: null });
    const agent = aiSetupReducer(initialAiSetup(v), {
      type: "choose",
      mode: "own_agent",
    });
    assert.deepEqual(setupRequest(v, agent), {
      ok: false,
      errors: {
        profile_id: "Choose an agent.",
        secret: "Enter the access token.",
      },
    });
    let local = aiSetupReducer(initialAiSetup(v), {
      type: "choose",
      mode: "local",
    });
    assert.deepEqual(setupRequest(v, local), {
      ok: false,
      errors: { profile_id: "Choose a model server." },
    });
    local = aiSetupReducer(local, {
      type: "edit",
      mode: "local",
      field: "profileId",
      value: "plant-model",
    });
    assert.deepEqual(setupRequest(v, local), {
      ok: true,
      request: { version: 3, mode: "local", profile_id: "plant-model" },
    });
  });

  it("keeps typed values through a failed check and a lost connection, and drops them on Cancel", () => {
    const v = view({ saved: null });
    let state = aiSetupReducer(initialAiSetup(v), {
      type: "choose",
      mode: "own_key",
    });
    state = aiSetupReducer(state, {
      type: "edit",
      mode: "own_key",
      field: "profileId",
      value: "sample-ai",
    });
    state = aiSetupReducer(state, {
      type: "edit",
      mode: "own_key",
      field: "secret",
      value: "sk-typed",
    });
    state = aiSetupReducer(state, { type: "choose", mode: "local" });
    state = aiSetupReducer(state, { type: "choose", mode: "own_key" });
    assert.equal(state.drafts.own_key.secret, "sk-typed");
    state = aiSetupReducer(state, { type: "checking" });
    assert.equal(maySaveSetup(v, state, true), false);
    state = aiSetupReducer(state, {
      type: "failed",
      failure: { error: "check_failed", provider: "Sample AI" },
    });
    assert.deepEqual(state.phase, {
      kind: "check_failed",
      text: "Hum couldn’t reach Sample AI with this key. Check the key and try again.",
    });
    assert.equal(state.drafts.own_key.secret, "sk-typed");
    state = aiSetupReducer(state, {
      type: "failed",
      failure: { error: "no_connection" },
    });
    assert.equal(state.drafts.own_key.secret, "sk-typed");
    assert.equal(maySaveSetup(v, state, false), false, "offline can't save");
    state = aiSetupReducer(state, { type: "cancel", view: v });
    assert.equal(state.drafts.own_key.secret, "");
    assert.equal(state.chosen, "own_key");
    assert.equal(state.open, null);
  });

  it("can't save a mode with nothing set up, or On/Off unchanged", () => {
    const v = view();
    const agent = aiSetupReducer(initialAiSetup(v), {
      type: "choose",
      mode: "own_agent",
    });
    assert.equal(maySaveSetup(v, agent, true), false);
    const off = view({ mode: "off", status: { kind: "off" } });
    assert.equal(maySaveSetup(off, initialAiSetup(off), true), false);
    const choose = aiSetupReducer(initialAiSetup(off), {
      type: "choose",
      mode: "own_key",
    });
    assert.equal(maySaveSetup(off, choose, true), true);
  });

  it("maps every refusal to one page effect", () => {
    assert.equal(aiFailureEffect({ error: "not_allowed" }), "refused");
    assert.equal(aiFailureEffect({ error: "not_found" }), "refused");
    assert.equal(aiFailureEffect({ error: "session_ended" }), "signed_out");
    assert.equal(aiFailureEffect({ error: "settings_changed" }), "stale");
    assert.equal(aiFailureEffect({ error: "no_connection" }), "no_connection");
    assert.equal(
      aiFailureEffect({ error: "server_error", status: 500 }),
      "error",
    );
  });
});

describe("AI settings API client", () => {
  it("reads, switches a feature and saves a provider at the site's paths", async () => {
    const sent: Array<[string, string, unknown]> = [];
    const api = createAiApi(async (input, init) => {
      sent.push([
        init?.method ?? "GET",
        String(input),
        typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      ]);
      return Response.json(view());
    });
    assert.ok((await api.settings(SITE)).ok);
    await api.setFeature(SITE, "ask_hum", false);
    await api.setProvider(SITE, { version: 3, mode: "off" });
    assert.deepEqual(sent, [
      ["GET", `/api/sites/${SITE}/ai`, undefined],
      [
        "PATCH",
        `/api/sites/${SITE}/ai/features`,
        { feature: "ask_hum", on: false },
      ],
      ["POST", `/api/sites/${SITE}/ai/provider`, { version: 3, mode: "off" }],
    ]);
  });

  it("parses a failed check and a lost connection", async () => {
    const failed = createAiApi(async () =>
      Response.json(
        { error: "check_failed", provider: "Sample AI" },
        { status: 422 },
      ),
    );
    assert.deepEqual(
      await failed.setProvider(SITE, { version: 0, mode: "off" }),
      {
        ok: false,
        error: { error: "check_failed", provider: "Sample AI" },
      },
    );
    const offline = createAiApi(async () => {
      throw new TypeError("offline");
    });
    assert.deepEqual(await offline.settings(SITE), {
      ok: false,
      error: { error: "no_connection" },
    });
  });
});

describe("AI settings words", () => {
  it("keep the glossary", () => {
    const words: string[] = [];
    const walk = (value: unknown) => {
      if (typeof value === "string") words.push(value);
      else if (value === aiCopy.sends)
        words.push(aiCopy.sends(["Request text"]));
      else if (typeof value === "function")
        words.push(String(value("Sample AI", true)));
      else if (value && typeof value === "object")
        Object.values(value).forEach(walk);
    };
    walk(aiCopy);
    assertNoBannedTerms(words);
  });
});

describe("recording retention and site language (#165)", () => {
  const saved: SiteMediaSettings = { ...DEFAULT_SITE_MEDIA };

  it("reads the saved settings back unchanged, 90 days by default", () => {
    const draft = recordingDraftOf(saved);
    assert.deepEqual(draft, { keep: "days", days: "90", language: "en" });
    assert.deepEqual(recordingChanges(draft, saved), { ok: true, changes: {} });
    assert.equal(
      recordingDraftOf({ ...saved, recording_keep_days: null }).days,
      "90",
    );
  });

  it("round-trips each choice through the sites API fields", () => {
    for (const keep of ["forever", "until_confirmed"] as const) {
      const built = recordingChanges(
        { ...recordingDraftOf(saved), keep, days: "not read" },
        saved,
      );
      assert.deepEqual(built, { ok: true, changes: { recording_keep: keep } });
      if (!built.ok) continue;
      const back = { ...saved, ...built.changes };
      assert.equal(recordingDraftOf(back).keep, keep);
    }
    const days = recordingChanges(
      { keep: "days", days: " 30 ", language: "es" },
      { ...saved, recording_keep: "forever" },
    );
    assert.deepEqual(days, {
      ok: true,
      changes: {
        recording_keep: "days",
        recording_keep_days: 30,
        language: "es",
      },
    });
  });

  it("refuses days that aren't whole days from 1 to 3650", () => {
    for (const typed of ["0", "3651", "2.5", "", "ninety"])
      assert.deepEqual(
        recordingChanges({ ...recordingDraftOf(saved), days: typed }, saved),
        { ok: false, days: aiCopy.daysProblem(3650) },
      );
  });

  it("lists languages by English name, each in its own words, English first by default", () => {
    assert.deepEqual(
      languageOptions().map((o) => o.label),
      [
        "Nederlands (Dutch)",
        "English",
        "Français (French)",
        "Deutsch (German)",
        "Italiano (Italian)",
        "Polski (Polish)",
        "Português (Portuguese)",
        "Español (Spanish)",
      ],
    );
    assert.equal(languageLabel("es"), "Español (Spanish)");
    assert.equal(recordingDraftOf(saved).language, "en");
    assertNoBannedTerms([
      aiCopy.retention,
      aiCopy.retentionDetail,
      aiCopy.languageHelp,
      ...Object.values(aiCopy.keep),
    ]);
  });
});
