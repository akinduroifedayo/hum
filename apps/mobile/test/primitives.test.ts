import assert from "node:assert/strict";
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
  phoneButtonStates,
  segmentedLook,
  switchLook,
  unbroken,
} from "../src/primitives.ts";

const normal = motionFor(false);

describe("native switches", () => {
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
    assert.equal(sec.backgroundColor, "#1B1E24");
    assert.equal(sec.borderColor, "rgba(255, 255, 255, 0.16)");
  });

  it("labels Primary in white and Secondary in ink, both schemes", () => {
    for (const scheme of ["light", "dark"] as const) {
      const look = (variant: "primary" | "secondary") =>
        buttonLook(humTheme[scheme], scheme, variant, "default", normal).color;
      assert.equal(look("primary"), "#FFFFFF");
      assert.equal(look("secondary"), humTheme[scheme].textPrimary);
    }
  });

  it("is 50pt tall in a list, dims to 45% when disabled and rings focus in cobalt (light) or blue (dark)", () => {
    const d = buttonLook(
      humTheme.light,
      "light",
      "primary",
      "disabled",
      normal,
    );
    assert.equal(d.minHeight, 50);
    assert.equal(d.opacity, 0.45);
    assert.equal(
      buttonLook(humTheme.light, "light", "primary", "focus-visible", normal)
        .focusRing,
      "#304FD3",
    );
    assert.equal(
      buttonLook(humTheme.dark, "dark", "primary", "focus-visible", normal)
        .focusRing,
      "#60A5FA",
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
    assert.equal(inputLook(humTheme.light, "default").borderColor, "#7C8089");
  });
});

describe("phone segmented control (first run Units)", () => {
  it("is a 44pt iOS control with the chosen segment raised, light and dark", () => {
    const light = segmentedLook(humTheme.light, "light", "ios");
    assert.equal(light.minHeight, 44);
    assert.equal(light.material, false);
    assert.equal(light.chosenColor, humTheme.light.surface);
    assert.notEqual(light.chosenColor, light.trackColor);
    assert.ok(light.chosenShadow);
    const dark = segmentedLook(humTheme.dark, "dark", "ios");
    assert.equal(dark.chosenShadow, undefined);
    assert.notEqual(dark.chosenColor, dark.trackColor);
  });

  it("is a 48dp Material pill on Android: outlined, the choice filled and checked", () => {
    for (const scheme of ["light", "dark"] as const) {
      const look = segmentedLook(humTheme[scheme], scheme, "android");
      assert.equal(look.minHeight, 48);
      assert.equal(look.borderRadius, 9999);
      assert.equal(look.borderWidth, 1);
      assert.equal(look.material, true);
      assert.notEqual(look.chosenColor, look.trackColor);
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
