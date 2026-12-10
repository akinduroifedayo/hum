import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nativeType } from "@hum/tokens";
import { largeTextScale } from "../src/shell/layout.ts";
import type { SyncState } from "../src/shell/sync.ts";
import { type Drawn, mount } from "./render-bar.ts";
import { advance, flat, frame, type Style } from "./yoga-style.ts";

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
const band = (
  baseline: string,
  breakInQualifier = "done outside the baseline",
) => ({
  compliance: { kind: "ratio", value: "0%", qualifier: "0 of 3 done" },
  breakIn: { value: "1 · 2 h", qualifier: breakInQualifier, zero: false },
  baseline,
});
/** A break-in caption too long to sit beside its label at standard text. */
const LONG_BREAK_IN =
  "done outside the baseline, across Crew A, Crew B and the night shift";
const LONG = "Baseline 2 · Locked Wed 9 Dec 22:32 by Priya Nair";
const SHORT = "Baseline 2";
/** Beside its label at 100% on an iPhone 17, under it at 135%. */
const MID = "Baseline 2 · Locked Wed 9 Dec";

function draw(
  width: number,
  fontScale: number,
  baseline: string,
  breakInQualifier?: string,
): Drawn {
  const world = { platform: "ios" as const, fontScale, width, sync: SYNCED };
  const drawn = mount(world, "work-orders/WeekParts.tsx", "WeekBandGroup", {
    weekCopy: COPY,
    t: (key: string) => key,
  }).show(() => ({
    band: band(baseline, breakInQualifier),
    onOpenChanges: () => {},
  }));
  return drawn.at(-1) as Drawn;
}

/** One band kept on screen while the text size or its words change. */
function kept(width: number, fontScale: number) {
  const world = { platform: "ios" as const, fontScale, width, sync: SYNCED };
  const m = mount(world, "work-orders/WeekParts.tsx", "WeekBandGroup", {
    weekCopy: COPY,
    t: (key: string) => key,
  });
  return (
    baseline: string,
    scale = world.fontScale,
    across = world.width,
  ): Drawn[] => {
    world.fontScale = scale;
    world.width = across;
    return m.show(() => ({
      band: band(baseline),
      onOpenChanges: () => {},
    }));
  };
}

const said = (p: Drawn["parts"][number]) => [p.props.children].flat().join("");
const alignOf = (p: Drawn["parts"][number]) =>
  flat(...([p.props.style].flat() as Style[])).textAlign ?? "auto";
