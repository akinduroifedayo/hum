import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { type Role, roles } from "@hum/session";
import { type Change, mediaDigest, type Receipt, sha256 } from "@hum/sync";
import { createMediaService } from "../src/media.ts";
import {
  count,
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const PART = 64 * 1024;

interface Answer {
  error?: string;
  detail?: string;
  received?: number[];
  verified_at?: string | null;
  work_order?: { id: string; status: string };
  entries?: Array<{ action: string; kind: string; activityKind: string }>;
  receipts?: Receipt[];
  media?: Record<string, unknown>;
}

const hex = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

function fileOf(bytes: Uint8Array, partSize = PART) {
  const parts: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; at += partSize)
    parts.push(bytes.subarray(at, at + partSize));
  return { bytes, parts, digest: mediaDigest(parts.map((p) => sha256(p))) };
}

let h: SyncHarness;
const people = new Map<Role, string>();
const tokens = new Map<Role, string>();
let speakerToken = "";
let speaker = "";
let changes = 0;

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
    headers: res.headers,
    body: (type.includes("json") ? await res.json() : {}) as Answer,
    bytes: type.includes("json")
      ? new Uint8Array()
      : new Uint8Array(await res.arrayBuffer()),
  };
}

const as = (role: Role) => tokens.get(role) ?? "";

/** A site with one person in each role, a Technician who speaks, and an asset. */
async function site(name: string) {
  const made = await h.createSite(name, [], ["Viewer"]);
  // Not about close-out (#162): its work types require none.
  await noCloseOutRequired(h.pool, made.id);
  const asset = await withActor(h.pool, h.admin, async (tx) => {
    for (const [role, person] of people)
      await createRecord(tx, "site_member", {
        site_id: made.id,
        person_id: person,
        roles: [role],
      });
    await createRecord(tx, "site_member", {
      site_id: made.id,
      person_id: speaker,
      roles: ["Technician"],
    });
    const line = await createRecord(tx, "location", {
      site_id: made.id,
      name: "Line 3",
    });
    return createRecord(tx, "asset", {
      site_id: made.id,
      name: "Case Packer CP-04",
      location_id: line.id,
    });
  });
  return { id: made.id, asset: asset.id };
}

async function workOrder(siteId: string, asset: string): Promise<string> {
  const made = await call(
    as("Planner"),
    "POST",
    `/api/sites/${siteId}/work-orders`,
    {
      asset_id: asset,
      location_id: null,
      title: "Air leak at manifold",
      work_type: "breakdown",
      urgency: "normal",
    },
  );
  assert.equal(made.status, 201);
  return made.body.work_order?.id ?? "";
}

async function toComplete(id: string): Promise<void> {
  await readyToSchedule(h.pool, h.admin, id);
  const steps: Array<[Role, string, string]> = [
    ["Planner", "plan", "approved"],
    ["Planner", "schedule", "planned"],
    ["Technician", "start", "scheduled"],
    ["Technician", "complete", "in_progress"],
  ];
  for (const [role, kind, from] of steps)
    assert.equal(
      (await call(as(role), "POST", `/api/work-orders/${id}/${kind}`, { from }))
        .status,
      200,
    );
}

/** Sends one media create through sync as `token`'s person. */
async function attach(
  token: string,
  siteId: string,
  workOrderId: string,
  file: ReturnType<typeof fileOf>,
  over: Record<string, unknown> = {},
): Promise<{ id: string; receipt: Receipt }> {
  const id = crypto.randomUUID();
  const recording = over.kind === "recording";
  const change: Change = {
    change_id: `media-${++changes}`,
    table: "media",
    record_id: id,
    site_id: siteId,
    op: "create",
    fields: {
      work_order_id: workOrderId,
      kind: "photo",
      mime_type: recording ? "audio/mp4" : "image/jpeg",
      byte_size: file.bytes.length,
      part_size: PART,
      part_count: file.parts.length,
      duration_ms: recording ? 42_000 : null,
      digest: file.digest,
      ...over,
    },
    base: {},
    made_at: new Date().toISOString(),
  };
  const res = await call(token, "POST", "/api/sync/push", {
    changes: [change],
  });
  assert.equal(res.status, 200);
  return { id, receipt: res.body.receipts?.[0] as Receipt };
}

const put = (
  token: string,
  id: string,
  index: number,
  bytes: Uint8Array,
  hash = hex(bytes),
) =>
  call(token, "PUT", `/api/media/${id}/parts/${index}`, bytes, {
    "x-hum-part-sha256": hash,
  });

