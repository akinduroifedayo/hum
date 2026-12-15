import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { type LabelRef, labelToken, type Role } from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const PART = 64 * 1024;
const hex = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

let h: SyncHarness;
let adminToken = "";
const people = new Map<Role, string>();
const tokens = new Map<Role, string>();
let outsider = "";
let outsiderToken = "";
let addressCount = 0;

interface Call {
  status: number;
  headers: Headers;
  // biome-ignore lint/suspicious/noExplicitAny: test answers are read loosely
  body: any;
  bytes: Uint8Array;
}

async function call(
  method: string,
  path: string,
  options: {
    body?: unknown;
    token?: string;
    cookie?: string;
    address?: string;
    headers?: Record<string, string>;
  } = {},
): Promise<Call> {
  const raw = options.body instanceof Uint8Array;
  const res = await h.app.request(
    `http://hum.test${path}`,
    {
      method,
      headers: {
        ...(options.token ? h.bearer(options.token) : {}),
        ...(options.cookie ? { cookie: options.cookie } : {}),
        ...(options.body === undefined
          ? {}
          : {
              "content-type": raw
                ? "application/octet-stream"
                : "application/json",
            }),
        ...options.headers,
      },
      ...(options.body === undefined
        ? {}
        : {
            body: raw
              ? (options.body as Uint8Array)
              : JSON.stringify(options.body),
          }),
    },
    {
      incoming: {
        socket: {
          remoteAddress: options.address ?? `192.0.2.${++addressCount % 250}`,
        },
      },
    },
  );
  const type = res.headers.get("content-type") ?? "";
  return {
    status: res.status,
    headers: res.headers,
    body: type.includes("json") ? await res.json() : {},
    bytes: type.includes("json")
      ? new Uint8Array()
      : new Uint8Array(await res.arrayBuffer()),
  };
}

function deviceCookie(res: Call): string {
  const match = /hum_requester=([^;]+)/.exec(
    res.headers.get("set-cookie") ?? "",
  );
  assert.ok(match, "no device cookie");
  return `hum_requester=${match[1]}`;
}

function jpeg(length = 1000): Uint8Array {
  const bytes = randomBytes(length);
  bytes.set([0xff, 0xd8, 0xff], 0);
  return bytes;
}

function photoOf(bytes: Uint8Array) {
  return {
    id: randomUUID(),
    byte_size: bytes.length,
    part_size: PART,
    digest: mediaDigest([sha256(bytes)]),
  };
}

interface Place {
  site: string;
  asset: LabelRef;
  location: LabelRef;
  child: LabelRef;
}

/** A site with one person in each role and an asset under a parent in a nested location. */
async function place(name: string): Promise<Place> {
  const made = await h.createSite(name, []);
  return withActor(h.pool, h.admin, async (tx) => {
    for (const [role, person] of people)
      await createRecord(tx, "site_member", {
        site_id: made.id,
        person_id: person,
        roles: [role],
      });
    const hall = await createRecord(tx, "location", {
      site_id: made.id,
      name: "Packing Hall",
    });
    const line = await createRecord(tx, "location", {
      site_id: made.id,
      name: "Line 3",
      parent_id: hall.id,
    });
    const packer = await createRecord(tx, "asset", {
      site_id: made.id,
      name: "Case Packer CP-04",
      location_id: line.id,
    });
    const motor = await createRecord(tx, "asset", {
      site_id: made.id,
      name: "Infeed Motor",
      location_id: line.id,
      parent_id: packer.id,
    });
    return {
      site: made.id,
      asset: { kind: "asset", id: packer.id },
      location: { kind: "location", id: line.id },
      child: { kind: "asset", id: motor.id },
    };
  });
}

function draft(label: LabelRef, over: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    label: labelToken(label),
    description: "Belt slipping on the infeed",
    photos: [],
    ...over,
  };
}

const send = (
  body: unknown,
  options: { cookie?: string; token?: string; address?: string } = {},
) => call("POST", "/api/public/requests", { body, ...options });

const settings = (siteId: string, body: Record<string, unknown>) =>
  call("PATCH", `/api/sites/${siteId}`, { body, token: adminToken });

