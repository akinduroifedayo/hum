import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { roles } from "@hum/session";
import {
  barModules,
  copy,
  isFilterShortcut,
  type LaterFeature,
  laterVersionMessage,
  layoutFor,
  moduleMessage,
  modules,
  moduleTooltip,
  moreModules,
  navFor,
  railSlot,
  roleFromSearch,
  sheetFor,
  type SyncState,
  syncPill,
} from "../src/shell-model.ts";
import { assertNoBannedTerms, designMd } from "./glossary.ts";

const laterFeatures: LaterFeature[] = ["commandMenu", "manage"];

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
  it("keeps the design's order with Work orders and Assets built", () => {
    assert.deepEqual(
      modules.map((m) => [m.label, m.built]),
      [
        ["Work orders", true],
        ["PMs", false],
        ["Assets", true],
        ["Parts", false],
        ["Reports", false],
      ],
    );
  });

  it("tells a person an unbuilt module comes later, in the design's words", () => {
    const pms = modules[1];
    assert.ok(pms);
    assert.deepEqual(moduleTooltip(pms), {
      title: "PMs",
      badge: "Coming later",
      body: "PMs will be added in a later version. Sites, locations, assets, and people are ready now.",
    });
    assert.equal(moduleMessage(pms), "PMs will be added in a later version.");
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
  it("avoids every term DESIGN.md bans", () => {
    assertNoBannedTerms(onScreenStrings());
  });

  it("gives every control that is not built yet a message", () => {
    for (const feature of laterFeatures) {
      assert.match(
        laterVersionMessage(feature),
        /coming in a later version\.$/,
      );
    }
    assert.equal(
      laterVersionMessage("manage"),
      "The Manage menu is coming in a later version.",
    );
  });

  it("names the role and the site in the account menu", () => {
    assert.equal(
      copy.roleAtSite("Admin", "Dallas Plant 02"),
      "Admin · Dallas Plant 02",
    );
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
    // Compact: the rail goes inside whichever sheet is open, the flag list included.
    assert.equal(railSlot("compact"), "in-sheet");
    assert.equal(railSlot("wide"), "beside");
  });
});

describe("navigation", () => {
  it("draws the sidebar from 768px and the bottom bar below", () => {
    assert.equal(navFor(1440), "sidebar");
    assert.equal(navFor(768), "sidebar");
    assert.equal(navFor(767), "bar");
    assert.equal(navFor(390), "bar");
  });

  it("opens the time sheet export as the full-screen sheet below 768px and at 200% text, whatever the width", () => {
    assert.equal(sheetFor(1440, 16), false);
    assert.equal(sheetFor(768, 16), false);
    assert.equal(sheetFor(767, 16), true);
    // 200% text-only zoom: the viewport stays wide, the text doubles.
    assert.equal(sheetFor(1440, 32), true);
    assert.equal(sheetFor(768, 40), true);
    assert.equal(sheetFor(1440, 24), false);
    // The labour page reads it, not the width alone.
    const shell = readFileSync(
      new URL("../src/shell/Shell.tsx", import.meta.url),
      "utf8",
    );
    const labour = /<LabourSettingsPage[\s\S]*?\/>/.exec(shell)?.[0] ?? "";
    assert.ok(labour, "the labour page");
    assert.doesNotMatch(labour, /narrow=\{nav === "bar"\}/);
    assert.match(labour, /narrow=\{sheet\}/);
  });

  it("puts Work orders, PMs and Assets on the bar and the rest in More, in the sidebar's order", () => {
    assert.deepEqual(
      barModules.map((m) => m.label),
      ["Work orders", "PMs", "Assets"],
    );
    assert.deepEqual(
      [...barModules, ...moreModules].map((m) => m.id),
      modules.map((m) => m.id),
    );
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
