import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  DocumentDetail,
  DocumentError,
  DocumentSummary,
  OwnerDocuments,
} from "@hum/session";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import type { Answer } from "../src/auth/api.ts";
import {
  documentsApi,
  parseDocumentDetail,
  parseDocumentError,
  parseOwnerDocuments,
} from "../src/documents/api.ts";
import {
  documentList,
  summaryToOfflineDetail,
  technicalDocumentDetail,
  technicalRowAvailability,
} from "../src/documents/model.ts";
import {
  cacheDocumentDetail,
  cachedDocumentDetail,
  cachedOwnerDocuments,
  cacheOwnerDocuments,
  clearCachedDocumentDetail,
  clearCachedOwnerDocuments,
  discardOfflineDocumentNote,
  type NoteShelf,
  noteRefusalReason,
  offlineDocumentNotes,
  pendingDocumentNotesCount,
  queueOfflineDocumentNote,
  refusedDocumentNotes,
  replaceRefusedDocumentNote,
  showOfflineDocumentNotes,
} from "../src/documents/offline-notes.ts";
import { documentNotesFolderName } from "../src/sync/person-store.ts";

function memoryShelf(): NoteShelf {
  const files = new Map<string, string>();
  return {
    text: (name) => files.get(name) ?? null,
    async write(name, bytes) {
      files.set(name, new TextDecoder().decode(bytes));
    },
    remove(name) {
      files.delete(name);
    },
  };
}

const partOwner = {
  kind: "part",
  id: "part-1",
  name: "Oil seal 6204",
  code: "SEAL-6204",
} as const;

const partSummary: DocumentSummary = {
  id: "doc-1",
  title: "Seal cross-section",
  owner: partOwner,
  newest: {
    id: "ver-1",
    number: 2,
    file_name: "seal-6204.pdf",
    mime_type: "application/pdf",
    byte_size: 2048,
    verified_at: "2026-12-16T08:00:00Z",
    created_by_name: "Planner Pat",
    digest: "a".repeat(64),
    part_size: 1_048_576,
  },
  open_notes: 0,
  archived_at: null,
  keep_on_phones: true,
};

const techPowers = {
  open: true,
  edit: false,
  note: true,
  approve: false,
  use_version: false,
  keep_on_phones: false,
};

const partDetail: DocumentDetail = {
  id: "doc-1",
  title: "Seal cross-section",
  owner: partOwner,
  archived_at: null,
  versions: [partSummary.newest],
  notes: [],
  powers: techPowers,
  max_file_bytes: 100 * 1024 * 1024,
  keep_on_phones: true,
};