before(async () => {
  h = await startSyncHarness();
  adminToken = (await h.signIn(h.admin)).token;
  for (const role of [
    "Requester",
    "Planner",
    "Viewer",
    "Technician",
  ] as const) {
    people.set(role, await h.person(`${role} Person`));
    tokens.set(role, (await h.signIn(people.get(role) as string)).token);
  }
  outsider = await h.person("Olu Outsider");
  outsiderToken = (await h.signIn(outsider)).token;
});

after(() => h.close());

describe("opening a label (#167)", () => {
  it("signed out, the form shows the site's public policy and record details, and sets a device cookie", async () => {
    const p = await place("North Plant");
    const res = await call("GET", `/api/public/labels/${labelToken(p.child)}`);
    assert.equal(res.status, 200);
    assert.match(
      res.headers.get("set-cookie") ?? "",
      /hum_requester=.+HttpOnly/i,
    );
    assert.match(res.headers.get("set-cookie") ?? "", /SameSite=Lax/i);
    assert.deepEqual(Object.keys(res.body).sort(), [
      "allows_anonymous",
      "form",
      "outcome",
    ]);
    assert.equal(res.body.allows_anonymous, true);
    assert.deepEqual(Object.keys(res.body.form).sort(), [
      "emails",
      "photo_limit",
      "place",
      "site",
    ]);
    assert.deepEqual(Object.keys(res.body.form.place).sort(), [
      "code",
      "kind",
      "name",
      "path",
      "picture",
    ]);
    // An asset label's picture says only which kind it is (#298).
    assert.deepEqual(res.body.form.place.picture, { kind: "none" });
    assert.equal(res.body.outcome, "form");
    assert.equal(res.body.form.site, "North Plant");
    assert.equal(res.body.form.place.name, "Infeed Motor");
    assert.deepEqual(res.body.form.place.path, [
      "Packing Hall",
      "Line 3",
      "Case Packer CP-04",
    ]);
    assert.equal(res.body.form.photo_limit, 5);

    const line = await call(
      "GET",
      `/api/public/labels/${labelToken(p.location)}`,
    );
    assert.deepEqual(line.body.form.place.path, ["Packing Hall"]);
  });

  it("a site reader opens the record; a signed-in outsider gets the form", async () => {
    const p = await place("Reader Plant");
    const path = `/api/public/labels/${labelToken(p.asset)}`;
    assert.deepEqual(
      (await call("GET", path, { token: tokens.get("Viewer") })).body,
      {
        outcome: "open",
      },
    );
    for (const token of [outsiderToken, tokens.get("Requester")]) {
      const { body } = await call("GET", path, { token });
      assert.equal(body.outcome, "form");
      assert.equal(body.allows_anonymous, true);
    }
  });

  it("an unknown or malformed label answers the same neutral outcome", async () => {
    const missing = labelToken({ kind: "asset", id: randomUUID() });
    for (const token of [missing, "nonsense", "a".repeat(200)])
      assert.deepEqual(
        (await call("GET", `/api/public/labels/${token}`)).body,
        {
          outcome: "unknown",
        },
      );
  });

  it("a sign-in-only site gates signed-out callers and names nothing to outsiders", async () => {
    const p = await place("Gated Plant");
    assert.equal(
      (await settings(p.site, { request_sign_in_required: true })).status,
      200,
    );
    const path = `/api/public/labels/${labelToken(p.asset)}`;
    assert.deepEqual((await call("GET", path)).body, {
      outcome: "sign_in_required",
    });
    assert.deepEqual((await call("GET", path, { token: outsiderToken })).body, {
      outcome: "no_access",
    });
    const { body } = await call("GET", path, {
      token: tokens.get("Requester"),
    });
    assert.equal(body.outcome, "form");
    assert.equal(body.allows_anonymous, false);
  });

  it("a paused label shows no form, and an Admin alone pauses it", async () => {
    const p = await place("Paused Plant");
    const pause = (token: string | undefined, paused: boolean) =>
      call("PUT", `/api/assets/${p.asset.id}/requests-paused`, {
        body: { paused },
        token,
      });
    assert.equal((await pause(tokens.get("Planner"), true)).status, 403);
    assert.equal((await pause(undefined, true)).status, 401);
    const done = await pause(adminToken, true);
    assert.equal(done.status, 200);
    assert.equal(done.body.paused, true);
    const res = await call("GET", `/api/public/labels/${labelToken(p.asset)}`);
    assert.equal(res.body.outcome, "paused");
    assert.equal((await send(draft(p.asset))).body.error, "paused");

    const codes = await call("GET", `/api/sites/${p.site}/request-codes`, {
      token: adminToken,
    });
    assert.equal(
      codes.body.codes.filter((c: { paused: boolean }) => c.paused).length,
      1,
    );
    assert.equal(
      (
        await call("GET", `/api/sites/${p.site}/request-codes`, {
          token: tokens.get("Planner"),
        })
      ).status,
      403,
    );
    const audit = await h.pool.query(
      `SELECT count(*)::int AS n FROM audit_entry WHERE table_name = 'asset' AND record_id = $1
       AND (after_value->>'requests_paused')::boolean`,
      [p.asset.id],
    );
    assert.equal(audit.rows[0].n, 1);
  });
});

