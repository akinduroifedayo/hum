import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Action, can, type Media, type Role } from "@hum/session";
import { mediaCopy } from "../src/media-copy.ts";
import {
  closeWaits,
  mediaItemOf,
  mediaItems,
  uploadCardOf,
} from "../src/media-model.ts";
import { moveOptions, refusalText } from "../src/work-orders-model.ts";
import { assertNoBannedTerms } from "./glossary.ts";

const DANA = "00000000-0000-4000-8000-0000000000d1";
const SAM = "00000000-0000-4000-8000-0000000000d2";
const ZONE = "America/Chicago";

let n = 0;
function media(over: Partial<Media> = {}): Media {
  n++;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    site_id: "00000000-0000-4000-8000-000000000d02",
    work_order_id: "00000000-0000-4000-8000-0000000000f1",
    kind: "photo",
    mime_type: "image/jpeg",
    byte_size: 2_000_000,
    part_size: 1_048_576,
    part_count: 2,
    duration_ms: null,
    digest: "abc",
    verified_at: "2026-12-03T17:30:00.000Z",
    purged_at: null,
    purge_reason: null,
    deleted_at: null,
    missing: null,
    arrived_after_missing: false,
    created_by: DANA,
    created_at: "2026-12-03T16:52:00.000Z",
    ...over,
  };
}

const recording = (over: Partial<Media> = {}) =>
  media({
    kind: "recording",
    mime_type: "audio/mp4",
    duration_ms: 42_000,
    ...over,
  });

const viewer = (roles: Role[], personId = SAM) => ({
  roles,
  personId,
  timeZone: ZONE,
});

describe("photos and recordings on the work sheet (#160)", () => {
  it("loads a verified photo for any reader and says when Hum verified it", () => {
    const item = mediaItemOf(media(), viewer(["Viewer"]));
    assert.equal(item.loads, true);
    assert.equal(item.line, "Uploaded and verified 11:30");
    assert.equal(item.note, null);
    assert.equal(item.deletable, false);
  });

  it("keeps an unverified photo as a tile that says Uploading", () => {
    const item = mediaItemOf(media({ verified_at: null }), viewer(["Admin"]));
    assert.equal(item.loads, false);
    assert.equal(item.line, "Uploading");
  });

  it("plays a recording only for the speaker and Supervisors, Managers and Admins (AI rule 9)", () => {
    for (const role of ["Supervisor", "Manager", "Admin"] as const)
      assert.equal(mediaItemOf(recording(), viewer([role])).loads, true, role);
    assert.equal(
      mediaItemOf(recording(), viewer(["Technician"], DANA)).loads,
      true,
    );
    for (const role of ["Technician", "Planner", "Viewer"] as const) {
      const item = mediaItemOf(recording(), viewer([role]));
      assert.equal(item.loads, false, role);
      assert.equal(item.length, "0:42");
      assert.equal(
        item.note,
        "Only the speaker and the site’s Supervisors, Managers and Admins can play this recording.",
      );
    }
  });

  it("lets only an Admin delete a recording, and never a photo", () => {
    assert.equal(mediaItemOf(recording(), viewer(["Admin"])).deletable, true);
    assert.equal(
      mediaItemOf(recording(), viewer(["Supervisor"], DANA)).deletable,
      false,
    );
    assert.equal(mediaItemOf(media(), viewer(["Admin"])).deletable, false);
  });

  it("says a cleared recording went after the site's keep time, with no player", () => {
    const item = mediaItemOf(
      recording({
        purged_at: "2027-03-03T00:00:00.000Z",
        purge_reason: "retention",
      }),
      viewer(["Admin"]),
    );
    assert.equal(item.loads, false);
    assert.equal(item.deletable, false);
    assert.equal(item.note, null);
    assert.equal(item.line, mediaCopy.cleared);
  });

  it("splits photos from recordings, oldest first as Hum sent them", () => {
    const [a, b, c] = [media(), recording(), media()];
    const items = mediaItems([a, b, c], viewer(["Admin"]));
    assert.deepEqual(
      items.photos.map((i) => i.id),
      [a.id, c.id],
    );
    assert.deepEqual(
      items.recordings.map((i) => i.id),
      [b.id],
    );
  });
});

describe("Uploading and the Close gate (WO rule 20)", () => {
  const uploading = [
    media(),
    media({ verified_at: null }),
    media({ verified_at: null }),
  ];

  it("shows the card with what is still uploading and the verified count", () => {
    const card = uploadCardOf(uploading, "complete");
    assert.deepEqual(card, {
      title: "Uploading 2 photos",
      count: "1 of 3 files verified",
      verified: 1,
      total: 3,
      waits:
        "Close work order waits until every photo and recording is uploaded and verified.",
    });
    assert.equal(
      uploadCardOf([recording({ verified_at: null })], "in_progress")?.title,
      "Uploading 1 recording",
    );
    assert.equal(
      uploadCardOf(
        [media({ verified_at: null }), recording({ verified_at: null })],
        "complete",
      )?.count,
      "0 of 2 files verified",
    );
  });

  it("drops the card once everything kept is verified, and counts no cleared recording", () => {
    assert.equal(uploadCardOf([], "complete"), null);
    assert.equal(uploadCardOf([media(), recording()], "complete"), null);
    const cleared = recording({
      verified_at: null,
      purged_at: "2027-03-03T00:00:00.000Z",
      purge_reason: "retention",
    });
    assert.equal(uploadCardOf([media(), cleared], "complete"), null);
    assert.equal(closeWaits([media(), cleared]), false);
  });

  it("disables Close with the reason while media is uploading", () => {
    const may = (action: Action) => can("Supervisor", action);
    assert.ok(closeWaits(uploading));
    const [close] = moveOptions("complete", may, closeWaits(uploading));
    assert.equal(close?.kind, "close");
    assert.equal(close?.disabled, true);
    assert.equal(close?.effect, mediaCopy.closeWaits);
    assert.equal(moveOptions("complete", may)[0]?.disabled, false);
    assert.ok(
      moveOptions("in_progress", may, true).every((o) => !o.disabled),
      "only Close waits",
    );
  });

  it("puts Hum's refusal of an early Close in plain words", () => {
    assert.equal(
      refusalText({ error: "work_order_media_uploading" }, "WO-1048", null),
      "Close work order waits until every photo and recording is uploaded and verified. Nothing was changed.",
    );
  });
});

describe("media words", () => {
  it("keep out the words the glossary bans", () => {
    const texts = Object.values(mediaCopy).flatMap((v) =>
      typeof v === "string"
        ? [v]
        : [(v as (a: number, b: number) => string)(2, 1)],
    );
    assertNoBannedTerms(texts);
  });
});
