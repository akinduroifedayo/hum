import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  asksBeforeLeaving,
  type DirtyPages,
  LEAVE_GUARDED_PAGES,
  markDirty,
} from "../src/leave-guard.ts";

describe("leaving a settings page with unsaved edits (#669)", () => {
  it("guards every settings page that saves an edit", () => {
    assert.deepEqual([...LEAVE_GUARDED_PAGES].sort(), [
      "ai",
      "close-out",
      "hold-reasons",
      "labour",
      "notification-defaults",
      "notification-settings",
      "priority",
    ]);
  });

  it("asks only on the open page, and only when it reported edits", () => {
    for (const page of LEAVE_GUARDED_PAGES) {
      assert.equal(asksBeforeLeaving(page, {}), false, `${page} clean`);
      assert.equal(asksBeforeLeaving(page, { [page]: false }), false);
      assert.equal(asksBeforeLeaving(page, { [page]: true }), true, page);
    }
    assert.equal(asksBeforeLeaving("ai", { labour: true }), false);
    assert.equal(asksBeforeLeaving("assets", { ai: true }), false);
  });

  it("is clean again once the page reports saved, discarded or reloaded", () => {
    let dirty: DirtyPages = {};
    dirty = markDirty(dirty, "notification-settings", true);
    assert.equal(asksBeforeLeaving("notification-settings", dirty), true);
    dirty = markDirty(dirty, "notification-settings", false);
    assert.equal(asksBeforeLeaving("notification-settings", dirty), false);
  });

  it("keeps the same object when nothing changes, so a report never loops", () => {
    const dirty = markDirty({}, "ai", true);
    assert.equal(markDirty(dirty, "ai", true), dirty);
    const clean: DirtyPages = {};
    assert.equal(markDirty(clean, "labour", false), clean);
  });
});
