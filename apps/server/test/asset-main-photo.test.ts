import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AssetPhotos,
  labelToken,
  type MainPhoto,
  pictureEdges,
  type RequestForm,
  type Role,
  roles,
} from "@hum/session";
import { type Change, mediaDigest, type Receipt, sha256 } from "@hum/sync";
import sharp from "sharp";
import { assertWordsOnly } from "./audit-words.ts";
import {
  noCloseOutRequired,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const PART = 64 * 1024;

type PhotoAsset = { id: string; main_photo: MainPhoto | null };
type PhotoAuditField = { name: string; before: string; after: string };
type Answer = AssetPhotos & {
  error?: string;
  work_order: { id: string };
  receipts: Receipt[];
  document_id: string;
  version_id: string;
  asset: PhotoAsset;
  assets: PhotoAsset[];
  entries: { fields: PhotoAuditField[] }[];
  outcome: string;
  form: RequestForm;
};

let h: SyncHarness;
let organisationId = "";
const people = new Map<Role, string>();
const tokens = new Map<Role, string>();
let outsiderToken = "";
let changes = 0;

const as = (role: Role) => tokens.get(role) ?? "";
const hex = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

async function call(
  token: string | null,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const raw = body instanceof Uint8Array;
  const res = await h.app.request(`http://hum.test${path}`, {
    method,
    headers: {
      ...(token === null ? {} : h.bearer(token)),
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

function partsOf(bytes: Uint8Array) {
  const parts: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; at += PART)
    parts.push(bytes.subarray(at, at + PART));
  return { parts, digest: mediaDigest(parts.map((p) => sha256(p))) };
}

/** A site with one person in each role, a typed pump, its twin and an untyped asset. */
async function site(name: string) {
  const made = await h.createSite(name, [], ["Viewer"]);
  await noCloseOutRequired(h.pool, made.id);
  return withActor(h.pool, h.admin, async (tx) => {
    for (const [role, person] of people)
      await createRecord(tx, "site_member", {
        site_id: made.id,
        person_id: person,
        roles: [role],
      });
    const line = await createRecord(tx, "location", {
      site_id: made.id,
      name: "Line 3",
    });
    const type = await createRecord(tx, "asset_type", {
      organisation_id: organisationId,
      name: `Transfer pump ${name}`,
      drawing: "02",
    });
    const asset = (assetName: string, typed = true) =>
      createRecord(tx, "asset", {
        site_id: made.id,
        name: assetName,
        location_id: line.id,
        asset_type_id: typed ? type.id : null,
      });
    return {
      id: made.id,
      line: line.id,
      pump: (await asset("Transfer Pump P-12")).id,
      twin: (await asset("Transfer Pump P-13")).id,
      plain: (await asset("Spare Gearbox", false)).id,
    };
  });
}

/** A work photo for `asset`, on `onOrder` or a new order; verified unless `upload` is false. */
async function workPhoto(
  siteId: string,
  asset: string,
  upload = true,
  bytes: Uint8Array = randomBytes(PART + 500),
  onOrder?: string,
) {
  const workOrderId = onOrder ?? (await newOrder(siteId, asset));
  const { parts, digest } = partsOf(bytes);
  const id = randomUUID();
  const change: Change = {
    change_id: `photo-${++changes}`,
    table: "media",
    record_id: id,
    site_id: siteId,
    op: "create",
    fields: {
      work_order_id: workOrderId,
      kind: "photo",
      mime_type: "image/jpeg",
      byte_size: bytes.length,
      part_size: PART,
      part_count: parts.length,
      duration_ms: null,
      digest,
    },
    base: {},
    made_at: new Date().toISOString(),
  };
  const pushed = await call(as("Technician"), "POST", "/api/sync/push", {
    changes: [change],
  });
  assert.equal(pushed.body.receipts[0]?.outcome, "applied");
  if (upload)
    for (const [i, part] of parts.entries())
      await call(as("Technician"), "PUT", `/api/media/${id}/parts/${i}`, part, {
        "x-hum-part-sha256": hex(part),
      });
  return { photo: { kind: "media", id }, bytes, workOrderId };
}

/** A new breakdown order on `asset`, for its work photos. */
async function newOrder(siteId: string, asset: string): Promise<string> {
  const order = await call(
    as("Planner"),
    "POST",
    `/api/sites/${siteId}/work-orders`,
    {
      asset_id: asset,
      location_id: null,
      title: "Seal leak at pump",
      work_type: "breakdown",
      urgency: "normal",
    },
  );
  assert.equal(order.status, 201, JSON.stringify(order.body));
  return order.body.work_order.id;
}

/** A verified document on `asset`, an image unless told otherwise. */
async function documentFile(
  asset: string,
  title: string,
  mime_type = "image/jpeg",
  bytes: Uint8Array = randomBytes(PART + 200),
) {
  const { parts, digest } = partsOf(bytes);
  const made = await call(as("Planner"), "POST", "/api/documents", {
    owner: { kind: "asset", id: asset },
    title,
    file: {
      version_id: randomUUID(),
      file_name: mime_type === "image/jpeg" ? "nameplate.jpg" : "manual.pdf",
      mime_type,
      byte_size: bytes.length,
      part_size: PART,
      part_count: parts.length,
      digest,
    },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  for (const [i, part] of parts.entries())
    await call(
      as("Planner"),
      "PUT",
      `/api/document-versions/${made.body.version_id}/parts/${i}`,
      part,
      { "x-hum-part-sha256": hex(part) },
    );
  return {
    document: made.body.document_id,
    photo: { kind: "document_version", id: made.body.version_id },
    bytes,
  };
}

const choose = (token: string, asset: string, photo: unknown) =>
  call(token, "PATCH", `/api/assets/${asset}`, { main_photo: photo });

const picked = async (token: string, asset: string, photo: unknown) =>
  (await choose(token, asset, photo)).status;

const statusOf = async (token: string | null, path: string) =>
  (await call(token, "GET", path)).status;

async function archive(document: string, role: Role = "Planner") {
  const result = await call(
    as(role),
    "POST",
    `/api/documents/${document}/archive`,
    {},
  );
  assert.equal(result.status, 200, JSON.stringify(result.body));
}

const labelOf = (kind: "asset" | "location", id: string) =>
  `/api/public/labels/${labelToken({ kind, id })}`;

async function stored(asset: string) {
  const res = await h.pool.query<{ main_photo: unknown }>(
    "SELECT main_photo FROM asset WHERE id = $1",
    [asset],
  );
  return res.rows[0]?.main_photo ?? null;
}

before(async () => {
  h = await startSyncHarness();
  organisationId = (
    await h.pool.query<{ id: string }>("SELECT id FROM organisation LIMIT 1")
  ).rows[0]?.id as string;
  for (const role of roles) people.set(role, await h.person(`${role} Person`));
  for (const [role, person] of people)
    tokens.set(role, (await h.signIn(person)).token);
  outsiderToken = (await h.signIn(await h.person("Olu Outsider"))).token;
});

after(() => h.close());

describe("asset type icons (#298)", () => {
  it("starts each of the 34 starter types on its own icon", async () => {
    const res = await h.pool.query<{ starter_key: string; drawing: string }>(
      `SELECT starter_key, drawing FROM asset_type
       WHERE organisation_id = $1 AND starter_key IS NOT NULL`,
      [organisationId],
    );
    assert.equal(res.rows.length, 34);
    for (const row of res.rows) assert.equal(row.drawing, row.starter_key);
  });
});

describe("picking the main photo (#298)", () => {
  it("lets an asset editor set it from a work photo or a document image, change it and clear it, each change in the asset's trail", async () => {
    const s = await site("Pick Plant");
    const work = await workPhoto(s.id, s.pump);
    const plate = await documentFile(s.pump, "Nameplate photo");

    const set = await choose(as("Planner"), s.pump, work.photo);
    assert.equal(set.status, 200, JSON.stringify(set.body));
    assert.deepEqual(set.body.asset.main_photo, work.photo);
    const list = await call(as("Viewer"), "GET", `/api/sites/${s.id}/assets`);
    const row = list.body.assets.find((a) => a.id === s.pump);
    assert.deepEqual(row?.main_photo, work.photo);

    const changed = await choose(as("Supervisor"), s.pump, plate.photo);
    assert.deepEqual(changed.body.asset.main_photo, plate.photo);
    const again = await choose(as("Supervisor"), s.pump, plate.photo);
    assert.equal(again.status, 200);
    const cleared = await choose(as("Admin"), s.pump, null);
    assert.equal(cleared.body.asset.main_photo, null);
    assert.equal(await stored(s.pump), null);

    const query = new URLSearchParams({ table: "asset", record: s.pump });
    const trail = await call(
      as("Admin"),
      "GET",
      `/api/sites/${s.id}/audit?${query}`,
    );
    assert.equal(trail.status, 200);
    const shown = trail.body.entries
      .map((e) => e.fields.find((f) => f.name === "Main photo"))
      .filter((field) => field !== undefined)
      .reverse();
    assert.equal(shown.length, 3, "a repeat writes nothing");
    const [first, changedPhoto, removed] = shown;
    assert.ok(first && changedPhoto && removed);
    assert.match(first.after, /^Work photo 1 on WO-\d+ Seal leak at pump$/);
    assert.equal(changedPhoto.after, "Nameplate photo, version 1");
    assert.equal(removed.before, "Nameplate photo, version 1");
    assertWordsOnly(
      shown.flatMap((f) => [
        { where: "asset", field: f.name, value: f.before },
        { where: "asset", field: f.name, value: f.after },
      ]),
    );
    assert.ok(!JSON.stringify(shown).includes(work.photo.id));
  });

  it("tells two photos from one work order apart in the trail", async () => {
    const s = await site("Twin Photo Plant");
    const one = await workPhoto(s.id, s.pump);
    const two = await workPhoto(s.id, s.pump, true, undefined, one.workOrderId);
    assert.equal((await choose(as("Planner"), s.pump, one.photo)).status, 200);
    assert.equal((await choose(as("Planner"), s.pump, two.photo)).status, 200);

    const query = new URLSearchParams({ table: "asset", record: s.pump });
    const trail = await call(
      as("Admin"),
      "GET",
      `/api/sites/${s.id}/audit?${query}`,
    );
    const changed = trail.body.entries
      .map((e) => e.fields.find((f) => f.name === "Main photo"))
      .find((f) => f?.before);
    assert.ok(changed);
    assert.match(changed.before, /^Work photo 1 on WO-\d+ /);
    assert.match(changed.after, /^Work photo 2 on WO-\d+ /);
  });

  it("refuses anyone who may not edit the asset", async () => {
    const s = await site("Roles Plant");
    const work = await workPhoto(s.id, s.pump);
    for (const role of ["Technician", "Team lead", "Viewer"] as const)
      assert.equal(
        (await choose(as(role), s.pump, work.photo)).body.error,
        "role_refused",
        role,
      );
    assert.equal(await picked(as("Requester"), s.pump, work.photo), 404);
    assert.equal(await picked(outsiderToken, s.pump, work.photo), 404);
    assert.equal(await stored(s.pump), null);
  });

  it("takes only this asset's verified work photos and live document images", async () => {
    const s = await site("Scope Plant");
    const elsewhere = await site("Other Plant");
    const twins = await workPhoto(s.id, s.twin);
    const waiting = await workPhoto(s.id, s.pump, false);
    const manual = await documentFile(s.pump, "Pump manual", "application/pdf");
    const archived = await documentFile(s.pump, "Old nameplate");
    await archive(archived.document);
    const otherSite = await workPhoto(elsewhere.id, elsewhere.pump);
    for (const photo of [
      twins.photo,
      waiting.photo,
      manual.photo,
      archived.photo,
      otherSite.photo,
      { kind: "media", id: randomUUID() },
      { kind: "document_version", id: twins.photo.id },
    ]) {
      const refused = await choose(as("Planner"), s.pump, photo);
      assert.equal(refused.status, 409, JSON.stringify(photo));
      assert.equal(refused.body.error, "asset_photo_unavailable");
    }
    for (const bad of [
      "a-photo",
      { kind: "media" },
      { kind: "upload", id: randomUUID() },
      { ...twins.photo, url: "https://elsewhere.example.test/p.jpg" },
    ])
      assert.equal(
        (await choose(as("Planner"), s.pump, bad)).body.error,
        "bad_request",
      );
    assert.equal(await stored(s.pump), null);
    // A new asset never arrives with one.
    const made = await call(
      as("Planner"),
      "POST",
      `/api/sites/${s.id}/assets`,
      {
        name: "Booster Pump P-14",
        location_id: s.line,
        main_photo: twins.photo,
      },
    );
    assert.equal(made.body.error, "bad_request");
  });

  it("is picked only by a person, never on a Retired asset", async () => {
    const s = await site("Rule Plant");
    const work = await workPhoto(s.id, s.pump);
    await assert.rejects(
      withActor(h.pool, "system:migration", (tx) =>
        updateRecord(tx, "asset", s.pump, { main_photo: work.photo }),
      ),
      /asset_photo_needs_person/,
    );
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "asset", s.pump, { state: "retired" }),
    );
    assert.equal(
      (await choose(as("Admin"), s.pump, work.photo)).body.error,
      "asset_retired",
    );
    await assert.rejects(
      withActor(h.pool, people.get("Admin") ?? "", (tx) =>
        updateRecord(tx, "asset", s.pump, { main_photo: work.photo }),
      ),
      /asset_retired/,
    );
  });

  it("falls back when its document is archived, even on a Retired asset, as the archiver", async () => {
    const s = await site("Archive Plant");
    const plate = await documentFile(s.pump, "Nameplate photo");
    const other = await documentFile(s.twin, "Nameplate photo");
    assert.equal(await picked(as("Planner"), s.pump, plate.photo), 200);
    assert.equal(await picked(as("Planner"), s.twin, other.photo), 200);
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "asset", s.twin, { state: "retired" }),
    );
    for (const doc of [plate.document, other.document])
      await archive(doc, "Manager");
    assert.equal(await stored(s.pump), null);
    assert.equal(await stored(s.twin), null);
    const entry = await h.pool.query<{ created_by: string }>(
      `SELECT created_by FROM audit_entry
       WHERE table_name = 'asset' AND record_id = $1 AND action = 'update'
         AND after_value -> 'main_photo' = 'null'::jsonb`,
      [s.pump],
    );
    assert.deepEqual(entry.rows, [{ created_by: people.get("Manager") }]);
  });

  it("refuses a pick while its source is locked instead of blocking an archive", async () => {
    const s = await site("Concurrent Plant");
    const plate = await documentFile(s.pump, "Nameplate photo");
    const lock = await h.pool.connect();
    try {
      await lock.query("BEGIN");
      await lock.query("SELECT id FROM document WHERE id = $1 FOR UPDATE", [
        plate.document,
      ]);
      const picked = await choose(as("Planner"), s.pump, plate.photo);
      assert.equal(picked.status, 409);
      assert.equal(picked.body.error, "asset_photo_unavailable");
    } finally {
      await lock.query("ROLLBACK");
      lock.release();
    }
    assert.equal(await picked(as("Planner"), s.pump, plate.photo), 200);
  });

  it("lists the photos an editor may pick, newest first", async () => {
    const s = await site("List Plant");
    const work = await workPhoto(s.id, s.pump);
    const plate = await documentFile(s.pump, "Nameplate photo");
    await workPhoto(s.id, s.pump, false);
    await documentFile(s.pump, "Pump manual", "application/pdf");
    await workPhoto(s.id, s.twin);
    const photos = `/api/assets/${s.pump}/photos`;
    const planner = await call(as("Planner"), "GET", photos);
    assert.equal(planner.status, 200);
    assert.deepEqual(
      planner.body.photos.map((p) => p.photo),
      [plate.photo, work.photo],
    );
    const [nameplate, job] = planner.body.photos;
    assert.ok(nameplate && job);
    assert.equal(nameplate.title, "Nameplate photo");
    assert.equal(nameplate.number, 1);
    assert.match(job.code ?? "", /^WO-\d+$/);
    assert.equal(job.number, 1);
    assert.equal(planner.body.may_edit, true);
    assert.equal(planner.body.main_photo, null);
    const tech = await call(as("Technician"), "GET", photos);
    assert.equal(tech.body.may_edit, false);
    assert.deepEqual(tech.body.photos, []);
    assert.equal(await statusOf(as("Requester"), photos), 404);
  });
});

describe("serving the main photo (#298)", () => {
  it("gives the asset's readers that photo only while it is the main photo", async () => {
    const s = await site("Serve Plant");
    const work = await workPhoto(s.id, s.pump);
    const plate = await documentFile(s.pump, "Nameplate photo");
    await choose(as("Planner"), s.pump, work.photo);
    const path = (id: string) => `/api/assets/${s.pump}/main-photo/${id}`;

    const seen = await call(as("Viewer"), "GET", path(work.photo.id));
    assert.equal(seen.status, 200);
    assert.deepEqual(seen.bytes, new Uint8Array(work.bytes));
    assert.equal(seen.headers.get("content-type"), "image/jpeg");
    assert.equal(seen.headers.get("cache-control"), "private, no-cache");
    for (const token of [as("Requester"), outsiderToken])
      assert.equal(await statusOf(token, path(work.photo.id)), 404);
    const onTwin = `/api/assets/${s.twin}/main-photo/${work.photo.id}`;
    assert.equal(await statusOf(as("Viewer"), onTwin), 404);

    await choose(as("Planner"), s.pump, plate.photo);
    assert.equal(await statusOf(as("Viewer"), path(work.photo.id)), 404);
    const now = await call(as("Viewer"), "GET", path(plate.photo.id));
    assert.deepEqual(now.bytes, new Uint8Array(plate.bytes));
    await choose(as("Planner"), s.pump, null);
    assert.equal(await statusOf(as("Viewer"), path(plate.photo.id)), 404);
  });

  it("shows the QR form the label's own picture, names no file, and serves only that photo where the form shows", async () => {
    const s = await site("Label Plant");
    const work = await workPhoto(s.id, s.pump);
    const other = await workPhoto(s.id, s.twin);
    await choose(as("Planner"), s.pump, work.photo);
    await choose(as("Planner"), s.twin, other.photo);
    const label = labelOf("asset", s.pump);

    const form = await call(null, "GET", label);
    assert.equal(form.body.outcome, "form");
    assert.deepEqual(form.body.form.place.picture, {
      kind: "photo",
      fallback: { drawing: "02" },
    });
    assert.ok(!JSON.stringify(form.body).includes(work.photo.id));
    const photo = await call(null, "GET", `${label}/photo`);
    assert.equal(photo.status, 200);
    assert.deepEqual(photo.bytes, new Uint8Array(work.bytes));
    assert.equal(photo.headers.get("cache-control"), "no-store");
    assert.equal(photo.headers.get("etag"), null);

    await choose(as("Planner"), s.pump, null);
    assert.deepEqual((await call(null, "GET", label)).body.form.place.picture, {
      kind: "icon",
      drawing: "02",
    });
    assert.equal(await statusOf(null, `${label}/photo`), 404);
    const plain = await call(null, "GET", labelOf("asset", s.plain));
    assert.deepEqual(plain.body.form.place.picture, { kind: "none" });
    const place = labelOf("location", s.line);
    const line = await call(null, "GET", place);
    assert.equal(line.body.form.place.picture, undefined);
    assert.equal(await statusOf(null, `${place}/photo`), 404);

    const twin = labelOf("asset", s.twin);
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site", s.id, { request_sign_in_required: true }),
    );
    assert.equal(await statusOf(null, `${twin}/photo`), 404);
    assert.equal(await statusOf(outsiderToken, `${twin}/photo`), 404);
    assert.equal(await statusOf(as("Requester"), `${twin}/photo`), 200);
  });
});

describe("serving a slot's square of the main photo (#349)", () => {
  const jpeg = (width: number, height: number) =>
    sharp({
      create: { width, height, channels: 3, background: "#3366cc" },
    })
      .jpeg()
      .toBuffer();
  const sizeOf = async (bytes: Uint8Array) => {
    const { width, height } = await sharp(bytes).metadata();
    return [width, height];
  };

  it("serves each slot's 2× edge as a centred square, and a small photo at its own size", async () => {
    const s = await site("Rendition Plant");
    const large = await workPhoto(s.id, s.pump, true, await jpeg(1200, 800));
    const small = await documentFile(
      s.twin,
      "Nameplate photo",
      "image/jpeg",
      await jpeg(50, 80),
    );
    await choose(as("Planner"), s.pump, large.photo);
    await choose(as("Planner"), s.twin, small.photo);
    const pump = `/api/assets/${s.pump}/main-photo/${large.photo.id}`;
    const twin = `/api/assets/${s.twin}/main-photo/${small.photo.id}`;

    const original = await call(as("Viewer"), "GET", pump);
    assert.deepEqual(original.bytes, new Uint8Array(large.bytes));
    const etag = original.headers.get("etag") ?? "";
    assert.deepEqual(pictureEdges, [80, 96, 112, 128, 144, 176]);
    for (const edge of pictureEdges) {
      const square = await call(as("Viewer"), "GET", `${pump}?size=${edge}`);
      assert.equal(square.status, 200, `${edge}`);
      assert.equal(square.headers.get("content-type"), "image/jpeg");
      assert.equal(square.headers.get("cache-control"), "private, no-cache");
      assert.equal(square.headers.get("etag"), `${etag.slice(0, -1)}-${edge}"`);
      assert.deepEqual(await sizeOf(square.bytes), [edge, edge]);
      const kept = await call(as("Viewer"), "GET", `${twin}?size=${edge}`);
      assert.deepEqual(await sizeOf(kept.bytes), [50, 50], "never upscaled");
    }
  });

  it("turns a photo upright by its EXIF orientation before cropping", async () => {
    const s = await site("Upright Plant");
    // Stored 200×100, red on the left; orientation 6 shows it 100×200, red on top.
    const red = await sharp({
      create: { width: 100, height: 100, channels: 3, background: "#ff0000" },
    })
      .png()
      .toBuffer();
    const sideways = await sharp({
      create: { width: 200, height: 100, channels: 3, background: "#0000ff" },
    })
      .composite([{ input: red, left: 0, top: 0 }])
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const work = await workPhoto(s.id, s.pump, true, sideways);
    await choose(as("Planner"), s.pump, work.photo);
    const square = await call(
      as("Viewer"),
      "GET",
      `/api/assets/${s.pump}/main-photo/${work.photo.id}?size=96`,
    );
    assert.deepEqual(await sizeOf(square.bytes), [96, 96]);
    const { data, info } = await sharp(square.bytes)
      .raw()
      .toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => {
      const i = (y * info.width + x) * info.channels;
      return (data[i] ?? 0) > (data[i + 2] ?? 0) ? "red" : "blue";
    };
    assert.deepEqual(
      [at(20, 10), at(76, 10), at(20, 85), at(76, 85)],
      ["red", "red", "blue", "blue"],
    );
  });

  it("refuses an edge that no slot uses, and a photo it can't read, as not found", async () => {
    const s = await site("Edge Plant");
    const work = await workPhoto(s.id, s.pump, true, await jpeg(300, 300));
    await choose(as("Planner"), s.pump, work.photo);
    const path = `/api/assets/${s.pump}/main-photo/${work.photo.id}`;
    for (const size of ["", "88", "100", "352", "-176", "176.5", "big"]) {
      const refused = await call(as("Viewer"), "GET", `${path}?size=${size}`);
      assert.equal(refused.status, 404, size);
      assert.equal(refused.body.error, "not_found");
    }
    const noise = await workPhoto(s.id, s.twin);
    await choose(as("Planner"), s.twin, noise.photo);
    const broken = `/api/assets/${s.twin}/main-photo/${noise.photo.id}`;
    assert.equal(await statusOf(as("Viewer"), `${broken}?size=176`), 404);
    assert.equal(await statusOf(as("Viewer"), broken), 200, "original stays");
  });

  it("serves the square only to whoever may see the original", async () => {
    const s = await site("Square Access Plant");
    const work = await workPhoto(s.id, s.pump, true, await jpeg(400, 300));
    const plate = await documentFile(
      s.pump,
      "Nameplate photo",
      "image/jpeg",
      await jpeg(400, 300),
    );
    await choose(as("Planner"), s.pump, work.photo);
    const square = `/api/assets/${s.pump}/main-photo/${work.photo.id}?size=176`;
    assert.equal(await statusOf(as("Viewer"), square), 200);
    assert.equal(await statusOf(null, square), 401);
    for (const token of [as("Requester"), outsiderToken])
      assert.equal(await statusOf(token, square), 404);
    const onTwin = `/api/assets/${s.twin}/main-photo/${work.photo.id}?size=176`;
    assert.equal(await statusOf(as("Viewer"), onTwin), 404);
    await choose(as("Planner"), s.pump, plate.photo);
    assert.equal(await statusOf(as("Viewer"), square), 404);
  });

  it("gives the QR form a square wherever it may show the photo", async () => {
    const s = await site("Square Label Plant");
    const work = await workPhoto(s.id, s.pump, true, await jpeg(1200, 800));
    await choose(as("Planner"), s.pump, work.photo);
    const photo = `${labelOf("asset", s.pump)}/photo`;

    const original = await call(null, "GET", photo);
    assert.deepEqual(original.bytes, new Uint8Array(work.bytes));
    const square = await call(null, "GET", `${photo}?size=128`);
    assert.equal(square.status, 200);
    assert.deepEqual(await sizeOf(square.bytes), [128, 128]);
    assert.equal(square.headers.get("cache-control"), "no-store");
    assert.equal(await statusOf(null, `${photo}?size=100`), 404);

    const paused = await call(
      as("Admin"),
      "PUT",
      `/api/assets/${s.pump}/requests-paused`,
      { paused: true },
    );
    assert.equal(paused.status, 200, JSON.stringify(paused.body));
    assert.equal(await statusOf(null, `${photo}?size=128`), 200);

    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site", s.id, { request_sign_in_required: true }),
    );
    for (const token of [null, outsiderToken])
      assert.equal(await statusOf(token, `${photo}?size=128`), 404);
    assert.equal(await statusOf(as("Requester"), `${photo}?size=128`), 200);
    await choose(as("Planner"), s.pump, null);
    assert.equal(await statusOf(as("Requester"), `${photo}?size=128`), 404);
  });
});

