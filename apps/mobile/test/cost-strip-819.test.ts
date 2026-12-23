import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  displayTitleCap,
  nativeTextStyle,
  nativeTitleMaxScale,
  nativeType,
} from "@hum/tokens";
import { costReadout } from "../src/cost/model.ts";
import {
  STRIP_SKELETON_DELAY_MS,
  stripCellsOf,
  stripColumnsOf,
  stripLoadingLook,
} from "../src/cost/strip.ts";
import { largeTextScale } from "../src/shell/layout.ts";

const kind = (amount: string, lines: number) => ({ amount, lines });
const cost = {
  currency: "GBP",
  labour: { ms: 7_200_000, lines: 2, amount: "80.00" },
  parts: kind("0.00", 0),
  services: kind("0.00", 0),
  other: kind("20.00", 1),
  total: "100.00",
  excludes_labour: false,
};

describe("strip columns (#819)", () => {
  const short = ["GBP 80.00", "GBP 0.00", "GBP 0.00", "GBP 20.00"];
  it("is 2 × 2 at the normal text size", () => {
    assert.equal(
      stripColumnsOf({ fontScale: 1, windowWidth: 360, amounts: short }),
      2,
    );
  });
  it("is one column at large text sizes", () => {
    assert.equal(
      stripColumnsOf({
        fontScale: largeTextScale,
        windowWidth: 1024,
        amounts: short,
      }),
      1,
    );
  });
  it("goes to one column before a long amount would truncate at 360", () => {
    const long = [...short, "GBP 1,234,567.89"];
    assert.equal(
      stripColumnsOf({ fontScale: 1, windowWidth: 360, amounts: long }),
      1,
    );
    assert.equal(
      stripColumnsOf({ fontScale: 1, windowWidth: 800, amounts: long }),
      2,
    );
  });
});

describe("strip cells (#819)", () => {
  it("always draws four cells in a fixed order, zero kinds kept", () => {
    const cells = stripCellsOf(costReadout(cost, true), true);
    assert.deepEqual(
      cells.map((c) => [c.kind, c.zero, c.hidden, c.filters]),
      [
        ["labour", false, false, true],
        ["parts", true, false, false],
        ["services", true, false, false],
        ["other", false, false, true],
      ],
    );
  });
  it("keeps a `Not shown` labour cell that never filters", () => {
    const cells = stripCellsOf(costReadout(cost, false), true);
    assert.equal(cells.length, 4);
    assert.equal(cells[0]?.kind, "labour");
    assert.equal(cells[0]?.hidden, true);
    assert.equal(cells[0]?.zero, false);
    assert.equal(cells[0]?.filters, false);
  });
  it("keeps all four cells at zero for `No cost yet`", () => {
    const none = costReadout(
      {
        ...cost,
        labour: { ms: 0, lines: 0, amount: "0.00" },
        other: kind("0.00", 0),
        total: "0.00",
      },
      true,
    );
    const cells = stripCellsOf(none, true);
    assert.equal(cells.length, 4);
    assert.ok(cells.every((c) => c.zero && !c.hidden));
  });
  it("asset cells (no ledger) are static", () => {
    const cells = stripCellsOf(costReadout(cost, true), false);
    assert.ok(cells.every((c) => !c.filters));
  });
});

describe("strip loading (#819 States table)", () => {
  it("shows nothing before 300ms, then the skeleton", () => {
    assert.equal(STRIP_SKELETON_DELAY_MS, 300);
    assert.equal(
      stripLoadingLook({
        online: true,
        elapsedMs: 299,
        hasEarlierAnswer: false,
      }),
      "nothing",
    );
    assert.equal(
      stripLoadingLook({
        online: true,
        elapsedMs: 300,
        hasEarlierAnswer: false,
      }),
      "skeleton",
    );
    // No long-wait loader on the phone yet: the skeleton stays past 2s.
    assert.equal(
      stripLoadingLook({
        online: true,
        elapsedMs: 5000,
        hasEarlierAnswer: false,
      }),
      "skeleton",
    );
  });
  it("a refresh keeps the earlier answer for the same scope", () => {
    for (const elapsedMs of [0, 300, 5000])
      assert.equal(
        stripLoadingLook({ online: true, elapsedMs, hasEarlierAnswer: true }),
        "earlier",
      );
  });
  it("offline wins over an earlier answer: never an old total", () => {
    assert.equal(
      stripLoadingLook({ online: false, elapsedMs: 0, hasEarlierAnswer: true }),
      "offline",
    );
  });
});

describe("strip view (#819)", () => {
  const source = readFileSync(
    new URL("../src/cost/CostReadout.tsx", import.meta.url),
    "utf8",
  );
  it("sizes the total 30pt iOS / 30sp Android, mono and capped at 40", () => {
    for (const platform of ["ios", "android"] as const) {
      assert.equal(nativeType[platform]["readout-total"].size, 30, platform);
      assert.equal(
        nativeTextStyle(platform, "readout-total").fontSize,
        30,
        platform,
      );
      assert.equal(
        nativeTitleMaxScale(platform, "readout-total"),
        displayTitleCap / 30,
        platform,
      );
    }
  });
  // Mono today; the new look (#1345) keeps mono for IDs and lines up amounts
  // with tabular figures.
  it("draws the total and its loading dash in the readout-total role", () => {
    const totals = [
      ...source.matchAll(
        /<HumText\s+type="readout-total"\s+mono=\{!next\}\s+tabular=\{next\}\s+color=/g,
      ),
    ];
    assert.equal(totals.length, 2);
    assert.match(
      source,
      /<HumText\s+type="readout-total"\s+mono=\{!next\}\s+tabular=\{next\}\s+color=\{colors\.textPrimary\}\s*>\s*\{`\$\{readout\.currency\} \$\{readout\.total\}`\}/,
    );
    assert.doesNotMatch(source, /type="large-title"/);
  });
  it("draws one inset group with hairlines, not bordered tiles", () => {
    assert.match(source, /<StripGroup\b/);
    assert.doesNotMatch(source, /width: "48%"/);
    assert.doesNotMatch(source, /borderWidth: on \? 2 : 1/);
    assert.match(source, /borderWidth: StyleSheet\.hairlineWidth/);
  });
  it("keeps the filter toggle with its selected state and a 48 target", () => {
    assert.match(source, /state=\{\{ selected: on \}\}/);
    assert.match(source, /minHeight: 48/);
    assert.match(source, /borderWidth: 2,/);
  });
  it("draws a zero amount in secondary ink", () => {
    assert.match(
      source,
      /color=\{cell\.zero \? colors\.textSecondary : colors\.textPrimary\}/,
    );
  });
  it("keeps the earlier answer only for the same scope and api", () => {
    assert.match(
      source,
      /hasEarlierAnswer: kept\.api === api && kept\.answer\.key === key/,
    );
  });
});

describe("a failed cost refresh hides stale money", () => {
  const source = readFileSync(
    new URL("../src/cost/CostReadout.tsx", import.meta.url),
    "utf8",
  );
  const failed = source.slice(
    source.indexOf('if (state.status === "failed")'),
    source.indexOf("const { readout, lines } = state;"),
  );

  it("draws the error in the strip's place, with no total and no cells", () => {
    assert.match(failed, /LoadFailedNote/);
    assert.doesNotMatch(failed, /readout-total|StripGroup|shareBar/);
  });

  it("never swaps a kept earlier answer in for a failure", () => {
    assert.match(source, /state\.status === "loading" &&\s*kept &&/);
  });
});
