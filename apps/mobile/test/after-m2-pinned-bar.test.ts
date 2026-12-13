import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  pinnedBar,
  pinnedBarSurface,
} from "../src/shell/pinned-bar-surface.ts";
import { type Drawn, h, mount } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// After-M2 design review, A1: Android draws no blur, so page text read sharp
// through the bar's 88% canvas and behind the system's navigation buttons.

const canvas = "#f3f4f8";
const inset = 48;
const passed = (props: { children?: unknown }) =>
  h("View", { children: props.children });

function bar(platform: "ios" | "android", keyboard = false) {
  const drawn = mount(
    {
      platform,
      fontScale: 1,
      width: 412,
      sync: { kind: "synced", ago: "just-now" },
    },
    "shell/pinned-bar.tsx",
    "PinnedActionBar",
    {
      pinnedBar,
      pinnedBarSurface,
      useShell: () => ({
        platform,
        scheme: "light",
        colors: { canvas, hairline: "#ddd" },
      }),
      useBottomInset: () => inset,
      BarScope: {},
      useContext: () => ({ target: { current: {} }, keyboard }),
      AccessibilityInfo: {
        isReduceTransparencyEnabled: () => new Promise(() => {}),
        addEventListener: () => ({ remove() {} }),
      },
      BlurView: () => h("View", { testID: "blur" }),
      Svg: passed,
      Defs: passed,
      LinearGradient: passed,
      Stop: (props: object) => h("View", { ...props, testID: "stop" }),
      Rect: passed,
    },
  )
    .show(() => ({ children: h("View", { style: { height: 56 } }) }))
    .at(-1) as Drawn;
  const styleOf = (p: Drawn["parts"][number] | undefined) =>
    Object.assign({}, ...[p?.props.style].flat(9).filter(Boolean));
  const own = drawn.parts.filter((p) => p.type === "View").at(-1);
  assert.ok(own);
  return {
    style: styleOf(own),
    height: frame(own.node).height,
    stops: drawn.parts
      .filter((p) => p.props.testID === "stop" && p.type === "View")
      .map((p) => [p.props.stopColor, Number(p.props.stopOpacity)]),
    blur: drawn.parts.some((p) => p.props.testID === "blur"),
  };
}

describe("the pinned bar where no blur is drawn (A1)", () => {
  it("is the opaque canvas through the system bar, under its fade, on Android", () => {
    const drawn = bar("android");
    assert.equal(drawn.blur, false);
    assert.equal(drawn.style.backgroundColor, canvas);
    assert.equal(drawn.height, 10 + 56 + 10 + inset);
    assert.deepEqual(drawn.stops, [
      [canvas, 0],
      [canvas, 1],
    ]);
    assert.equal(drawn.style.borderTopWidth, undefined);
  });

  it("keeps its hairline and no fade over a keyboard", () => {
    const drawn = bar("android", true);
    assert.equal(drawn.style.backgroundColor, canvas);
    assert.ok(drawn.style.borderTopWidth);
    assert.deepEqual(drawn.stops, []);
  });

  it("keeps the blur under the 88% canvas on iOS", () => {
    const drawn = bar("ios");
    assert.equal(drawn.blur, true);
    assert.equal(drawn.style.backgroundColor, undefined);
    assert.deepEqual(drawn.stops, [
      [canvas, 0],
      [canvas, pinnedBar.canvasOpacity],
    ]);
  });
});