async function upload(
  token: string,
  id: string,
  file: ReturnType<typeof fileOf>,
) {
  let last: Awaited<ReturnType<typeof put>> | undefined;
  for (const [i, part] of file.parts.entries())
    last = await put(token, id, i, part);
  return last;
}

before(async () => {
  h = await startSyncHarness();
  for (const role of roles) people.set(role, await h.person(`${role} Person`));
  speaker = await h.person("Dana Reyes");
  for (const [role, person] of people)
    tokens.set(role, (await h.signIn(person)).token);
  speakerToken = (await h.signIn(speaker)).token;
});

after(() => h.close());

describe("resumable, verified parts (#160)", () => {
  it("takes parts in any order, once each, and verifies the file when the last one lands", async () => {
    const s = await site("Parts Plant");
    const order = await workOrder(s.id, s.asset);
    const file = fileOf(randomBytes(PART * 2 + 1000));
    const { id, receipt } = await attach(speakerToken, s.id, order, file);
    assert.equal(receipt.outcome, "applied");

    const start = await call(speakerToken, "GET", `/api/media/${id}/parts`);
    assert.deepEqual(start.body, { received: [], verified_at: null });

    const [p0, p1, p2] = file.parts as [Uint8Array, Uint8Array, Uint8Array];
    assert.deepEqual((await put(speakerToken, id, 2, p2)).body, {
      received: [2],
      verified_at: null,
    });
    assert.equal((await put(speakerToken, id, 0, p0)).status, 200);
    assert.deepEqual(
      (await put(speakerToken, id, 0, p0)).body.received,
      [0, 2],
    );

    const other = randomBytes(PART);
    assert.equal(
      (await put(speakerToken, id, 0, other)).body.error,
      "part_mismatch",
    );
    assert.equal(
      (await put(speakerToken, id, 1, p1, "0".repeat(64))).body.error,
      "part_hash_wrong",
    );
    assert.equal(
      (await put(speakerToken, id, 1, p1.subarray(1))).body.error,
      "part_size_wrong",
    );
    assert.equal((await put(speakerToken, id, 3, p2)).status, 400);
    assert.equal(
      (await put(as("Supervisor"), id, 1, p1)).body.error,
      "media_unknown",
    );
    assert.equal(
      (await put(speakerToken, crypto.randomUUID(), 0, p0)).body.error,
      "media_unknown",
    );

    const last = await put(speakerToken, id, 1, p1);
    assert.equal(last.status, 200);
    assert.deepEqual(last.body.received, [0, 1, 2]);
    assert.ok(last.body.verified_at);
    const again = await put(speakerToken, id, 1, p1);
    assert.equal(again.body.verified_at, last.body.verified_at);
    const parts = await call(as("Viewer"), "GET", `/api/media/${id}/parts`);
    assert.equal(parts.body.verified_at, last.body.verified_at);
  });

  it("answers 422 when the parts don't make the file the phone described", async () => {
    const s = await site("Digest Plant");
    const order = await workOrder(s.id, s.asset);
    const file = fileOf(randomBytes(PART + 5));
    const { id } = await attach(speakerToken, s.id, order, file, {
      digest: "f".repeat(64),
    });
    const last = await upload(speakerToken, id, file);
    assert.equal(last?.status, 422);
    assert.equal(last?.body.error, "media_digest_mismatch");
    const parts = await call(speakerToken, "GET", `/api/media/${id}/parts`);
    assert.equal(parts.body.verified_at, null);
  });
});

