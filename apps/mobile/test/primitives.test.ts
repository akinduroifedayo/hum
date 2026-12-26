import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  contrastRatio,
  contrastThreshold,
  controlStates,
  humTheme,
  motionFor,
} from "@hum/tokens";
import {
  buttonLook,
  dotsAtLineEnd,
  inputLook,
  lockedButton,
  phoneButtonStates,
  segmentedLook,
  switchLook,
  unbroken,
} from "../src/primitives.ts";

const normal = motionFor(false);

describe("native switches", () => {
  it("is blue when on and the field outline's grey when off", () => {
    for (const colors of [humTheme.light, humTheme.dark]) {
      assert.deepEqual(switchLook(colors).trackColor, {
        true: colors.link,
        false: colors.controlLine,
      });
    }
  });

  it("sits in the middle of its row, or under its words when stacked", () => {
    assert.equal(switchLook(humTheme.light).style.alignSelf, "center");
    assert.equal(
      switchLook(humTheme.light, true).style.alignSelf,
      "flex-start",
    );
  });

  it("gives every switch in the app its colours, never the system's green", () => {
    const src = new URL("../src/", import.meta.url);
    const bare = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".tsx"))
      .flatMap((file) =>
        [
          ...readFileSync(new URL(file, src), "utf8").matchAll(
            /<Switch\s[\s\S]*?\/>/g,
          ),
        ]
          .filter(([tag]) => !/switchLook\(|trackColor=/.test(tag))
          .map(() => file),
      );
    assert.deepEqual(bare, []);
  });

  it("uses opaque tracks with a contrasting thumb for both states", () => {
    for (const colors of [humTheme.light, humTheme.dark]) {
      const { trackColor, thumbColor, ios_backgroundColor } =
        switchLook(colors);
      assert.equal(ios_backgroundColor, trackColor.false);
      assert.notEqual(trackColor.false, trackColor.true);
      for (const track of [trackColor.true, trackColor.false]) {
        assert.ok(
          contrastRatio(thumbColor, track) >= contrastThreshold["AA-UI"],
        );
      }
    }
  });
});

describe("phone core buttons", () => {
  it("shows every DESIGN.md state except fine-pointer hover", () => {
    assert.deepEqual(
      phoneButtonStates,
      controlStates.button.filter((s) => s !== "hover"),
    );
  });

  it("uses the token fills in light and dark", () => {
    assert.equal(
      buttonLook(humTheme.light, "light", "primary", "default", normal)
        .backgroundColor,
      "#304FD3",
    );
    assert.equal(
      buttonLook(humTheme.dark, "dark", "primary", "default", normal)
        .backgroundColor,
      "#304FD3",
    );
    const sec = buttonLook(
      humTheme.dark,
      "dark",
      "secondary",
      "default",
      normal,
    );
    assert.equal(sec.backgroundColor, "#161D2A");
    assert.equal(sec.borderColor, "#6E7C98");
  });

  it("labels Primary in white and Secondary in ink, both schemes", () => {
    for (const scheme of ["light", "dark"] as const) {
      const look = (variant: "primary" | "secondary") =>
        buttonLook(humTheme[scheme], scheme, variant, "default", normal).color;
      assert.equal(look("primary"), "#FFFFFF");
      assert.equal(look("secondary"), humTheme[scheme].textPrimary);
    }
  });

  it("is 50pt tall in a list, greys when disabled and rings focus in cobalt (light) or blue (dark)", () => {
    const d = buttonLook(
      humTheme.light,
      "light",
      "primary",
      "disabled",
      normal,
    );
    assert.equal(d.minHeight, 50);
    const locked = lockedButton(humTheme.light);
    assert.equal(d.backgroundColor, locked.backgroundColor);
    assert.equal(d.color, locked.color);
    assert.equal(
      buttonLook(humTheme.light, "light", "primary", "focus-visible", normal)
        .focusRing,
      "#304FD3",
    );
    assert.equal(
      buttonLook(humTheme.dark, "dark", "primary", "focus-visible", normal)
        .focusRing,
      "#9CB6FF",
    );
  });

  it("presses to 0.97, or not at all under Reduce Motion", () => {
    assert.equal(
      buttonLook(humTheme.light, "light", "primary", "active", normal)
        .pressedScale,
      0.97,
    );
    assert.equal(
      buttonLook(humTheme.light, "light", "primary", "active", motionFor(true))
        .pressedScale,
      1,
    );
  });
});

describe("phone inputs", () => {
  it("covers every input state with an inline redline error", () => {
    for (const s of controlStates.input) inputLook(humTheme.light, s);
    assert.equal(inputLook(humTheme.light, "error").errorColor, "#D73431");
    assert.equal(inputLook(humTheme.dark, "error").borderColor, "#FEA69C");
    assert.equal(inputLook(humTheme.light, "default").minHeight, 44);
    assert.equal(inputLook(humTheme.light, "default").borderColor, "#7C879E");
  });
});

describe("phone segmented control (first run Units)", () => {
  it("is one tray with the chosen segment raised, 44pt on iOS and 48dp on Android", () => {
    for (const scheme of ["light", "dark"] as const) {
      const colors = humTheme[scheme];
      for (const [platform, height] of [
        ["ios", 44],
        ["android", 48],
      ] as const) {
        const look = segmentedLook(colors, platform);
        assert.equal(look.minHeight, height);
        assert.equal(look.borderRadius, 12);
        assert.equal(look.segmentRadius, 12 - look.padding - look.borderWidth);
        assert.equal(look.trackColor, colors.surfaceElevated);
        assert.equal(look.trackLine, colors.hairline);
        assert.equal(look.chosenColor, colors.surface);
        assert.equal(look.chosenLine, colors.controlLine);
      }
    }
  });
});

describe("where a line may wrap", () => {
  it("keeps a code whole", () => {
    assert.equal(unbroken("WO-0041").split("-").length, 1);
    assert.equal(unbroken("WO-0041").length, 7);
  });

  it("wraps after a dot, never before one", () => {
    const line = dotsAtLineEnd("Met by Sam Kim, Supervisor · 04:24");
    assert.deepEqual(line.split(" ").slice(-2), ["Supervisor\u00a0·", "04:24"]);
  });
});