test("documentsApi and parsers support part owners, keep_on_phones, note_id and note_taken", async () => {
  const seen: Array<{ url: string; method: string; body: unknown }> = [];
  const api = documentsApi("https://hum.example", "tok", {
    fetch: async (url, init) => {
      seen.push({
        url,
        method: init.method ?? "GET",
        body: init.body ? JSON.parse(String(init.body)) : undefined,
      });
      if (url.endsWith("/api/parts/part-1/documents")) {
        return new Response(
          JSON.stringify({
            owner: partOwner,
            documents: [partSummary],
            powers: techPowers,
            max_file_bytes: 100 * 1024 * 1024,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify(partDetail), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    },
  });

  const ownerRes = await api.owner("part", "part-1");
  assert.equal(ownerRes.kind, "ok");
  assert.equal(ownerRes.value.owner.kind, "part");
  assert.equal(ownerRes.value.documents.length, 1);
  assert.equal(seen[0]?.url, "https://hum.example/api/parts/part-1/documents");

  const noteId = "11111111-1111-4111-8111-111111111111";
  const noteRes = await api.note("doc-1", "ver-1", "Tolerance changed", noteId);
  assert.equal(noteRes.kind, "ok");
  assert.equal(noteRes.value.keep_on_phones, true);
  assert.deepEqual(seen[1]?.body, {
    version_id: "ver-1",
    note: "Tolerance changed",
    note_id: noteId,
  });
  assert.equal((await api.note("doc-1", "ver-1", "Online note")).kind, "ok");
  assert.deepEqual(seen[2]?.body, {
    version_id: "ver-1",
    note: "Online note",
  });

  const parsedOwner = parseOwnerDocuments({
    owner: partOwner,
    documents: [partSummary],
    powers: techPowers,
    max_file_bytes: 1024,
  });
  assert.equal(parsedOwner.owner.kind, "part");
  assert.equal(parseDocumentDetail(partDetail).keep_on_phones, true);
  assert.deepEqual(parseDocumentError({ error: "note_taken" }), {
    error: "note_taken",
  });
});

test("model formats part technical document provenance, phone availability and offline fallback detail", () => {
  const list = documentList({
    owner: partOwner,
    documents: [partSummary],
    powers: techPowers,
    max_file_bytes: 1024,
  } satisfies OwnerDocuments<"part">);
  assert.equal(list.count, 1);
  assert.equal(list.groups[0]?.source, "part");

  assert.equal(
    technicalDocumentDetail(partSummary, "part"),
    "Part · Oil seal 6204 · PDF · v2 · 2\u00a0KB",
  );
  assert.match(
    technicalDocumentDetail(partSummary, "asset"),
    / · 2\u00a0KB$/,
    "a size keeps its unit beside it, whoever owns the file",
  );
  assert.deepEqual(technicalRowAvailability({ kind: "on_phone" }, false), {
    text: "On this phone",
    icon: "phone",
  });
  assert.deepEqual(
    technicalRowAvailability({ kind: "saving", percent: 40 }, true),
    {
      text: "Saving · 40%",
      quiet: true,
    },
  );
  assert.deepEqual(
    technicalRowAvailability({ kind: "connection_needed" }, false),
    {
      text: "Connection needed",
      icon: "no-connection",
      quiet: true,
    },
  );
  assert.deepEqual(
    technicalRowAvailability({ kind: "connection_needed" }, true),
    {
      text: "Online only",
    },
  );

  const fallback = summaryToOfflineDetail(partSummary, techPowers, 4096);
  assert.equal(fallback.id, "doc-1");
  assert.equal(fallback.versions[0]?.id, "ver-1");
  assert.equal(fallback.keep_on_phones, true);
  assert.equal(fallback.powers.note, true);
});

test("restored sign-in replays a durable note with its original access and consumes the review receipt once", async (t) => {
  const shelf = memoryShelf();
  const phone = DeviceStore.open(nodeSqliteDriver(":memory:"));
  t.after(() => phone.close());
  phone.beginSession("first");
  phone.applyPull({ sites: [], pages: [], access: 0 });
  const readAccess = () => phone.access();
  const store1 = offlineDocumentNotes(shelf, "tech-1", readAccess);
  const noteId = "22222222-2222-4222-8222-222222222222";

  const draft = {
    noteId,
    documentId: "doc-1",
    documentTitle: "Seal cross-section",
    owner: partOwner,
    versionId: "ver-1",
    versionNumber: 2,
    note: "  Lip width is 7 mm, not 8 mm  ",
    siteCode: "PLANT-A",
    authorName: "Tech Sam",
  };
  const saved = await store1.enqueue(draft);
  assert.equal(store1.pendingCount(), 1);
  assert.equal(new Date(saved.madeAt).toISOString(), saved.madeAt);

  const sent: Array<{
    url: string;
    authorization: string | null;
    identity: string | null;
    body: unknown;
  }> = [];
  const apiFor = (token: string, status: number, value: unknown) =>
    documentsApi("https://hum.example", token, {
      syncIdentity: token === "ended-token" ? "first" : "next",
      fetch: async (url, init) => {
        sent.push({
          identity: new Headers(init.headers).get("x-hum-sync-identity"),
          url,
          authorization: new Headers(init.headers).get("authorization"),
          body: JSON.parse(String(init.body)),
        });
        return Response.json(value, { status });
      },
    });
  await store1.replay(
    apiFor("ended-token", 401, { error: "session_ended" }).note,
  );
  assert.equal(store1.all()[0]?.state, "queued");
  await store1.replay(apiFor("ended-token", 401, { error: "signed_out" }).note);
  assert.equal(store1.all()[0]?.state, "queued");
  store1.stop();
  phone.beginSession("next");
  const restored = offlineDocumentNotes(shelf, "tech-1", readAccess, () =>
    phone.restorePending(),
  );
  assert.equal(restored.all()[0]?.personId, "tech-1");
  assert.equal(restored.all()[0]?.authorName, "Tech Sam");
  const held = apiFor("restored-token", 200, partDetail);
  await restored.replay(held.note);
  assert.equal(sent.length, 2);
  phone.applyPull({ sites: [], pages: [], access: 1 });
  await restored.replay(held.note);
  await restored.replay(held.note);
  assert.equal(restored.pendingCount(), 0);
  assert.deepEqual(restored.readDetailCache("PLANT-A", "doc-1")?.notes, []);
  assert.equal(offlineDocumentNotes(shelf, "tech-1").all().length, 0);

  const originalBody = {
    version_id: "ver-1",
    note: "Lip width is 7 mm, not 8 mm",
    note_id: noteId,
    access: 0,
    site_code: "PLANT-A",
    made_at: saved.madeAt,
  };
  assert.deepEqual(sent, [
    {
      url: "https://hum.example/api/documents/doc-1/notes",
      identity: "first",
      authorization: "Bearer ended-token",
      body: originalBody,
    },
    {
      url: "https://hum.example/api/documents/doc-1/notes",
      identity: "first",
      authorization: "Bearer ended-token",
      body: originalBody,
    },
    {
      url: "https://hum.example/api/documents/doc-1/notes",
      identity: "next",
      authorization: "Bearer restored-token",
      body: originalBody,
    },
  ]);

  const fresh = await restored.enqueue({
    ...draft,
    noteId: "11111111-1111-4111-8111-111111111111",
    note: "Seal specification changed",
  });
  const liveNote = {
    id: fresh.noteId,
    note: fresh.note,
    version_number: 2,
    created_at: fresh.madeAt,
    created_by_name: "Tech Sam",
  };
  await restored.replay(
    apiFor("restored-token", 201, { ...partDetail, notes: [liveNote] }).note,
  );
  assert.deepEqual(sent[3]?.body, {
    ...originalBody,
    note_id: fresh.noteId,
    note: fresh.note,
    access: 1,
    made_at: fresh.madeAt,
  });
  assert.equal(restored.pendingCount(), 0);
  assert.deepEqual(restored.readDetailCache("PLANT-A", "doc-1")?.notes, [
    liveNote,
  ]);
});

test("refused offline notes preserve exact text for #57 review, do not auto-retry, and support edit+retry or discard", async () => {
  const shelf = memoryShelf();
  const store = offlineDocumentNotes(shelf, "tech-1");
  const noteId1 = "33333333-3333-4333-8333-333333333333";

  await store.enqueue({
    noteId: noteId1,
    documentId: "doc-1",
    documentTitle: "Seal cross-section",
    owner: partOwner,
    versionId: "ver-1",
    versionNumber: 2,
    note: "Check bore tolerance on page 2",
    siteCode: "PLANT-A",
    authorName: "Tech Sam",
  });

  await store.replay(
    async (): Promise<Answer<DocumentDetail, DocumentError>> => ({
      kind: "refused",
      error: { error: "document_archived" },
    }),
  );

  assert.equal(store.pendingCount(), 0);
  assert.equal(store.refused("PLANT-A").length, 1);
  const refused = store.refused("PLANT-A")[0];
  assert.equal(refused?.note, "Check bore tolerance on page 2");
  assert.equal(refused?.refusal?.error, "document_archived");
  assert.equal(
    refused?.refusal?.reason,
    noteRefusalReason({ error: "document_archived" }),
  );

  // Subsequent replay must NOT auto-retry a refused note
  let calls = 0;
  await store.replay(async () => {
    calls++;
    return { kind: "ok", value: partDetail };
  });
  assert.equal(calls, 0);

  // Author edits and retries with a new noteId
  const noteId2 = "44444444-4444-4444-8444-444444444444";
  const replaced = await store.replaceRefused(
    noteId1,
    "Updated note for active revision",
    noteId2,
  );
  assert.equal(replaced?.noteId, noteId2);
  assert.equal(replaced?.state, "queued");
  assert.equal(replaced?.refusal, null);
  assert.equal(store.refused("PLANT-A").length, 0);
  assert.equal(store.pendingCount(), 1);

  // Discard removes the entry cleanly
  assert.equal(await store.discard(noteId2), true);
  assert.equal(store.all().length, 0);
});

test("privacy isolation separates shelves per server+person and clears active state on sign-out", async () => {
  assert.notEqual(
    documentNotesFolderName("https://a.hum.test", "person-1"),
    documentNotesFolderName("https://a.hum.test", "person-2"),
  );
  assert.notEqual(
    documentNotesFolderName("https://a.hum.test", "person-1"),
    documentNotesFolderName("https://b.hum.test", "person-1"),
  );

  const shelfA = memoryShelf();
  const storeA = offlineDocumentNotes(shelfA, "person-a");
  let replayed = 0;
  const hideA = showOfflineDocumentNotes(storeA, () => {
    replayed++;
  });

  await queueOfflineDocumentNote({
    noteId: "55555555-5555-4555-8555-555555555555",
    documentId: "doc-1",
    documentTitle: "Seal cross-section",
    owner: partOwner,
    versionId: "ver-1",
    versionNumber: 2,
    note: "Private note from person A",
    siteCode: "PLANT-A",
    authorName: "Person A",
  });
  cacheOwnerDocuments("PLANT-A", "part", "part-1", {
    owner: partOwner,
    documents: [partSummary],
    powers: techPowers,
    max_file_bytes: 1024,
  });
  cacheDocumentDetail("PLANT-A", partDetail);

  assert.equal(pendingDocumentNotesCount(), 1);
  assert.ok(cachedOwnerDocuments("PLANT-A", "part", "part-1"));
  assert.equal(cachedOwnerDocuments("PLANT-B", "part", "part-1"), null);
  assert.ok(cachedDocumentDetail("PLANT-A", "doc-1"));
  assert.equal(cachedDocumentDetail("PLANT-B", "doc-1"), null);

  // Clearing cache on access loss removes cached records
  clearCachedOwnerDocuments("PLANT-A", "part", "part-1");
  assert.equal(cachedDocumentDetail("PLANT-A", "doc-1"), null);
  cacheDocumentDetail("PLANT-A", partDetail);
  clearCachedDocumentDetail("PLANT-A", "doc-1");
  assert.equal(cachedOwnerDocuments("PLANT-A", "part", "part-1"), null);
  assert.equal(cachedDocumentDetail("PLANT-A", "doc-1"), null);

  // Sign out person A -> nothing leaks to person B
  hideA();
  assert.equal(pendingDocumentNotesCount(), 0);
  assert.equal(refusedDocumentNotes().length, 0);

  // Even if person B somehow pointed at shelfA, personId filter blocks person A's notes
  const storeB = offlineDocumentNotes(shelfA, "person-b");
  assert.equal(storeB.all().length, 0);

  // Test replaceRefusedDocumentNote triggers replay via active binding
  const hideA2 = showOfflineDocumentNotes(storeA, () => {
    replayed++;
  });
  await storeA.replay(async () => ({
    kind: "refused",
    error: { error: "not_allowed" },
  }));
  assert.equal(pendingDocumentNotesCount(), 0);
  assert.equal(refusedDocumentNotes("PLANT-A").length, 1);
  assert.equal(refusedDocumentNotes("PLANT-B").length, 0);
  await replaceRefusedDocumentNote(
    "55555555-5555-4555-8555-555555555555",
    "Edited",
    "66666666-6666-4666-8666-666666666666",
  );
  assert.equal(replayed, 1);
  await discardOfflineDocumentNote("66666666-6666-4666-8666-666666666666");
  hideA2();
});

test("failed local writes are never presented as saved and a dropped connection retries the same note", async () => {
  const shelf = memoryShelf();
  const write = shelf.write.bind(shelf);
  const store1 = offlineDocumentNotes(shelf, "tech-1");
  const noteId = "22222222-2222-4222-8222-222222222222";
  shelf.write = async () => {
    throw new Error("storage unavailable");
  };
  const save = async () => {
    await store1.enqueue({
      noteId,
      documentId: "doc-1",
      documentTitle: "Seal cross-section",
      owner: partOwner,
      versionId: "ver-1",
      versionNumber: 2,
      note: "  Lip width is 7 mm, not 8 mm  ",
      siteCode: "PLANT-A",
      authorName: "Tech Sam",
    });
  };
  await assert.rejects(save, /storage unavailable/);
  assert.equal(store1.pendingCount(), 0);
  shelf.write = write;
  await Promise.all([save(), save()]);
  assert.equal(store1.pendingCount(), 1);
  await store1.replay(async () => {
    throw new Error("connection lost");
  });
  assert.equal(store1.all()[0]?.state, "queued");
  const reopened = offlineDocumentNotes(shelf, "tech-1", () => ({ access: 2 }));
  const draft = reopened.all()[0];
  assert.equal(draft?.noteId, noteId);
  let request: unknown;
  const api = documentsApi("https://hum.example", "restored-token", {
    fetch: async (_url, init) => {
      request = JSON.parse(String(init.body));
      return Response.json(partDetail);
    },
  });
  await reopened.replay(api.note);
  assert.deepEqual(request, {
    version_id: "ver-1",
    note: "Lip width is 7 mm, not 8 mm",
    note_id: noteId,
    site_code: "PLANT-A",
    made_at: draft?.madeAt,
  });
  assert.equal(reopened.pendingCount(), 0);
});
