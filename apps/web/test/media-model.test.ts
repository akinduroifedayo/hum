import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Action, can, type Media, type Role } from "@hum/session";
import { mediaCopy } from "../src/media-copy.ts";
import {
  closeWaits,
  markProblem,
  markReasonError,
  mediaItemOf,
  mediaItems,
  uploadCardOf,
} from "../src/media-model.ts";
import { createWorkOrdersApi } from "../src/work-orders-api.ts";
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
    const item = mediaItemOf(media(), viewer(["Viewer"]), "complete");
    assert.equal(item.loads, true);
    assert.equal(item.line, "Uploaded and verified 11:30");
    assert.equal(item.note, null);
    assert.equal(item.deletable, false);
  });

  it("keeps an unverified photo as a tile that says Uploading", () => {
    const item = mediaItemOf(
      media({ verified_at: null }),
      viewer(["Admin"]),
      "complete",
    );
    assert.equal(item.loads, false);
    assert.equal(item.line, "Uploading");
  });

  it("plays a recording only for the speaker and Supervisors, Managers and Admins (AI rule 9)", () => {
    for (const role of ["Supervisor", "Manager", "Admin"] as const)
      assert.equal(
        mediaItemOf(recording(), viewer([role]), "complete").loads,
        true,
        role,
      );
    assert.equal(
      mediaItemOf(recording(), viewer(["Technician"], DANA), "complete").loads,
      true,
    );
    for (const role of ["Technician", "Planner", "Viewer"] as const) {
      const item = mediaItemOf(recording(), viewer([role]), "complete");
      assert.equal(item.loads, false, role);
      assert.equal(item.length, "0:42");
      assert.equal(item.durationMs, 42_000);
      assert.equal(
        item.note,
        "Only the speaker and the site’s Supervisors, Managers and Admins can play this recording.",
      );
    }
  });

  it("lets only an Admin delete a recording, and never a photo", () => {
    assert.equal(
      mediaItemOf(recording(), viewer(["Admin"]), "complete").deletable,
      true,
    );
    assert.equal(
      mediaItemOf(recording(), viewer(["Supervisor"], DANA), "complete")
        .deletable,
      false,
    );
    assert.equal(
      mediaItemOf(media(), viewer(["Admin"]), "complete").deletable,
      false,
    );
  });

  it("says a cleared recording went after the site's keep time, with no player", () => {
    const item = mediaItemOf(
      recording({
        purged_at: "2027-03-03T00:00:00.000Z",
        purge_reason: "retention",
      }),
      viewer(["Admin"]),
      "complete",
    );
    assert.equal(item.loads, false);
    assert.equal(item.deletable, false);
    assert.equal(item.note, null);
    assert.equal(item.line, mediaCopy.cleared);
  });

  it("splits photos from recordings, oldest first as Hum sent them", () => {
    const [a, b, c] = [media(), recording(), media()];
    const items = mediaItems([a, b, c], viewer(["Admin"]), "complete");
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
        "Close work order waits until every photo and recording is uploaded and verified, or marked missing.",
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
      "Close work order waits until every photo and recording is uploaded and verified, or marked missing. Nothing was changed.",
    );
  });
});

