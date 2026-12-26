import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type AiSettingsView, aiFeatures } from "@hum/session";
import {
  aiSetupDirty,
  aiSetupReducer,
  initialAiSetup,
  setupRequest,
} from "../src/ai-model.ts";

// AI provider setup after a restore (#1487): the earlier mode and provider,
// and no key. Invented providers and keys.

const view = (over: Partial<AiSettingsView> = {}): AiSettingsView => ({
  site_id: "site-1",
  install: "self_host",
  version: 4,
  mode: "off",
  resume_mode: null,
  status: { kind: "off" },
  features: Object.fromEntries(
    aiFeatures.map((f) => [f, false]),
  ) as AiSettingsView["features"],
  saved: null,
  catalog: {
    managed: null,
    providers: [
      { id: "other", label: "Other AI" },
      { id: "sample", label: "Sample AI" },
    ],
    agents: [],
    local_servers: [{ id: "shed", label: "Shed" }],
  },
  ...over,
});
const own = {
  mode: "own_key",
  provider: { id: "sample", label: "Sample AI" },
} as const;
const local = {
  mode: "local",
  provider: { id: "shed", label: "Shed" },
} as const;

describe("AI provider setup after a restore", () => {
  it("opens with the earlier mode and provider chosen, and no key", () => {
    const state = initialAiSetup(view(), own);
    assert.equal(state.chosen, "own_key");
    assert.equal(state.open, "own_key");
    assert.deepEqual(state.drafts.own_key, {
      profileId: "sample",
      secret: "",
      replacing: false,
    });
  });

  it("holds no unsaved change until a key is typed or another is chosen", () => {
    const state = initialAiSetup(view(), own);
    assert.equal(aiSetupDirty(view(), state), false);
    for (const action of [
      { type: "edit", mode: "own_key", field: "secret", value: "k" },
      { type: "edit", mode: "own_key", field: "profileId", value: "other" },
      { type: "choose", mode: "off" },
    ] as const)
      assert.equal(aiSetupDirty(view(), aiSetupReducer(state, action)), true);
  });

  it("still asks for the key", () => {
    const built = setupRequest(view(), initialAiSetup(view(), own));
    assert.ok(!built.ok);
    assert.ok(built.errors.secret);
  });

  it("leaves nothing chosen when that provider is no longer offered", () => {
    const plain = initialAiSetup(view());
    const gone = { ...own, provider: { id: "gone", label: "Gone" } };
    assert.deepEqual(initialAiSetup(view(), gone), plain);
    assert.deepEqual(
      initialAiSetup(view({ install: "cloud" }), local),
      initialAiSetup(view({ install: "cloud" })),
    );
  });

  it("changes nothing where AI is on", () => {
    const on = view({ mode: "local" });
    assert.deepEqual(initialAiSetup(on, own), initialAiSetup(on));
  });

  it("takes a late answer only while nothing is chosen or typed", () => {
    const late = { type: "kept", view: view(), kept: own } as const;
    const plain = initialAiSetup(view());
    assert.equal(aiSetupReducer(plain, late).chosen, "own_key");
    const picked = aiSetupReducer(plain, { type: "choose", mode: "local" });
    assert.equal(aiSetupReducer(picked, late), picked);
  });

  it("takes it away again, but never a typed key", () => {
    const gone = { type: "kept", view: view(), kept: null } as const;
    const filled = initialAiSetup(view(), own);
    assert.deepEqual(aiSetupReducer(filled, gone), initialAiSetup(view()));
    const typed = aiSetupReducer(filled, {
      type: "edit",
      mode: "own_key",
      field: "secret",
      value: "synthetic",
    });
    assert.equal(
      aiSetupReducer(typed, gone).drafts.own_key.secret,
      "synthetic",
    );
  });

  it("closes on Cancel, with nothing left unsaved", () => {
    const state = aiSetupReducer(initialAiSetup(view(), own), {
      type: "cancel",
      view: view(),
    });
    assert.equal(state.open, null);
    assert.equal(aiSetupDirty(view(), state), false);
  });
});

describe("a local model a restore left on without its token", () => {
  const on = view({
    mode: "local",
    status: { kind: "ready" } as AiSettingsView["status"],
    saved: { mode: "local", profile: local.provider, secret: null },
  });

  it("opens with its server chosen, and no token", () => {
    const state = initialAiSetup(on, local);
    assert.equal(state.chosen, "local");
    assert.equal(state.open, "local");
    assert.deepEqual(state.drafts.local, {
      profileId: "shed",
      secret: "",
      replacing: false,
    });
    assert.equal(aiSetupDirty(on, state), false);
  });

  it("can be saved with or without a new token", () => {
    const state = initialAiSetup(on, local);
    const request = { version: 4, mode: "local", profile_id: "shed" };
    assert.deepEqual(setupRequest(on, state), { ok: true, request });
    const typed = aiSetupReducer(state, {
      type: "edit",
      mode: "local",
      field: "secret",
      value: "synthetic",
    });
    assert.deepEqual(setupRequest(on, typed), {
      ok: true,
      request: { ...request, secret: "synthetic" },
    });
  });

  it("keeps a typed token when the answer comes late", () => {
    const opened = aiSetupReducer(initialAiSetup(on), {
      type: "choose",
      mode: "local",
    });
    const typed = aiSetupReducer(opened, {
      type: "edit",
      mode: "local",
      field: "secret",
      value: "synthetic",
    });
    const late = { type: "kept", view: on, kept: local } as const;
    assert.equal(aiSetupReducer(typed, late), typed);
    assert.equal(aiSetupReducer(initialAiSetup(on), late).open, "local");
  });

  it("leaves nothing open when that server is no longer offered", () => {
    const gone = { ...local, provider: { id: "gone", label: "Gone" } };
    assert.equal(initialAiSetup(on, gone).open, null);
  });
});