describe("sending a request (#167)", () => {
  it("answers only the token and photos, and records the sender as the request itself", async () => {
    const p = await place("Send Plant");
    const body = draft(p.asset, { description: "  Belt slipping  " });
    const res = await send(body);
    assert.equal(res.status, 201);
    assert.deepEqual(Object.keys(res.body).sort(), ["photos", "token"]);
    assert.match(res.body.token, /^[A-Za-z0-9_-]{22}$/);
    const row = await h.pool.query(
      "SELECT description, created_by, state, token_hash FROM request WHERE id = $1",
      [body.id],
    );
    assert.equal(row.rows[0].description, "Belt slipping");
    assert.equal(row.rows[0].created_by, `request:${body.id}`);
    assert.equal(row.rows[0].state, "sent");
    assert.equal(
      row.rows[0].token_hash,
      hex(new TextEncoder().encode(res.body.token)),
    );
  });

  it("the same id and words again answer the same, once; other words with that id are refused", async () => {
    const p = await place("Retry Plant");
    const body = draft(p.asset);
    const first = await send(body);
    const again = await send(body);
    assert.equal(again.status, 201);
    assert.deepEqual(again.body, first.body);
    const n = await h.pool.query(
      "SELECT count(*)::int AS n FROM request WHERE id = $1",
      [body.id],
    );
    assert.equal(n.rows[0].n, 1);
    assert.equal(
      (await send({ ...body, description: "Other" })).body.error,
      "request_id_taken",
    );
  });

  it("validates every input at the boundary", async () => {
    const p = await place("Valid Plant");
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ description: "   " }, "blank"],
      [{ description: "x".repeat(2001) }, "too_long"],
      [{ id: "not-a-uuid" }, "bad_id"],
      [{ label: 42 }, "bad_label"],
      [
        {
          photos: [
            {
              id: randomUUID(),
              byte_size: 0,
              part_size: PART,
              digest: "0".repeat(64),
            },
          ],
        },
        "bad_photo",
      ],
      [
        {
          photos: [
            {
              id: randomUUID(),
              byte_size: 10,
              part_size: 10,
              digest: "0".repeat(64),
            },
          ],
        },
        "bad_photo",
      ],
      [{ extra: true }, "bad_id"],
    ];
    for (const [over, problem] of cases) {
      const res = await send(draft(p.asset, over));
      assert.equal(res.status, 400, problem);
      assert.equal(res.body.problem, problem);
    }
    assert.equal(
      (await send(draft(p.asset, { description: "x".repeat(2000) }))).status,
      201,
    );
    assert.equal(
      (await send(draft(p.asset, { label: "nonsense" }))).body.error,
      "unknown",
    );
  });

  it("caps photos and their size from the site's settings, on the server", async () => {
    const p = await place("Photo Cap Plant");
    assert.equal(
      (await settings(p.site, { request_photo_limit: 1 })).status,
      200,
    );
    const two = [photoOf(jpeg()), photoOf(jpeg())];
    const res = await send(draft(p.asset, { photos: two }));
    assert.equal(res.status, 422);
    assert.deepEqual(res.body, { error: "too_many_photos", limit: 1 });
    assert.equal((await settings(p.site, { max_file_bytes: 500 })).status, 200);
    const big = await send(draft(p.asset, { photos: [photoOf(jpeg(1000))] }));
    assert.equal(big.status, 413);
    assert.equal(big.body.max_file_bytes, 500);
  });

  it("a sign-in-only site refuses an anonymous send; a member sends as themselves", async () => {
    const p = await place("Member Plant");
    await settings(p.site, { request_sign_in_required: true });
    assert.equal((await send(draft(p.asset))).status, 401);
    assert.equal(
      (await send(draft(p.asset), { token: outsiderToken })).status,
      403,
    );
    const body = draft(p.asset);
    assert.equal(
      (await send(body, { token: tokens.get("Requester") })).status,
      201,
    );
    const row = await h.pool.query(
      "SELECT created_by FROM request WHERE id = $1",
      [body.id],
    );
    assert.equal(row.rows[0].created_by, people.get("Requester"));
  });

  it("the database refuses an anonymous request at a sign-in-only site or under another request's name", async () => {
    const p = await place("Trigger Plant");
    const id = randomUUID();
    const row = {
      id,
      site_id: p.site,
      asset_id: p.asset.id,
      location_id: p.location.id,
      description: "Leak",
      token_hash: "a".repeat(64),
      device_hash: "b".repeat(64),
      ip_hash: "c".repeat(64),
    };
    await assert.rejects(
      withActor(h.pool, `request:${randomUUID()}`, (tx) =>
        createRecord(tx, "request", row),
      ),
      /request_actor/,
    );
    await settings(p.site, { request_sign_in_required: true });
    await assert.rejects(
      withActor(h.pool, `request:${id}`, (tx) =>
        createRecord(tx, "request", row),
      ),
      /request_sign_in_required/,
    );
  });
});

