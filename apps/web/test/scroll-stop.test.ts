import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { needsScrollStop } from "../src/audit/scroll-stop.ts";

const area = {
  scrollHeight: 473,
  clientHeight: 307,
  hasControl: false,
  focused: false,
};

describe("a scroll area's own Tab stop", () => {
  it("is there while the area overflows and nothing in it takes focus", () => {
    assert.equal(needsScrollStop(area), true);
  });

  it("isn't there when everything fits", () => {
    assert.equal(needsScrollStop({ ...area, scrollHeight: 307 }), false);
  });

  it("isn't there when a control inside can scroll the area", () => {
    assert.equal(needsScrollStop({ ...area, hasControl: true }), false);
  });

  it("stays while it holds focus, so growing the window never drops focus", () => {
    const focused = { ...area, focused: true };
    assert.equal(needsScrollStop({ ...focused, scrollHeight: 307 }), true);
    assert.equal(needsScrollStop({ ...focused, hasControl: true }), true);
  });
});
