import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { parsePersonWithLink, parsePhoneSignIn } from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import { dispatchEvents } from "../src/notifications.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const PART = 64 * 1024;

let h: SyncHarness;
let skew = 0;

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

async function uploadPartDoc(
  token: string,
  partId: string,
  title: string,
  documentId?: string,
) {
  const bytes = randomBytes(128);
  const versionId = randomUUID();
  const digest = mediaDigest([sha256(bytes)]);
  const file = {
    version_id: versionId,
    file_name: "seal-drawing.pdf",
    mime_type: "application/pdf",
    byte_size: bytes.length,
    part_size: PART,
    part_count: 1,
    digest,
  };
  const started = documentId
    ? await call(token, "POST", `/api/documents/${documentId}/versions`, file)
    : await call(token, "POST", "/api/documents", {
        owner: { kind: "part", id: partId },
        title,
        file,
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
    h = await startSyncHarness({ now: () => Date.now() + skew });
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
  it("holds restored phone notes at their origin site and publishes only a final acceptance of the original version", async () => {
    const orgId = (
      await h.pool.query<{ id: string }>("SELECT id FROM organisation LIMIT 1")
    ).rows[0]?.id;
    assert.ok(orgId);
    const author = await h.person("Vale Technician");
    const supervisor = await h.person("Jess Supervisor");
    const otherSupervisor = await h.person("Ellis Supervisor");
    const viewer = await h.person("Mica Viewer");
    const fallback = await h.createSite(
      "Bench Plant",
      [author],
      ["Technician"],
    );
    const origin = await h.createSite("Seal Plant", [author], ["Technician"]);
    const blocked = await h.createSite("Valve Plant", [author], ["Viewer"]);
    await withActor(h.pool, h.admin, async (tx) => {
      for (const [siteId, person, role] of [
        [origin.id, supervisor, "Supervisor"],
        [fallback.id, supervisor, "Supervisor"],
        [fallback.id, otherSupervisor, "Supervisor"],
        [origin.id, viewer, "Viewer"],
      ]) {
        await createRecord(tx, "site_member", {
          site_id: siteId,
          person_id: person,
          roles: [role],
        });
      }
    });
    const admin = (await h.signIn(h.admin)).token;
    const reviewer = (await h.signIn(supervisor)).token;
    const other = (await h.signIn(otherSupervisor)).token;
    const reader = (await h.signIn(viewer)).token;
    const phone = await h.signIn(author);
    const pull = await h.httpTransport(phone.token).pull({ cursors: {} });
    assert.equal(pull.access, 0);
    const partId = randomUUID();
    await withActor(h.appPool, h.admin, (tx) =>
      createRecord(tx, "part", {
        id: partId,
        organisation_id: orgId,
        site_id: null,
        code: "SHARED-SEAL-1104",
        name: "Spindle seal",
        stock_unit: "each",
      }),
    );
    const title = "Spindle seal profile";
    const doc = await uploadPartDoc(admin, partId, title);
    const notesPath = `/api/documents/${doc.id}/notes`;
    const documentPath = `/api/documents/${doc.id}`;
    const draft = {
      note_id: randomUUID(),
      version_id: doc.versionId,
      note: "Check the shaft-side shoulder.",
      access: pull.access,
      site_code: origin.code,
      made_at: new Date().toISOString(),
    };
    const legacy = {
      note_id: randomUUID(),
      version_id: doc.versionId,
      note: "Check the chamfer.",
    };

    const alreadySent = {
      ...draft,
      note_id: randomUUID(),
      note: "Seal number confirmed.",
    };
    assert.equal(
      (await call(phone.token, "POST", notesPath, alreadySent)).status,
      201,
    );
    const ended = await call(
      admin,
      "POST",
      `/api/people/${author}/end-access`,
      {},
    );
    assert.equal(ended.status, 200);
    assert.equal(
      (await call(phone.token, "POST", notesPath, draft)).status,
      401,
    );

    const restored = await call(
      admin,
      "POST",
      `/api/people/${author}/restore`,
      {},
    );
    assert.equal(restored.status, 200, JSON.stringify(restored.body));
    const { link } = parsePersonWithLink(restored.body);
    // Link sign-in may register a different device than the old session.
    const restoredDevice = randomUUID();
    const signedIn = await call("", "POST", `/api/links/${link.token}`, {
      password: "sample restored spindle seal password",
      client: "phone",
      device_id: restoredDevice,
    });
    assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));
    const { token } = parsePhoneSignIn(signedIn.body);
    const active = await h.httpTransport(token).pull({ cursors: {} });
    assert.equal(active.access, 1);
    assert.equal(
      (await call(phone.token, "POST", notesPath, draft)).status,
      401,
    );
    const newer = await uploadPartDoc(admin, partId, title, doc.id);
    assert.equal(
      (await call(token, "POST", notesPath, alreadySent)).status,
      200,
    );

    const blockedOrigin = await call(token, "POST", notesPath, {
      ...draft,
      site_code: blocked.code,
    });
    assert.equal(blockedOrigin.status, 403);
    const wrongVersion = await call(token, "POST", notesPath, {
      ...draft,
      version_id: randomUUID(),
    });
    assert.equal(wrongVersion.status, 404, JSON.stringify(wrongVersion.body));
    const fresh = await call(token, "POST", notesPath, {
      ...draft,
      note_id: randomUUID(),
      access: active.access,
      version_id: newer.versionId,
      note: "This new note goes on the replacement version.",
    });
    assert.equal(fresh.status, 201, JSON.stringify(fresh.body));
    assert.equal(
      (
        await call(token, "POST", notesPath, {
          version_id: newer.versionId,
          note: "This online note goes straight to the drawing.",
        })
      ).status,
      201,
    );
    const live = async () =>
      (await call(admin, "GET", documentPath)).body.notes;
    const published = async () =>
      (await live()).filter(
        (note: { id: string }) =>
          note.id === draft.note_id || note.id === legacy.note_id,
      );
    const replays = await Promise.all([
      call(token, "POST", notesPath, draft),
      call(token, "POST", notesPath, draft),
      call(token, "POST", notesPath, legacy),
    ]);
    for (const replay of replays) {
      assert.equal(replay.status, 200, JSON.stringify(replay.body));
      assert.deepEqual(
        replay.body,
        (await call(token, "GET", documentPath)).body,
      );
    }
    assert.deepEqual(await published(), []);
    assert.equal(
      (
        await call(token, "POST", notesPath, {
          ...draft,
          note: "Changed text for the same ID",
        })
      ).status,
      409,
    );

    const readReview = (bearer: string, siteId: string) =>
      call(bearer, "GET", `/api/sites/${siteId}/conflicts`);
    const queue = await readReview(reviewer, origin.id);
    assert.equal(queue.status, 200);
    assert.equal(queue.body.review.length, 1);
    const [review] = queue.body.review;
    assert.equal(review.record.name, title);
    assert.equal(review.record.version, 0);
    assert.equal(review.row.record_id, draft.note_id);
    assert.equal(review.row.table_name, "document_note");
    assert.equal(review.row.field, "note");
    assert.equal(review.row.late_reason, "access_ended");
    assert.equal(review.row.client_person_id, author);
    assert.equal(review.row.client_device_id, restoredDevice);
    assert.equal(review.row.client_made_at, draft.made_at);
    const fields = {
      note: draft.note,
      document_id: doc.id,
      version_id: doc.versionId,
      title,
    };
    assert.deepEqual(review.row.entry_fields, fields);
    assert.deepEqual(review.row.client_value, fields);
    const marker = (await readReview(reader, origin.id)).body.review[0];
    assert.equal(marker.row.detail, false);
    assert.equal(marker.row.client_value, undefined);
    assert.equal(marker.record, null);
    assert.equal((await readReview(other, origin.id)).status, 404);
    const fallbackQueue = (await readReview(other, fallback.id)).body.review;
    assert.equal(fallbackQueue.length, 1);
    const [legacyReview] = fallbackQueue;
    assert.equal(legacyReview.row.record_id, legacy.note_id);
    assert.equal(legacyReview.row.client_made_at, null);
    const pulled = await h.httpTransport(reviewer).pull({ cursors: {} });
    const projected = pulled.pages
      .flatMap((page) => page.rows)
      .find(
        (row) => row.table === "sync_conflict" && row.row.id === review.row.id,
      );
    assert.deepEqual(projected?.row.client_value, fields);

    const decide = async (
      bearer: string,
      id: string,
      siteId: string,
      fields: Record<string, string | number>,
    ) => {
      const { receipts } = await h.httpTransport(bearer).push({
        changes: [
          {
            change_id: randomUUID(),
            table: "sync_conflict",
            record_id: id,
            site_id: siteId,
            op: "command",
            fields,
            base: {},
            made_at: new Date().toISOString(),
          },
        ],
      });
      assert.ok(receipts[0]);
      return receipts[0];
    };
    const denied = await decide(other, review.row.id, fallback.id, {
      kind: "accept",
      seen: 0,
    });
    assert.equal(denied.outcome, "refused");
    const accept = () =>
      decide(reviewer, review.row.id, origin.id, { kind: "accept", seen: 0 });
    const pending = await accept();
    assert.equal(pending.outcome, "applied", JSON.stringify(pending));
    assert.deepEqual(await published(), []);
    const undone = await decide(reviewer, review.row.id, origin.id, {
      kind: "undo",
      change_id: pending.change_id,
    });
    assert.equal(undone.outcome, "applied", JSON.stringify(undone));
    assert.equal(
      (await readReview(reviewer, origin.id)).body.review[0].row.status,
      "open",
    );
    assert.deepEqual(await published(), []);

    const accepted = await accept();
    assert.equal(accepted.outcome, "applied", JSON.stringify(accepted));
    const rejected = await decide(other, legacyReview.row.id, fallback.id, {
      kind: "reject",
      reason: "Confirm the chamfer with the supplier first.",
    });
    assert.equal(rejected.outcome, "applied", JSON.stringify(rejected));
    assert.deepEqual(await published(), []);
    skew += REVIEW_UNDO_GRACE_MS + 1;
    assert.equal(await h.sync.finalizeDue(), 2);
    assert.equal(await h.sync.finalizeDue(), 0);
    const [liveNote] = await published();
    assert.deepEqual(
      [
        liveNote.id,
        liveNote.version_number,
        liveNote.note,
        liveNote.created_by_name,
      ],
      [draft.note_id, 1, draft.note, "Vale Technician"],
    );
    const rejectedView = (await readReview(token, fallback.id)).body.review[0]
      .row;
    assert.equal(rejectedView.resolution, "rejected");
    assert.equal(
      rejectedView.reject_reason,
      "Confirm the chamfer with the supplier first.",
    );
    for (const entry of [draft, legacy])
      assert.equal((await call(token, "POST", notesPath, entry)).status, 200);
    assert.equal((await published()).length, 1);

    const trail = await h.appPool.query(
      `SELECT created_by, device_id, change_id, made_at, made_offline, actor_role,
              after_value ->> 'version_id' AS version_id
       FROM audit_entry WHERE table_name = 'document_note' AND record_id = $1`,
      [draft.note_id],
    );
    assert.deepEqual(trail.rows, [
      {
        created_by: author,
        device_id: restoredDevice,
        change_id: draft.note_id,
        made_at: new Date(draft.made_at),
        made_offline: true,
        actor_role: "Technician",
        version_id: doc.versionId,
      },
    ]);
    const events = await h.appPool.query(
      `SELECT kind, count(*)::int AS count FROM hum_event
       WHERE record_id = ANY($1::uuid[]) GROUP BY kind ORDER BY kind`,
      [[doc.id, review.row.id, legacyReview.row.id]],
    );
    assert.deepEqual(events.rows, [
      { kind: "document_needs_update", count: 4 },
      { kind: "review_entry_waiting", count: 2 },
    ]);
  });
});
