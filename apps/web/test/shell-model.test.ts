import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { roles } from "@hum/session";
import {
  copy,
  isFilterShortcut,
  type LaterFeature,
  laterVersionMessage,
  layoutFor,
  moduleMessage,
  modules,
  moduleTooltip,
  roleFromSearch,
  type SyncState,
  syncPill,
} from "../src/shell-model.ts";

const designMd = readFileSync(
  new URL("../../../DESIGN.md", import.meta.url),
  "utf8",
);

const laterFeatures: LaterFeature[] = [
  "newAsset",
  "addLocation",
  "commandMenu",
  "siteSwitcher",
  "account",
  "manage",
  "conflictInbox",
];

const syncStates: SyncState[] = [
  { kind: "saved_on_device" },
  { kind: "queued", count: 3 },
  { kind: "uploading", done: 2, total: 3 },
  { kind: "synced" },
  { kind: "needs_review", count: 1 },
];

function onScreenStrings(): string[] {
  const fromCopy = Object.values(copy).flatMap((v) => {
    if (typeof v === "function") {
      return [(v as (...args: unknown[]) => string)("Sample", 2)];
    }
    return typeof v === "string" ? [v] : [...v];
  });
  return [
    ...fromCopy,
    copy.emptyBody("Dallas Plant 02"),
    copy.noResults("pump-99"),
    ...modules.flatMap((m) => {
      const t = moduleTooltip(m);
      return [t.title, t.badge ?? "", t.body ?? "", moduleMessage(m) ?? ""];
    }),
    ...laterFeatures.map(laterVersionMessage),
    ...syncStates.map((s) => syncPill(s).text),
    syncPill({ kind: "needs_review", count: 2 }).text,
  ];
}

describe("dock modules", () => {
  it("keeps the design's order with only Assets built", () => {
    assert.deepEqual(
      modules.map((m) => [m.label, m.built]),
      [
        ["Work orders", false],
        ["PMs", false],
        ["Assets", true],
        ["Parts", false],
        ["Reports", false],
      ],
    );
  });

  it("tells a person an unbuilt module comes later, in the design's words", () => {
    const workOrders = modules[0];
    assert.ok(workOrders);
    assert.deepEqual(moduleTooltip(workOrders), {
      title: "Work orders",
      badge: "Coming later",
      body: "Work orders will be added in a later version. Sites, locations, assets, and people are ready now.",
    });
    assert.equal(
      moduleMessage(workOrders),
      "Work orders will be added in a later version.",
    );
  });

  it("names a built module without a badge and shows no message", () => {
    const assets = modules.find((m) => m.id === "assets");
    assert.ok(assets);
    assert.deepEqual(moduleTooltip(assets), { title: "Assets" });
    assert.equal(moduleMessage(assets), null);
  });
});

describe("sync pill", () => {
  it("reads each of the five sync states", () => {
    assert.deepEqual(syncStates.map(syncPill), [
      { text: "Saved on device", tone: "amber" },
      { text: "Queued · 3", tone: "amber" },
      { text: "Uploading · 2 of 3", tone: "focus" },
      { text: "Synced", tone: "clear" },
      { text: "1 needs review", tone: "redline" },
    ]);
    assert.equal(
      syncPill({ kind: "needs_review", count: 2 }).text,
      "2 need review",
    );
  });

  it("uses the glossary's five sync state names", () => {
    const line = designMd
      .split("\n")
      .find((l) => l.includes("**Sync states:**"));
    assert.ok(line, "Sync states line missing from DESIGN.md");
    const names = [...line.matchAll(/\*\*([^*]+)\*\*/g)]
      .map((m) => m[1] ?? "")
      .filter((n) => n !== "Sync states:");
    assert.deepEqual(names, [
      "Saved on device",
      "Queued",
      "Uploading",
      "Synced",
      "Needs review",
    ]);
    syncStates.forEach((state, i) => {
      assert.match(
        syncPill(state).text.toLowerCase(),
        new RegExp(names[i]?.toLowerCase() ?? "^$"),
      );
    });
  });
});

describe("shell copy", () => {
  const banned = [
    "Equipment",
    "Job",
    "ticket",
    "task",
    "Blocked",
    "Gated",
    "Supplier",
    "Requisition",
    "BOM",
    "Labor",
    "Tech",
    "Owner",
    "stockroom",
    "warehouse",
  ];

  it("avoids every term DESIGN.md bans", () => {
    for (const text of onScreenStrings()) {
      for (const term of banned) {
        assert.doesNotMatch(
          text,
          new RegExp(`\\b${term}s?\\b`, "i"),
          `"${text}" uses "${term}"`,
        );
      }
    }
  });

  it("gives every control that is not built yet a message", () => {
    for (const feature of laterFeatures) {
      assert.match(
        laterVersionMessage(feature),
        /coming in a later version\.$/,
      );
    }
    assert.equal(
      laterVersionMessage("newAsset"),
      "Adding assets is coming in a later version.",
    );
    assert.equal(
      laterVersionMessage("manage"),
      "The Manage menu is coming in a later version.",
    );
    assert.equal(
      laterVersionMessage("account"),
      "Your account is coming in a later version.",
    );
  });

  it("names the site in the empty work sheet and the search query when nothing matches", () => {
    assert.equal(
      copy.emptyBody("Dallas Plant 02"),
      "Build your location and asset tree for Dallas Plant 02 to print QR labels and record every change in the audit trail.",
    );
    assert.equal(
      copy.emptyBodyReadOnly("Dallas Plant 02"),
      "No assets have been added to Dallas Plant 02 yet.",
    );
    assert.equal(copy.noResults("pump-99"), 'No results for "pump-99"');
    assert.equal(copy.assetCount(0), "0 assets");
    assert.equal(copy.assetCount(1), "1 asset");
  });

  it("shows an empty rail value as the design's em dash", () => {
    assert.equal(copy.emptyValue, "\u2014");
  });
});

describe("layout", () => {
  it("is wide from 1280px and compact below", () => {
    assert.equal(layoutFor(1440), "wide");
    assert.equal(layoutFor(1280), "wide");
    assert.equal(layoutFor(1279), "compact");
    assert.equal(layoutFor(768), "compact");
  });
});

describe("development role switch", () => {
  it("reads any built-in role in development", () => {
    for (const role of roles) {
      const search = `?${new URLSearchParams({ role })}`;
      assert.equal(roleFromSearch(search, true), role);
    }
  });

  it("ignores the query in production and unknown roles", () => {
    assert.equal(roleFromSearch("?role=Technician", false), null);
    assert.equal(roleFromSearch("?role=Guest", true), null);
    assert.equal(roleFromSearch("", true), null);
  });
});

describe("filter shortcut", () => {
  const el = (tagName: string, isContentEditable = false) => ({
    tagName,
    isContentEditable,
  });

  it("jumps to the filter on / unless a text field has focus", () => {
    assert.equal(isFilterShortcut("/", el("BUTTON")), true);
    assert.equal(isFilterShortcut("/", el("BODY")), true);
    assert.equal(isFilterShortcut("/", null), true);
    assert.equal(isFilterShortcut("/", el("INPUT")), false);
    assert.equal(isFilterShortcut("/", el("DIV", true)), false);
    assert.equal(isFilterShortcut("k", el("BODY")), false);
  });
});
