import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { liftAndroidRadius, nativeLift } from "@hum/tokens";
import { liftStyle } from "../src/shell/lift.ts";

describe("lift on phones (#858)", () => {
  it("draws the token lift and drops the group's hairline border", () => {
    for (const platform of ["ios", "android"] as const)
      for (const scheme of ["light", "dark"] as const) {
        const style = liftStyle(platform, scheme);
        const token = nativeLift(platform, scheme);
        assert.equal(style.backgroundColor, token.backgroundColor);
        assert.equal(style.boxShadow, token.boxShadow);
        assert.equal(style.borderWidth, 0);
      }
  });

  it("takes DESIGN.md's Android radius, and keeps the group's on iOS", () => {
    assert.equal(liftStyle("android", "light").borderRadius, liftAndroidRadius);
    assert.equal("borderRadius" in liftStyle("ios", "light"), false);
  });
});
