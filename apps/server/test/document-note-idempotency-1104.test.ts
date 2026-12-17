import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { mediaDigest, sha256 } from "@hum/sync";
import { dispatchEvents } from "../src/notifications.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const PART = 64 * 1024;

let h: SyncHarness;

async function call(
  token: string,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const raw = body instanceof Uint8Array;
  const res = await h.app.request(`http://hum.test${path}`, {
    method,
    headers: {
      ...h.bearer(token),
      ...(body === undefined
        ? {}
        : {
            "content-type": raw
              ? "application/octet-stream"
              : "application/json",
          }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: raw ? body : JSON.stringify(body) }),
  });
  const type = res.headers.get("content-type") ?? "";
  return {
    status: res.status,
    // biome-ignore lint/suspicious/noExplicitAny: test answers are read loosely
    body: type.includes("json") ? ((await res.json()) as any) : null,
  };
}

async function uploadPartDoc(token: string, partId: string, title: string) {
  const bytes = randomBytes(128);
  const versionId = randomUUID();
  const digest = mediaDigest([sha256(bytes)]);
  const started = await call(token, "POST", "/api/documents", {
    owner: { kind: "part", id: partId },
    title,
    file: {
      version_id: versionId,
      file_name: "seal-drawing.pdf",
      mime_type: "application/pdf",
      byte_size: bytes.length,
      part_size: PART,
      part_count: 1,
      digest,
    },
  });
  assert.equal(started.status, 201, JSON.stringify(started.body));
  const put = await call(
    token,
    "PUT",
    `/api/document-versions/${versionId}/parts/0`,
    bytes,
    { "x-hum-part-sha256": createHash("sha256").update(bytes).digest("hex") },
  );
  assert.equal(put.status, 200, JSON.stringify(put.body));
  assert.ok(put.body.verified_at);
  return { id: started.body.document_id as string, versionId };
}

describe("document Needs update rule 18 idempotency (#1104)", () => {
  before(async () => {
    h = await startSyncHarness();
  });

  after(async () => {
    await h?.close();
  });

  it("replays a note_id once without duplicating rows or events, rejects conflicting reuse, and handles archive/refusal", async () => {
    const orgId = (
      await h.pool.query<{ id: string }>("SELECT id FROM organisation LIMIT 1")
    ).rows[0]?.id as string;
    const madeSite = await h.createSite("North Plant", [], ["Viewer"]);
    const siteId = madeSite.id;
    const planner = await h.person("Planner Pat");
    const technician = await h.person("Tech Sam");
    const viewer = await h.person("Viewer Val");
    await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: siteId,
        person_id: planner,
        roles: ["Planner"],
      });
      await createRecord(tx, "site_member", {
        site_id: siteId,
        person_id: technician,
        roles: ["Technician"],
      });
      await createRecord(tx, "site_member", {
        site_id: siteId,
        person_id: viewer,
        roles: ["Viewer"],
      });
    });
    const plannerToken = (await h.signIn(planner)).token;
    const techToken = (await h.signIn(technician)).token;
    const viewerToken = (await h.signIn(viewer)).token;

    const partId = randomUUID();
    await withActor(h.appPool, planner, (tx) =>
      createRecord(tx, "part", {
        id: partId,
        organisation_id: orgId,
        site_id: siteId,
        code: "SEAL-1104",
        name: "Oil seal 6204",
        stock_unit: "each",
      }),
    );

    const doc = await uploadPartDoc(plannerToken, partId, "Seal cross-section");
    const notesPath = `/api/documents/${doc.id}/notes`;

    // Invalid note_id is rejected
    const bad = await call(techToken, "POST", notesPath, {
      version_id: doc.versionId,
      note: "Check OD",
      note_id: "not-a-uuid",
    });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error, "bad_request");

    // Viewer is refused (403)
    const denied = await call(viewerToken, "POST", notesPath, {
      version_id: doc.versionId,
      note: "Check OD",
      note_id: randomUUID(),
    });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.error, "not_allowed");

    // First send creates the note (201)
    const noteId = randomUUID();
    const first = await call(techToken, "POST", notesPath, {
      version_id: doc.versionId,
      note: "  Lip width is 7 mm  ",
      note_id: noteId,
    });
    assert.equal(first.status, 201, JSON.stringify(first.body));

    // Exact replay with same note_id returns 200 and does NOT duplicate note or event
    const replay = await call(techToken, "POST", notesPath, {
      version_id: doc.versionId,
      note: "Lip width is 7 mm",
      note_id: noteId,
    });
    assert.equal(replay.status, 200, JSON.stringify(replay.body));

    const noteRows = await h.appPool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM document_note WHERE document_id = $1",
      [doc.id],
    );
    assert.equal(Number(noteRows.rows[0]?.count), 1);

    // Only one notification event was emitted across the initial send and replay
    assert.deepEqual(await dispatchEvents(h.appPool), []);
    const inbox = await call(
      plannerToken,
      "GET",
      `/api/notifications?site=${siteId}`,
    );
    assert.equal(inbox.status, 200);
    const noteNotices = (
      inbox.body.notifications as Array<{ kind: string; record_id: string }>
    ).filter(
      (n) => n.kind === "document_needs_update" && n.record_id === doc.id,
    );
    assert.equal(noteNotices.length, 1);

    // Conflicting reuse of the same note_id with different note text or different actor returns 409 note_taken
    const conflictText = await call(techToken, "POST", notesPath, {
      version_id: doc.versionId,
      note: "Different text",
      note_id: noteId,
    });
    assert.equal(conflictText.status, 409);
    assert.equal(conflictText.body.error, "note_taken");

    const conflictActor = await call(plannerToken, "POST", notesPath, {
      version_id: doc.versionId,
      note: "Lip width is 7 mm",
      note_id: noteId,
    });
    assert.equal(conflictActor.status, 409);
    assert.equal(conflictActor.body.error, "note_taken");

    // Archive the document
    const archived = await call(
      plannerToken,
      "POST",
      `/api/documents/${doc.id}/archive`,
      {},
    );
    assert.equal(archived.status, 200);

    // Replay of the ALREADY-COMMITTED note_id after archive still returns 200 (rule 18)
    const replayAfterArchive = await call(techToken, "POST", notesPath, {
      version_id: doc.versionId,
      note: "Lip width is 7 mm",
      note_id: noteId,
    });
    assert.equal(replayAfterArchive.status, 200);

    // A brand-new note_id after archive is refused with 409 document_archived
    const newAfterArchive = await call(techToken, "POST", notesPath, {
      version_id: doc.versionId,
      note: "Late offline note",
      note_id: randomUUID(),
    });
    assert.equal(newAfterArchive.status, 409);
    assert.equal(newAfterArchive.body.error, "document_archived");
  });
});
