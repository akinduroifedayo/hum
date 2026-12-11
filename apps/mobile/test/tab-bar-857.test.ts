import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Role, roles } from "@hum/session";
import { spacing } from "@hum/tokens";
import { tabLabels } from "../src/shell/copy.ts";
import { fabSize, screenMargin } from "../src/shell/layout.ts";
import { type TabId, tabLayout, tabName } from "../src/shell/tabs.ts";
import { type Drawn, mount, type World } from "./render-bar.ts";

// #857: a bar item's label stays on one line and whole at 5 items on a
// 375pt iPhone and a 360dp Android phone, drawn as shipped (render-bar.ts).

const extra = {
  tabIcons: new Proxy({}, { get: () => "square" }),
  navStroke: 1.75,
  androidIndicator: { width: 64, height: 32 },
  tabLabels,
  tabName,
  Svg: "View",
  Rect: "View",
};

/** The room the bar's items share: the phone less the bar's own margins and the `+`. */
const room = {
  // 16pt margins, the 4pt bar padding, then the 12pt gap and the 56pt `+`.
  ios: 375 - 2 * screenMargin - 2 * spacing.unit - spacing.md - fabSize,
  // Full width, 8dp side padding.
  android: 360 - 2 * spacing.sm,
};

const labels = (
  platform: World["platform"],
  width: number,
  items: readonly TabId[],
  fontScale = 1,
) => {
  const world: World = {
    platform,
    fontScale,
    width,
    sync: { kind: "synced", ago: "just-now" },
  };
  const d = mount(world, "shell/PhoneShell.tsx", "TabItems", extra)
    .show(() => ({ items, active: "home", badges: {}, onSelect: () => {} }))
    .at(-1) as Drawn;
  return d.parts
    .filter((p) => p.type === "HumText")
    .map((p) => ({
      said: String(p.props.children),
      width: p.node.getComputedLayout().width,
      height: p.node.getComputedLayout().height,
      lines: p.props.lines,
    }));
};

const fiveItemBars = (roles as readonly Role[])
  .map((role) => tabLayout({ held: [role], guest: false }).bar)
  .filter((bar) => bar.length === 5);

describe("five tab labels fit their bar (#857)", () => {
  it("has 5-item launch bars to measure", () => {
    assert.ok(fiveItemBars.length > 0);
  });

  for (const platform of ["ios", "android"] as const)
    it(`${platform}: every label is whole and on one line`, () => {
      for (const bar of fiveItemBars) {
        const drawn = labels(platform, room[platform], bar);
        const natural = labels(platform, 10_000, bar);
        assert.equal(drawn.length, 5);
        drawn.forEach((label, i) => {
          assert.deepEqual(label.lines, { normal: 1, large: 1 });
          assert.ok(
            label.width + 0.5 >= (natural[i]?.width ?? Infinity),
            `${bar.join(" · ")}: ${label.said} is cut short`,
          );
          assert.equal(label.height, natural[i]?.height, label.said);
        });
      }
    });
});
