import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { previewStatuses, syncPill } from "../src/shell/sync.ts";

describe("sync pill", () => {
  it("labels and tones the five states as DESIGN.md SIG-05", () => {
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
});

describe("preview statuses", () => {
  it("cover the five states, offline and a sync error", () => {
    const kinds = new Set(previewStatuses.map((p) => p.status.sync.kind));
    assert.equal(kinds.size, 5);
    assert.ok(previewStatuses.some((p) => p.status.connection === "offline"));
    assert.ok(previewStatuses.some((p) => p.status.syncError !== null));
  });
});
