import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  pinnedBar,
  pinnedBarClearance,
} from "../src/shell/pinned-bar-surface.ts";
import { type Drawn, h, mount } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// After-M2 design review, A1: page text read sharp through the bar and behind
// the system's navigation buttons. DESIGN.md *Phones*, "Bottom bar" makes it a
// solid sheet with a 1px line on both platforms, so nothing shows through.

const surface = "#ffffff";
const hairline = "#dddddd";
const inset = 48;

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
      useShell: () => ({
        platform,
        scheme: "light",
        colors: { surface, hairline },
      }),
      useBottomInset: () => inset,
      BarScope: {},
      useContext: () => ({ keyboard }),
    },
  )
    .show(() => ({ children: h("View", { style: { height: 56 } }) }))
    .at(-1) as Drawn;
  const styleOf = (p: Drawn["parts"][number] | undefined) =>
    Object.assign({}, ...[p?.props.style].flat(9).filter(Boolean));
  const own = drawn.parts.filter((p) => p.type === "View").at(-1);
  assert.ok(own);
  return { style: styleOf(own), height: frame(own.node).height };
}

describe("the pinned bar hides the page behind it (A1)", () => {
  for (const platform of ["ios", "android"] as const) {
    it(`is a solid sheet through the system bar on ${platform}`, () => {
      const { style, height } = bar(platform);
      assert.equal(style.backgroundColor, surface);
      assert.equal(style.opacity, undefined);
      assert.equal(style.borderTopWidth, 1);
      assert.equal(style.borderTopColor, hairline);
      assert.equal(height, 1 + 10 + 56 + 10 + inset);
    });

    it(`stays solid, without the system bar's inset, over a keyboard on ${platform}`, () => {
      const { style, height } = bar(platform, true);
      assert.equal(style.backgroundColor, surface);
      assert.equal(style.borderTopWidth, 1);
      assert.equal(height, 1 + 10 + 56 + 10);
    });
  }
});

describe("a pinned bar that comes up over a page (#1363)", () => {
  for (const platform of ["ios", "android"] as const)
    describe(platform, () => {
      /** The ends the page pads as it is drawn: null is the page's own. */
      const pageUnder = (typing: boolean) => {
        const ends: (number | null)[] = [];
        const page = mount(
          {
            platform,
            fontScale: 1,
            width: 412,
            sync: { kind: "synced", ago: "just-now" },
          },
          "shell/pinned-bar.tsx",
          "PinnedBarScope",
          {
            pinnedBarClearance,
            useShell: () => ({ platform }),
            BarScope: {
              Provider: ({ children }: Drawn["parts"][0]["props"]) => children,
            },
            Keyboard: {
              isVisible: () => typing,
              addListener: () => ({ remove: () => {} }),
            },
          },
        );
        return (bar: boolean) => {
          ends.length = 0;
          page.show(() => ({
            bar: bar ? h("View", { style: { height: 77 } }) : null,
            children: (clearance: number | null) => {
              ends.push(clearance);
              return h("View", { style: { height: 300 } });
            },
          }));
          return [...new Set(ends)];
        };
      };
      it("leaves the page's end as it is until it has laid out", () => {
        const show = pageUnder(false);
        const over = pinnedBarClearance(77);
        assert.deepEqual(show(false), [null]);
        assert.deepEqual(show(true), [null, over]);
        assert.deepEqual(show(false), [null]);
        assert.deepEqual(show(true), [over]);
      });
      it("takes its own room over a keyboard, so the page's end adds none", () => {
        assert.deepEqual(pageUnder(true)(true), [null]);
      });
    });
});