describe("hourly limits (#167)", () => {
  it("a label at its limit refuses, with the time it frees up, and its form says so", async () => {
    const p = await place("Label Limit Plant");
    await settings(p.site, { request_limit_per_code: 2 });
    assert.equal((await send(draft(p.asset))).status, 201);
    assert.equal((await send(draft(p.asset))).status, 201);
    const res = await send(draft(p.asset));
    assert.equal(res.status, 429);
    assert.equal(res.body.error, "label_limit");
    assert.equal(res.body.limit, 2);
    const free = Date.parse(res.body.free_at);
    assert.ok(
      free > Date.now() + 59 * 60_000 && free <= Date.now() + 60 * 60_000,
    );
    const form = await call("GET", `/api/public/labels/${labelToken(p.asset)}`);
    assert.equal(form.body.outcome, "label_limit");
    assert.equal(form.body.limit, 2);
    // Another label at the site still takes requests.
    assert.equal((await send(draft(p.location))).status, 201);
  });

  it("two sends at once can't both pass the last place under the limit", async () => {
    const p = await place("Race Plant");
    await settings(p.site, { request_limit_per_code: 1 });
    const results = await Promise.all(
      Array.from({ length: 6 }, () => send(draft(p.asset))),
    );
    assert.deepEqual(
      results.map((r) => r.status).sort(),
      [201, 429, 429, 429, 429, 429],
    );
    const n = await h.pool.query(
      "SELECT count(*)::int AS n FROM request WHERE asset_id = $1",
      [p.asset.id],
    );
    assert.equal(n.rows[0].n, 1);
  });

  it("counts a device by its cookie; clearing it makes a new device", async () => {
    const p = await place("Device Plant");
    await settings(p.site, { request_limit_per_device: 1 });
    const opened = await call(
      "GET",
      `/api/public/labels/${labelToken(p.asset)}`,
    );
    const cookie = deviceCookie(opened);
    assert.equal((await send(draft(p.asset), { cookie })).status, 201);
    const again = await send(draft(p.location), { cookie });
    assert.equal(again.status, 429);
    assert.deepEqual(Object.keys(again.body).sort(), [
      "error",
      "free_at",
      "limit",
    ]);
    assert.equal(again.body.error, "device_limit");
    assert.equal(again.body.limit, 1);
    const fresh = await send(draft(p.location));
    assert.equal(fresh.status, 201);
    assert.match(fresh.headers.get("set-cookie") ?? "", /hum_requester=/);
  });

  it("caps one address at 30 an hour per site, across labels and devices", async () => {
    const p = await place("Address Plant");
    await settings(p.site, { request_limit_per_code: 1000 });
    const address = "198.51.100.7";
    for (let i = 0; i < 30; i++)
      assert.equal(
        (await send(draft(i % 2 ? p.asset : p.location), { address })).status,
        201,
      );
    const res = await send(draft(p.asset), { address });
    assert.equal(res.status, 429);
    assert.equal(res.body.error, "network_limit");
    assert.equal(
      (await send(draft(p.asset), { address: "198.51.100.8" })).status,
      201,
    );
  });

  it("ignores X-Forwarded-For unless a trusted proxy is set", async () => {
    const p = await place("Proxy Plant");
    const sent = draft(p.asset);
    await send(sent, {
      address: "203.0.113.9",
    });
    const other = draft(p.asset);
    await call("POST", "/api/public/requests", {
      body: other,
      address: "203.0.113.9",
      headers: { "x-forwarded-for": "10.9.9.9" },
    });
    const hashes = await h.pool.query(
      "SELECT DISTINCT ip_hash FROM request WHERE id = ANY($1::uuid[])",
      [[sent.id, other.id]],
    );
    assert.equal(hashes.rows.length, 1, "the header counted as the address");
  });
});

