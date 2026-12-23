import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as primitives from "../src/primitives.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// #505 (Ink, after #810): the asset page's `Details / Activity · N` control
// keeps the 16pt page margin on both sides at every text size on iOS, as the
// rest of the page does. Since #1345 Android draws the same tray, so it keeps
// the margin too.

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

function draw(
  platform: World["platform"],
  scale: number,
  width: number,
  file = "locations/AssetsTab.tsx",
  name = "AssetPageTabs",
) {
  const frames = mount(world(platform, scale, width), file, name, extra, [
    "asset-types/ui.tsx",
  ]).show(() => ({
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
  for (const platform of ["ios", "android"] as const)
    for (const width of widths)
      for (const scale of scales)
        it(`${platform} keeps the 16pt margins at ${scale}× in ${width}pt`, () => {
          const { left, right } = draw(platform, scale, width);
          assert.ok(left >= margin - 0.01, `left edge at ${left.toFixed(1)}`);
          assert.ok(
            right <= width - margin + 0.01,
            `right edge at ${right.toFixed(1)} of ${width}`,
          );
        });
});

describe("the asset type page's Details / Activity control (#1345)", () => {
  const sides = (platform: World["platform"], scale: number, width: number) => {
    const { left, right } = draw(
      platform,
      scale,
      width,
      "asset-types/TypeScreen.tsx",
      "TypePageTabs",
    );
    return { left, right: width - right };
  };
  for (const width of widths)
    for (const scale of scales)
      it(`keeps the page margin once at ${scale}× in ${width}pt`, () => {
        // iPhone's page pads itself; Android's doesn't, so the control must.
        const ios = sides("ios", scale, width);
        const android = sides("android", scale, width);
        assert.ok(ios.left < margin && ios.right < margin);
        assert.ok(android.left >= margin && android.right >= margin - 0.01);
      });
});

describe("a titled block beside other cards (#1345)", () => {
  const left = (platform: World["platform"], flush: boolean) => {
    const drawn = mount(
      world(platform, 1, 393),
      "asset-types/ui.tsx",
      "Section",
      extra,
    )
      .show(() => ({ flush, children: h("Press") }))
      .at(-1) as Drawn;
    const row = drawn.parts.find((p) => p.type === "Press");
    assert.ok(row);
    return frame(row.node).x;
  };

  it("adds no side margin on a page that keeps its own", () => {
    assert.equal(left("android", true), left("ios", false));
    assert.equal(left("android", false) - left("android", true), margin);
  });
});
