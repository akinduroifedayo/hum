import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as primitives from "../src/primitives.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// #505 (Ink, after #810): the asset page's `Details / Activity · N` control
// keeps the 16pt page margin on both sides at every text size on iOS, as the
// rest of the page does. Android's Material tabs stay edge to edge.

const scales = [1, 1.5, 2, 2.4, 3.12];
const widths = [393, 320];
const margin = 16;

const extra = {
  ...primitives,
  useFormLook: () => ({ opacity: 1, pressable: true }),
  Message: () => h("View"),
};

const world = (
  platform: World["platform"],
  fontScale: number,
  width: number,
): World => ({ platform, fontScale, width, sync: { kind: "saved-on-device" } });

function draw(platform: World["platform"], scale: number, width: number) {
  const frames = mount(
    world(platform, scale, width),
    "locations/AssetsTab.tsx",
    "AssetPageTabs",
    extra,
    ["asset-types/ui.tsx"],
  ).show(() => ({
    tabs: [
      { value: "details", label: "Details" },
      { value: "activity", label: "Activity · 12" },
    ],
    value: "details",
    onChange: () => {},
  }));
  const drawn = frames[frames.length - 1] as Drawn;
  const presses = drawn.parts
    .filter((p) => p.type === "Press")
    .map((p) => frame(p.node));
  assert.equal(presses.length, 2);
  return {
    left: Math.min(...presses.map((f) => f.x)),
    right: Math.max(...presses.map((f) => f.x + f.width)),
  };
}

describe("asset page Details / Activity control fits the page (#505)", () => {
  for (const width of widths)
    for (const scale of scales)
      it(`iOS keeps the 16pt margins at ${scale}× in ${width}pt`, () => {
        const { left, right } = draw("ios", scale, width);
        assert.ok(left >= margin - 0.01, `left edge at ${left.toFixed(1)}`);
        assert.ok(
          right <= width - margin + 0.01,
          `right edge at ${right.toFixed(1)} of ${width}`,
        );
      });

  it("Android tabs run edge to edge", () => {
    const { left, right } = draw("android", 1, 393);
    assert.ok(left < 0.01, `left edge at ${left.toFixed(1)}`);
    assert.ok(right > 393 - 0.01, `right edge at ${right.toFixed(1)}`);
  });
});
