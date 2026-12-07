import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_SITE_MEDIA,
  durationText,
  fileSizeText,
  isAwaitedMedia,
  type Media,
  markMissingRole,
  mayAttachMedia,
  mayDeleteRecording,
  mayMarkMediaMissing,
  mayPlayRecording,
  mediaOf,
  mediaProgress,
  parseMediaParts,
  partCountOf,
  partLengthOf,
  siteMediaChangesOf,
  siteMediaOf,
} from "../src/media.ts";
import { type Role, roles } from "../src/roles.ts";

const row = (over: Record<string, unknown> = {}) => ({
  id: "11111111-1111-4111-8111-111111111111",
  site_id: "22222222-2222-4222-8222-222222222222",
  work_order_id: "33333333-3333-4333-8333-333333333333",
  kind: "photo",
  mime_type: "image/jpeg",
  byte_size: "2500000",
  part_size: 1048576,
  part_count: 3,
  duration_ms: null,
  digest: "a".repeat(64),
  verified_at: null,
  purged_at: null,
  purge_reason: null,
  deleted_at: null,
  created_by: "dana",
  created_at: "2026-12-03T10:52:00Z",
  ...over,
});

describe("who may attach, play and delete (#160, AI rule 9)", () => {
  it("lets anyone holding a work order row attach, and nobody else", () => {
    const attach = roles.filter((r) => mayAttachMedia([r]));
    assert.deepEqual(attach, [
      "Technician",
      "Team lead",
      "Planner",
      "Supervisor",
      "Manager",
      "Admin",
    ]);
  });

  it("plays a recording for its speaker and for Supervisors, Managers and Admins only", () => {
    const players = roles.filter((r) => mayPlayRecording([r], "dana", "sam"));
    assert.deepEqual(players, ["Supervisor", "Manager", "Admin"]);
    for (const r of roles)
      assert.equal(mayPlayRecording([r], "dana", "dana"), true, r);
  });

  it("deletes a recording only for an Admin", () => {
    const deleters = roles.filter((r: Role) => mayDeleteRecording([r]));
    assert.deepEqual(deleters, ["Admin"]);
  });

  it("marks a file Missing only for a Supervisor, Manager or Admin (WO rule 20)", () => {
    const markers = roles.filter((r: Role) => mayMarkMediaMissing([r]));
    assert.deepEqual(markers, ["Supervisor", "Manager", "Admin"]);
    assert.equal(mayMarkMediaMissing(["Technician", "Manager"]), true);
  });

  it("marks in the highest of Admin, Manager and Supervisor the person holds", () => {
    assert.equal(markMissingRole(["Supervisor", "Manager"]), "Manager");
    assert.equal(
      markMissingRole(["Technician", "Admin", "Supervisor"]),
      "Admin",
    );
    assert.equal(markMissingRole(["Technician", "Planner"]), null);
  });
});

const MARKED = {
  missing_at: "2026-12-05T09:00:00Z",
  missing_by: "sam",
  missing_by_name: "Sam Kim",
  missing_by_role: "Supervisor",
  missing_reason: "Phone dropped in the mixer",
};

