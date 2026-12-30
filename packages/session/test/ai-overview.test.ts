import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AI_FEATURES,
  type AiSettingsView,
  aiFeatureOn,
  aiFeatures,
  parseAiSettingsView,
} from "../src/ai.ts";
import {
  afterFeatureSave,
  afterOvertakenRead,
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
import { aiAcceptanceRows } from "../src/pm-draft-review.ts";
import { aiRaces } from "./ai-race-fixture.ts";

it("omits absent additions but validates every supplied switch and all original ones", () => {
  const { import_disclosure, features, ...settings } = view();
  const {
    import_matching,
    rule_drafts,
    first_week_suggestions,
    approver_brief,
    ...original
  } = features;
  const read = (flags: unknown) =>
    parseAiSettingsView({ ...settings, features: flags });
  const old = read(original);
  assert.deepEqual(old.features, original);
  assert.equal(old.import_disclosure, null);
  assert.deepEqual(
    aiFeatureRows(old).map((row) => row.feature),
    Object.keys(original),
  );
  assert.equal(Object.keys(original).length, 10);
  const additions = {
    import_matching,
    rule_drafts,
    first_week_suggestions,
    approver_brief,
  };
  for (const feature of [
    "import_matching",
    "rule_drafts",
    "first_week_suggestions",
    "approver_brief",
  ] as const) {
    for (const on of [true, false]) {
      const supplied = { ...original, [feature]: on };
      assert.deepEqual(read(supplied).features, supplied);
      assert.deepEqual(
        aiFeatureRows(read(supplied)).map((row) => row.feature),
        aiFeatures.filter((name) => name in supplied),
      );
    }
    for (const invalid of [null, 0, "false", undefined])
      assert.throws(
        () => read({ ...original, [feature]: invalid }),
        new RegExp(`features[.]${feature}`),
      );
  }
  // A server of any age may know any of the additions.
  for (let known = 1; known < 16; known++) {
    const flags = {
      ...original,
      ...Object.fromEntries(
        Object.entries(additions).filter((_, i) => (known >> i) & 1),
      ),
    };
    assert.deepEqual(read(flags).features, flags);
    assert.deepEqual(
      aiFeatureRows(read(flags)).map((row) => row.feature),
      aiFeatures.filter((f) => Object.hasOwn(flags, f)),
    );
  }
  const { ask_hum, ...incomplete } = original;
  assert.throws(() => read(incomplete), /features.ask_hum/);
});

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
    import_disclosure: null,
    ...overrides,
  };
}