describe("who attaches, and where (#160)", () => {
  it("lets work order roles attach and refuses the others", async () => {
    const s = await site("Attach Plant");
    const order = await workOrder(s.id, s.asset);
    const file = fileOf(randomBytes(1000));
    for (const role of roles) {
      const { receipt } = await attach(as(role), s.id, order, file);
      const may = !["Requester", "Viewer", "Storekeeper"].includes(role);
      assert.equal(receipt.outcome, may ? "applied" : "refused", role);
    }
  });

  it("refuses a file larger than the site's own limit", async () => {
    const s = await site("Small Files Plant");
    const order = await workOrder(s.id, s.asset);
    const bad = await call(as("Admin"), "PATCH", `/api/sites/${s.id}`, {
      max_file_bytes: 0,
    });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error, "invalid_setting");
    const set = await call(as("Admin"), "PATCH", `/api/sites/${s.id}`, {
      max_file_bytes: 100_000,
    });
    assert.equal(set.status, 200);
    assert.equal(set.body.media?.max_file_bytes, 100_000);
    assert.equal(set.body.media?.recording_keep, "days");
    const { receipt } = await attach(
      speakerToken,
      s.id,
      order,
      fileOf(randomBytes(100_001)),
    );
    assert.equal(receipt.outcome, "refused");
    assert.equal("detail" in receipt && receipt.detail, "file_too_large");
    const fits = await attach(
      speakerToken,
      s.id,
      order,
      fileOf(randomBytes(100_000)),
    );
    assert.equal(fits.receipt.outcome, "applied");
  });

  it("sends a new file on a Cancelled work order to Review (#177, WO rule 18)", async () => {
    const s = await site("Locked Plant");
    const order = await workOrder(s.id, s.asset);
    await call(as("Planner"), "POST", `/api/work-orders/${order}/cancel`, {
      from: "approved",
      reason: "Duplicate of another job",
    });
    const { receipt } = await attach(
      speakerToken,
      s.id,
      order,
      fileOf(randomBytes(10)),
    );
    assert.equal(receipt.outcome, "late", JSON.stringify(receipt));
  });
});

describe("WO rule 20: no Close before every file is verified", () => {
  it("refuses Close through the API, through sync and in the database until the last file is verified", async () => {
    const s = await site("Close Plant");
    const order = await workOrder(s.id, s.asset);
    const file = fileOf(randomBytes(PART + 10));
    const { id } = await attach(speakerToken, s.id, order, file);
    await toComplete(order);

    const api = await call(
      as("Supervisor"),
      "POST",
      `/api/work-orders/${order}/close`,
      {
        from: "complete",
      },
    );
    assert.equal(api.status, 409);
    assert.equal(api.body.error, "work_order_media_uploading");

    const synced = await call(as("Supervisor"), "POST", "/api/sync/push", {
      changes: [
        {
          change_id: `close-${++changes}`,
          table: "work_order",
          record_id: order,
          site_id: s.id,
          op: "command",
          fields: { kind: "close", from: "complete" },
          base: {},
          made_at: new Date().toISOString(),
        },
      ],
    });
    const receipt = synced.body.receipts?.[0];
    assert.equal(receipt?.outcome, "refused");
    assert.equal(
      receipt && "detail" in receipt && receipt.detail,
      "work_order_media_uploading",
    );

    await assert.rejects(
      withActor(h.pool, people.get("Supervisor") ?? "", (tx) =>
        tx.client.query(
          "UPDATE work_order SET status = 'closed' WHERE id = $1",
          [order],
        ),
      ),
      /work_order_media_uploading/,
    );

    await upload(speakerToken, id, file);
    const closed = await call(
      as("Supervisor"),
      "POST",
      `/api/work-orders/${order}/close`,
      {
        from: "complete",
      },
    );
    assert.equal(closed.status, 200);
    assert.equal(closed.body.work_order?.status, "closed");
  });
});