describe("media rows and progress", () => {
  it("reads a synced row, with bigint sizes as text", () => {
    const media = mediaOf(row());
    assert.equal(media?.byte_size, 2500000);
    assert.equal(media?.created_at, "2026-12-03T10:52:00.000Z");
    assert.equal(mediaOf({ ...row(), kind: "video" }), null);
  });

  it("counts verified among live media and leaves out deleted and purged ones", () => {
    const media = [
      row({ verified_at: "2026-12-03T11:30:00Z" }),
      row(),
      row({ deleted_at: "2026-12-04T00:00:00Z" }),
      row({ purged_at: "2026-12-04T00:00:00Z", purge_reason: "retention" }),
    ].map((r) => mediaOf(r) as Media);
    assert.deepEqual(mediaProgress(media), { verified: 1, total: 2 });
    assert.equal(mediaProgress([]), null);
  });

  it("reads a Missing mark only when it is whole", () => {
    assert.deepEqual(mediaOf(row(MARKED))?.missing, {
      at: "2026-12-05T09:00:00.000Z",
      by: "sam",
      name: "Sam Kim",
      role: "Supervisor",
      reason: "Phone dropped in the mixer",
    });
    assert.equal(mediaOf(row())?.missing, null);
    assert.equal(
      mediaOf(row({ ...MARKED, missing_reason: null }))?.missing,
      null,
    );
  });

  it("preserves the Missing mark across a serialized server API round-trip", () => {
    const serverMedia = mediaOf(row(MARKED));
    assert.ok(serverMedia);
    const wire = JSON.parse(JSON.stringify(serverMedia));
    const reparsed = mediaOf(wire);
    assert.deepEqual(reparsed, serverMedia);
    assert.ok(reparsed);
    assert.equal(isAwaitedMedia(reparsed), false);
    assert.equal(
      mediaOf({ ...wire, missing: { ...wire.missing, reason: null } })?.missing,
      null,
    );
  });

  it("leaves an unverified file marked Missing out of progress and the Close wait (WO rule 20)", () => {
    const verified = mediaOf(row({ verified_at: "2026-12-03T11:30:00Z" }));
    const missing = mediaOf(row(MARKED));
    const waiting = mediaOf(row());
    assert.ok(verified && missing && waiting);
    assert.deepEqual(mediaProgress([verified, missing]), {
      verified: 1,
      total: 1,
    });
    assert.equal(mediaProgress([missing]), null);
    assert.deepEqual(mediaProgress([verified, missing, waiting]), {
      verified: 1,
      total: 2,
    });
    assert.equal(isAwaitedMedia(missing), false);
    assert.equal(isAwaitedMedia(waiting), true);
    assert.equal(isAwaitedMedia(verified), false);
  });

  it("splits a file into parts, the last one the remainder", () => {
    assert.equal(partCountOf(2_500_000, 1_048_576), 3);
    assert.equal(partLengthOf(2, 2_500_000, 1_048_576), 2_500_000 - 2_097_152);
    assert.equal(partCountOf(1_048_576, 1_048_576), 1);
  });

  it("reads what the parts route answers", () => {
    assert.deepEqual(parseMediaParts({ received: [0, 2], verified_at: null }), {
      received: [0, 2],
      verified_at: null,
    });
    assert.equal(parseMediaParts({ received: [-1], verified_at: null }), null);
  });
});

describe("site media settings (Doc rule 9, AI rule 9)", () => {
  it("defaults to 100 MB and 90 days", () => {
    assert.deepEqual(siteMediaOf({}), DEFAULT_SITE_MEDIA);
    assert.equal(fileSizeText(DEFAULT_SITE_MEDIA.max_file_bytes), "100 MB");
  });

  it("reads a site's own limit and keep rule", () => {
    assert.deepEqual(
      siteMediaOf({
        max_file_bytes: "5242880",
        recording_keep: "forever",
        recording_keep_days: null,
      }),
      {
        max_file_bytes: 5242880,
        recording_keep: "forever",
        recording_keep_days: null,
        language: "en",
      },
    );
  });

  it("refuses a malformed edit field by field", () => {
    assert.deepEqual(siteMediaChangesOf({ max_file_bytes: 0 }), {
      field: "max_file_bytes",
      problem: "bad_size",
    });
    assert.deepEqual(siteMediaChangesOf({ recording_keep_days: 3651 }), {
      field: "recording_keep_days",
      problem: "bad_days",
    });
    assert.deepEqual(
      siteMediaChangesOf({ recording_keep: "until_confirmed" }),
      {
        recording_keep: "until_confirmed",
      },
    );
  });
});

describe("words for sizes and lengths", () => {
  it("names sizes and recording lengths", () => {
    assert.equal(fileSizeText(1.5 * 1024 * 1024), "1.5 MB");
    assert.equal(fileSizeText(800 * 1024), "800 KB");
    assert.equal(durationText(42_000), "0:42");
    assert.equal(durationText(3_729_000), "1:02:09");
  });
});
