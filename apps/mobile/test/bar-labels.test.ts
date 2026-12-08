import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { nativeType } from "@hum/tokens";
import { barLabelLines, barLabels, barMaxScale } from "../src/shell/layout.ts";

const source = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

const between = (text: string, from: string, to: string) =>
  text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)));

describe("bar and toolbar labels at every text size (#263)", () => {
  it("cap each label on iOS in points and on Android at 1.3×", () => {
    const iosPoints = Object.fromEntries(
      Object.entries(barLabels).map(([label, { type }]) => [
        label,
        Math.round(
          barMaxScale("ios", label as keyof typeof barLabels) *
            nativeType.ios[type].size *
            1000,
        ) / 1000,
      ]),
    );
    assert.deepEqual(iosPoints, {
      pill: 15,
      siteChip: 16,
      scanTitle: 17,
      scanSite: 13,
      scanTool: 15,
    });
    assert.equal(barMaxScale("ios", "siteChip"), 1);
    for (const label of Object.keys(barLabels))
      assert.equal(
        barMaxScale("android", label as keyof typeof barLabels),
        1.3,
        label,
      );
  });

  it("keep one line, so no label breaks mid-word, at its cap", () => {
    assert.equal(barLabelLines, 1);
    const barText = between(
      source("../src/shell/parts.tsx"),
      "export function BarText(",
      "\n}\n",
    );
    assert.match(
      barText,
      /lines=\{\{ normal: barLabelLines, large: barLabelLines \}\}/,
    );
    assert.match(barText, /maxScale=\{barMaxScale\(platform, label\)\}/);
  });

  it("draw every scanner bar and tool label through BarText, with its full label on long press", () => {
    const scan = source("../src/labels/ScanScreen.tsx");
    const topBar = between(scan, "function ScannerBar(", "function Sheet(");
    const tools = between(scan, "styles.bottom", "</View>");
    for (const bar of [topBar, tools]) assert.doesNotMatch(bar, /<HumText/);
    assert.match(topBar, /<BarText label="scanTitle"/);
    assert.match(topBar, /<BarText label="scanSite"/);
    assert.match(topBar, /accessibilityLabel=\{spokenText\(title\)\}/);
    assert.match(topBar, /accessibilityShowsLargeContentViewer=\{ios\}/);
    assert.match(
      topBar,
      /onLongPress=\{showFullLabel\?\.bind\(null, title\)\}/,
    );
    assert.equal(tools.match(/<BarText label="scanTool"/g)?.length, 2);
    assert.equal(tools.match(/largeContentTitle=\{ios \?/g)?.length, 2);
    assert.equal(
      tools.match(/onLongPress=\{showFullLabel\?\.bind/g)?.length,
      2,
    );
  });

  it("let a tool grow to its label, and the viewfinder shrink to its room instead of reaching into the bar", () => {
    const scan = source("../src/labels/ScanScreen.tsx");
    const thumb = between(scan, "  thumb: {", "},");
    assert.match(thumb, /minWidth: 72/);
    assert.doesNotMatch(thumb, /\bwidth:/);
    assert.match(
      scan,
      /reticle: \{ flexShrink: 1, height: 236, maxWidth: 236, aspectRatio: 1 \}/,
    );
  });

  it("cap the shell site chip, with its code on long press", () => {
    const chip = between(
      source("../src/shell/PhoneShell.tsx"),
      "label={header.siteChip(site.name)}",
      "</Press>",
    );
    assert.match(chip, /<BarText\s+label="siteChip"/);
    assert.match(
      chip,
      /onLongPress=\{showFullLabel\?\.bind\(null, site\.code\)\}/,
    );
    assert.match(chip, /largeContentTitle=\{platform === "ios" \? site\.code/);
  });
});