describe("opening a file (AI rule 9)", () => {
  let s: { id: string; asset: string };
  let photo: string;
  let recording: string;
  let recordingFile: ReturnType<typeof fileOf>;

  before(async () => {
    s = await site("Play Plant");
    const order = await workOrder(s.id, s.asset);
    const photoFile = fileOf(randomBytes(3000));
    photo = (await attach(speakerToken, s.id, order, photoFile)).id;
    await upload(speakerToken, photo, photoFile);
    recordingFile = fileOf(randomBytes(PART * 2 + 500));
    recording = (
      await attach(speakerToken, s.id, order, recordingFile, {
        kind: "recording",
      })
    ).id;
  });

  it("refuses a file Hum hasn't verified yet", async () => {
    const res = await call(
      speakerToken,
      "GET",
      `/api/media/${recording}/content`,
    );
    assert.equal(res.status, 409);
    assert.equal(res.body.error, "media_not_verified");
    await upload(speakerToken, recording, recordingFile);
  });

  it("shows a photo to every reader, and plays a recording only for its speaker, Supervisors, Managers and Admins", async () => {
    const seen = async (token: string, id: string) =>
      (await call(token, "GET", `/api/media/${id}/content`)).status;
    for (const role of roles) {
      const photoStatus = await seen(as(role), photo);
      const recordingStatus = await seen(as(role), recording);
      if (role === "Requester") {
        assert.equal(photoStatus, 404, role);
        assert.equal(recordingStatus, 404, role);
        continue;
      }
      assert.equal(photoStatus, 200, role);
      assert.equal(
        recordingStatus,
        ["Supervisor", "Manager", "Admin"].includes(role) ? 200 : 403,
        role,
      );
    }
    assert.equal(await seen(speakerToken, recording), 200);
  });

  it("answers byte ranges for scrubbing, across part boundaries", async () => {
    const whole = await call(
      speakerToken,
      "GET",
      `/api/media/${recording}/content`,
    );
    assert.equal(whole.headers.get("content-type"), "audio/mp4");
    assert.equal(whole.headers.get("cache-control"), "no-store");
    const shot = await call(speakerToken, "GET", `/api/media/${photo}/content`);
    assert.equal(shot.headers.get("cache-control"), "private, no-cache");
    assert.deepEqual(whole.bytes, new Uint8Array(recordingFile.bytes));
    const range = async (value: string) =>
      call(speakerToken, "GET", `/api/media/${recording}/content`, undefined, {
        range: value,
      });
    const across = await range(`bytes=${PART - 10}-${PART + 9}`);
    assert.equal(across.status, 206);
    assert.equal(
      across.headers.get("content-range"),
      `bytes ${PART - 10}-${PART + 9}/${recordingFile.bytes.length}`,
    );
    assert.deepEqual(
      across.bytes,
      new Uint8Array(recordingFile.bytes.subarray(PART - 10, PART + 10)),
    );
    const tail = await range("bytes=-5");
    assert.deepEqual(
      tail.bytes,
      new Uint8Array(recordingFile.bytes.subarray(-5)),
    );
    assert.equal(
      (await range(`bytes=${recordingFile.bytes.length}-`)).status,
      416,
    );
  });

  it("lets only an Admin delete a recording, keeps the delete in the work order's audit trail and clears its bytes", async () => {
    assert.equal(
      (
        await call(
          as("Supervisor"),
          "POST",
          `/api/media/${recording}/delete`,
          {},
        )
      ).status,
      403,
    );
    assert.equal(
      (await call(as("Admin"), "POST", `/api/media/${photo}/delete`, {}))
        .status,
      403,
    );
    const deleted = await call(
      as("Admin"),
      "POST",
      `/api/media/${recording}/delete`,
      {},
    );
    assert.equal(deleted.status, 200);
    assert.equal(
      (await call(speakerToken, "GET", `/api/media/${recording}/content`))
        .status,
      410,
    );
    assert.equal(
      await count(
        h.pool,
        "SELECT count(*) AS n FROM media_part WHERE media_id = $1 AND data IS NOT NULL",
        [recording],
      ),
      0,
    );
    const order = (
      await h.pool.query<{ work_order_id: string }>(
        "SELECT work_order_id FROM media WHERE id = $1",
        [recording],
      )
    ).rows[0]?.work_order_id;
    const trail = await call(
      as("Manager"),
      "GET",
      `/api/sites/${s.id}/audit?table=work_order&record=${order}`,
    );
    const actions = trail.body.entries?.map((e) => e.action) ?? [];
    assert.ok(actions.includes("Recording deleted"), actions.join(", "));
    assert.ok(actions.includes("Recording added"));
    assert.ok(actions.includes("Photo uploaded and verified"));
    const deleteEntry = trail.body.entries?.find(
      (e) => e.action === "Recording deleted",
    );
    assert.equal(deleteEntry?.kind, "Work orders");
  });
});

