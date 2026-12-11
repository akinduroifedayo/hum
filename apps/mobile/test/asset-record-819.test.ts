import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  assetDetailsOrder,
  assetLeadOf,
  assetPageOrder,
  assetWorkLook,
  levelHeaderOf,
} from "../src/locations/record-page.ts";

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
  it("puts the lead slot after the exception notes and before the strip", () => {
    assert.deepEqual(
      [...assetPageOrder],
      ["nameplate", "exceptions", "lead", "strip", "tabs", "body"],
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

describe("the asset's work lists when empty (#819 States table)", () => {
  it("neither open work nor history: one empty line", () => {
    assert.deepEqual(assetWorkLook({ open: [], history: [] }), {
      kind: "empty",
    });
  });
  it("open work only: both lists", () => {
    assert.deepEqual(assetWorkLook({ open: ["WO-1"], history: [] }), {
      kind: "lists",
      open: ["WO-1"],
      history: [],
    });
  });
  it("history only: both lists", () => {
    assert.deepEqual(assetWorkLook({ open: [], history: ["WO-2"] }), {
      kind: "lists",
      open: [],
      history: ["WO-2"],
    });
  });
  it("AssetWorkSection draws the one line in place of both lists", () => {
    const screen = source("work-orders/WorkOrdersScreen.tsx");
    const section = screen.slice(
      screen.indexOf("export function AssetWorkSection("),
      screen.indexOf("function Empty("),
    );
    assert.match(
      section,
      /if \(look\.kind === "empty"\)\s*return \(\s*<View[^>]*>\s*<Empty text=\{words\.noAssetWork\} \/>\s*<\/View>/,
    );
    assert.match(section, /<Empty text=\{words\.noOpenWork\} \/>/);
    assert.match(section, /<Empty text=\{words\.noWorkHistory\} \/>/);
  });
  it("says `No work on this asset yet`", async () => {
    const { workOrderCopy } = await import("../src/work-orders/copy.ts");
    assert.equal(workOrderCopy.noAssetWork, "No work on this asset yet");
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

describe("the asset lead slot: Report a problem (#819, product lead ruling 2)", () => {
  const lead = (rolesAtAssetSite: string[], guest = false, retired = false) =>
    assetLeadOf({ guest, rolesAtAssetSite, retired });

  it("shows for a Requester at the asset's site", () => {
    assert.equal(lead(["Requester"]), "reportProblem");
  });

  it("hides for a person without the request role there", () => {
    assert.equal(lead([]), null);
    for (const role of ["Viewer", "Technician", "Planner", "Admin"])
      assert.equal(lead([role]), null, role);
  });

  it("hides for a guest, whatever the roles say", () => {
    assert.equal(lead(["Requester"], true), null);
  });

  it("hides for a Requester only at another site", () => {
    const rolesAt: Record<string, string[]> = {
      "SITE-A": ["Requester"],
      "SITE-B": ["Technician"],
    };
    assert.equal(lead(rolesAt["SITE-B"] ?? []), null);
  });

  it("hides on a retired asset, which takes no request", () => {
    assert.equal(lead(["Requester"], false, true), null);
  });

  it("the screen draws one primary from the existing title key, only when the rule says so", () => {
    const tab = source("locations/AssetsTab.tsx");
    const part = tab.slice(
      tab.indexOf("lead:"),
      tab.indexOf("strip: assetCost"),
    );
    assert.match(part, /assetLeadOf\(/);
    assert.match(part, /retired: asset\.state === "retired"/);
    assert.match(
      part,
      /<PrimaryButton\s+label=\{t\("mobile\.requests\.report\.title"\)\}\s+onPress=\{\(\) => reportProblem\.open\(asset\.id\)\}/,
    );
    assert.equal(part.match(/<PrimaryButton\b/g)?.length, 1);
  });

  it("PhoneShell passes the site's roles and SignedIn opens the report sheet for the asset's own site", () => {
    const shell = source("shell/PhoneShell.tsx");
    assert.match(
      shell,
      /guest: guest !== undefined,\s+rolesAtAssetSite: held,\s+open: onReportProblem,/,
    );
    const signedIn = source("SignedIn.tsx");
    const open = signedIn.slice(signedIn.indexOf("onReportProblem={"));
    assert.match(
      open,
      /reportFromPhone\(\{ kind: "asset", id \}\)[\s\S]*?report\?\.siteId === currentSite\(session\)\.id[\s\S]*?setLabelScreen\(\{ kind: "report", id: newDeviceId\(\), report \}\)/,
    );
  });
});
