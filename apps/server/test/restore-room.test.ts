import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RestoreManifest } from "../src/restore-manifest.ts";
import {
  type LogRules,
  leastRoom,
  logRoom,
  restoreRoom,
  stagingFree,
  stagingRoom,
} from "../src/restore-room.ts";

const MB = 1e6;
const GB = 1e9;
/** PostgreSQL's own defaults. */
const log: LogRules = { most: 1024 ** 3, kept: 0, keepsAll: false };

const manifest = (records: number, stored: number, flags: number) =>
  ({
    files: [
      { path: "records/event.jsonl", bytes: records },
      { path: "files/photos/a.jpg", bytes: stored, record: { type: "media" } },
      {
        path: "files/flag-photos/b.jpg",
        bytes: flags,
        record: { type: "equipment_flag_photo" },
      },
      { path: "csv/event.csv", bytes: 900 * GB },
    ],
  }) as unknown as RestoreManifest;

describe("the room a restore needs", () => {
  it("is above the most that each measured restore took", () => {
    // Loaded on PostgreSQL 16, in MB: the package's records, files and flag
    // photos, how far the tables grew, and the most log and temporary files.
    const measured = {
      "1,500 photos": [2.8, 600, 0, 645.2, 687.9, 0],
      "400 flag photos": [0.3, 0, 240, 347.5, 385.9, 0],
      "50,000 work orders": [189.1, 0, 0, 149.9, 184.5, 0],
      "400,000 readings": [174.4, 0, 0, 148.5, 234.9, 0],
      "200,000 events to mark as sent": [118.6, 0, 0, 141.4, 234.9, 0],
      "100,000 tiny photos": [125.8, 102.4, 0, 220.1, 285.2, 0],
      "one long row": [15.2, 0, 0, 15.5, 33.6, 30],
    };
    for (const [name, sizes] of Object.entries(measured)) {
      const [records = 0, stored = 0, flags = 0, ...took] = sizes;
      const peak = took.reduce((sum, n) => sum + n, 0);
      const room =
        restoreRoom(manifest(records * MB, stored * MB, flags * MB), log) / MB;
      assert.ok(room > peak, `${name}: ${room} for ${peak}`);
    }
  });

  it("counts the log up to what the server keeps, or all of it", () => {
    assert.equal(logRoom(100, { most: 1000, kept: 50, keepsAll: false }), 100);
    assert.equal(logRoom(9e9, { most: 1000, kept: 50, keepsAll: false }), 1550);
    assert.equal(logRoom(9e9, { most: 1000, kept: 50, keepsAll: true }), 9e9);
  });

  it("lets an upload start exactly when the least it needs is free", () => {
    const largest = 100 * GB;
    for (const rules of [log, { ...log, most: 32 * MB }])
      for (const size of [
        1,
        15,
        16,
        17,
        4096,
        63 * MB + 1,
        4.2 * GB,
        largest,
      ]) {
        const needed = leastRoom(size, rules);
        const takes = (free: number) =>
          stagingRoom(size) <= stagingFree(free, rules, largest);
        assert.ok(takes(needed), `${size}`);
        assert.ok(!takes(needed - 1), `${size}`);
      }
    assert.equal(stagingFree(0, log, largest), 0);
    assert.equal(stagingFree(9e15, log, largest), stagingRoom(largest));
  });
});
