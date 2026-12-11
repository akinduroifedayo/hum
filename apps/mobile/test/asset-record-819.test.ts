import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  assetDetailsOrder,
  assetPageOrder,
  levelHeaderOf,
} from "../src/locations/record-page.ts";

// #819: the phone asset record reads nameplate, exception notes, the cost
// strip, the Details | Activity control, then the body; Details leads with
// the work lists. #886 item 3: no parent line above the ID on Android.

const source = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

describe("a level's title block (#886 item 3)", () => {
  const level = (
    platform: "ios" | "android",
    kind: "asset" | "location",
    meta: string,
  ) =>
    levelHeaderOf({
      platform,
      kind,
      parentName: "Dallas Plant 02",
      code: "PKG-1",
      meta,
    });

  it("draws the code alone on the ID line on both phones", () => {
    for (const platform of ["ios", "android"] as const)
      for (const kind of ["asset", "location"] as const)
        assert.equal(level(platform, kind, "x").idLine, "PKG-1");
    assert.equal(
      levelHeaderOf({
        platform: "android",
        kind: "asset",
        parentName: null,
        code: null,
        meta: "",
      }).idLine,
      null,
    );
  });

  it("Android: a location's parent starts its facts line", () => {
    assert.deepEqual(level("android", "location", "3 assets"), {
      idLine: "PKG-1",
      facts: "Dallas Plant 02 · 3 assets",
    });
  });

  it("Android: an asset's facts stay its type; its path ends with the parent", () => {
    assert.equal(level("android", "asset", "Pump").facts, "Pump");
    assert.equal(level("android", "asset", "").facts, "");
  });

  it("iOS: facts unchanged, the parent stays in the back link", () => {
    assert.equal(level("ios", "location", "3 assets").facts, "3 assets");
    assert.equal(level("ios", "asset", "Pump").facts, "Pump");
  });

  it("LevelTitle draws nothing above the ID line", () => {
    const tab = source("locations/AssetsTab.tsx");
    const title = tab.slice(
      tab.indexOf("function LevelTitle("),
      tab.indexOf("function SearchBox("),
    );
    assert.match(title, /levelHeaderOf\(/);
    assert.match(
      title,
      /<View style=\{\[styles\.header, styles\.titleBlock\]\}>\s*\{idLine\}/,
    );
    assert.doesNotMatch(title, /\{back\}/);
  });
});

describe("the asset record's order (#819)", () => {
  it("puts the strip right after the exception notes, with no lead slot", () => {
    assert.deepEqual(
      [...assetPageOrder],
      ["nameplate", "exceptions", "strip", "tabs", "body"],
    );
  });

  it("leads Details with Open work and Work history, then the specification", () => {
    assert.deepEqual(
      [...assetDetailsOrder],
      ["work", "specification", "flags", "labels"],
    );
  });

  it("the screen maps both tables and fills each part", () => {
    const tab = source("locations/AssetsTab.tsx");
    assert.match(tab, /assetPageOrder\.map\(\(part\) =>/);
    assert.match(tab, /assetDetailsOrder\.map\(\(part\) =>/);
    assert.match(tab, /strip: assetCost\?\.\(asset\.id\) \?\? null,/);
    assert.match(tab, /work: assetWork\?\.\(asset\.id\),/);
    assert.match(tab, /flags: assetFlags\?\.\(asset\.id\),/);
    // Not built: Report a problem waits on the product lead.
    assert.doesNotMatch(tab, /reportProblem|Report a problem/);
  });

  it("PhoneShell fills the work lists apart from downtime and flags", () => {
    const shell = source("shell/PhoneShell.tsx");
    const work = shell.slice(
      shell.indexOf("assetWork={"),
      shell.indexOf("assetFlags={"),
    );
    assert.match(work, /<AssetWorkSection\b/);
    const flags = shell.slice(shell.indexOf("assetFlags={"));
    const end = flags.indexOf("onFlagQuery=");
    assert.match(flags.slice(0, end), /<PhoneAssetDowntime\b/);
    assert.match(flags.slice(0, end), /<AssetFlags\b/);
    assert.doesNotMatch(flags.slice(0, end), /<AssetWorkSection\b/);
  });
});

describe("Details: criticality is a row, not a leading note (#819, X9)", () => {
  const details = source("assets/AssetDetails.tsx");

  it("draws no Note and no cost roll-up", () => {
    assert.doesNotMatch(details, /<Note\b/);
    assert.doesNotMatch(details, /\bcost\b/);
  });

  it("says unscored on the criticality row and keeps Score criticality under it", () => {
    assert.match(
      details,
      /unscored \? criticalityCopy\.unscoredBody\(asset\.name\) : null/,
    );
    assert.match(
      details,
      /label=\{criticalityCopy\.criticality\}\s+detail=\{critDetail \|\| undefined\}\s+onPress=\{onScore\}/,
    );
    assert.match(
      details,
      /<\/Section>\s*\{unscored && onScore \?[\s\S]*?<SecondaryAction\s+label=\{criticalityCopy\.scoreCriticality\}/,
    );
  });
});
