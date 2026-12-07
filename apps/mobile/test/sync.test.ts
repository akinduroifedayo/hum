import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { previewStatuses, syncPill } from "../src/shell/sync.ts";

describe("sync pill", () => {
  it("labels and tones the sync states", () => {
    assert.deepEqual(syncPill({ kind: "no-connection" }), {
      label: "No connection",
      word: "No connection",
      tone: "slate",
      spokenLabel: "Sync: No connection",
    });
    assert.deepEqual(syncPill({ kind: "saved-on-device" }), {
      label: "Saved on device",
      word: "Saved on device",
      tone: "amber",
      spokenLabel: "Sync: Saved on device",
    });
    assert.deepEqual(syncPill({ kind: "queued", count: 3 }), {
      label: "Queued · 3",
      word: "Queued",
      tone: "amber",
      spokenLabel: "Sync: Queued, 3 changes",
    });
    assert.deepEqual(syncPill({ kind: "uploading", done: 2, total: 3 }), {
      label: "Uploading · 2 of 3",
      word: "Uploading",
      tone: "focus",
      spokenLabel: "Sync: Uploading, 2 of 3 changes sent",
    });
    assert.deepEqual(syncPill({ kind: "synced", ago: "just-now" }), {
      label: "Synced · Just now",
      word: "Synced",
      tone: "clear",
      spokenLabel: "Sync: Synced, just now",
    });
    assert.deepEqual(syncPill({ kind: "needs-review", count: 1 }), {
      label: "1 needs review",
      word: "Needs review",
      tone: "redline",
      spokenLabel: "Sync: 1 record needs review",
    });
  });

  it("shows how long ago it synced", () => {
    assert.equal(
      syncPill({ kind: "synced", ago: { seconds: 2 } }).label,
      "Synced · 2s",
    );
    assert.equal(
      syncPill({ kind: "synced", ago: { seconds: 2 } }).spokenLabel,
      "Sync: Synced, 2 seconds ago",
    );
    assert.equal(
      syncPill({ kind: "synced", ago: { seconds: 125 } }).label,
      "Synced · 2m",
    );
    assert.equal(
      syncPill({ kind: "synced", ago: { seconds: 3600 } }).spokenLabel,
      "Sync: Synced, 1 hour ago",
    );
  });

  it("speaks singular and plural counts", () => {
    assert.equal(
      syncPill({ kind: "queued", count: 1 }).spokenLabel,
      "Sync: Queued, 1 change",
    );
    assert.equal(
      syncPill({ kind: "needs-review", count: 4 }).label,
      "4 need review",
    );
    assert.equal(
      syncPill({ kind: "needs-review", count: 4 }).spokenLabel,
      "Sync: 4 records need review",
    );
  });

  it("groups large counts in the app-wide readout", () => {
    assert.equal(
      syncPill({ kind: "queued", count: 1234 }).label,
      "Queued · 1,234",
    );
    assert.equal(
      syncPill({ kind: "uploading", done: 1234, total: 5678 }).label,
      "Uploading · 1,234 of 5,678",
    );
    assert.equal(
      syncPill({ kind: "needs-review", count: 1234 }).label,
      "1,234 need review",
    );
  });
});

describe("preview statuses", () => {
  it("cover all six states and a sync error", () => {
    const kinds = new Set(previewStatuses.map((p) => p.status.sync.kind));
    assert.equal(kinds.size, 6);
    assert.ok(previewStatuses.some((p) => p.status.connection === "offline"));
    assert.ok(previewStatuses.some((p) => p.status.syncError !== null));
  });
});
