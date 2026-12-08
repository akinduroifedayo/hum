import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { type Action, can, MEDIA_PART_BYTES, type Role } from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import { DeviceStore, type MediaItem } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { workOrderCopy as words } from "../src/work-orders/copy.ts";
import {
  attachmentsOf,
  attachTaken,
  fileDigest,
  mediaWaiting,
  planFile,
  playbackText,
  stoppedText,
  workOrderPill,
} from "../src/work-orders/media.ts";
import {
  closeWaitsNote,
  moveRows,
  refusalWhy,
  refusedCardOf,
} from "../src/work-orders/model.ts";
import { assertNoBannedTerms } from "./glossary.ts";

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const ORDER = "4e5f6071-8293-4a41-b5c6-d7e8f9012345";
const ME = "0d9c8b7a-6f5e-4d3c-8b2a-1f0d7c3b9a01";
const SAM = "1e2d3c4b-5a69-4788-9a0b-1c2d3e4f5a6b";
const DALLAS = {
  name: "Dallas Plant 02",
  max_file_bytes: 100 * 1024 * 1024,
  time_zone: "America/Chicago",
};
const MB = 1024 * 1024;

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});
const tmp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-media-"));
  dirs.push(dir);
  return dir;
};

const readPart = async (file: string, offset: number, length: number) => {
  const handle = await fs.promises.open(file, "r");
  try {
    const out = new Uint8Array(length);
    const { bytesRead } = await handle.read(out, 0, length, offset);
    return out.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
};

function fileOf(size: number) {
  const bytes = new Uint8Array(randomBytes(size));
  const file = path.join(tmp(), "taken.jpg");
  fs.writeFileSync(file, bytes);
  return { file, bytes };
}

function phone(): DeviceStore {
  return DeviceStore.open(nodeSqliteDriver(path.join(tmp(), "phone.sqlite")));
}

/** A media row as a pull brings it, or an item as `mediaOn` gives it. */
function item(
  patch: Partial<MediaItem> & { data?: Record<string, unknown> } = {},
): MediaItem {
  const { data, ...rest } = patch;
  return {
    id: "7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d",
    verified: false,
    sync: "uploading",
    path: null,
    acked: 0,
    refusal: null,
    failure: null,
    missing: null,
    ...rest,
    data: {
      id: "7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d",
      site_id: SITE,
      work_order_id: ORDER,
      kind: "recording",
      mime_type: "audio/mp4",
      byte_size: 300_000,
      part_size: MEDIA_PART_BYTES,
      part_count: 1,
      duration_ms: 42_000,
      digest: "ab".repeat(32),
      created_by: SAM,
      ...data,
    } as MediaItem["data"],
  };
}

describe("a photo or recording's file on the phone (#160, Doc rule 9)", () => {
  it("names the site's own limit when a file is too large, and sends nothing", () => {
    assert.deepEqual(planFile("photo", 142 * MB, DALLAS), {
      ok: false,
      problem:
        "This photo is 142 MB. Dallas Plant 02 takes files up to 100 MB.",
    });
    assert.deepEqual(planFile("recording", 101 * MB, DALLAS), {
      ok: false,
      problem:
        "This voice note is 101 MB. Dallas Plant 02 takes files up to 100 MB.",
    });
    assert.equal(planFile("photo", 0, DALLAS).ok, false);
  });

  it("splits a file into 1 MiB parts, the last one shorter", () => {
    assert.deepEqual(planFile("photo", 100 * MB, DALLAS), {
      ok: true,
      part_size: MEDIA_PART_BYTES,
      part_count: 100,
    });
    assert.deepEqual(planFile("photo", 2 * MB + 1, DALLAS), {
      ok: true,
      part_size: MEDIA_PART_BYTES,
      part_count: 3,
    });
    assert.deepEqual(planFile("recording", 1, DALLAS), {
      ok: true,
      part_size: MEDIA_PART_BYTES,
      part_count: 1,
    });
  });

  it("digests the file part by part the way Hum checks it", async () => {
    const size = 2 * MEDIA_PART_BYTES + 777;
    const { file, bytes } = fileOf(size);
    const parts = [0, 1, 2].map((i) =>
      sha256(bytes.subarray(i * MEDIA_PART_BYTES, (i + 1) * MEDIA_PART_BYTES)),
    );
    const reads: number[] = [];
    const digest = await fileDigest(file, size, MEDIA_PART_BYTES, (p, o, l) => {
      reads.push(l);
      return readPart(p, o, l);
    });
    assert.equal(digest, mediaDigest(parts));
    assert.deepEqual(reads, [MEDIA_PART_BYTES, MEDIA_PART_BYTES, 777]);
  });

  it("attaches a recording with its details and file, and keeps the work order Saved on device until it goes", async () => {
    const store = phone();
    const { file, bytes } = fileOf(MEDIA_PART_BYTES + 10);
    const made = await attachTaken(
      store,
      {
        siteId: SITE,
        workOrderId: ORDER,
        kind: "recording",
        path: file,
        byteSize: bytes.length,
        durationMs: 42_400,
      },
      DALLAS,
      readPart,
    );
    assert.ok(made.ok);
    const [sent] = store.outbox();
    assert.equal(sent?.change.table, "media");
    assert.deepEqual(
      {
        ...sent?.change.fields,
        digest:
          sent?.change.fields.digest ===
          mediaDigest([
            sha256(bytes.subarray(0, MEDIA_PART_BYTES)),
            sha256(bytes.subarray(MEDIA_PART_BYTES)),
          ]),
      },
      {
        kind: "recording",
        mime_type: "audio/mp4",
        byte_size: MEDIA_PART_BYTES + 10,
        part_size: MEDIA_PART_BYTES,
        part_count: 2,
        duration_ms: 42_400,
        digest: true,
        work_order_id: ORDER,
      },
    );
    const [mine] = store.mediaOn("work_order", ORDER);
    assert.equal(mine?.path, file);
    assert.equal(mine?.sync, "saved_on_device");
    assert.equal(store.mediaInFlight(), 1);
    store.close();
  });

  it("sends a recording's 48 peaks with its details, and none for a photo (#282)", async () => {
    const store = phone();
    const peaks = Array.from({ length: 48 }, (_, i) => (i % 5) / 5);
    const { file, bytes } = fileOf(2000);
    const made = await attachTaken(
      store,
      {
        siteId: SITE,
        workOrderId: ORDER,
        kind: "recording",
        path: file,
        byteSize: bytes.length,
        durationMs: 8_000,
        peaks,
      },
      DALLAS,
      readPart,
    );
    assert.ok(made.ok);
    const shot = fileOf(2000);
    await attachTaken(
      store,
      {
        siteId: SITE,
        workOrderId: ORDER,
        kind: "photo",
        path: shot.file,
        byteSize: shot.bytes.length,
        durationMs: null,
        peaks,
      },
      DALLAS,
      readPart,
    );
    const [recording, photo] = store.outbox();
    assert.deepEqual(recording?.change.fields.peaks, peaks);
    assert.equal(photo?.change.fields.kind, "photo");
    assert.ok(!("peaks" in (photo?.change.fields ?? {})));
    const row = attachmentsOf(
      store.mediaOn("work_order", ORDER),
      { roles: ["Technician"], personId: ME },
      "in_progress",
      DALLAS,
    ).rows.find((r) => r.kind === "recording");
    assert.deepEqual(row?.peaks, peaks);
    assert.equal(row?.durationMs, 8_000);
    store.close();
  });

  it("stores nothing for a file over the site's limit", async () => {
    const store = phone();
    const { file } = fileOf(2000);
    const made = await attachTaken(
      store,
      {
        siteId: SITE,
        workOrderId: ORDER,
        kind: "photo",
        path: file,
        byteSize: 2000,
        durationMs: null,
      },
      { name: "Dallas Plant 02", max_file_bytes: 1000, time_zone: "UTC" },
      readPart,
    );
    assert.deepEqual(made, {
      ok: false,
      problem: "This photo is 2 KB. Dallas Plant 02 takes files up to 1 KB.",
    });
    assert.equal(store.outbox().length, 0);
    assert.equal(store.mediaInFlight(), 0);
    store.close();
  });

  it("says the photo didn't save when its file is shorter than it claimed", async () => {
    const store = phone();
    const { file } = fileOf(100);
    const made = await attachTaken(
      store,
      {
        siteId: SITE,
        workOrderId: ORDER,
        kind: "photo",
        path: file,
        byteSize: 500,
        durationMs: null,
      },
      DALLAS,
      readPart,
    );
    assert.deepEqual(made, {
      ok: false,
      problem: "The photo didn’t save. Try again.",
    });
    assert.equal(store.outbox().length, 0);
    store.close();
  });
});

describe("photos and recordings on the work order page (#160, AI rule 9)", () => {
  const who = (role: Role, personId = ME) => ({ roles: [role], personId });

  it("offers Photo and Voice note to the roles that work on work orders, and never once it's Closed or Cancelled", () => {
    for (const role of ["Technician", "Planner", "Supervisor"] as const)
      assert.ok(attachmentsOf([], who(role), "in_progress", DALLAS).capture);
    assert.ok(!attachmentsOf([], who("Viewer"), "in_progress", DALLAS).capture);
    assert.ok(!attachmentsOf([], who("Requester"), "approved", DALLAS).capture);
    for (const status of ["closed", "cancelled"] as const)
      assert.ok(!attachmentsOf([], who("Supervisor"), status, DALLAS).capture);
  });

  it("lets the speaker and the site's Supervisors, Managers and Admins play a recording, and shows the rest its length only", () => {
    const peaks = Array.from({ length: 48 }, () => 0.5);
    const sams = item({ verified: true, sync: "synced", data: { peaks } });
    const row = (role: Role, personId = ME) =>
      attachmentsOf([sams], who(role, personId), "complete", DALLAS).rows[0];
    assert.equal(row("Technician")?.length, "0:42");
    assert.equal(row("Technician")?.mayPlay, false);
    assert.equal(row("Technician")?.playRestricted, true);
    assert.equal(row("Technician")?.peaks, null);
    assert.match(row("Technician")?.label ?? "", /^Recording 0:42/);
    assert.equal(row("Planner")?.mayPlay, false);
    assert.equal(row("Technician", SAM)?.mayPlay, true);
    assert.deepEqual(row("Technician", SAM)?.peaks, peaks);
    for (const role of ["Supervisor", "Manager", "Admin"] as const)
      assert.equal(row(role)?.mayPlay, true);
  });

  it("lets a person play their own unsent recording from the phone, and nobody a remote one Hum hasn't verified", () => {
    const own = item({
      sync: "saved_on_device",
      path: "file:///hum-media/own.m4a",
      data: { created_by: null },
    });
    assert.equal(
      attachmentsOf([own], who("Technician"), "in_progress", DALLAS).rows[0]
        ?.mayPlay,
      true,
    );
    const remote = item({ sync: "uploading" });
    assert.equal(
      attachmentsOf([remote], who("Supervisor"), "in_progress", DALLAS).rows[0]
        ?.mayPlay,
      false,
    );
    const photo = item({ data: { kind: "photo", duration_ms: null } });
    const photoRow = attachmentsOf([photo], who("Admin"), "in_progress", DALLAS)
      .rows[0];
    assert.equal(photoRow?.mayPlay, false);
    assert.equal(photoRow?.length, null);
  });

  it("draws no waveform from peaks that aren’t 48 numbers from 0 to 1 (#282)", () => {
    const remote = item({ data: { peaks: [0.5] } });
    const row = attachmentsOf([remote], who("Admin"), "in_progress", DALLAS)
      .rows[0];
    assert.equal(row?.peaks, null);
    assert.equal(row?.durationMs, 42_000);
  });

  it("shows each file's own state, with Needs review in plain words", () => {
    const state = (patch: Partial<MediaItem>) => {
      const row = attachmentsOf(
        [item(patch)],
        who("Technician", SAM),
        "in_progress",
        DALLAS,
      ).rows[0];
      return [row?.pill.label, row?.pill.reason];
    };
    assert.deepEqual(state({ sync: "saved_on_device" }), [
      "Saved on device",
      null,
    ]);
    assert.deepEqual(state({ sync: "queued" }), ["Queued", null]);
    assert.deepEqual(state({ sync: "uploading" }), ["Uploading", null]);
    assert.deepEqual(state({ sync: "synced", verified: true }), [
      "Synced",
      null,
    ]);
    assert.deepEqual(
      state({ sync: "needs_review", failure: "media_digest_mismatch" }),
      ["Needs review", "The file didn’t arrive whole at Hum."],
    );
    assert.deepEqual(state({ sync: "needs_review", failure: "file_missing" }), [
      "Needs review",
      "The file is no longer on this phone.",
    ]);
    const refused = (reason: string, detail?: string) =>
      ({
        change: {} as never,
        reason,
        detail,
      }) as MediaItem["refusal"];
    assert.deepEqual(
      state({
        sync: "needs_review",
        refusal: refused("invalid", "file_too_large"),
      }),
      ["Needs review", "Dallas Plant 02 takes files up to 100 MB."],
    );
    assert.deepEqual(
      state({ sync: "needs_review", refusal: refused("not_allowed") }),
      ["Needs review", "Your role doesn’t allow adding it."],
    );
    const row = attachmentsOf(
      [item({ sync: "needs_review", failure: "part_mismatch" })],
      who("Technician", SAM),
      "in_progress",
      DALLAS,
    ).rows[0];
    assert.equal(
      row?.label,
      "Voice note, 0:42, Needs review, The file didn’t arrive whole at Hum.",
    );
  });

  it("shows a file marked Missing with who marked it, in which role, at the site's time, and why in quotes, and its own state on the phone still sending it (WO rule 20)", () => {
    const mark = {
      at: "2026-12-05T21:40:00.000Z",
      by: SAM,
      name: "Sam Kim",
      role: "Supervisor" as const,
      reason: "Phone lost on the line",
    };
    const row = (patch: Partial<MediaItem>) =>
      attachmentsOf([item(patch)], who("Viewer"), "closed", DALLAS).rows[0];
    const elsewhere = row({ sync: "synced", missing: mark });
    assert.deepEqual(elsewhere?.pill, {
      label: "Missing",
      tone: "slate",
      reason: null,
    });
    assert.equal(
      elsewhere?.missing,
      "Marked missing by Sam Kim, Supervisor · 15:40",
    );
    assert.equal(elsewhere?.missingReason, "“Phone lost on the line”");
    const sending = row({ sync: "uploading", missing: mark, path: "/f.m4a" });
    assert.equal(sending?.pill.label, "Uploading");
    assert.equal(
      sending?.label,
      "Recording 0:42, Uploading, Marked missing by Sam Kim, Supervisor · 15:40, “Phone lost on the line”",
    );
    assert.equal(row({ sync: "synced", verified: true })?.missing, null);
  });

  it("reads Uploading · N of M files verified on a work order whose files are on their way", () => {
    assert.equal(
      workOrderPill("uploading", { verified: 1, total: 3 })?.label,
      "Uploading · 1 of 3 files verified",
    );
    assert.equal(
      workOrderPill("uploading", { verified: 0, total: 1 })?.label,
      "Uploading · 0 of 1 file verified",
    );
    assert.equal(workOrderPill("uploading", null)?.label, "Uploading");
    assert.equal(
      workOrderPill("queued", { verified: 0, total: 2 })?.label,
      "Queued",
    );
    assert.equal(workOrderPill("synced", { verified: 2, total: 2 }), null);
  });

  it("doesn't offer Close until Hum has verified every photo and recording, and says why", () => {
    const supervisor = (a: Action) => can("Supervisor", a);
    const waiting = mediaWaiting([
      item({ verified: true }),
      item({ verified: false }),
    ]);
    assert.equal(waiting, 1);
    assert.deepEqual(
      moveRows("complete", supervisor, waiting).map((r) => r.kind),
      ["back"],
    );
    assert.equal(
      closeWaitsNote("complete", supervisor, waiting),
      "Close work order waits until every photo and recording is uploaded and verified, or marked missing.",
    );
    assert.deepEqual(
      moveRows("complete", supervisor, 0).map((r) => r.kind),
      ["close", "back"],
    );
    assert.equal(closeWaitsNote("complete", supervisor, 0), null);
    assert.equal(
      closeWaitsNote("complete", (a) => can("Technician", a), waiting),
      null,
      "no note for a role that can't close",
    );
    const refusedOnly = mediaWaiting([
      item({
        refusal: { change: {} as never, reason: "invalid" },
        sync: "needs_review",
      }),
    ]);
    assert.equal(refusedOnly, 0, "a file Hum refused never holds Close");
    const markedOnly = mediaWaiting([
      item({
        missing: {
          at: "2026-12-05T09:00:00.000Z",
          by: SAM,
          name: "Sam Kim",
          role: "Supervisor",
          reason: "Phone lost on the line",
        },
      }),
    ]);
    assert.equal(markedOnly, 0, "a file marked Missing never holds Close");
  });

  it("says a queued close was refused because a file wasn't verified yet", () => {
    const refusal = {
      change_id: "c1",
      reason: "invalid" as const,
      detail: "work_order_media_uploading",
      move: { from: "complete" as const, kind: "close" as const },
      priority: null,
      readiness: null,
      made_at: "2026-12-03T10:52:00.000Z",
    };
    assert.equal(refusalWhy(refusal, []), "media");
    const { card } = refusedCardOf(
      { code: "WO-1048", refusal },
      [],
      null,
      "America/Chicago",
    );
    assert.equal(
      card?.body,
      "You moved WO-1048 to Closed on this phone at 04:52. Hum hadn’t verified every photo and recording on it yet. Nothing else changed.",
    );
  });

  it("announces a stopped recording with its length", () => {
    assert.equal(stoppedText(42_300), "Stopped, 42 seconds");
    assert.equal(stoppedText(1_200), "Stopped, 1 second");
  });

  it("counts a voice note up while it plays or waits paused, and shows its length otherwise", () => {
    const at = (currentTime: number, didJustFinish = false) => ({
      currentTime,
      duration: 40.2,
      didJustFinish,
    });
    assert.equal(playbackText("0:40", null), "0:40");
    assert.equal(playbackText("0:40", at(0)), "0:40");
    assert.equal(playbackText("0:40", at(12.7)), "0:12 / 0:40");
    assert.equal(playbackText("0:40", at(39.9)), "0:39 / 0:40");
    assert.equal(playbackText("0:40", at(40.2, true)), "0:40");
    assert.equal(playbackText("0:40", at(40.2)), "0:40 / 0:40");
    assert.equal(playbackText("0:40", at(40.3)), "0:40");
  });

  it("keeps out the words the glossary bans", () => {
    assertNoBannedTerms([
      words.photosAndRecordings,
      words.photo,
      words.voiceNote,
      words.stopRecording,
      words.recordingNow,
      words.closeWaits,
      words.cameraDenied,
      words.microphoneDenied,
      words.fileNotWhole,
      words.fileMissing,
      words.fileChanged,
      words.fileRole,
      words.fileLocked,
      words.fileRefused,
      words.uploadingVerified(1, 3),
      words.tooLarge("photo", "142 MB", "Dallas Plant 02", "100 MB"),
      words.missing,
      words.markedBy("Sam Kim", "Supervisor", "15:40"),
      words.quoted("Phone lost on the line"),
    ]);
  });
});