describe("a file marked Missing (WO rule 20)", () => {
  const SAM_MARK = {
    at: "2026-12-05T21:40:00.000Z",
    by: SAM,
    name: "Sam Kim",
    role: "Supervisor" as const,
    reason: "Phone lost on the line",
  };
  const missing = (over: Partial<Media> = {}) =>
    media({ verified_at: null, missing: SAM_MARK, ...over });

  it("offers Mark missing only to a Supervisor, Manager or Admin, on a file still on its way, before Close or Cancel", () => {
    const waiting = media({ verified_at: null });
    for (const role of ["Supervisor", "Manager", "Admin"] as const)
      assert.equal(
        mediaItemOf(waiting, viewer([role]), "complete").markable,
        true,
        role,
      );
    for (const role of [
      "Technician",
      "Team lead",
      "Planner",
      "Viewer",
    ] as const)
      assert.equal(
        mediaItemOf(waiting, viewer([role]), "complete").markable,
        false,
        role,
      );
    const admin = viewer(["Admin"]);
    assert.equal(mediaItemOf(media(), admin, "complete").markable, false);
    assert.equal(mediaItemOf(missing(), admin, "complete").markable, false);
    assert.equal(mediaItemOf(waiting, admin, "closed").markable, false);
    assert.equal(mediaItemOf(waiting, admin, "cancelled").markable, false);
  });

  it("shows the Missing pill with who marked it, in which role, at the site's time, and why in quotes", () => {
    const item = mediaItemOf(missing(), viewer(["Viewer"]), "closed");
    assert.equal(item.missing, true);
    assert.equal(item.loads, false);
    assert.equal(item.line, "Marked missing by Sam Kim, Supervisor · 15:40");
    assert.equal(item.detail, "“Phone lost on the line”");
    assert.equal(
      mediaItemOf(media(), viewer(["Viewer"]), "closed").detail,
      null,
    );
  });

  it("says a file arrived after it was marked, once Hum verified it", () => {
    const item = mediaItemOf(
      media({ arrived_after_missing: true }),
      viewer(["Viewer"]),
      "closed",
    );
    assert.equal(item.missing, false);
    assert.equal(item.line, "Uploaded and verified 11:30");
    assert.equal(item.detail, "Arrived after it was marked missing");
  });

  it("lets Close through once every file is verified or marked, and leaves marked ones out of the card", () => {
    assert.equal(closeWaits([media(), missing()]), false);
    assert.equal(uploadCardOf([media(), missing()], "complete"), null);
    assert.equal(uploadCardOf([missing(), missing()], "complete"), null);
    const card = uploadCardOf(
      [media(), missing(), media({ verified_at: null })],
      "complete",
    );
    assert.equal(card?.title, "Uploading 1 photo");
    assert.equal(card?.count, "1 of 2 files verified");
    assert.ok(closeWaits([missing(), media({ verified_at: null })]));
  });

  it("asks for a reason naming the work order its readers open", () => {
    assert.equal(
      mediaCopy.markReasonHelp("WO-1048"),
      "People who open WO-1048 later will see it.",
    );
    assert.equal(
      markReasonError("  ", "WO-1048"),
      "Give a reason. People who open WO-1048 later will see it.",
    );
    assert.equal(
      markReasonError("x".repeat(501), "WO-1048"),
      "Keep the reason to 500 characters.",
    );
    assert.equal(markReasonError("Phone lost", "WO-1048"), null);
  });

  it("confirms the mark in the toast", () => {
    assert.equal(
      mediaCopy.marked,
      "Marked missing. Close no longer waits for it.",
    );
  });

  it("puts Hum's refusals of a mark in plain words", () => {
    assert.equal(markProblem("not_allowed"), mediaCopy.markRefused);
    assert.equal(markProblem("media_verified"), mediaCopy.markArrived);
    assert.equal(markProblem("media_already_missing"), mediaCopy.markTaken);
    assert.equal(markProblem("work_order_locked"), mediaCopy.markLocked);
    assert.equal(markProblem("no_connection"), mediaCopy.markNoConnection);
    assert.equal(markProblem("server_error"), mediaCopy.markFailed);
  });
});

describe("the Mark missing call", () => {
  const answering =
    (status: number, body: unknown): typeof fetch =>
    async (input, init) => {
      assert.equal(String(input), "/api/media/abc/missing");
      assert.deepEqual(JSON.parse(String(init?.body)), { reason: "Lost" });
      return new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });
    };

  it("reads the marked file Hum answers", async () => {
    const marked = {
      ...media({ verified_at: null }),
      missing_at: "2026-12-05T09:00:00Z",
      missing_by: SAM,
      missing_by_name: "Sam Kim",
      missing_by_role: "Supervisor",
      missing_reason: "Lost",
    };
    const result = await createWorkOrdersApi(
      answering(200, { media: marked }),
    ).markMissing("abc", "Lost");
    assert.equal(result.ok && result.value.missing?.name, "Sam Kim");
  });

  it("reads a refusal Hum gives", async () => {
    const result = await createWorkOrdersApi(
      answering(409, { error: "media_verified" }),
    ).markMissing("abc", "Lost");
    assert.deepEqual(result, { ok: false, error: { error: "media_verified" } });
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
