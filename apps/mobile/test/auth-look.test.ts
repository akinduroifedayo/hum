import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formLook, look } from "../src/auth/look.ts";

describe("auth screen look", () => {
  it("dims the form to 60% and takes no press while a request runs", () => {
    assert.deepEqual(formLook(true), { opacity: 0.6, pressable: false });
    assert.deepEqual(formLook(false), { opacity: 1, pressable: true });
  });

  it("sets titles bold on iOS and as Material Headline on Android", () => {
    assert.equal(look.ios.titleWeight, "700");
    assert.equal(look.android.titleWeight, "400");
  });
});
