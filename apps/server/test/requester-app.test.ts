import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import {
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type LabelRef,
  labelToken,
  type NewRequest,
  parsePublicLabel,
  parseRequestSendError,
  parseRequestSent,
} from "@hum/session";
import type { Change } from "@hum/sync";
import {
  count,
  type SignedIn,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

let h: SyncHarness;
let requester: SignedIn;
let secondPhone: SignedIn;
let coworker: SignedIn;
let reader: SignedIn;
let site: string;
let asset: LabelRef;
let assetCode: string;
let location: LabelRef;
let paused: LabelRef;
let privateLabel: LabelRef;
let publicLabel: LabelRef;
let publicPaused: LabelRef;

before(async () => {
  h = await startSyncHarness();
  requester = await h.signIn(await h.person("Kira Sample"));
  secondPhone = await h.signIn(requester.person_id);
  coworker = await h.signIn(await h.person("Ari Example"));
  reader = await h.signIn(await h.person("Morgan Fixture"));
  site = (await h.createSite("Packing Plant", [reader.person_id])).id;
  const privateSite = await h.createSite("Mixing Plant", []);
  const publicSite = await h.createSite("Bagging Plant", []);
  await withActor(h.pool, h.admin, async (tx) => {
    await updateRecord(tx, "site", site, {
      request_sign_in_required: true,
      request_limit_per_code: 1,
      request_limit_per_device: 2,
      request_photo_limit: 1,
    });
    await updateRecord(tx, "site", privateSite.id, {
      request_sign_in_required: true,
    });
    for (const person of [requester, coworker])
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person.person_id,
        roles: ["Requester"],
      });

    const makeLocation = async (
      siteId: string,
      name: string,
      pause = false,
    ): Promise<LabelRef> => ({
      kind: "location",
      id: (
        await createRecord(tx, "location", {
          site_id: siteId,
          name,
          requests_paused: pause,
        })
      ).id,
    });
    location = await makeLocation(site, "Packing Hall");
    paused = await makeLocation(site, "Loading Bay", true);
    privateLabel = await makeLocation(privateSite.id, "Mixing Room");
    publicLabel = await makeLocation(publicSite.id, "Bagging Hall");
    publicPaused = await makeLocation(publicSite.id, "South Bay", true);
    const made = await createRecord<RecordFields & { code: string }>(
      tx,
      "asset",
      {
        site_id: site,
        name: "Case Packer",
        location_id: location.id,
      },
    );
    asset = { kind: "asset", id: made.id };
    assert.ok(typeof made.code === "string");
    assetCode = made.code;
  });
});

after(() => h.close());

function lookup(ref: LabelRef, sender?: SignedIn, path = "/api/requester") {
  return h.app.request(`http://hum.test${path}/labels/${labelToken(ref)}`, {
    headers: sender && h.bearer(sender.token),
  });
}

function report(ref: LabelRef): NewRequest {
  return {
    id: randomUUID(),
    label: labelToken(ref),
    description: "The conveyor belt has started slipping",
    photos: [],
  };
}

function send(
  input: NewRequest,
  sender?: SignedIn,
  address = "192.0.2.1",
  kind = "requester",
) {
  return h.app.request(
    `http://hum.test/api/${kind}/requests`,
    {
      method: "POST",
      headers: {
        ...(sender && h.bearer(sender.token)),
        "content-type": "application/json",
      },
      body: JSON.stringify(input),
    },
    { incoming: { socket: { remoteAddress: address } } },
  );
}

function queuedReport(input: NewRequest): Change {
  return {
    change_id: randomUUID(),
    record_id: input.id,
    site_id: site,
    table: "request",
    op: "create",
    fields: { label_token: input.label, description: input.description },
    base: {},
    made_at: new Date().toISOString(),
    made_offline: true,
  };
}

async function push(change: Change, sender: SignedIn) {
  const { receipts } = await h
    .httpTransport(sender.token)
    .push({ changes: [change] });
  const receipt = receipts[0];
  assert.ok(receipt);
  return receipt;
}

async function answers(response: Response, status: number, body: unknown) {
  assert.deepEqual([response.status, await response.json()], [status, body]);
}