describe("AI settings overview (#164)", () => {
  it("describes the same limited brief data to Admins and Managers (#1492)", () => {
    const feature = "approver_brief";
    const disclosure =
      "Sends the work type, any action word Hum recognises at the start of the title, and fault words it recognises in the description.";
    const manager = (on: boolean) =>
      aiAcceptanceRows({
        features: [{ feature, on, kept: null, proposals: null }],
      })[0];
    assert.equal(manager(true)?.where, disclosure);
    assert.equal(manager(false)?.where, null);
    assert.equal(
      aiFeatureRows(view()).find((row) => row.feature === feature)?.detail,
      disclosure,
    );
  });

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
    for (const row of off) {
      assert.deepEqual([row.on, row.editable], [false, false], row.feature);
      // Import matching also says what it would send (#1486).
      if (row.feature !== "import_matching")
        assert.deepEqual(
          [row.detail, row.beforeOn],
          [aiOverviewCopy.sendsNothingSite, false],
          row.feature,
        );
    }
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

describe("a feature saved while Hum couldn't reach the provider (#1487)", () => {
  const sample = { id: "sample-ai", label: "Sample AI" };
  const other = { id: "other-ai", label: "Other AI" };
  const plant = { id: "plant-model", label: "Plant model server" };
  const unreachable = (provider: typeof sample) =>
    ({ kind: "unavailable", reason: "unreachable", provider }) as const;
  const ready = (provider: typeof sample) =>
    ({ kind: "ready", provider }) as const;
  const own = (provider: typeof sample, last4: string | null) =>
    ({ mode: "own_key", profile: provider, secret: { last4 } }) as const;
  const local = (secret: { last4: string | null } | null) =>
    ({ mode: "local", profile: plant, secret }) as const;
  /** What the server answers a save with: the feature, and no probe. */
  const answer = (
    version: number,
    over: Partial<AiSettingsView> = {},
    off: readonly (typeof aiFeatures)[number][] = ["ask_hum"],
  ) =>
    view({
      version,
      features: {
        ...view().features,
        ...Object.fromEntries(off.map((feature) => [feature, false])),
      },
      ...over,
    });

  const outage = view({ status: unreachable(sample) });
  const localOutage = view({
    mode: "local",
    status: unreachable(plant),
    saved: local({ last4: "7Q2m" }),
  });
  const lost = view({
    mode: "local",
    status: unreachable(plant),
    saved: null,
  });
  const managed = view({
    install: "cloud",
    mode: "on",
    status: unreachable(sample),
    saved: null,
  });
  const localOn = { mode: "local", status: ready(plant) } as const;

  const changed: Record<string, [AiSettingsView, AiSettingsView]> = {
    "a lost token, set up with a new one": [
      lost,
      answer(5, { ...localOn, saved: local({ last4: "9kLp" }) }),
    ],
    "a lost token, set up without one": [
      lost,
      answer(5, { ...localOn, saved: local(null) }),
    ],
    "another provider": [
      outage,
      answer(5, { status: ready(other), saved: own(other, "3F9a") }),
    ],
    "another mode": [
      outage,
      answer(5, { ...localOn, saved: local({ last4: "3F9a" }) }),
    ],
    "a replaced key": [outage, answer(5, { saved: own(sample, "9kLp") })],
    "a token taken away": [
      localOutage,
      answer(5, { ...localOn, saved: local(null) }),
    ],
    "AI turned off": [
      outage,
      answer(5, {
        mode: "off",
        resume_mode: "own_key",
        status: { kind: "off" },
      }),
    ],
    "a provider no longer offered": [
      outage,
      answer(4, {
        status: {
          kind: "unavailable",
          reason: "profile_removed",
          provider: sample,
        },
      }),
    ],
    "another of Hum's own": [
      managed,
      answer(4, { ...managed, status: ready(other) }),
    ],
  };
  for (const [name, [before, next]] of Object.entries(changed))
    it(`shows the answer's own status after ${name}`, () => {
      const after = afterFeatureSave(before, next);
      assert.deepEqual(after, next);
      assert.deepEqual(aiSummary(after), aiSummary(next));
      assert.deepEqual(aiFeatureRows(after), aiFeatureRows(next));
    });

  const same: Record<string, [AiSettingsView, AiSettingsView]> = {
    "I saved a feature": [outage, answer(4)],
    "it was already saved": [outage, answer(3)],
    "another Admin saved one too": [
      outage,
      answer(5, {}, ["ask_hum", "week_drafts"]),
    ],
    "it is a local model": [
      localOutage,
      answer(4, { ...localOn, saved: localOutage.saved }),
    ],
    "it is a local model that needs no token": [
      { ...localOutage, saved: local(null) },
      answer(4, { ...localOn, saved: local(null) }),
    ],
    "it is Hum's own": [
      managed,
      answer(4, { ...managed, status: ready(sample) }),
    ],
    // Nothing in the answer tells these from another Admin's feature save.
    "a new key has the same last four": [outage, answer(5)],
    "a new key is too short to show": [
      { ...outage, saved: own(sample, null) },
      answer(5, { saved: own(sample, null) }),
    ],
  };
  for (const [name, [before, next]] of Object.entries(same))
    it(`still says unreachable when the setup looks the same: ${name}`, () => {
      const after = afterFeatureSave(before, next);
      assert.deepEqual(after, { ...next, status: before.status });
      assert.equal(aiSummary(after).note, aiOverviewCopy.unreachable);
    });

  it("keeps a lost token waiting while nobody has set it up", () => {
    const next = answer(4, { ...lost, features: view().features });
    assert.deepEqual(afterFeatureSave(lost, next), next);
  });
});

describe("a read and a feature save under way together (#1487)", () => {
  for (const [name, { open, save, read, end }] of Object.entries(aiRaces)) {
    if (save === "fails" || read === "fails") continue;
    it(`ends the same whichever answers first: ${name}`, () => {
      const readFirst = afterFeatureSave(read, save, true);
      assert.deepEqual(
        afterOvertakenRead(afterFeatureSave(open, save), read),
        readFirst,
      );
      assert.equal(readFirst.version, end.version);
      assert.deepEqual(
        readFirst.features,
        (save.version > read.version ? save : read).features,
      );
    });
  }

  it("takes a save that nothing else answered beside, whatever its version", () => {
    const shown = view({ version: 13 });
    const next = view({ version: 2 });
    assert.deepEqual(afterFeatureSave(shown, next), next);
    assert.deepEqual(afterFeatureSave(shown, next, true), shown);
  });

  const reached = view({ version: 3 });
  const gone = (reason: "profile_removed" | "not_configured") =>
    view({
      version: 4,
      status: {
        kind: "unavailable",
        reason,
        provider: { id: "sample-ai", label: "Sample AI" },
      },
    });
  for (const reason of ["profile_removed", "not_configured"] as const)
    it(`an older read doesn't bring back a provider that is ${reason}`, () => {
      assert.deepEqual(afterOvertakenRead(gone(reason), reached), gone(reason));
    });
});

describe("import matching in the overview (#1486)", () => {
  const SENDS =
    "column names Hum recognises and their place in the files, " +
    "choices from Hum’s list such as statuses and units, " +
    "the shape of codes, numbers and dates with their letters and digits hidden, " +
    "the kinds of record Hum can import, the names of Hum’s fields, " +
    "the names of other maintenance systems a file may come from, " +
    "the names of Hum’s own asset types, words on Hum’s own equipment list, such as “pump”, that Hum finds in asset names, " +
    "and the units and schedules Hum knows.";

  it("says what turning it on would send before anyone does, and that it sends nothing now", () => {
    const at = (over: Partial<AiSettingsView>, on: boolean) => {
      const row = aiFeatureRows(
        view({
          ...over,
          features: { ...view().features, import_matching: on },
        }),
      ).find((r) => r.feature === "import_matching");
      return [row?.detail, row?.beforeOn];
    };
    const off = { mode: "off", status: { kind: "off" } } as const;
    const unavailable = {
      status: {
        kind: "unavailable",
        reason: "unreachable",
        provider: { id: "sample-ai", label: "Sample AI" },
      },
    } as const;
    const wouldSend = `When on, it sends ${SENDS}`;
    assert.deepEqual(at({}, true), [`Sends ${SENDS}`, false]);
    for (const status of [{}, unavailable])
      assert.deepEqual(at(status, false), [
        `Off. Sends nothing. ${wouldSend}`,
        true,
      ]);
    for (const on of [false, true])
      assert.deepEqual(at(off, on), [
        `Sends nothing while AI is off at this site. ${wouldSend}`,
        true,
      ]);
    assert.deepEqual(at(unavailable, true), [
      "Sends nothing while the provider is unavailable.",
      false,
    ]);
  });

  it("reads as off, with an open switch, until an Admin turns it on", () => {
    const features = Object.fromEntries(
      aiFeatures.map((f) => [f, aiFeatureOn(f, undefined)]),
    ) as AiSettingsView["features"];
    const matching = (over: Partial<AiSettingsView>) =>
      aiFeatureRows(view(over)).find((r) => r.feature === "import_matching");
    assert.deepEqual(matching({ features }), {
      feature: "import_matching",
      label: "Import matching",
      on: false,
      editable: true,
      detail: `${aiOverviewCopy.sendsNothingOff} ${aiOverviewCopy.wouldSend(
        AI_FEATURES.import_matching.sends.map(({ label }) => label),
      )}`,
      beforeOn: true,
    });
    assert.deepEqual(
      aiFeatureRows(view({ features }))
        .filter(({ on }) => !on)
        .map(({ feature }) => feature),
      ["import_matching"],
    );
    const chosen = { ...features, import_matching: true };
    assert.equal(matching({ features: chosen })?.on, true);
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
