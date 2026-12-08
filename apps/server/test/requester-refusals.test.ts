import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { labelToken, type Role } from "@hum/session";
import { type Change, mediaDigest, type Receipt, sha256 } from "@hum/sync";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// A Requester's refused changes on their own request (#304, Foundation rule
// 14, WO rule 21). Sample: Rosa Diaz sends from the Case Packer's label at
// Lakeside Plant; Priya Nair triages; Vic Moreno is a Viewer there.

let h: SyncHarness;
const people = new Map<Role, string>();
const tokens = new Map<Role, string>();
let site = "";
let packer = "";
let addresses = 0;

// biome-ignore lint/suspicious/noExplicitAny: answers of several routes
type Answer = any;

async function call(
  method: string,
  path: string,
  token?: string,
  body?: unknown,
): Promise<{ status: number; body: Answer }> {
  const res = await h.app.request(
    `http://hum.test${path}`,
    {
      method,
      headers: {
        ...(token ? h.bearer(token) : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    { incoming: { socket: { remoteAddress: `192.0.2.${++addresses}` } } },
  );
  const type = res.headers.get("content-type") ?? "";
  return {
    status: res.status,
    body: type.includes("json") ? await res.json() : {},
  };
}

async function push(
  role: Role,
  change: Omit<Change, "change_id" | "made_at" | "site_id" | "base"> &
    Partial<Pick<Change, "base" | "resends">>,
): Promise<Receipt> {
  const sent = {
    change_id: randomUUID(),
    made_at: new Date().toISOString(),
    site_id: site,
    base: {},
    ...change,
  };
  const res = await call("POST", "/api/sync/push", tokens.get(role), {
    changes: [sent],
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.receipts[0];
}

/** Rosa sends a request from the packer's label, signed in; its link token. */
async function sent(): Promise<{ id: string; token: string }> {
  const id = randomUUID();
  const res = await call(
    "POST",
    "/api/public/requests",
    tokens.get("Requester"),
    {
      id,
      label: labelToken({ kind: "asset", id: packer }),
      description: "Belt slipping on the infeed",
      photos: [],
    },
  );
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { id, token: res.body.token };
}

const edit = (id: string, description: string) =>
  ({
    table: "request",
    record_id: id,
    op: "update",
    fields: { description },
  }) as const;

before(async () => {
  h = await startSyncHarness();
  for (const [role, name] of [
    ["Requester", "Rosa Diaz"],
    ["Planner", "Priya Nair"],
    ["Supervisor", "Sam Kim"],
    ["Viewer", "Vic Moreno"],
  ] as const) {
    people.set(role, await h.person(name));
    tokens.set(role, (await h.signIn(people.get(role) as string)).token);
  }
  const made = await h.createSite("Lakeside Plant", []);
  site = made.id;
  packer = await withActor(h.pool, h.admin, async (tx) => {
    for (const [role, person] of people)
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person,
        roles: [role],
      });
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: "Line 3",
    });
    return (
      await createRecord(tx, "asset", {
        site_id: site,
        name: "Case Packer CP-04",
        location_id: line.id,
      })
    ).id;
  });
});

after(() => h.close());

describe("a Requester's own request edits (#304)", () => {
  it("lets only its sender edit its text while it is Sent", async () => {
    const request = await sent();
    const applied = await push(
      "Requester",
      edit(request.id, "Belt slipping and squealing"),
    );
    assert.equal(applied.outcome, "applied", JSON.stringify(applied));
    const viewer = await push("Viewer", edit(request.id, "Not my request"));
    assert.deepEqual(
      viewer.outcome === "refused" ? viewer.reason : viewer.outcome,
      "not_allowed",
    );
    const kept = await h.pool.query<{ description: string }>(
      "SELECT description FROM request WHERE id = $1",
      [request.id],
    );
    assert.equal(kept.rows[0]?.description, "Belt slipping and squealing");
  });
});

describe("a Requester's refused changes show on their request, to them only (#304)", () => {
  it("lists them for the signed-in sender, never from the link alone, with Correct only for a value", async () => {
    const request = await sent();
    const blank = await push("Requester", edit(request.id, " "));
    assert.equal(blank.outcome, "refused");
    const bytes = randomBytes(1000);
    const photoId = randomUUID();
    const photo = await push("Requester", {
      table: "media",
      record_id: photoId,
      op: "create",
      fields: {
        request_id: request.id,
        kind: "photo",
        mime_type: "invalid/photo",
        byte_size: bytes.length,
        part_size: 64 * 1024,
        part_count: 1,
        duration_ms: null,
        digest: mediaDigest([sha256(bytes)]),
      },
    });
    assert.equal(photo.outcome, "refused");

    const path = `/api/public/requests/${request.token}/refusals`;
    assert.equal(
      (await call("GET", path)).status,
      401,
      "the link is not enough",
    );
    assert.equal((await call("GET", path, tokens.get("Viewer"))).status, 404);
    assert.equal((await call("GET", path, tokens.get("Planner"))).status, 404);
    const status = await call("GET", `/api/public/requests/${request.token}`);
    assert.equal(status.status, 200);
    assert.equal(
      JSON.stringify(status.body).includes(blank.change_id),
      false,
      "the public status page names no refusal",
    );

    const mine = await call("GET", path, tokens.get("Requester"));
    assert.equal(mine.status, 200, JSON.stringify(mine.body));
    assert.equal(mine.body.state, "sent");
    assert.deepEqual(
      mine.body.refusals.map((r: Answer) => [
        r.change_id,
        r.table_name,
        r.fields,
        r.correctable,
      ]),
      [
        [blank.change_id, "request", { description: " " }, true],
        // A role or field refusal is Discard only, and a photo names no file.
        [photo.change_id, "media", { kind: "photo" }, false],
      ],
    );

    // Correct and resend through the request's own text field.
    const corrected = await push("Requester", {
      ...edit(request.id, "Belt slipping, now squealing"),
      base: { description: mine.body.description_version },
      resends: blank.change_id,
    });
    assert.equal(corrected.outcome, "applied", JSON.stringify(corrected));
    // Discard the photo: Hum keeps what it has.
    const discarded = await push("Requester", {
      table: "media",
      record_id: photoId,
      op: "discard",
      fields: { change_id: photo.change_id },
    });
    assert.notEqual(discarded.outcome, "refused", JSON.stringify(discarded));
    const after = await call("GET", path, tokens.get("Requester"));
    assert.deepEqual(after.body.refusals, []);
  });

  it("pulls only the Requester's own records and resends a photo against the new site limit", async () => {
    const request = await sent();
    const outsider = randomUUID();
    const other = await call(
      "POST",
      "/api/public/requests",
      tokens.get("Planner"),
      {
        id: outsider,
        label: labelToken({ kind: "asset", id: packer }),
        description: "A separate request",
        photos: [],
      },
    );
    assert.equal(other.status, 201);
    const setLimit = (limit: number) =>
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site", site, { request_photo_limit: limit }),
      );
    await setLimit(1);
    try {
      const bytes = randomBytes(1024);
      const file = (id: string, owner = request.id) =>
        ({
          table: "media",
          record_id: id,
          op: "create",
          fields: {
            request_id: owner,
            kind: "photo",
            mime_type: "image/jpeg",
            byte_size: bytes.length,
            part_size: 64 * 1024,
            part_count: 1,
            duration_ms: null,
            digest: mediaDigest([sha256(bytes)]),
          },
        }) as const;
      const kept = randomUUID();
      assert.equal((await push("Requester", file(kept))).outcome, "applied");
      const id = randomUUID();
      const refused = await push("Requester", file(id));
      assert.deepEqual(
        refused.outcome === "refused"
          ? [refused.reason, refused.detail]
          : refused.outcome,
        ["invalid", "request_too_many_photos"],
      );
      assert.equal(
        (await push("Viewer", file(randomUUID()))).outcome,
        "refused",
      );
      await setLimit(2);
      const resent = await push("Requester", {
        ...file(id),
        resends: refused.change_id,
      });
      assert.equal(resent.outcome, "applied");
      const requester = tokens.get("Requester") as string;
      const photo = await h.app.request(
        `http://hum.test/api/media/${id}/parts/0`,
        {
          method: "PUT",
          headers: {
            ...h.bearer(requester),
            "content-type": "application/octet-stream",
            "x-hum-part-sha256": Buffer.from(sha256(bytes)).toString("hex"),
          },
          body: bytes,
        },
      );
      assert.equal(photo.status, 200, await photo.text());
      const pull = await h.httpTransport(requester).pull({ cursors: {} });
      const rows = pull.pages.flatMap(({ rows }) => rows);
      assert.deepEqual([...new Set(rows.map(({ table }) => table))].sort(), [
        "media",
        "request",
        "request_label",
        "site",
        "sync_refusal_ack",
      ]);
      assert.ok(
        rows.some(
          ({ table, row }) => table === "request" && row.id === request.id,
        ),
      );
      assert.ok(
        rows.every(({ row }) => row.id !== outsider && !("token_hash" in row)),
      );
    } finally {
      await setLimit(5);
    }
  });

  it("lets a Supervisor settle a request clash without permission to triage requests", async () => {
    const request = await sent();
    const first = await push("Requester", edit(request.id, "Belt rattling"));
    assert.equal(first.outcome, "applied");
    const stale = await push(
      "Requester",
      edit(request.id, "Belt worked loose"),
    );
    assert.equal(stale.outcome, "conflict");
    const clash = stale.conflicts[0];
    assert.ok(clash);
    const settled = await push("Supervisor", {
      table: "sync_conflict",
      record_id: clash.id,
      op: "command",
      fields: {
        kind: "settle",
        keep: "device",
        seen: first.field_versions.description ?? 0,
      },
    });
    assert.equal(settled.outcome, "applied", JSON.stringify(settled));
    const authoritative = await call(
      "GET",
      `/api/public/requests/${request.token}`,
    );
    assert.equal(authoritative.body.description, "Belt worked loose");
  });

  it("is Discard only once the request is decided, and keeps what they typed", async () => {
    const request = await sent();
    const first = await push(
      "Requester",
      edit(request.id, "Belt caught on the infeed"),
    );
    assert.equal(first.outcome, "applied");
    const rejected = await call(
      "POST",
      `/api/requests/${request.id}/decision`,
      tokens.get("Planner"),
      { kind: "reject", reason: "Already reported this morning" },
    );
    assert.equal(rejected.status, 200, JSON.stringify(rejected.body));
    const late = await push(
      "Requester",
      edit(request.id, "Now the guard is loose too"),
    );
    assert.deepEqual(
      late.outcome === "refused" ? [late.reason, late.detail] : late.outcome,
      ["invalid", "request_decided"],
    );
    const mine = await call(
      "GET",
      `/api/public/requests/${request.token}/refusals`,
      tokens.get("Requester"),
    );
    assert.equal(mine.body.state, "rejected");
    assert.deepEqual(
      mine.body.refusals.map((r: Answer) => [r.fields, r.correctable]),
      [[{ description: "Now the guard is loose too" }, false]],
    );
    const kept = await h.pool.query<{ description: string }>(
      "SELECT description FROM request WHERE id = $1",
      [request.id],
    );
    assert.equal(kept.rows[0]?.description, "Belt caught on the infeed");
  });

  it("keeps a former Requester's refused words when their site role becomes Viewer", async () => {
    const request = await sent();
    const path = `/api/public/requests/${request.token}/refusals`;
    const refused = await push("Requester", edit(request.id, " "));
    assert.equal(refused.outcome, "refused");
    const person = people.get("Requester");
    await withActor(h.pool, h.admin, async (tx) => {
      const membership = await tx.client.query<{ id: string }>(
        "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
        [site, person],
      );
      await updateRecord(tx, "site_member", membership.rows[0]?.id as string, {
        roles: ["Viewer"],
      });
    });
    const roleRefusal = await push(
      "Requester",
      edit(request.id, "Belt flap is loose"),
    );
    assert.deepEqual(
      roleRefusal.outcome === "refused"
        ? roleRefusal.reason
        : roleRefusal.outcome,
      "not_allowed",
    );
    const mine = await call("GET", path, tokens.get("Requester"));
    assert.deepEqual(
      mine.body.refusals.map((r: Answer) => [r.fields, r.correctable]),
      [
        [{ description: " " }, false],
        [{ description: "Belt flap is loose" }, false],
      ],
    );
  });
});
