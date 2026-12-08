import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import { type LabelRef, labelToken } from "@hum/session";
import type { Change, Receipt } from "@hum/sync";
import {
  count,
  type SignedIn,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

let h: SyncHarness;
let requester: SignedIn;
let coworker: SignedIn;
let site: string;
let otherSite: string;
let asset: LabelRef;
let location: LabelRef;
let paused: LabelRef;
let otherLabel: LabelRef;

before(async () => {
  h = await startSyncHarness();
  requester = await h.signIn(await h.person("Rosa Diaz"));
  coworker = await h.signIn(await h.person("Devin Ortiz"));
  site = (await h.createSite("Lakeside Plant", [])).id;
  otherSite = (await h.createSite("Harbour Depot", [])).id;
  await withActor(h.pool, h.admin, async (tx) => {
    await updateRecord(tx, "site", site, { request_sign_in_required: true });
    for (const person of [requester, coworker]) {
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person.person_id,
        roles: ["Requester"],
      });
    }
    const makeLocation = async (
      siteId: string,
      name: string,
    ): Promise<LabelRef> => ({
      kind: "location",
      id: (await createRecord(tx, "location", { site_id: siteId, name })).id,
    });
    location = await makeLocation(site, "Packing Hall");
    paused = await makeLocation(site, "East Dock");
    await updateRecord(tx, "location", paused.id, { requests_paused: true });
    otherLabel = await makeLocation(otherSite, "Receiving Bay");
    const made = await createRecord(tx, "asset", {
      site_id: site,
      name: "Case Packer",
      location_id: location.id,
    });
    asset = { kind: "asset", id: made.id };
  });
});

after(() => h.close());

function report(ref: LabelRef, changes: Partial<Change> = {}): Change {
  return {
    change_id: randomUUID(),
    record_id: randomUUID(),
    site_id: site,
    table: "request",
    op: "create",
    fields: {
      label_token: labelToken(ref),
      description: "Belt slipping on the infeed",
    },
    base: {},
    made_at: new Date().toISOString(),
    made_offline: true,
    ...changes,
  };
}

async function push(change: Change, sender = requester): Promise<Receipt> {
  const { receipts } = await h
    .httpTransport(sender.token)
    .push({ changes: [change] });
  const receipt = receipts[0];
  assert.ok(receipt);
  return receipt;
}

function refused(
  change: Change,
  reason: Extract<Receipt, { outcome: "refused" }>["reason"],
  detail?: string,
): Receipt {
  return {
    change_id: change.change_id,
    outcome: "refused",
    reason,
    ...(detail ? { detail } : {}),
  };
}

function publicSend(change: Change, sender: SignedIn) {
  return h.app.request(
    "http://hum.test/api/public/requests",
    {
      method: "POST",
      headers: {
        ...h.bearer(sender.token),
        "content-type": "application/json",
      },
      body: JSON.stringify({
        id: change.record_id,
        label: change.fields.label_token,
        description: change.fields.description,
        photos: [],
      }),
    },
    { incoming: { socket: { remoteAddress: "192.0.2.1" } } },
  );
}

it("accepts a signed-in Requester's report once and scopes replays to the original sender and report", async () => {
  const change = report(asset);
  const unsigned = await h.app.request("http://hum.test/api/sync/push", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ changes: [change] }),
  });
  assert.equal(unsigned.status, 401);

  const applied = await push(change);
  assert.ok(applied.outcome === "applied", JSON.stringify(applied));
  assert.deepEqual(await push(change), { ...applied, replayed: true });
  assert.deepEqual(
    await push(change, coworker),
    refused(change, "change_id_taken"),
  );
  const altered = {
    ...change,
    fields: { ...change.fields, description: "The belt has snapped" },
  };
  assert.deepEqual(await push(altered), refused(altered, "change_id_taken"));
  const retry = { ...change, change_id: randomUUID() };
  assert.deepEqual(await push(retry, coworker), refused(retry, "not_allowed"));
  const clash = { ...altered, change_id: randomUUID() };
  assert.deepEqual(await push(clash), refused(clash, "not_allowed"));

  // The public route cannot hand another member a link for the offline row.
  const publicReplay = await publicSend(change, coworker);
  assert.equal(publicReplay.status, 409);
  assert.deepEqual(await publicReplay.json(), { error: "request_id_taken" });

  const edit = report(asset, {
    record_id: change.record_id,
    op: "update",
    base: applied.field_versions,
    fields: { description: "Belt slipping and squealing" },
  });
  assert.equal((await push(edit)).outcome, "applied");
  const labelEdit = { ...edit, change_id: randomUUID(), fields: change.fields };
  assert.deepEqual(
    await push(labelEdit),
    refused(labelEdit, "field_not_writable", "label_token"),
  );
  assert.equal(
    (await push({ ...retry, change_id: randomUUID() })).outcome,
    "applied",
  );

  const record = await h.pool.query(
    `SELECT created_by, site_id, asset_id, location_id, state, description
     FROM request WHERE id = $1`,
    [change.record_id],
  );
  assert.deepEqual(record.rows, [
    {
      created_by: requester.person_id,
      site_id: site,
      asset_id: asset.id,
      location_id: location.id,
      state: "sent",
      description: edit.fields.description,
    },
  ]);
  const events = await h.pool.query(
    `SELECT actor_person_id, actor_role, made_offline FROM hum_event
     WHERE record_id = $1 AND kind = 'request_waiting'`,
    [change.record_id],
  );
  assert.deepEqual(events.rows, [
    {
      actor_person_id: requester.person_id,
      actor_role: "Requester",
      made_offline: true,
    },
  ]);
});