describe("a request's photos (#167)", () => {
  it("only the request's own token uploads and opens its photo", async () => {
    const p = await place("Photo Plant");
    const bytes = jpeg(2000);
    const photo = photoOf(bytes);
    const mine = await send(draft(p.asset, { photos: [photo] }));
    const theirs = await send(draft(p.asset));
    assert.equal(mine.status, 201);
    const part = (token: string, body = bytes) =>
      call("PUT", `/api/public/requests/${token}/photos/${photo.id}/parts/0`, {
        body,
        headers: { "x-hum-part-sha256": hex(body) },
      });
    assert.equal((await part(theirs.body.token)).status, 404);
    assert.equal(
      (
        await call(
          "GET",
          `/api/public/requests/${mine.body.token}/photos/${photo.id}/content`,
        )
      ).status,
      409,
    );
    const done = await part(mine.body.token);
    assert.equal(done.status, 200);
    assert.deepEqual(done.body.received, [0]);
    assert.ok(done.body.verified_at);

    const content = await call(
      "GET",
      `/api/public/requests/${mine.body.token}/photos/${photo.id}/content`,
    );
    assert.equal(content.status, 200);
    assert.deepEqual(content.bytes, new Uint8Array(bytes));
    assert.equal(
      (
        await call(
          "GET",
          `/api/public/requests/${theirs.body.token}/photos/${photo.id}/content`,
        )
      ).status,
      404,
    );
    assert.equal(
      (await call("GET", `/api/media/${photo.id}/content`)).status,
      401,
    );
    assert.equal(
      (
        await call("GET", `/api/media/${photo.id}/content`, {
          token: tokens.get("Planner"),
        })
      ).status,
      200,
    );
  });

  it("refuses a part that isn't a JPEG, has the wrong length or the wrong hash", async () => {
    const p = await place("Bad Part Plant");
    const bytes = jpeg(1500);
    const photo = photoOf(bytes);
    const { body } = await send(draft(p.asset, { photos: [photo] }));
    const path = `/api/public/requests/${body.token}/photos/${photo.id}/parts`;
    const notJpeg = new Uint8Array(bytes);
    notJpeg[0] = 0;
    assert.equal(
      (
        await call("PUT", `${path}/0`, {
          body: notJpeg,
          headers: { "x-hum-part-sha256": hex(notJpeg) },
        })
      ).body.error,
      "media_invalid",
    );
    const short = bytes.subarray(0, 100);
    assert.equal(
      (
        await call("PUT", `${path}/0`, {
          body: short,
          headers: { "x-hum-part-sha256": hex(short) },
        })
      ).body.error,
      "part_size_wrong",
    );
    assert.equal(
      (
        await call("PUT", `${path}/0`, {
          body: bytes,
          headers: { "x-hum-part-sha256": "0".repeat(64) },
        })
      ).body.error,
      "part_hash_wrong",
    );
    assert.equal(
      (
        await call("PUT", `${path}/1`, {
          body: bytes,
          headers: { "x-hum-part-sha256": hex(bytes) },
        })
      ).body.error,
      "part_out_of_range",
    );
  });

  it("the database keeps one anonymous request's photo apart from another's", async () => {
    const p = await place("Isolation Plant");
    const bytes = jpeg();
    const photo = photoOf(bytes);
    const first = draft(p.asset, { photos: [photo] });
    await send(first);
    const other = draft(p.asset);
    await send(other);
    await assert.rejects(
      withActor(h.pool, `request:${other.id}`, (tx) =>
        tx.client.query(
          `INSERT INTO media_part (site_id, media_id, part_index, byte_size, sha256, data)
           VALUES ($1, $2, 0, $3, $4, $5)`,
          [p.site, photo.id, bytes.length, hex(bytes), bytes],
        ),
      ),
    );
    await assert.rejects(
      withActor(h.pool, `request:${other.id}`, (tx) =>
        createRecord(tx, "media", {
          id: randomUUID(),
          site_id: p.site,
          request_id: first.id,
          kind: "photo",
          mime_type: "image/jpeg",
          byte_size: 10,
          part_size: PART,
          part_count: 1,
          digest: "0".repeat(64),
        }),
      ),
    );
  });
});