async function objectBody(response: Response) {
  const value = await response.json();
  assert.ok(value && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}

it("shows only the current Requester's scoped app form and keeps the public lookup separate", async () => {
  assert.equal((await lookup(asset)).status, 401);
  const allowed = await lookup(asset, requester);
  assert.equal(allowed.headers.get("cache-control"), "no-store");
  assert.equal(allowed.headers.get("set-cookie"), null);
  await answers(allowed, 200, {
    outcome: "requester_form",
    site_id: site,
    form: {
      site: "Packing Plant",
      place: {
        kind: "asset",
        name: "Case Packer",
        code: assetCode,
        path: ["Packing Hall"],
        picture: { kind: "none" },
      },
      photo_limit: 1,
      emails: false,
    },
  });
  const pausedAnswer = await lookup(paused, requester);
  assert.equal(pausedAnswer.status, 200);
  const pausedBody = await objectBody(pausedAnswer);
  assert.equal(pausedBody.outcome, "requester_paused");
  assert.equal(pausedBody.site_id, site);
  const label = parsePublicLabel({ outcome: "paused", form: pausedBody.form });
  assert.ok(label.outcome === "paused");
  assert.equal(label.form.place.name, "Loading Bay");

  for (const [ref, sender] of [
    [asset, reader],
    [privateLabel, requester],
    [publicPaused, requester],
  ] as const)
    await answers(await lookup(ref, sender), 200, { outcome: "no_access" });
  const memberLookup = await lookup(asset, reader, "/api");
  assert.equal((await objectBody(memberLookup)).outcome, "found");
  await answers(await lookup(publicLabel, requester), 200, {
    outcome: "public_form",
  });
  await answers(
    await lookup({ kind: "location", id: randomUUID() }, requester),
    200,
    { outcome: "unknown" },
  );

  const browser = await lookup(publicLabel, undefined, "/api/public");
  assert.match(browser.headers.get("set-cookie") ?? "", /hum_requester=/);
  assert.equal(parsePublicLabel(await browser.json()).outcome, "form");
  await answers(await lookup(privateLabel, undefined, "/api/public"), 200, {
    outcome: "sign_in_required",
  });
});

it("requires a current Requester role on the sign-in site before exposing send errors", async () => {
  assert.equal((await send(report(asset))).status, 401);
  for (const [ref, sender] of [
    [asset, reader],
    [paused, reader],
    [privateLabel, requester],
    [publicLabel, requester],
  ] as const)
    await answers(await send(report(ref), sender), 403, { error: "no_access" });
  await answers(await send(report(paused), requester), 409, {
    error: "paused",
  });
  await answers(
    await send(report({ kind: "location", id: randomUUID() }), requester),
    404,
    { error: "unknown" },
  );
});

it("enforces online limits immediately and converges with a queued retry of the same report", async () => {
  const input = report(asset);
  const photo = {
    id: randomUUID(),
    byte_size: 512,
    part_size: 64 * 1024,
    digest: "a".repeat(64),
  };
  await answers(
    await send(
      { ...input, photos: [photo, { ...photo, id: randomUUID() }] },
      requester,
    ),
    422,
    { error: "too_many_photos", limit: 1 },
  );
  const created = await send({ ...input, photos: [photo] }, requester);
  assert.equal(created.status, 201);
  assert.equal(created.headers.get("set-cookie"), null);
  const receipt = parseRequestSent(await created.json());
  assert.equal(typeof receipt.token, "string");
  assert.deepEqual(receipt.photos, [
    { id: photo.id, received: [], verified_at: null },
  ]);

  const replay = await push(queuedReport(input), secondPhone);
  assert.ok(replay.outcome === "applied", JSON.stringify(replay));
  const otherOwner = await push(queuedReport(input), coworker);
  assert.deepEqual(otherOwner, {
    change_id: otherOwner.change_id,
    outcome: "refused",
    reason: "not_allowed",
  });
  await answers(await send(input, coworker), 403, { error: "no_access" });
  await answers(await send(input, coworker, "192.0.2.1", "public"), 409, {
    error: "request_id_taken",
  });
  const mismatch = await push(
    queuedReport({ ...input, label: labelToken(location) }),
    requester,
  );
  assert.ok(mismatch.outcome === "refused");
  assert.equal(mismatch.reason, "not_allowed");
  assert.equal(mismatch.detail, undefined);

  const blockedLabel = await send(report(asset), coworker, "192.0.2.2");
  assert.equal(blockedLabel.status, 429);
  const codeLimit = parseRequestSendError(await blockedLabel.json());
  assert.ok(codeLimit?.error === "label_limit");
  assert.equal(codeLimit.limit, 1);
  assert.ok(Number.isFinite(Date.parse(codeLimit.free_at)));
  const stillShowsForm = await lookup(asset, coworker);
  assert.equal((await objectBody(stillShowsForm)).outcome, "requester_form");

  const queued = report(asset);
  assert.equal(
    (await push(queuedReport(queued), secondPhone)).outcome,
    "applied",
  );
  const blockedPhone = await send(report(location), secondPhone, "192.0.2.3");
  await answers(blockedPhone, 429, {
    error: "device_limit",
    limit: 2,
    free_at: codeLimit.free_at,
  });
  assert.equal(
    (await push(queuedReport(report(location)), secondPhone)).outcome,
    "applied",
  );

  const description = "The conveyor belt has stopped";
  const edited = await push(
    {
      ...queuedReport(input),
      op: "update",
      fields: { description },
      base: replay.field_versions,
    },
    requester,
  );
  assert.equal(edited.outcome, "applied");
  assert.equal((await push(queuedReport(input), requester)).outcome, "applied");
  const altered = await push(
    queuedReport({ ...input, description }),
    requester,
  );
  assert.ok(altered.outcome === "refused");
  assert.equal(altered.reason, "not_allowed");
  await answers(await send(input, secondPhone), 201, receipt);
  assert.equal(
    await count(
      h.pool,
      "SELECT count(*) AS n FROM hum_event WHERE kind = 'request_waiting' AND record_id = $1",
      [input.id],
    ),
    1,
  );

  // The online send and the public browser use the same address backstop.
  const browserInput = report(publicLabel);
  const browser = await send(browserInput, undefined, "192.0.2.1", "public");
  assert.equal(browser.status, 201);
  assert.match(browser.headers.get("set-cookie") ?? "", /hum_requester=/);
  const { rows } = await h.pool.query<{
    id: string;
    device_hash: string;
    ip_hash: string;
  }>(
    "SELECT id, device_hash, ip_hash FROM request WHERE id = ANY($1::uuid[])",
    [[input.id, queued.id, browserInput.id]],
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  const online = byId.get(input.id);
  const offline = byId.get(queued.id);
  const publicReport = byId.get(browserInput.id);
  assert.ok(online && offline && publicReport);
  assert.equal(online.device_hash, offline.device_hash);
  assert.notEqual(online.device_hash, publicReport.device_hash);
  assert.equal(online.ip_hash, publicReport.ip_hash);
  assert.notEqual(online.ip_hash, offline.ip_hash);
});

it("keeps original photo upload and a lost-answer replay valid after triage", async () => {
  const planner = await h.signIn(await h.person("Parker Planner"));
  const newLabel = await withActor(h.pool, h.admin, async (tx) => {
    await createRecord(tx, "site_member", {
      site_id: site,
      person_id: planner.person_id,
      roles: ["Planner"],
    });
    return createRecord(tx, "location", {
      site_id: site,
      name: "Triage test bay",
    });
  });
  const bytes = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0xff, 0xd9]);
  const partHash = createHash("sha256").update(bytes).digest();
  const photo = {
    id: randomUUID(),
    byte_size: bytes.length,
    part_size: 64 * 1024,
    digest: createHash("sha256").update(partHash).digest("hex"),
  };
  const input = {
    ...report({ kind: "location", id: newLabel.id }),
    photos: [photo],
  };
  const created = await send(input, coworker);
  assert.equal(created.status, 201);
  const decision = await h.app.request(
    `http://hum.test/api/requests/${input.id}/decision`,
    {
      method: "POST",
      headers: {
        ...h.bearer(planner.token),
        "content-type": "application/json",
      },
      body: JSON.stringify({ kind: "reject", reason: "Already scheduled" }),
    },
  );
  assert.equal(decision.status, 200);
  const queued = queuedReport(input);
  assert.equal((await push(queued, coworker)).outcome, "applied");
  const media: Change = {
    ...queued,
    change_id: randomUUID(),
    table: "media",
    record_id: photo.id,
    fields: {
      request_id: input.id,
      kind: "photo",
      mime_type: "image/jpeg",
      byte_size: photo.byte_size,
      part_size: photo.part_size,
      part_count: 1,
      digest: photo.digest,
      duration_ms: null,
    },
  };
  assert.equal((await push(media, coworker)).outcome, "applied");
  assert.equal(
    (
      await push(
        { ...media, change_id: randomUUID(), record_id: randomUUID() },
        coworker,
      )
    ).outcome,
    "refused",
  );
  const uploaded = await h.app.request(
    `http://hum.test/api/media/${photo.id}/parts/0`,
    {
      method: "PUT",
      headers: {
        ...h.bearer(coworker.token),
        "content-type": "application/octet-stream",
        "x-hum-part-sha256": partHash.toString("hex"),
      },
      body: bytes,
    },
  );
  assert.equal(uploaded.status, 200, await uploaded.clone().text());
  const receipt = await objectBody(uploaded);
  assert.equal(typeof receipt.verified_at, "string");
});
