import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { MAX_REQUEST_TEXT } from "@hum/session";
import {
  blockedUntil,
  clockTime,
  type DraftPhoto,
  type FormState,
  formReducer,
  initialForm,
  maySend,
  missingParts,
  partOf,
  photoDigest,
  photosToTake,
  publicRoute,
  receivedBytes,
  requestBody,
  sendProblem,
  shownPath,
  stampText,
  textProblem,
  timeline,
} from "../src/requests-model.ts";

const LABEL = "aAbCdEfGhIjKlMnOpQrStUv";
const TOKEN = "7Kq2Hx9PzzzzzzzzzzzzzA";

function ids() {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
}

function photo(id: string, byte_size = 1000): DraftPhoto {
  return {
    id,
    name: `${id}.jpg`,
    file: new Blob([new Uint8Array(byte_size)], { type: "image/jpeg" }),
    byte_size,
    part_size: 65536,
    digest: "a".repeat(64),
  };
}

function typed(text: string, id = "request-1"): FormState {
  return formReducer(initialForm(id), { type: "text_changed", text });
}

const send = (state: FormState, newId = ids(), now = 0) =>
  formReducer(state, { type: "send_started", newId, now });

describe("publicRoute", () => {
  it("sends a label link to the form and a request link to its status", () => {
    assert.deepEqual(publicRoute(`/q/${LABEL}`), {
      kind: "label",
      token: LABEL,
    });
    assert.deepEqual(publicRoute(`/r/${TOKEN}`), {
      kind: "status",
      token: TOKEN,
    });
  });

  it("keeps a malformed request link on the status page, which says Hum can't find it", () => {
    assert.deepEqual(publicRoute("/r/short"), { kind: "status", token: null });
  });

  it("leaves every other path to the app", () => {
    assert.equal(publicRoute("/"), null);
    assert.equal(publicRoute("/q/"), null);
    assert.equal(publicRoute("/invite/abc"), null);
  });
});

describe("the request form", () => {
  it("can't send until something is written, and never more than the limit", () => {
    assert.equal(maySend(initialForm("r"), 0), false);
    assert.equal(maySend(typed("   "), 0), false);
    assert.equal(maySend(typed("Belt squeals at start-up"), 0), true);
    assert.deepEqual(textProblem("x".repeat(MAX_REQUEST_TEXT + 3)), {
      kind: "too_long",
      over: 3,
    });
    assert.equal(maySend(typed("x".repeat(MAX_REQUEST_TEXT + 1)), 0), false);
  });

  it("sends the trimmed text and every photo's details", () => {
    let state = typed("  Oil under the gearbox  ");
    state = formReducer(state, {
      type: "photos_ready",
      photos: [photo("p1")],
      unreadable: 0,
    });
    assert.deepEqual(requestBody(state.draft, LABEL), {
      id: "request-1",
      label: LABEL,
      description: "Oil under the gearbox",
      photos: [
        { id: "p1", byte_size: 1000, part_size: 65536, digest: "a".repeat(64) },
      ],
    });
  });

  it("locks the draft while sending and shows progress", () => {
    const sending = send(typed("Leak"));
    assert.equal(sending.kind, "sending");
    assert.equal(
      formReducer(sending, { type: "text_changed", text: "changed" }),
      sending,
    );
    const uploading = formReducer(sending, {
      type: "progress",
      progress: { kind: "uploading", photos: 1, sent: 10, total: 20 },
    });
    assert.deepEqual(uploading.kind === "sending" && uploading.progress, {
      kind: "uploading",
      photos: 1,
      sent: 10,
      total: 20,
    });
  });

  it("keeps the draft on a failed send and retries with the same id", () => {
    const failed = formReducer(send(typed("Leak")), {
      type: "send_failed",
      problem: { kind: "no_connection" },
    });
    assert.equal(failed.kind, "failed");
    assert.equal(failed.draft.text, "Leak");
    const again = send(failed);
    assert.equal(again.kind, "sending");
    assert.equal(again.draft.id, "request-1");
  });

  it("gives the request and its photos new ids when the body changed after a send", () => {
    let state = formReducer(typed("Leak"), {
      type: "photos_ready",
      photos: [photo("p1")],
      unreadable: 0,
    });
    state = formReducer(send(state), {
      type: "send_failed",
      problem: { kind: "no_connection" },
    });
    state = formReducer(state, { type: "text_changed", text: "Leak, worse" });
    const again = send(state, ids());
    assert.equal(again.draft.id, "00000000-0000-4000-8000-000000000001");
    assert.deepEqual(
      again.draft.photos.map((p) => p.id),
      ["00000000-0000-4000-8000-000000000002"],
    );
  });

  it("makes new ids after Hum says the id is another request's", () => {
    const taken = formReducer(send(typed("Leak")), {
      type: "send_failed",
      ...sendProblem({ error: "request_id_taken" }),
    });
    assert.notEqual(send(taken, ids()).draft.id, "request-1");
  });

  it("ends on the request's link once sent, and starts over with a new id", () => {
    const sent = formReducer(send(typed("Leak")), {
      type: "send_done",
      token: TOKEN,
    });
    assert.deepEqual(sent.kind === "sent" && sent.token, TOKEN);
    const another = formReducer(sent, { type: "report_another", id: "r2" });
    assert.deepEqual(another, initialForm("r2"));
  });

  it("holds Send until a phone's hourly limit frees, with the words kept", () => {
    const free = "2026-12-05T15:26:00.000Z";
    const limited = formReducer(send(typed("Leak")), {
      type: "send_failed",
      ...sendProblem({ error: "device_limit", limit: 5, free_at: free }),
    });
    assert.equal(blockedUntil(limited), Date.parse(free));
    assert.equal(maySend(limited, Date.parse(free) - 1), false);
    assert.equal(maySend(limited, Date.parse(free)), true);
    const edited = formReducer(limited, {
      type: "text_changed",
      text: "Leak!",
    });
    assert.equal(edited.kind, "failed", "the limit still holds after an edit");
    assert.equal(edited.draft.text, "Leak!");
  });

  it("never sends again after a paused or unknown label refuses it", () => {
    const paused = formReducer(send(typed("Leak")), {
      type: "send_failed",
      ...sendProblem({ error: "paused" }),
    });
    assert.equal(maySend(paused, Date.now()), false);
    assert.equal(paused.draft.text, "Leak");
  });

  it("keeps the first photos when the site takes fewer than the draft holds", () => {
    let state = typed("Leak");
    state = formReducer(state, {
      type: "photos_ready",
      photos: [photo("p1"), photo("p2"), photo("p3")],
      unreadable: 0,
    });
    state = formReducer(send(state), {
      type: "send_failed",
      ...sendProblem({ error: "too_many_photos", limit: 2 }),
    });
    assert.equal(state.kind, "editing");
    assert.deepEqual(
      state.draft.photos.map((p) => p.id),
      ["p1", "p2"],
    );
    assert.deepEqual(state.draft.note, { kind: "capped", picked: 3, kept: 2 });
  });
});