describe("keeping recordings for the site's time (AI rule 9)", () => {
  it("clears verified recordings past the site's days, never a kept one, and nothing yet until a draft is confirmed", async () => {
    const sites = {
      days: await site("Ninety Days Plant"),
      forever: await site("Keep Plant"),
      confirmed: await site("Draft Plant"),
    };
    await call(as("Admin"), "PATCH", `/api/sites/${sites.days.id}`, {
      recording_keep_days: 1,
    });
    await call(as("Admin"), "PATCH", `/api/sites/${sites.forever.id}`, {
      recording_keep: "forever",
    });
    await call(as("Admin"), "PATCH", `/api/sites/${sites.confirmed.id}`, {
      recording_keep: "until_confirmed",
    });
    const ids: Record<string, string> = {};
    for (const [name, s] of Object.entries(sites)) {
      const order = await workOrder(s.id, s.asset);
      const file = fileOf(randomBytes(2000));
      ids[name] = (
        await attach(speakerToken, s.id, order, file, { kind: "recording" })
      ).id;
      await upload(speakerToken, ids[name] ?? "", file);
    }
    const photoFile = fileOf(randomBytes(2000));
    const photoOrder = await workOrder(sites.days.id, sites.days.asset);
    const photo = (
      await attach(speakerToken, sites.days.id, photoOrder, photoFile)
    ).id;
    await upload(speakerToken, photo, photoFile);

    const today = createMediaService({ pool: h.appPool });
    assert.equal(await today.sweep(), 0);
    const later = createMediaService({
      pool: h.appPool,
      now: () => new Date(Date.now() + 2 * 86_400_000),
    });
    assert.equal(await later.sweep(), 1);
    const purged = await h.pool.query<{
      id: string;
      purge_reason: string;
      updated_by: string;
    }>(
      "SELECT id, purge_reason, updated_by FROM media WHERE purge_reason = 'retention'",
    );
    assert.deepEqual(purged.rows, [
      {
        id: ids.days,
        purge_reason: "retention",
        updated_by: "system:retention",
      },
    ]);
    assert.equal(
      (await call(speakerToken, "GET", `/api/media/${ids.days}/content`))
        .status,
      410,
    );
    assert.equal(
      (await call(speakerToken, "GET", `/api/media/${photo}/content`)).status,
      200,
    );
    assert.equal(await later.sweep(), 0);
  });
});

