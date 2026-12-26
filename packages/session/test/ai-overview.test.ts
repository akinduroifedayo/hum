import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type AiSettingsView, aiFeatures } from "../src/ai.ts";
import {
  aiFeatureRows,
  aiOverviewCopy,
  aiSummary,
  awaitsSetup,
  languageLabel,
  languageOptions,
  recordingChanges,
  recordingDaysProblem,
  recordingDraftOf,
  siteToggleRequest,
} from "../src/ai-overview.ts";
import { DEFAULT_SITE_MEDIA, type SiteMediaSettings } from "../src/media.ts";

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

  it("waits for setup only while a local model's token is gone (#1487)", () => {
    const provider = { id: "plant-model", label: "Plant model server" };
    const saved = { mode: "local", profile: provider, secret: null } as const;
    const unreachable = {
      kind: "unavailable",
      reason: "unreachable",
      provider,
    } as const;
    const lost = view({ mode: "local", status: unreachable, saved: null });
    assert.equal(awaitsSetup(lost), true);
    const others: Record<string, Partial<AiSettingsView>> = {
      "local, saved, not reached": {
        mode: "local",
        status: unreachable,
        saved,
      },
      "local, saved, ready": {
        mode: "local",
        status: { kind: "ready", provider },
        saved,
      },
      "local, saved, no longer offered": {
        mode: "local",
        status: { kind: "unavailable", reason: "profile_removed", provider },
        saved,
      },
      "own key, not reached": { status: unreachable },
      "own key, no longer offered": {
        status: { kind: "unavailable", reason: "profile_removed", provider },
      },
      "Hum's own, not configured": {
        install: "cloud",
        mode: "on",
        status: {
          kind: "unavailable",
          reason: "not_configured",
          provider: null,
        },
        saved: null,
      },
      "Hum's own, ready": {
        install: "cloud",
        mode: "on",
        status: { kind: "ready", provider },
        saved: null,
      },
      off: {
        mode: "off",
        resume_mode: "local",
        status: { kind: "off" },
        saved: null,
      },
    };
    for (const [name, other] of Object.entries(others))
      assert.equal(awaitsSetup(view(other)), false, name);
  });

  it("never asks a phone to send a setup mode (#407)", () => {
    assert.equal(
      siteToggleRequest(
        view({ mode: "off", resume_mode: "own_key" }),
        true,
        "phone",
      ),
      null,
    );
    for (const mode of ["own_agent", "local"] as const)
      assert.equal(
        siteToggleRequest(
          view({
            mode: "off",
            resume_mode: mode,
            saved: {
              mode,
              profile: { id: "plant-model", label: "Plant model server" },
              secret: null,
            },
          }),
          true,
          "phone",
        ),
        null,
      );
    assert.deepEqual(siteToggleRequest(view(), false, "phone"), {
      version: 3,
      mode: "off",
    });
    assert.deepEqual(
      siteToggleRequest(
        view({ install: "cloud", mode: "off", resume_mode: "on" }),
        true,
        "phone",
      ),
      { version: 3, mode: "on" },
    );
  });

  it("names the mode and provider, and why nothing is sent", () => {
    assert.deepEqual(aiSummary(view()), {
      mode: "Own key",
      provider: "Sample AI",
      hasProvider: true,
      note: null,
    });
    const off = aiSummary(view({ mode: "off", status: { kind: "off" } }));
    assert.equal(off.note, aiOverviewCopy.manualWork);
    assert.equal(off.hasProvider, false);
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
      hasProvider: false,
      note: aiOverviewCopy.notConfigured,
    });
    const unreachable = aiSummary(
      view({
        status: {
          kind: "unavailable",
          reason: "unreachable",
          provider: { id: "sample-ai", label: "Sample AI" },
        },
      }),
    );
    assert.deepEqual(unreachable, {
      mode: "Own key",
      provider: "Sample AI",
      hasProvider: true,
      note: aiOverviewCopy.unreachable,
    });
  });

  it("lists what a feature sends where Intl.ListFormat is missing, as on the phone's Hermes (#501)", (t) => {
    const intl = Intl as { ListFormat?: unknown };
    const listFormat = intl.ListFormat;
    delete intl.ListFormat;
    t.after(() => {
      intl.ListFormat = listFormat;
    });
    assert.equal(aiOverviewCopy.sends(["request text"]), "Sends request text.");
    assert.equal(
      aiOverviewCopy.sends(["request text", "request photos"]),
      "Sends request text and request photos.",
    );
    assert.equal(
      aiFeatureRows(view()).find((r) => r.feature === "triage_suggestions")
        ?.detail,
      "Sends request text, request photos, and asset and location.",
    );
  });

  it("lists what each feature sends now, and nothing while it or the site is off", () => {
    const rows = aiFeatureRows(
      view({ features: { ...view().features, ask_hum: false } }),
    );
    assert.equal(rows.length, aiFeatures.length);
    const ask = rows.find((r) => r.feature === "ask_hum");
    assert.equal(ask?.detail, aiOverviewCopy.sendsNothingOff);
    const triage = rows.find((r) => r.feature === "triage_suggestions");
    assert.equal(
      triage?.detail,
      "Sends request text, request photos, and asset and location.",
    );
    const off = aiFeatureRows(view({ mode: "off", status: { kind: "off" } }));
    assert.ok(
      off.every(
        (r) =>
          !r.on && !r.editable && r.detail === aiOverviewCopy.sendsNothingSite,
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
    assert.equal(recordingDaysProblem(), "Enter whole days from 1 to 3650.");
    for (const typed of ["0", "3651", "2.5", "", "ninety"])
      assert.deepEqual(
        recordingChanges({ ...recordingDraftOf(saved), days: typed }, saved),
        { ok: false, days: recordingDaysProblem() },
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
  });
});
