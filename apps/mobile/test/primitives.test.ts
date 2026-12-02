import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { controlStates, humTheme, motionFor } from "@hum/tokens";
import { buttonLook, inputLook, phoneButtonStates } from "../src/primitives.ts";

const normal = motionFor(false);

describe("phone core buttons", () => {
  it("shows every DESIGN.md state except fine-pointer hover", () => {
    assert.deepEqual(
      phoneButtonStates,
      controlStates.button.filter((s) => s !== "hover"),
    );
  });

  it("uses the token fills in light and OLED dark", () => {
    assert.equal(
      buttonLook(humTheme.light, "light", "primary", "default", normal)
        .backgroundColor,
      "#111317",
    );
    assert.equal(
      buttonLook(humTheme.dark, "dark", "primary", "default", normal)
        .backgroundColor,
      "#2563EB",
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
    assert.equal(sec.backgroundColor, "#1C222D");
    assert.equal(sec.borderColor, "rgba(255, 255, 255, 0.16)");
  });

  it("is 44pt tall, dims to 45% when disabled and rings focus 2px in focus colour", () => {
    const d = buttonLook(
      humTheme.light,
      "light",
      "primary",
      "disabled",
      normal,
    );
    assert.equal(d.minHeight, 44);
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
    assert.equal(inputLook(humTheme.light, "default").minHeight, 44);
  });
});