describe("a recording's waveform (#282, AI rule 9)", () => {
  let s: { id: string; asset: string };
  let order: string;
  let recording: string;
  let bare: string;
  let photo: string;
  const peaks = Array.from({ length: 48 }, (_, i) => (i % 10) / 10);

  before(async () => {
    s = await site("Waveform Plant");
    order = await workOrder(s.id, s.asset);
    const file = fileOf(randomBytes(2000));
    const sent = await attach(speakerToken, s.id, order, file, {
      kind: "recording",
      peaks,
    });
    assert.equal(sent.receipt.outcome, "applied");
    recording = sent.id;
    await upload(speakerToken, recording, file);
    const bareFile = fileOf(randomBytes(2000));
    bare = (
      await attach(speakerToken, s.id, order, bareFile, { kind: "recording" })
    ).id;
    await upload(speakerToken, bare, bareFile);
    const photoFile = fileOf(randomBytes(2000));
    photo = (await attach(speakerToken, s.id, order, photoFile)).id;
    await upload(speakerToken, photo, photoFile);
  });

  it("answers the peaks only to the people who may play the recording", async () => {
    const asked = (token: string, id: string) =>
      call(token, "GET", `/api/media/${id}/peaks`);
    const own = await asked(speakerToken, recording);
    assert.equal(own.status, 200);
    assert.deepEqual((own.body as { peaks?: unknown }).peaks, peaks);
    for (const role of roles) {
      const res = await asked(as(role), recording);
      const expected =
        role === "Requester"
          ? 404
          : ["Supervisor", "Manager", "Admin"].includes(role)
            ? 200
            : 403;
      assert.equal(res.status, expected, role);
      if (expected !== 200) assert.ok(!("peaks" in (res.body as object)), role);
    }
    const none = await asked(speakerToken, bare);
    assert.equal(none.status, 200);
    assert.equal((none.body as { peaks?: unknown }).peaks, null);
    assert.equal((await asked(speakerToken, photo)).status, 404);
  });

  it("keeps the peaks out of pulls, file details and permanent logs", async () => {
    const pulled = await call(as("Supervisor"), "POST", "/api/sync/pull", {
      cursors: {},
    });
    const rows = (
      pulled.body as unknown as {
        pages: Array<{
          rows: Array<{ table: string; row: Record<string, unknown> }>;
        }>;
      }
    ).pages.flatMap((p) => p.rows);
    const mine = rows.find(
      (r) => r.table === "media" && r.row.id === recording,
    );
    assert.ok(mine, "the recording's details are pulled");
    assert.ok(!("peaks" in (mine?.row ?? {})));
    const detail = await call(
      as("Supervisor"),
      "GET",
      `/api/work-orders/${order}`,
    );
    assert.equal(detail.status, 200);
    assert.ok(!JSON.stringify(detail.body).includes('"peaks"'));
    const audited = await h.pool.query<{ peaks: unknown }>(
      `SELECT after_value -> 'peaks' AS peaks FROM audit_entry
       WHERE table_name = 'media' AND record_id = $1 AND action = 'create'`,
      [recording],
    );
    assert.deepEqual(
      audited.rows.map((r) => r.peaks),
      ["[redacted]"],
    );
    const logged = await h.pool.query<{ fields: Record<string, unknown> }>(
      "SELECT payload -> 'fields' AS fields FROM sync_change WHERE record_id = $1",
      [recording],
    );
    assert.equal(logged.rows.length, 1);
    assert.equal(logged.rows[0]?.fields.kind, "recording");
    assert.ok(!("peaks" in logged.rows[0].fields));
  });

  it("routes a late recording to Review without retaining or exposing its peaks", async () => {
    const cancelled = await workOrder(s.id, s.asset);
    const response = await call(
      as("Planner"),
      "POST",
      `/api/work-orders/${cancelled}/cancel`,
      { from: "approved", reason: "Duplicate of another job" },
    );
    assert.equal(response.status, 200);
    const { id, receipt } = await attach(
      speakerToken,
      s.id,
      cancelled,
      fileOf(randomBytes(10)),
      { kind: "recording", peaks },
    );
    assert.equal(receipt.outcome, "late", JSON.stringify(receipt));
    const reviewed = await h.pool.query<{ fields: Record<string, unknown> }>(
      `SELECT hum_conflict_view(c, $2, true) -> 'entry_fields' AS fields
       FROM sync_conflict c WHERE c.record_id = $1`,
      [id, people.get("Supervisor")],
    );
    assert.equal(reviewed.rows.length, 1);
    assert.equal(reviewed.rows[0]?.fields.kind, "recording");
    assert.ok(!("peaks" in reviewed.rows[0].fields));
  });

  it("refuses peaks that aren't 48 numbers from 0 to 1, or on a photo, and any later change", async () => {
    for (const over of [
      { kind: "recording", peaks: peaks.slice(1) },
      { kind: "recording", peaks: [...peaks.slice(1), 1.5] },
      { kind: "recording", peaks: { value: 0.5 } },
      { kind: "recording", peaks: [...peaks.slice(1), "invalid"] },
      { kind: "photo", peaks },
    ]) {
      const sent = await attach(
        speakerToken,
        s.id,
        order,
        fileOf(randomBytes(500)),
        over,
      );
      assert.notEqual(sent.receipt.outcome, "applied", JSON.stringify(over));
      assert.equal(
        await count(h.pool, "SELECT count(*) AS n FROM media WHERE id = $1", [
          sent.id,
        ]),
        0,
      );
    }
    await assert.rejects(
      withActor(h.pool, speaker, (tx) =>
        tx.client.query("UPDATE media SET peaks = $2 WHERE id = $1", [
          bare,
          JSON.stringify(peaks),
        ]),
      ),
      /media_fixed/,
    );
  });

  it("clears the peaks when the recording is deleted", async () => {
    const deleted = await call(
      as("Admin"),
      "POST",
      `/api/media/${recording}/delete`,
      {},
    );
    assert.equal(deleted.status, 200);
    assert.equal(
      await count(
        h.pool,
        "SELECT count(*) AS n FROM media WHERE id = $1 AND peaks IS NOT NULL",
        [recording],
      ),
      0,
    );
    assert.equal(
      (await call(speakerToken, "GET", `/api/media/${recording}/peaks`)).status,
      410,
    );
  });
});

describe("bytes stay out of the audit trail and out of pulls", () => {
  it("redacts part bytes, writes no entry when they are cleared and pulls file details only", async () => {
    assert.equal(
      await count(
        h.pool,
        `SELECT count(*) AS n FROM audit_entry WHERE table_name = 'media_part'
         AND (after_value ->> 'data' IS DISTINCT FROM '[redacted]' OR action <> 'create')`,
      ),
      0,
    );
    assert.ok(
      (await count(
        h.pool,
        "SELECT count(*) AS n FROM audit_entry WHERE table_name = 'media_part'",
      )) > 0,
    );
    const pulled = await call(speakerToken, "POST", "/api/sync/pull", {
      cursors: {},
    });
    const rows = (
      pulled.body as unknown as {
        pages: Array<{
          rows: Array<{ table: string; row: Record<string, unknown> }>;
        }>;
      }
    ).pages.flatMap((p) => p.rows);
    assert.ok(rows.some((r) => r.table === "media"));
    assert.ok(!rows.some((r) => r.table === "media_part"));
    assert.ok(
      rows.filter((r) => r.table === "media").every((r) => !("data" in r.row)),
    );
  });
});
