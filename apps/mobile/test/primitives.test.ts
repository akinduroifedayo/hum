import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { controlStates, humTheme, motionFor } from "@hum/tokens";
import {
  buttonLook,
  inputLook,
  phoneButtonStates,
  segmentedLook,
} from "../src/primitives.ts";

const normal = motionFor(false);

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
      "#F5BD54",
    );
    assert.equal(
      buttonLook(humTheme.dark, "dark", "primary", "default", normal)
        .backgroundColor,
      "#F7F3EC",
    );
    assert.equal(
      buttonLook(humTheme.light, "light", "ai-confirm", "default", normal)
        .backgroundColor,
      "#1D4ED8",
    );
    assert.equal(
      buttonLook(humTheme.dark, "dark", "ai-confirm", "default", normal)
        .backgroundColor,
      "#2563EB",
    );
    const sec = buttonLook(
      humTheme.dark,
      "dark",
      "secondary",
      "default",
      normal,
    );
    assert.equal(sec.backgroundColor, "#2C2638");
    assert.equal(sec.borderColor, "rgba(238, 228, 255, 0.26)");
  });

  it("labels Primary in Violet night and AI Confirm in white, both schemes", () => {
    for (const scheme of ["light", "dark"] as const) {
      const look = (variant: "primary" | "ai-confirm") =>
        buttonLook(humTheme[scheme], scheme, variant, "default", normal).color;
      assert.equal(look("primary"), "#1A1033");
      assert.equal(look("ai-confirm"), "#FFFFFF");
    }
  });

  it("is 56pt tall, dims to 45% when disabled and rings focus 2px in focus colour", () => {
    const d = buttonLook(
      humTheme.light,
      "light",
      "primary",
      "disabled",
      normal,
    );
    assert.equal(d.minHeight, 56);
    assert.equal(d.opacity, 0.45);
    assert.equal(
      buttonLook(humTheme.light, "light", "primary", "focus-visible", normal)
        .focusRing,
      "#1D4ED8",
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
    assert.equal(inputLook(humTheme.light, "error").errorColor, "#D92D20");
    assert.equal(inputLook(humTheme.dark, "error").borderColor, "#F87171");
    assert.equal(inputLook(humTheme.light, "default").minHeight, 48);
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
