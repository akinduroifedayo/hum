import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  copy,
  type SyncState,
  syncPill,
  syncStatusView,
} from "../src/shell-model.ts";

// #821 (X6): the web shell's sync status, in the wide footer and the narrow
// head, shows only while sync needs attention. The footer's site, people on
// shift, who is signed in and ⌘K hint stay; so do the narrow head's search,
// the offline status and the review pill's link to Conflict Inbox.

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

const ATTENTION: SyncState[] = [
  { kind: "saved_on_device" },
  { kind: "queued", count: 3 },
  { kind: "uploading", done: 1, total: 2 },
  { kind: "needs_review", count: 2 },
];

describe("syncStatusView (#821)", () => {
  it("shows nothing online and in sync, a review count of 0 included", () => {
    assert.equal(syncStatusView({ kind: "synced" }, true), null);
    assert.equal(
      syncStatusView({ kind: "needs_review", count: 0 }, true),
      null,
    );
  });

  it("shows each attention state's own pill online", () => {
    for (const sync of ATTENTION) {
      const pill = syncPill(sync);
      assert.deepEqual(syncStatusView(sync, true), {
        text: pill.text,
        tone: pill.tone,
        offline: false,
        review: sync.kind === "needs_review" ? sync.count : null,
      });
    }
  });

  it("says No connection offline when no work needs review", () => {
    for (const sync of [
      { kind: "synced" } as const,
      { kind: "needs_review", count: 0 } as const,
      ...ATTENTION.filter((state) => state.kind !== "needs_review"),
    ])
      assert.deepEqual(syncStatusView(sync, false), {
        text: copy.noConnection,
        tone: "clear",
        offline: true,
        review: null,
      });
  });

  it("keeps the higher-priority review even when the connection drops", () => {
    const sync = { kind: "needs_review", count: 2 } as const;
    assert.deepEqual(syncStatusView(sync, false), syncStatusView(sync, true));
  });
});

describe("the shared StatusBar draws the view (#821)", () => {
  const bar = read("../src/shell/StatusBar.tsx");

  it("reads one view for the footer and the narrow head, never syncPill", () => {
    assert.match(bar, /const view = syncStatusView\(sync, online\);/);
    assert.doesNotMatch(bar, /syncPill\(/);
    // One status element, drawn by both layouts.
    assert.equal([...bar.matchAll(/\{status\}/g)].length, 2);
  });

  it("keeps the live region mounted and empty in sync, with no box", () => {
    assert.match(
      bar,
      /<span className="status-sync" role="status">\s*\{view \? \(/,
    );
    assert.match(
      read("../src/shell.css"),
      /\.status-sync:empty \{\s*display: contents;\s*\}/,
    );
  });

  it("keeps the footer's facts, the narrow search and the review link", () => {
    for (const kept of [
      /className="status-site"/,
      /<OnShift /,
      /copy\.signedInAs\(personName\)/,
      /copy\.searchAndCommands/,
      /view\.review !== null && onReview/,
    ])
      assert.match(bar, kept);
  });

  it("covers the standard and guest shells through the one StatusBar", () => {
    for (const file of [
      "../src/shell/Shell.tsx",
      "../src/guest/GuestShell.tsx",
    ])
      assert.match(read(file), /<StatusBar\b/);
  });
});
