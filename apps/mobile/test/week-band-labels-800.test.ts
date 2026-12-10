import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nativeType } from "@hum/tokens";
import { largeTextScale } from "../src/shell/layout.ts";
import type { SyncState } from "../src/shell/sync.ts";
import { type Drawn, mount } from "./render-bar.ts";
import { advance, frame } from "./yoga-style.ts";

// #800: the locked week's band on phones, rendered as shipped and laid out
// by Yoga with WeekParts' own stylesheet. DESIGN.md Draft week and locked
// week › Phone: three rows, label left and mono value right; when they
// don't both fit, the value goes below its label. #676: a word never
// splits mid-word.

const COPY = {
  compliance: "Schedule compliance",
  breakIn: "Break-in work",
  baseline: "Baseline",
  changes: "Schedule changes",
};
const LABELS = [COPY.compliance, COPY.breakIn, COPY.baseline];
const SYNCED: SyncState = { kind: "synced" } as SyncState;

/** The band from the #505 capture: Priya's locked week. */
const band = (baseline: string) => ({
  compliance: { kind: "ratio", value: "0%", qualifier: "0 of 3 done" },
  breakIn: {
    value: "1 · 2 h",
    qualifier: "done outside the baseline",
    zero: false,
  },
  baseline,
});
const LONG = "Baseline 2 · Locked Wed 9 Dec 22:32 by Priya Nair";
const SHORT = "Baseline 2";

function draw(width: number, fontScale: number, baseline: string): Drawn {
  const world = { platform: "ios" as const, fontScale, width, sync: SYNCED };
  const drawn = mount(world, "work-orders/WeekParts.tsx", "WeekBandGroup", {
    weekCopy: COPY,
    t: (key: string) => key,
  }).show(() => ({ band: band(baseline), onOpenChanges: () => {} }));
  return drawn.at(-1) as Drawn;
}

const said = (p: Drawn["parts"][number]) => [p.props.children].flat().join("");
const textOf = (d: Drawn, words: string) => {
  const found = d.parts.filter(
    (p) => p.type === "HumText" && said(p) === words,
  );
  assert.equal(found.length, 1, `one HumText "${words}"`);
  return found[0] as Drawn["parts"][number];
};

/** The widest word of `words` in body type at `scale`, in points. */
const widestWord = (words: string, scale: number) =>
  Math.max(
    ...words
      .split(/\s+/)
      .map(
        (w) =>
          [...w].reduce((s, g) => s + advance(g), 0) *
          nativeType.ios.body.size *
          scale,
      ),
  );

// The group spans the agenda: an iPhone SE, an iPhone 17 and a Pro Max,
// less the screen's 16pt margins.
const WIDTHS = [375 - 32, 402 - 32, 440 - 32];
const SCALES = [0.82, 1, 1.18, 1.35, largeTextScale, 2];

describe("the locked band's labels on phones (#800)", () => {
  it("never splits a label inside a word, at any width or text size", () => {
    const split: string[] = [];
    for (const width of WIDTHS)
      for (const scale of SCALES)
        for (const baseline of [LONG, SHORT]) {
          const d = draw(width, scale, baseline);
          for (const label of LABELS) {
            const box = frame(textOf(d, label).node);
            if (box.width + 0.5 < widestWord(label, scale))
              split.push(`${label} at ${width}pt ×${scale}: ${box.width}pt`);
          }
        }
    assert.deepEqual(split, []);
  });

  it("puts a value that doesn't fit beside its label on its own line below", () => {
    for (const width of WIDTHS)
      for (const scale of [1, 1.18]) {
        const d = draw(width, scale, LONG);
        const label = frame(textOf(d, COPY.baseline).node);
        const value = frame(textOf(d, LONG).node);
        assert.ok(
          value.y >= label.y + label.height - 0.5,
          `${width}pt ×${scale}: value at y=${value.y}, label ends ${label.y + label.height}`,
        );
      }
  });

  it("keeps a value that fits on the label's line, at the right edge", () => {
    for (const width of WIDTHS) {
      const d = draw(width, 1, SHORT);
      const label = frame(textOf(d, COPY.baseline).node);
      const value = frame(textOf(d, SHORT).node);
      assert.ok(value.y < label.y + label.height, `${width}pt: same line`);
      assert.ok(value.x > label.x + label.width, `${width}pt: right of label`);
    }
  });

  it("puts every value below its label at large text sizes", () => {
    for (const width of WIDTHS)
      for (const scale of [largeTextScale, 2]) {
        const d = draw(width, scale, SHORT);
        for (const [label, value] of [
          [COPY.compliance, "0%"],
          [COPY.baseline, SHORT],
        ] as const) {
          const l = frame(textOf(d, label).node);
          const v = frame(textOf(d, value).node);
          assert.ok(v.y >= l.y + l.height - 0.5, `${label} ×${scale}`);
        }
      }
  });
});
