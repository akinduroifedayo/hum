import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RestoreManifest } from "../src/restore-manifest.ts";
import {
  type LogRules,
  leastRoom,
  logRoom,
  type Room,
  restoreRoom,
  shortest,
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

  const limit = 80 * GB;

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
        const [disk, stated] = [undefined, limit].map((l) => ({
          free: leastRoom(size, rules, l),
          limit: l,
        }));
        assert.ok(disk && stated && stated.free < disk.free);
        const takes = (...rooms: Room[]) =>
          stagingRoom(size) <= stagingFree(rooms, rules, largest);
        assert.ok(takes(disk, stated), `${size}`);
        for (const short of [disk, stated]) {
          const less = { ...short, free: short.free - 1 };
          assert.ok(!takes(less), `${size}`);
          assert.ok(!takes(less, short === disk ? stated : disk), `${size}`);
        }
      }
    assert.equal(stagingFree([{ free: 0 }], log, largest), 0);
    assert.equal(stagingFree([{ free: -MB, limit }], log, largest), 0);
    assert.equal(
      stagingFree([{ free: 9e15 }], log, largest),
      stagingRoom(largest),
    );
  });

  it("refuses no photos after the upload that it let start", () => {
    // Sent through Hum on PostgreSQL 16, in MB: the ZIP, its records, its
    // photos of 400 KB, and what the parts and the log took of the disk.
    const sent = [
      [100.2, 0.5, 100, 104.2, 100.7],
      [600.9, 2.8, 600, 624.4, 637.5],
      [4205.9, 18.3, 4200, 4369.9, 1040.2],
    ];
    for (const [
      zip = 0,
      records = 0,
      photos = 0,
      parts = 0,
      left = 0,
    ] of sent) {
      const needed = restoreRoom(manifest(records * MB, photos * MB, 0), log);
      const least = leastRoom(zip * MB, log);
      assert.ok(least - (parts + left) * MB >= needed, `${zip}`);
      const most = leastRoom(zip * MB, log, limit);
      assert.ok(most - parts * MB >= needed, `${zip}`);
    }
  });

  it("asks for no more before the upload than after it, whatever the file holds", () => {
    // The ZIP, and its records, files and flag photos, in MB.
    const made = [
      [600.9, 2.8, 600, 0],
      [240.2, 0.3, 0, 240],
      [6, 189.1, 0, 0],
      [12.5, 174.4, 0, 0],
      [8.6, 118.6, 0, 0],
      [136.2, 125.8, 102.4, 0],
      [0.1, 15.2, 0, 0],
    ];
    for (const [zip = 0, ...held] of made) {
      const [records = 0, stored = 0, flags = 0] = held.map((n) => n * MB);
      assert.ok(
        leastRoom(zip * MB, log, limit) <=
          stagingRoom(zip * MB) +
            restoreRoom(manifest(records, stored, flags), log),
        `${zip}`,
      );
    }
  });

  it("tells the shorter room, and a limit as the number to set", () => {
    const needs = () => 9 * GB;
    const disk = { free: 8 * GB };
    assert.deepEqual(shortest([disk], needs), { needed: 9 * GB, free: 8 * GB });
    const stated = { free: 7 * GB, limit: 10 * GB };
    assert.deepEqual(shortest([disk, stated], needs), {
      needed: 12 * GB,
      free: 10 * GB,
    });
    assert.deepEqual(shortest([{ free: 9 * GB, limit: 12 * GB }], needs), {
      needed: 12 * GB,
      free: 12 * GB,
    });
  });
});