/** Whether `words` show in `d`: false while their box is see-through. */
const shown = (d: Drawn, words: string) => {
  const node = textOf(d, words).node;
  const box = d.parts.find((p) => p.kids.includes(node));
  return (
    Number(flat(...([box?.props.style].flat() as Style[])).opacity ?? 1) > 0
  );
};
/** Where `words` sit against the Baseline label in `d`. */
const placed = (d: Drawn, words: string) => {
  const l = frame(textOf(d, COPY.baseline).node);
  const part = textOf(d, words);
  const v = frame(part.node);
  return {
    below: v.y >= l.y + l.height - 0.5,
    atLabel: Math.abs(v.x - l.x) < 0.5,
    align: alignOf(part),
  };
};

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

  // Ink's #800 call: one reflow at every size. A value that doesn't fit
  // goes under its label at the label's left edge (after the icon) and
  // reads left-aligned; it never floats at the right edge.
  it("starts a wrapped value at its label's left edge, after the icon", () => {
    const align = (p: Drawn["parts"][number]) =>
      flat(...([p.props.style].flat() as Style[])).textAlign ?? "auto";
    for (const width of WIDTHS)
      for (const scale of [1, 1.18, largeTextScale, 2]) {
        const d = draw(width, scale, LONG, LONG_BREAK_IN);
        for (const [label, parts] of [
          [COPY.baseline, [LONG]],
          [COPY.breakIn, ["1 · 2 h", LONG_BREAK_IN]],
        ] as const) {
          const l = frame(textOf(d, label).node);
          for (const words of parts) {
            const part = textOf(d, words);
            const v = frame(part.node);
            const at = `${label} / "${words}" at ${width}pt ×${scale}`;
            assert.ok(v.y >= l.y + l.height - 0.5, `${at}: below the label`);
            assert.ok(
              Math.abs(v.x - l.x) < 0.5,
              `${at}: x=${v.x}, label x=${l.x}`,
            );
            assert.notEqual(align(part), "right", `${at}: left-aligned`);
          }
        }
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

  // #806 verdict: a row on screen measures afresh when the text size changes,
  // both ways, and lands where a fresh draw at that size does.
  it("measures again when the text size changes on screen", () => {
    const show = kept(370, 1.35);
    assert.equal(placed(show(MID).at(-1) as Drawn, MID).below, true);
    const back = show(MID, 1).at(-1) as Drawn;
    assert.deepEqual(
      placed(back, MID),
      placed(draw(370, 1, MID), MID),
      "back at 100%",
    );
    assert.equal(placed(back, MID).below, false, "beside again at 100%");
    const up = show(MID, 1.35).at(-1) as Drawn;
    assert.deepEqual(placed(up, MID), {
      below: true,
      atLabel: true,
      align: "auto",
    });
  });

  // #806 verdict: new words in a wrapped value whose box doesn't change
  // (22:32 to 22:33) still read left-aligned at the label's edge.
  it("keeps a wrapped value left-aligned when its words change", () => {
    for (const [scale, from, to] of [
      [1, LONG, LONG.replace("22:32", "22:33")],
      [1.35, MID, MID.replace("Baseline 2", "Baseline 3")],
    ] as const) {
      const show = kept(370, scale);
      show(from);
      const d = show(to).at(-1) as Drawn;
      assert.deepEqual(
        placed(d, to),
        { below: true, atLabel: true, align: "auto" },
        `"${to}" ×${scale}`,
      );
    }
  });

  // #806 verdict: a wrapped value never shows at the right edge, not even
  // in the frame before it's measured.
  it("never shows a wrapped value at the right edge, even before measuring", () => {
    for (const width of WIDTHS) {
      const show = kept(width, 1);
      const frames = [...show(LONG), ...show(LONG.replace("22:32", "22:33"))];
      frames.forEach((d, i) => {
        const words = said(
          d.parts.find(
            (p) => p.type === "HumText" && said(p).startsWith("Baseline 2 ·"),
          ) as Drawn["parts"][number],
        );
        if (!shown(d, words)) return;
        assert.notEqual(
          placed(d, words).align,
          "right",
          `${width}pt frame ${i}: right-aligned while shown`,
        );
      });
    }
  });

  // #806 verdict: a row that narrows on screen (rotation, split view) never
  // shows its newly wrapped value at the right edge, not even for a frame.
  it("never shows a value that wraps on narrowing at the right edge", () => {
    const show = kept(408, 1.35);
    const wide = show(MID).at(-1) as Drawn;
    assert.equal(placed(wide, MID).below, false, "beside at 408pt");
    show(MID, 1.35, 343).forEach((d, i) => {
      if (!shown(d, MID)) return;
      const at = placed(d, MID);
      if (at.below)
        assert.notEqual(at.align, "right", `frame ${i}: right-aligned`);
    });
    const narrow = show(MID, 1.35, 343).at(-1) as Drawn;
    assert.deepEqual(placed(narrow, MID), {
      below: true,
      atLabel: true,
      align: "auto",
    });
  });

  // #806 verdict: at large text the stacked value never shows at the row's
  // edge before the label's inset (after the icon) is measured.
  it("never shows a stacked value before its label's edge, from the first frame", () => {
    for (const width of WIDTHS)
      for (const scale of [largeTextScale, 2]) {
        const frames = kept(width, scale)(SHORT);
        frames.forEach((d, i) => {
          for (const [label, value] of [
            [COPY.breakIn, "1 · 2 h"],
            [COPY.baseline, SHORT],
          ] as const) {
            if (!shown(d, value)) continue;
            const l = frame(textOf(d, label).node);
            const v = frame(textOf(d, value).node);
            assert.ok(
              Math.abs(v.x - l.x) < 0.5,
              `${label} at ${width}pt ×${scale}, frame ${i}: value x=${v.x}, label x=${l.x}`,
            );
          }
        });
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
