import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { humTheme } from "@hum/tokens";
import { formLook, look, noteBorder } from "../src/auth/look.ts";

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
    assert.equal(noteBorder(humTheme.light.redline), "rgba(217, 45, 32, 0.24)");
    assert.equal(
      noteBorder(humTheme.dark.redline),
      "rgba(248, 113, 113, 0.24)",
    );
  });
});