describe("picking photos", () => {
  it("keeps the first ones up to the site's limit and says so", () => {
    assert.deepEqual(photosToTake(0, 7, 5), {
      take: 5,
      note: { kind: "capped", picked: 7, kept: 5 },
    });
    assert.deepEqual(photosToTake(3, 1, 5), { take: 1, note: null });
    assert.deepEqual(photosToTake(5, 1, 5), {
      take: 0,
      note: { kind: "full" },
    });
    assert.deepEqual(photosToTake(0, 2, 1), {
      take: 1,
      note: { kind: "capped", picked: 2, kept: 1 },
    });
  });

  it("holds Send while a picked photo is being prepared", () => {
    let state = formReducer(typed("Leak"), {
      type: "photos_picked",
      picked: 2,
      limit: 5,
    });
    assert.equal(state.draft.preparing, 2);
    assert.equal(maySend(state, 0), false);
    state = formReducer(state, {
      type: "photos_ready",
      photos: [photo("p1")],
      unreadable: 1,
    });
    assert.equal(state.draft.preparing, 0);
    assert.deepEqual(state.draft.note, { kind: "unreadable" });
    assert.equal(maySend(state, 0), true);
  });

  it("removes a photo by its id", () => {
    let state = formReducer(typed("Leak"), {
      type: "photos_ready",
      photos: [photo("p1"), photo("p2")],
      unreadable: 0,
    });
    state = formReducer(state, { type: "photo_removed", id: "p1" });
    assert.deepEqual(
      state.draft.photos.map((p) => p.id),
      ["p2"],
    );
  });
});

describe("photo parts", () => {
  const sha = (data: Uint8Array) => createHash("sha256").update(data).digest();

  it("digests the parts' raw hashes in order, the #160 rule", async () => {
    const bytes = new Uint8Array(150_000).map((_, i) => i % 251);
    const size = 65536;
    const parts = [0, 1, 2].map((i) => partOf(bytes, i, size));
    assert.deepEqual(
      parts.map((p) => p.length),
      [65536, 65536, 150_000 - 131072],
    );
    const expected = createHash("sha256")
      .update(Buffer.concat(parts.map(sha)))
      .digest("hex");
    assert.equal(await photoDigest(bytes, size), expected);
  });

  it("resumes from the parts Hum holds", () => {
    assert.deepEqual(missingParts(150_000, 65536, [1]), [0, 2]);
    assert.deepEqual(missingParts(150_000, 65536, [0, 1, 2]), []);
    assert.equal(receivedBytes(150_000, 65536, [0, 2, 2]), 65536 + 18928);
  });
});

describe("times and the status page", () => {
  it("names when a limit frees in the site's zone", () => {
    assert.equal(
      clockTime("2026-12-05T16:41:00.000Z", "en-GB", "America/Chicago"),
      "10:41",
    );
    assert.equal(
      stampText("2026-12-05T06:07:00.000Z", "America/Chicago"),
      "Sat 5 Dec · 00:07",
    );
  });

  it("lists Sent first and the decision last", () => {
    const base = {
      site: { name: "Riverside Plant", time_zone: "America/Chicago" },
      place: {
        kind: "asset" as const,
        name: "Filler 2",
        code: "AST-0042",
        path: [],
      },
      label: LABEL,
      description: "Leak",
      sent_at: "2026-12-05T15:00:00.000Z",
      photos: [],
      email_updates: "none" as const,
    };
    assert.deepEqual(timeline({ ...base, decision: { state: "sent" } }), [
      { state: "sent", at: base.sent_at, current: true },
    ]);
    assert.deepEqual(
      timeline({
        ...base,
        decision: {
          state: "rejected",
          decided_at: "2026-12-05T16:00:00.000Z",
          reason: "Already fixed",
        },
      }).map((s) => [s.state, s.current]),
      [
        ["sent", false],
        ["rejected", true],
      ],
    );
  });

  it("cuts a deep path in the middle", () => {
    assert.equal(shownPath(["Plant", "Line 3"]), "Plant › Line 3");
    assert.equal(
      shownPath(["Plant", "Hall B", "Line 3", "Packing", "Filler 2"]),
      "Plant › … › Packing › Filler 2",
    );
  });
});