describe("the main photo on phones (#298)", () => {
  it("applies an editor's offline pick once, refuses a stale one by name, and pulls a fallback", async () => {
    const s = await site("Phone Plant");
    const work = await workPhoto(s.id, s.pump);
    const plate = await documentFile(s.pump, "Nameplate photo");
    const phone = await h.device(people.get("Planner") ?? "", "planner-phone");
    const reader = await h.device(people.get("Technician") ?? "", "tech-phone");
    assert.equal(await phone.engine.pull(), true);
    assert.equal(await reader.engine.pull(), true);

    phone.store.update("asset", s.pump, { main_photo: work.photo });
    await phone.engine.syncUntilDrained();
    assert.deepEqual(await stored(s.pump), work.photo);
    assert.equal(await reader.engine.pull(), true);
    assert.deepEqual(
      reader.store.record("asset", s.pump)?.data.main_photo,
      work.photo,
    );

    // Picked with no signal; the document is archived before it uploads.
    phone.store.update("asset", s.pump, { main_photo: plate.photo });
    await archive(plate.document);
    await phone.engine.syncUntilDrained();
    const refused = phone.store
      .outbox()
      .map((e) => e.receipt)
      .find((r) => r?.outcome === "refused");
    assert.equal(refused?.outcome, "refused");
    if (refused?.outcome === "refused") {
      assert.equal(refused.reason, "invalid");
      assert.equal(refused.detail, "asset_photo_unavailable");
    }
    assert.deepEqual(await stored(s.pump), work.photo);

    reader.store.update("asset", s.pump, { main_photo: null });
    await reader.engine.syncUntilDrained();
    const denied = reader.store.outbox()[0]?.receipt;
    assert.equal(denied?.outcome, "refused");
    if (denied?.outcome === "refused")
      assert.equal(denied.reason, "not_allowed");
    assert.deepEqual(await stored(s.pump), work.photo);

    // A phone with nothing waiting shows what Hum holds.
    const viewer = await h.device(people.get("Viewer") ?? "", "viewer-phone");
    const fresh = await documentFile(s.pump, "Asset photo");
    assert.equal(await picked(as("Planner"), s.pump, fresh.photo), 200);
    assert.equal(await viewer.engine.pull(), true);
    assert.deepEqual(
      viewer.store.record("asset", s.pump)?.data.main_photo,
      fresh.photo,
    );
    await archive(fresh.document);
    assert.equal(await viewer.engine.pull(), true);
    assert.equal(viewer.store.record("asset", s.pump)?.data.main_photo, null);
  });
});