describe("following a request (#167)", () => {
  it("answers only what the status page shows, for all four states", async () => {
    const p = await place("Status Plant");
    const body = draft(p.child);
    const { body: sent } = await send(body);
    const path = `/api/public/requests/${sent.token}`;
    const res = await call("GET", path);
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.body).sort(), [
      "decision",
      "description",
      "email_updates",
      "label",
      "messages",
      "photos",
      "place",
      "sent_at",
      "site",
    ]);
    assert.deepEqual(Object.keys(res.body.site).sort(), ["name", "time_zone"]);
    assert.deepEqual(res.body.messages, []);
    assert.deepEqual(res.body.decision, { state: "sent" });
    assert.equal(res.body.label, labelToken(p.child));
    assert.deepEqual(res.body.place.path, [
      "Packing Hall",
      "Line 3",
      "Case Packer CP-04",
    ]);

    const order = await call("POST", `/api/sites/${p.site}/work-orders`, {
      token: tokens.get("Planner"),
      body: {
        asset_id: p.asset.id,
        location_id: null,
        title: "Belt slipping",
        work_type: "breakdown",
        urgency: "normal",
      },
    });
    assert.equal(order.status, 201);
    const workOrder = order.body.work_order.id;
    const decide = async (fields: Record<string, unknown>) => {
      const fresh = draft(p.asset);
      const made = await send(fresh);
      if (fields.state === "approved") {
        // Approving makes its own work order (#168).
        const res = await call("POST", `/api/requests/${fresh.id}/decision`, {
          token: tokens.get("Planner"),
          body: {
            kind: "approve",
            work_order_id: randomUUID(),
            title: "Belt slipping",
            work_type: "breakdown",
            urgency: "normal",
          },
        });
        assert.equal(res.status, 200);
      } else
        await withActor(h.pool, people.get("Planner") as string, (tx) =>
          updateRecord(tx, "request", fresh.id, fields),
        );
      return (await call("GET", `/api/public/requests/${made.body.token}`)).body
        .decision;
    };
    for (const state of ["approved", "merged"]) {
      const decision = await decide({ state, work_order_id: workOrder });
      assert.deepEqual(Object.keys(decision).sort(), [
        "decided_at",
        "state",
        "work_order_status",
      ]);
      assert.equal(decision.state, state);
      assert.equal(decision.work_order_status, "approved");
    }
    const rejected = await decide({
      state: "rejected",
      reject_reason: "Already fixed on the night shift",
    });
    assert.deepEqual(Object.keys(rejected).sort(), [
      "decided_at",
      "reason",
      "state",
    ]);
    assert.equal(rejected.reason, "Already fixed on the night shift");
  });

  it("the database allows only legal decision shapes, once", async () => {
    const p = await place("Shape Plant");
    const body = draft(p.asset);
    await send(body);
    const planner = people.get("Planner") as string;
    await assert.rejects(
      withActor(h.pool, planner, (tx) =>
        updateRecord(tx, "request", body.id, { state: "approved" }),
      ),
      /request_work_order_missing/,
    );
    await withActor(h.pool, planner, (tx) =>
      updateRecord(tx, "request", body.id, {
        state: "rejected",
        reject_reason: "Duplicate",
      }),
    );
    await assert.rejects(
      withActor(h.pool, planner, (tx) =>
        updateRecord(tx, "request", body.id, { reject_reason: "Changed" }),
      ),
      /request_decided/,
    );
    await assert.rejects(
      withActor(h.pool, planner, (tx) =>
        updateRecord(tx, "request", body.id, { description: "Changed" }),
      ),
      /request_decided/,
    );
  });

  it("an unknown, malformed or other token answers the same not-found", async () => {
    for (const token of [
      randomBytes(16).toString("base64url"),
      "short",
      "x".repeat(80),
    ]) {
      const res = await call("GET", `/api/public/requests/${token}`);
      assert.equal(res.status, 404);
      assert.deepEqual(res.body, { error: "not_found" });
    }
  });

  it("no token or sender hash reaches an answer or the audit trail", async () => {
    const p = await place("Secret Plant");
    const body = draft(p.asset);
    const { body: sent } = await send(body, { address: "198.51.100.200" });
    const row = await h.pool.query(
      "SELECT token_hash, device_hash, ip_hash FROM request WHERE id = $1",
      [body.id],
    );
    const secrets = [
      sent.token,
      ...Object.values(row.rows[0] as Record<string, string>),
      "198.51.100.200",
    ];
    const audit = await h.pool.query(
      "SELECT coalesce(string_agg(to_jsonb(a)::text, ''), '') AS text FROM audit_entry a WHERE record_id = $1",
      [body.id],
    );
    assert.ok(audit.rows[0].text.includes("[redacted]"));
    const list = await call("GET", `/api/sites/${p.site}/requests`, {
      token: tokens.get("Planner"),
    });
    const status = await call("GET", `/api/public/requests/${sent.token}`);
    for (const secret of secrets) {
      assert.ok(!audit.rows[0].text.includes(secret), "audit");
      assert.ok(!JSON.stringify(list.body).includes(secret), "list");
      assert.ok(!JSON.stringify(status.body).includes(secret), "status");
    }
  });
});

