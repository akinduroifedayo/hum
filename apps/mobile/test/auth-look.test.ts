import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { humTheme } from "@hum/tokens";
import {
  fieldWraps,
  formLook,
  inputLineHeight,
  look,
  noteBorder,
  revealDelta,
} from "../src/auth/look.ts";
import { touchTarget } from "../src/shell/layout.ts";

describe("auth screen look", () => {
  it("dims the form to 60% and takes no press while a request runs", () => {
    assert.deepEqual(formLook(true), { opacity: 0.6, pressable: false });
    assert.deepEqual(formLook(false), { opacity: 1, pressable: true });
  });

  it("sets titles bold on iOS and as Material Headline on Android", () => {
    assert.equal(look.ios.titleWeight, "700");
    assert.equal(look.android.titleWeight, "400");
  });

  it("borders a redline note in the signal colour at 24%, as on web", () => {
    assert.equal(noteBorder(humTheme.light.redline), "rgba(215, 52, 49, 0.24)");
    assert.equal(
      noteBorder(humTheme.dark.redline),
      "rgba(254, 166, 156, 0.24)",
    );
  });

  it("wraps Android's first-run name and email at 100%, and any field but a password at 200%", () => {
    const field = {
      platform: "android" as const,
      fontScale: 1,
      secure: false,
      wrapsOnAndroid: true,
    };
    assert.equal(fieldWraps(field), true);
    assert.equal(fieldWraps({ ...field, wrapsOnAndroid: false }), false);
    assert.equal(fieldWraps({ ...field, platform: "ios" }), false);
    assert.equal(
      fieldWraps({
        ...field,
        platform: "ios",
        wrapsOnAndroid: false,
        fontScale: 2,
      }),
      true,
    );
    assert.equal(fieldWraps({ ...field, secure: true, fontScale: 2 }), false);
  });

  it("spaces a wrapping Android field's lines 24dp apart, Material Body Large 16/24 (49-45)", () => {
    assert.equal(inputLineHeight({ platform: "android", wraps: true }), 24);
    assert.equal(
      inputLineHeight({ platform: "android", wraps: false }),
      undefined,
    );
    assert.equal(inputLineHeight({ platform: "ios", wraps: true }), undefined);
  });

  it("centres Android's eye 12dp in from the outline, in its 48dp target", () => {
    assert.equal((touchTarget.android.size - look.android.eyeIcon) / 2, 12);
  });

  it("scrolls a focused field clear of the pinned primary, never past its top", () => {
    const view = { top: 100, height: 300 };
    // In view with its margin: no scroll.
    assert.equal(revealDelta(view, { top: 300, height: 56 }, 16), 0);
    // Password under the pinned bar while the keyboard is up: up into view.
    assert.equal(revealDelta(view, { top: 380, height: 52 }, 16), 48);
    // Scrolled past: back down to it.
    assert.equal(revealDelta(view, { top: 90, height: 52 }, 16), -26);
    // Taller than the view: its top stays in view.
    assert.equal(revealDelta(view, { top: 150, height: 400 }, 16), 34);
  });
});
