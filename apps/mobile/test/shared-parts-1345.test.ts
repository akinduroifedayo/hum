import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  contrastRatio,
  contrastThreshold,
  humTheme,
  motionFor,
} from "@hum/tokens";
import {
  buttonLook,
  filledFieldLook,
  inputLook,
  lockedButton,
  segmentedLook,
} from "../src/primitives.ts";
import { pinnedBarClearance } from "../src/shell/pinned-bar-surface.ts";
import { listStatusLook, statusLook } from "../src/work-orders/status-color.ts";

const schemes = ["light", "dark"] as const;
const motion = motionFor(false);

describe("the shared controls", () => {
  it("greys a locked button with words that still read", () => {
    for (const scheme of schemes) {
      const colors = humTheme[scheme];
      const locked = lockedButton(colors);
      const look = buttonLook(colors, scheme, "primary", "disabled", motion);
      assert.equal("opacity" in look, false);
      assert.equal(look.backgroundColor, locked.backgroundColor);
      assert.equal(look.color, locked.color);
      assert.notEqual(look.backgroundColor, colors.ctaPrimaryBg);
      assert.ok(
        contrastRatio(locked.color, locked.backgroundColor) >=
          contrastThreshold.AA,
        scheme,
      );
    }
  });

  it("outlines a field Hum filled in at 3:1, against its card and its own tint", () => {
    const channels = (hex: string) =>
      [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
    for (const scheme of schemes) {
      const colors = humTheme[scheme];
      const look = filledFieldLook(colors);
      assert.equal(look.backgroundColor, colors.focusBg);
      const [r, g, b, alpha] = (look.borderColor.match(/[\d.]+/g) ?? []).map(
        Number,
      ) as [number, number, number, number];
      // The tint runs under the outline, so that is what shows through it.
      const under = channels(colors.focusBg);
      const line = `#${[r, g, b]
        .map((c, i) =>
          Math.round(c * alpha + (under[i] as number) * (1 - alpha))
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")}`;
      for (const ground of [
        colors.surface,
        colors.surfaceElevated,
        colors.focusBg,
      ])
        assert.ok(
          contrastRatio(line, ground) >= 3,
          `${scheme}: ${line} on ${ground} is ${contrastRatio(line, ground)}`,
        );
    }
  });

  it("keeps a disabled field readable instead of fading it", () => {
    for (const scheme of schemes) {
      const colors = humTheme[scheme];
      const look = inputLook(colors, "disabled");
      assert.equal("opacity" in look, false);
      assert.ok(
        contrastRatio(look.color, look.backgroundColor) >= contrastThreshold.AA,
        scheme,
      );
    }
  });

  it("draws tabs as one tray, 44 high on iPhone and 48 on Android", () => {
    for (const scheme of schemes)
      for (const [platform, height] of [
        ["ios", 44],
        ["android", 48],
      ] as const) {
        const colors = humTheme[scheme];
        const look = segmentedLook(colors, scheme, platform);
        assert.equal(look.minHeight, height);
        assert.equal(look.borderRadius, 12);
        assert.notEqual(look.chosenColor, look.trackColor);
        for (const [words, ground] of [
          [colors.textPrimary, look.chosenColor],
          [colors.textSecondary, look.trackColor],
        ] as const)
          assert.ok(
            contrastRatio(words, ground) >= contrastThreshold.AA,
            `${scheme} ${words} on ${ground}`,
          );
      }
  });
});

describe("the pinned bar", () => {
  it("keeps the last row 16 above its line", () => {
    assert.equal(pinnedBarClearance(90), 106);
  });
});

describe("status colours", () => {
  const same = (c: string) => ({ color: c, iconColor: c });
  for (const scheme of schemes) {
    const colors = humTheme[scheme];
    it(`gives each status its word and icon colour, ${scheme}`, () => {
      for (const status of [
        "requested",
        "approved",
        "planned",
        "scheduled",
      ] as const) {
        assert.deepEqual(statusLook(colors, status), {
          color: colors.textPrimary,
          iconColor: colors.link,
        });
        assert.deepEqual(
          listStatusLook(colors, status),
          same(colors.textSecondary),
        );
      }
      for (const [status, color] of [
        ["in_progress", colors.link],
        ["on_hold", colors.amberText],
        ["complete", colors.clearText],
        ["closed", colors.textSecondary],
        ["cancelled", colors.textSecondary],
      ] as const)
        for (const look of [statusLook, listStatusLook])
          assert.deepEqual(look(colors, status), same(color));
    });
    it(`reads at 4.5:1 on a card and on the page, ${scheme}`, () => {
      for (const words of [
        colors.textPrimary,
        colors.link,
        colors.amberText,
        colors.clearText,
        colors.textSecondary,
      ])
        for (const ground of [colors.surface, colors.canvas])
          assert.ok(
            contrastRatio(words, ground) >= contrastThreshold.AA,
            `${words} on ${ground}`,
          );
    });
  }
});