describe("staff see requests (#167)", () => {
  it("a Planner's pull and list carry a new request within 5 seconds, without its secrets", async () => {
    const p = await place("Sync Plant");
    const phone = await h.device(
      people.get("Planner") as string,
      "planner-requests",
    );
    await phone.engine.syncUntilDrained();
    const started = Date.now();
    const body = draft(p.asset);
    await send(body);
    await phone.engine.syncUntilDrained();
    const list = await call("GET", `/api/sites/${p.site}/requests`, {
      token: tokens.get("Planner"),
    });
    const took = Date.now() - started;
    assert.ok(took < 5000, `took ${took} ms`);
    const pulled = phone.store.record("request", body.id);
    assert.equal(pulled?.data.description, body.description);
    for (const hidden of ["token_hash", "device_hash", "ip_hash"])
      assert.equal(hidden in (pulled?.data ?? {}), false, hidden);
    const listed = list.body.requests.find(
      (r: { id: string }) => r.id === body.id,
    );
    assert.deepEqual(Object.keys(listed).sort(), [
      "asset_id",
      "created_at",
      "created_by",
      "decided_at",
      "decided_by",
      "decided_by_name",
      "description",
      "id",
      "location_id",
      "photos",
      "reject_reason",
      "site_id",
      "state",
      "work_order_id",
    ]);
    assert.equal(listed.created_by, null);
  });

  it("a Requester lists only their own; an outsider lists nothing", async () => {
    const p = await place("Own Plant");
    await send(draft(p.asset));
    const own = draft(p.asset);
    await send(own, { token: tokens.get("Requester") });
    const mine = await call("GET", `/api/sites/${p.site}/requests`, {
      token: tokens.get("Requester"),
    });
    assert.deepEqual(
      mine.body.requests.map((r: { id: string }) => r.id),
      [own.id],
    );
    const all = await call("GET", `/api/sites/${p.site}/requests`, {
      token: tokens.get("Viewer"),
    });
    assert.equal(all.body.requests.length, 2);
    assert.equal(
      (
        await call("GET", `/api/sites/${p.site}/requests`, {
          token: outsiderToken,
        })
      ).status,
      404,
    );
  });
});
