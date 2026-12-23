import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  contrastRatio,
  contrastThreshold,
  humTheme,
  motionFor,
  nextPhoneColors,
} from "@hum/tokens";
import {
  buttonLook,
  inputLook,
  lockedButton,
  segmentedLook,
} from "../src/primitives.ts";
import { nextLookFrom, nextLookOn } from "../src/shell/next-look.ts";
import {
  pinnedBarClearance,
  pinnedBarSurface,
} from "../src/shell/pinned-bar-surface.ts";
import { statusColor } from "../src/work-orders/next/status.ts";

const schemes = ["light", "dark"] as const;
const platforms = ["ios", "android"] as const;
const motion = motionFor(false);

describe("the new look's build setting", () => {
  it("is off when nobody set it", () => {
    assert.equal(nextLookFrom(undefined), false);
    assert.equal(
      nextLookOn,
      nextLookFrom(process.env.EXPO_PUBLIC_HUM_NEXT_LOOK),
    );
  });

  it('turns on for "1" and nothing else', () => {
    assert.equal(nextLookFrom("1"), true);
    for (const setting of ["", "0", "true", "TRUE", "yes", "on", " 1", "11"])
      assert.equal(nextLookFrom(setting), false, JSON.stringify(setting));
  });
});

describe("shared parts by look", () => {
  it("leaves out the look for today's values", () => {
    for (const scheme of schemes) {
      const colors = humTheme[scheme];
      for (const state of ["default", "disabled"] as const) {
        assert.deepEqual(
          buttonLook(colors, scheme, "secondary", state, motion),
          buttonLook(colors, scheme, "secondary", state, motion, "today"),
        );
        assert.deepEqual(
          inputLook(colors, state),
          inputLook(colors, state, "today"),
        );
      }
      for (const platform of platforms)
        assert.deepEqual(
          segmentedLook(colors, scheme, platform),
          segmentedLook(colors, scheme, platform, "today"),
        );
    }
  });

  it("greys a locked button with words that still read", () => {
    for (const scheme of schemes) {
      const colors = nextPhoneColors(scheme);
      const locked = lockedButton(colors);
      const look = buttonLook(
        colors,
        scheme,
        "primary",
        "disabled",
        motion,
        "next",
      );
      assert.equal(look.opacity, 1);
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

  it("keeps a disabled field readable instead of fading it", () => {
    for (const scheme of schemes) {
      const colors = nextPhoneColors(scheme);
      const look = inputLook(colors, "disabled", "next");
      assert.equal(look.opacity, 1);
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
        const colors = nextPhoneColors(scheme);
        const look = segmentedLook(colors, scheme, platform, "next");
        assert.equal(look.minHeight, height);
        assert.equal(look.borderRadius, 12);
        assert.equal(look.material, false);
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

describe("the pinned bar by look", () => {
  it("is always solid in the new look", () => {
    for (const platform of platforms)
      for (const reduceTransparency of [true, false])
        assert.equal(
          pinnedBarSurface({ platform, reduceTransparency, look: "next" }),
          "opaque",
        );
    assert.equal(
      pinnedBarSurface({ platform: "ios", reduceTransparency: false }),
      "blur",
    );
  });

  it("clears the bar and today's fade, or the bar and a gap", () => {
    assert.equal(pinnedBarClearance(90, "today"), 126);
    assert.equal(pinnedBarClearance(90, "next"), 106);
  });
});

describe("status colours in the new look", () => {
  it("reads at 4.5:1 on a card and on the page", () => {
    for (const scheme of schemes) {
      const colors = nextPhoneColors(scheme);
      assert.equal(statusColor(colors, "on_hold"), colors.amberText);
      assert.equal(statusColor(colors, "in_progress"), colors.textPrimary);
      assert.equal(statusColor(colors, "complete"), colors.clearText);
      assert.equal(statusColor(colors, "scheduled"), colors.textSecondary);
      for (const status of [
        "on_hold",
        "in_progress",
        "complete",
        "scheduled",
      ] as const)
        for (const ground of [colors.surface, colors.canvas])
          assert.ok(
            contrastRatio(statusColor(colors, status), ground) >=
              contrastThreshold.AA,
            `${scheme} ${status} on ${ground}`,
          );
    }
  });
});
