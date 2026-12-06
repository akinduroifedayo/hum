import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { roles } from "@hum/session";
import {
  copy,
  isFilterShortcut,
  type LaterFeature,
  laterVersionMessage,
  layoutFor,
  middleTruncate,
  moduleMessage,
  modules,
  moduleTooltip,
  navFolds,
  navSplit,
  railSlot,
  roleFromSearch,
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

describe("narrow tab bar", () => {
  const cells = (ids: string[], current: string) =>
    ids.map((id) => ({ id, current: id === current }));
  const ids = (items: readonly { id: string }[]) => items.map((i) => i.id);

  it("keeps up to four destinations as cells with no More", () => {
    const split = navSplit(cells(["a", "b", "c", "d"], "d"));
    assert.deepEqual(ids(split.shown), ["a", "b", "c", "d"]);
    assert.deepEqual(split.more, []);
    assert.equal(split.moreCurrent, false);
  });

  it("keeps the first three and lists the rest in order under More", () => {
    const split = navSplit(
      cells(
        ["wo", "pms", "assets", "parts", "reports", "inbox", "manage"],
        "wo",
      ),
    );
    assert.deepEqual(ids(split.shown), ["wo", "pms", "assets"]);
    assert.deepEqual(ids(split.more), ["parts", "reports", "inbox", "manage"]);
    assert.equal(split.moreCurrent, false);
  });

  it("gives More the current pill when the current destination is inside it", () => {
    const split = navSplit(
      cells(["wo", "pms", "assets", "parts", "manage"], "manage"),
    );
    assert.equal(split.moreCurrent, true);
  });
});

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

describe("navFolds (DESIGN.md › Layout › Web narrow)", () => {
  it("folds past four items on web narrow", () => {
    assert.equal(navFolds(390, 4), false);
    assert.equal(navFolds(390, 5), true);
    assert.equal(navFolds(767, 7), true);
  });

  it("folds at compact only when the items don't fit as 64 px cells", () => {
    assert.equal(navFolds(800, 7), false);
    assert.equal(navFolds(768, 11), false);
    assert.equal(navFolds(768, 12), true);
  });

  it("never folds once the nav sits in the top bar", () => {
    assert.equal(navFolds(1024, 30), false);
    assert.equal(navFolds(1440, 7), false);
  });
});

describe("middleTruncate", () => {
  it("leaves short names alone", () => {
    assert.equal(middleTruncate("Line 3", 22), "Line 3");
  });

  it("keeps both ends of a long name", () => {
    const out = middleTruncate("Packaging hall · Line 3 · Case erector", 22);
    assert.ok([...out].length <= 22);
    assert.ok(out.startsWith("Packaging"));
    assert.ok(out.endsWith("erector"));
    assert.ok(out.includes("…"));
  });
});