it("accepts offline reports over the label and device limits and counts them toward the budgets", async () => {
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site", site, {
      request_limit_per_code: 1,
      request_limit_per_device: 1,
    }),
  );
  const secondPhone = await h.signIn(requester.person_id);
  const first = report(location);
  const second = report(location);
  assert.equal((await push(first)).outcome, "applied");
  assert.equal((await push(second, secondPhone)).outcome, "applied");

  const budgets = await h.pool.query(
    `SELECT count(*)::int AS reports, count(DISTINCT device_hash)::int AS devices,
            count(DISTINCT ip_hash)::int AS addresses,
            bool_and(device_hash <> ip_hash) AS separate_hashes
     FROM request WHERE id = ANY($1::uuid[])`,
    [[first.record_id, second.record_id]],
  );
  assert.deepEqual(budgets.rows, [
    {
      reports: 2,
      devices: 1,
      addresses: 1,
      separate_hashes: true,
    },
  ]);
  const online = await publicSend(report(location), requester);
  assert.equal(online.status, 429);
  const body = await online.json();
  assert.ok(body && typeof body === "object" && "error" in body);
  assert.equal(body.error, "label_limit");
});

it("keeps refused reports private when the label, role or access is unavailable", async () => {
  const unknown = report({ kind: "location", id: randomUUID() });
  const wrongSite = report(otherLabel);
  const pausedHere = report(paused);
  const retired = report(asset);
  const otherMembership = report(otherLabel, { site_id: otherSite });
  const stale = report(location, { access: 99 });
  const online = report(location, { made_offline: false });
  const lostRole = report(location);
  const lostSite = report(location);
  const disabled = report(location);

  const retire = {
    ...report(asset),
    table: "asset",
    op: "command",
    record_id: asset.id,
    fields: {
      kind: "retire",
      reason: "Replaced at the line",
      children: "move_up",
      child_ids: [],
    },
  } satisfies Change;
  const retiredAsset = await push(retire, await h.signIn(h.admin));
  assert.equal(retiredAsset.outcome, "applied", JSON.stringify(retiredAsset));

  for (const change of [unknown, wrongSite, retired])
    assert.deepEqual(
      await push(change),
      refused(change, "invalid", "request_place_missing"),
    );
  assert.deepEqual(
    await push(pausedHere),
    refused(pausedHere, "invalid", "request_paused"),
  );
  assert.deepEqual(
    await push(otherMembership),
    refused(otherMembership, "not_a_member"),
  );
  assert.deepEqual(await push(stale), refused(stale, "not_allowed"));
  assert.deepEqual(await push(online), refused(online, "op_not_allowed"));

  const person = await h.person("Morgan Hall");
  const member = await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: site,
      person_id: person,
      roles: ["Requester"],
    }),
  );
  try {
    const sender = await h.signIn(person);
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member.id, { roles: ["Viewer"] }),
    );
    assert.deepEqual(
      await push(lostRole, sender),
      refused(lostRole, "not_allowed"),
    );
    await withActor(h.pool, h.admin, (tx) =>
      removeRecord(tx, "site_member", member.id, { roles: [] }),
    );
    assert.deepEqual(
      await push(lostSite, sender),
      refused(lostSite, "not_a_member"),
    );
    const discard = {
      ...lostSite,
      change_id: randomUUID(),
      op: "discard",
      fields: { change_id: lostSite.change_id },
    } satisfies Change;
    const foreignDiscard = { ...discard, change_id: randomUUID() };
    assert.deepEqual(
      await push(foreignDiscard),
      refused(foreignDiscard, "invalid", "not_discardable"),
    );
    assert.deepEqual(await push(discard, sender), {
      change_id: discard.change_id,
      outcome: "applied",
      record_version: 0,
      field_versions: {},
      conflicts: [],
    });

    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site", site, { request_sign_in_required: false }),
    );
    assert.deepEqual(await push(disabled), refused(disabled, "not_allowed"));
  } finally {
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site", site, { request_sign_in_required: true }),
    );
  }
  const changes = [
    unknown,
    wrongSite,
    pausedHere,
    retired,
    otherMembership,
    stale,
    online,
    lostRole,
    lostSite,
    disabled,
  ];
  assert.equal(
    await count(
      h.pool,
      "SELECT count(*) AS n FROM request WHERE id = ANY($1::uuid[])",
      [changes.map((change) => change.record_id)],
    ),
    0,
  );
});
