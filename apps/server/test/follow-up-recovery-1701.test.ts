import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { type Json, mediaDigest, type Receipt, sha256 } from "@hum/sync";
import { type DeviceStore, TransportError } from "@hum/sync/device";
import { FaultInjectingTransport } from "@hum/sync/testing";
import {
  type Device,
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// A second follow-up from the same failed step is refused (#1701, Hum M6.5),
// and what its technician recorded on it still reaches the job Hum kept.
// Sample: Sample Works, a drive motor whose guard is loose. Two technicians
// inspect it with no signal and each raise a repair; the later one also logs
// an hour and takes a photo.

let h: SyncHarness;
let site: string;
let files: string;
let phones = 0;
const people = new Map<string, { id: string; token: string }>();
type Answer = Record<string, unknown>;

const person = (who: string) => people.get(who)?.id as string;

async function api(who: string, method: string, url: string, body?: Answer) {
  const res = await h.app.request(url, {
    method,
    headers: {
      ...h.bearer(people.get(who)?.token ?? ""),
      "content-type": "application/json",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  assert.ok(res.status < 300, `${method} ${url} ${res.status}: ${text}`);
  return JSON.parse(text);
}

async function readPart(file: string, offset: number, length: number) {
  const out = new Uint8Array(length);
  const handle = await fs.promises.open(file, "r");
  try {
    const { bytesRead } = await handle.read(out, 0, length, offset);
    return out.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

type Phone = Device & { net: FaultInjectingTransport };

async function phoneOf(who: string): Promise<Phone> {
  let net: FaultInjectingTransport | undefined;
  const device = await h.device(
    person(who),
    `${who} ${++phones}`,
    (inner) => {
      net = new FaultInjectingTransport(inner, {}, 177 + phones);
      return net;
    },
    readPart,
    () => true,
  );
  await device.engine.syncUntilDrained();
  return Object.assign(device, { net: net as FaultInjectingTransport });
}

/** An inspection both technicians are on, its guard step failed. */
async function inspection() {
  const { hall, motor } = await withActor(h.appPool, h.admin, async (tx) => {
    const hall = await createRecord(tx, "location", {
      site_id: site,
      name: `Hall ${randomUUID().slice(0, 4)}`,
    });
    const motor = await createRecord(tx, "asset", {
      site_id: site,
      location_id: hall.id,
      name: "Drive motor",
    });
    return { hall: hall.id, motor: motor.id };
  });
  const { work_order } = await api(
    "Planner",
    "POST",
    `/api/sites/${site}/work-orders`,
    {
      asset_id: motor,
      location_id: hall,
      title: "Inspect drive motor",
      work_type: "inspection",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
    },
  );
  const order = work_order.id as string;
  await api("Planner", "POST", `/api/work-orders/${order}/checklist/steps`, {
    section: "",
    kind: "pass_fail",
    title: "Guard in place",
    required: true,
    reading_min: null,
    reading_max: null,
    reading_unit: null,
  });
  await crewOn(order);
  await api("Planner", "POST", `/api/work-orders/${order}/plan`, {
    from: "approved",
  });
  await readyToSchedule(h.appPool, person("Planner"), order);
  await api("Planner", "POST", `/api/work-orders/${order}/schedule`, {
    from: "planned",
  });
  await api("Dana", "POST", `/api/work-orders/${order}/start`, {
    from: "scheduled",
  });
  const { steps } = await api(
    "Planner",
    "GET",
    `/api/work-orders/${order}/checklist`,
  );
  const step = steps[0].id as string;
  await api("Dana", "POST", `/api/work-orders/${order}/checklist/results`, {
    id: randomUUID(),
    step_id: step,
    outcome: "fail",
  });
  return { order, step, hall, motor };
}
type Inspection = Awaited<ReturnType<typeof inspection>>;

const crewOn = (order: string) =>
  api("Planner", "PATCH", `/api/work-orders/${order}`, {
    lead_id: person("Dana"),
    assignee_ids: [person("Alex"), person("Marco")],
  });

const raise = (store: DeviceStore, w: Inspection, title: string) =>
  store.create("work_order", site, {
    asset_id: w.motor,
    location_id: w.hall,
    status: "approved",
    urgency: "normal",
    title,
    work_type: "corrective",
    follow_up_of: w.order,
    follow_up_step_id: w.step,
  }).record_id;

const started = "2026-12-07T09:00:00.000Z";
const ended = "2026-12-07T10:00:00.000Z";

const logHour = (store: DeviceStore, who: string, order: string) =>
  store.create("work_order_time", site, {
    work_order_id: order,
    person_id: person(who),
    kind: "manual",
    started_at: started,
    ended_at: ended,
  }).record_id;

function photo(store: DeviceStore, order: string) {
  const content = new Uint8Array(5000).map((_, i) => (i * 7) % 251);
  const file = path.join(files, `${randomUUID()}.jpg`);
  fs.writeFileSync(file, content);
  const { media_id } = store.attachMedia({
    siteId: site,
    recordTable: "work_order",
    recordId: order,
    path: file,
    fields: {
      kind: "photo",
      mime_type: "image/jpeg",
      byte_size: content.length,
      part_size: 64 * 1024,
      part_count: 1,
      duration_ms: null,
      digest: mediaDigest([sha256(content)]),
    },
  });
  return { id: media_id, file };
}

const refusedReceipt = (store: DeviceStore, table: string, id: string) =>
  store
    .outbox()
    .find(
      ({ change }) =>
        change.op === "create" &&
        change.table === table &&
        change.record_id === id,
    )?.receipt as Extract<Receipt, { outcome: "refused" }>;

const rows = async (sql: string, ...values: unknown[]) =>
  (await h.pool.query(sql, values)).rows;

/** Phones restart; the next request reaches Hum and its answer is lost. */
async function dropReplyThenRetry(phone: Phone) {
  phone.net.setProfile({ dropReplyRate: 1 });
  await phone.engine.push();
  assert.ok(phone.net.stats.droppedReplies > 0, "an answer was lost");
  phone.net.setProfile({ dropReplyRate: 0 });
  phone.restart();
  await phone.engine.syncUntilDrained();
}

/**
 * Dana's phone sends its repair first. Alex's, made with no signal from the
 * same step, is refused with the hour and the photo recorded on it.
 */
async function duplicated(retry = dropReplyThenRetry) {
  const w = await inspection();
  const dana = await phoneOf("Dana");
  const alex = await phoneOf("Alex");
  const kept = raise(dana.store, w, "Refit guard");
  const refused = raise(alex.store, w, "Guard loose");
  const time = logHour(alex.store, "Alex", refused);
  const shot = photo(alex.store, refused);
  await dana.engine.syncUntilDrained();
  await crewOn(kept);
  await retry(alex);
  assert.deepEqual(
    (
      await rows(
        "SELECT id FROM work_order WHERE follow_up_step_id = $1",
        w.step,
      )
    ).map((r) => r.id),
    [kept],
    "Hum keeps one repair",
  );
  return { ...w, dana, alex, kept, refused, time, shot };
}

before(async () => {
  h = await startSyncHarness();
  files = fs.mkdtempSync(path.join(os.tmpdir(), "hum-follow-up-"));
  site = (await h.createSite("Sample Works", [])).id;
  await noCloseOutRequired(h.appPool, site);
  for (const [name, role] of [
    ["Planner", "Planner"],
    ["Dana", "Technician"],
    ["Alex", "Technician"],
    ["Marco", "Technician"],
    ["Supervisor", "Supervisor"],
    ["Keeper", "Storekeeper"],
  ] as const) {
    const id = await h.person(name);
    await withActor(h.appPool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: id,
        roles: [role],
      }),
    );
    people.set(name, { id, token: (await h.signIn(id)).token });
  }
});
after(async () => {
  fs.rmSync(files, { recursive: true, force: true });
  await h.close();
});

describe("a refused second follow-up", () => {
  it("names the job Hum kept, and its hour and photo move there", async () => {
    const d = await duplicated();
    const { alex } = d;
    const refusal = refusedReceipt(alex.store, "work_order", d.refused);
    assert.equal(refusal.detail, "checklist_finding_linked");
    assert.equal(refusal.accepted_id, d.kept);

    alex.store.discard(refusal.change_id);
    await alex.engine.syncUntilDrained();
    alex.restart();
    assert.equal(alex.store.record("work_order", d.refused), undefined);
    assert.ok(fs.existsSync(d.shot.file));

    const [recovery] = alex.store.recoveries();
    assert.ok(recovery);
    assert.equal(recovery.accepted_id, d.kept);
    assert.deepEqual(
      recovery.entries.map((e) => e.change.record_id).sort(),
      [d.time, d.shot.id].sort(),
    );
    const ids = recovery.entries.map((e) => e.change.change_id);
    alex.store.moveEntries(ids, d.kept);
    alex.store.moveEntries(ids, d.kept);
    await dropReplyThenRetry(alex);
    await alex.engine.syncUntilDrained();

    const [hour, ...moreTime] = await rows(
      "SELECT * FROM work_order_time WHERE work_order_id = $1",
      d.kept,
    );
    assert.deepEqual(moreTime, []);
    assert.equal(hour.id, d.time);
    assert.equal(hour.person_id, person("Alex"));
    assert.equal(hour.created_by, person("Alex"));
    assert.equal(hour.started_at.toISOString(), started);
    assert.equal(hour.ended_at.toISOString(), ended);
    const [stored, ...morePhotos] = await rows(
      "SELECT * FROM media WHERE work_order_id = $1",
      d.kept,
    );
    assert.deepEqual(morePhotos, []);
    assert.equal(stored.id, d.shot.id);
    assert.equal(stored.created_by, person("Alex"));
    assert.notEqual(stored.verified_at, null);
    assert.deepEqual(alex.store.notApplied(), []);
    assert.deepEqual(alex.store.recoveries(), []);
  });

  /** Presses Move for everything waiting, onto `to`, and lets it sync. */
  async function moveAll(alex: Phone, to: string) {
    alex.store.moveEntries(
      alex.store
        .recoveries()
        .flatMap((r) => r.entries.map((e) => e.change.change_id)),
      to,
    );
    await alex.engine.syncUntilDrained();
  }

  const onJob = async (table: string, order: string) =>
    (
      await rows(
        `SELECT id FROM ${table} WHERE work_order_id = $1 ORDER BY id`,
        order,
      )
    ).map((r) => r.id);

  const membership = (who: string, live: boolean) =>
    withActor(h.appPool, h.admin, (tx) =>
      tx.client.query(
        `UPDATE site_member SET deleted_at = ${live ? "NULL" : "clock_timestamp()"}
         WHERE site_id = $1 AND person_id = $2`,
        [site, person(who)],
      ),
    );

  it("still knows where they went after a restart, until its author discards the follow-up", async () => {
    const d = await duplicated();
    assert.equal(d.alex.store.followUpMovedTo(d.refused), null);
    d.alex.store.moveEntries(
      d.alex.store
        .recoveries()
        .flatMap((r) => r.entries.map((e) => e.change.change_id)),
      d.kept,
    );
    assert.equal(d.alex.store.followUpMovedTo(d.refused), null, "only queued");
    // Hum has them, but its answer is lost: the phone can't know yet.
    d.alex.net.setProfile({ dropReplyRate: 1 });
    await d.alex.engine.push();
    assert.deepEqual(await onJob("work_order_time", d.kept), [d.time]);
    assert.equal(d.alex.store.followUpMovedTo(d.refused), null, "no reply");
    d.alex.net.setProfile({ dropReplyRate: 0 });
    d.alex.restart();
    assert.equal(d.alex.store.followUpMovedTo(d.refused), null, "restarted");
    await d.alex.engine.syncUntilDrained();
    assert.equal(d.alex.store.followUpMovedTo(d.refused), d.kept, "replayed");
    d.alex.restart();
    const { store } = d.alex;
    assert.deepEqual(store.recoveries(), []);
    assert.equal(store.followUpMovedTo(d.refused), d.kept);
    const left = store.notApplied();
    assert.deepEqual(
      left.map((r) => r.change.record_id),
      [d.refused],
      "nothing drops it for them",
    );
    store.discard(left[0]?.change.change_id as string);
    await d.alex.engine.syncUntilDrained();
    assert.deepEqual(store.notApplied(), []);
  });

  it("files them for review when the kept job is cancelled or closed first", async () => {
    for (const end of ["cancelled", "closed"]) {
      const d = await duplicated();
      if (end === "cancelled")
        await api("Planner", "POST", `/api/work-orders/${d.kept}/cancel`, {
          from: "approved",
          reason: "Raised twice",
        });
      else {
        await api("Planner", "POST", `/api/work-orders/${d.kept}/plan`, {
          from: "approved",
        });
        await readyToSchedule(h.appPool, person("Planner"), d.kept);
        await api("Planner", "POST", `/api/work-orders/${d.kept}/schedule`, {
          from: "planned",
        });
        await api("Dana", "POST", `/api/work-orders/${d.kept}/start`, {
          from: "scheduled",
        });
        await api("Dana", "POST", `/api/work-orders/${d.kept}/complete`, {
          from: "in_progress",
        });
        await api("Supervisor", "POST", `/api/work-orders/${d.kept}/close`, {
          from: "complete",
        });
      }
      await d.alex.engine.syncUntilDrained();
      await moveAll(d.alex, d.kept);
      const waiting = await rows(
        `SELECT c.record_id FROM sync_conflict c
         WHERE c.route = 'review_queue' AND c.status = 'open'
           AND c.record_id = ANY ($1::uuid[])`,
        [d.time, d.shot.id],
      );
      assert.equal(waiting.length, 2, `${end}: both wait for a Supervisor`);
      assert.ok(fs.existsSync(d.shot.file));
      assert.equal(d.alex.store.verifiedCopies().length, 0);
      assert.equal(d.alex.store.followUpMovedTo(d.refused), null, end);
      assert.deepEqual(d.alex.store.notApplied().length, 1, "the follow-up");
    }
  });

  it("names nothing the person can't read, and keeps the entries while they can't", async () => {
    const d = await duplicated(async (phone) => {
      phone.net.setProfile({ dropReplyRate: 1 });
      await phone.engine.push();
      await membership("Alex", false);
      phone.net.setProfile({ dropReplyRate: 0 });
      phone.restart();
      await phone.engine.syncUntilDrained();
    });
    const { alex } = d;
    const refusal = refusedReceipt(alex.store, "work_order", d.refused);
    assert.equal(refusal.detail, "checklist_finding_linked");
    assert.equal("accepted_id" in refusal, false);
    assert.equal(alex.store.record("work_order", d.kept), undefined);
    alex.restart();
    assert.equal(alex.store.recoveries()[0]?.entries.length, 2);

    // Pressed without access: refused, and still here to move.
    await moveAll(alex, d.kept);
    alex.restart();
    assert.deepEqual(
      alex.store.recoveries()[0]?.entries.map((e) => e.reason),
      ["not_a_member", "not_a_member"],
    );
    assert.deepEqual(await onJob("work_order_time", d.kept), []);

    await membership("Alex", true);
    await alex.engine.syncUntilDrained();
    await moveAll(alex, d.kept);
    assert.deepEqual(await onJob("work_order_time", d.kept), [d.time]);
    assert.deepEqual(await onJob("media", d.kept), [d.shot.id]);
    assert.deepEqual(alex.store.recoveries(), []);
  });

  it("keeps the entry the job refuses while the other lands, and takes it later", async () => {
    const d = await duplicated();
    await withActor(h.appPool, h.admin, (tx) =>
      updateRecord(tx, "work_order", d.kept, {
        assignee_ids: JSON.stringify([]),
      }),
    );
    await moveAll(d.alex, d.kept);
    assert.deepEqual(await onJob("media", d.kept), [d.shot.id]);
    assert.deepEqual(await onJob("work_order_time", d.kept), []);
    d.alex.restart();
    const [left] = d.alex.store.recoveries();
    assert.deepEqual(
      left?.entries.map((e) => [e.change.record_id, e.detail]),
      [[d.time, "work_order_not_assigned"]],
    );
    await crewOn(d.kept);
    await moveAll(d.alex, d.kept);
    assert.deepEqual(await onJob("work_order_time", d.kept), [d.time]);
    assert.deepEqual(await onJob("media", d.kept), [d.shot.id]);
  });

  it("keeps the entries when the step was marked as needing no action first", async () => {
    const w = await inspection();
    const alex = await phoneOf("Alex");
    const refused = raise(alex.store, w, "Guard loose");
    const time = logHour(alex.store, "Alex", refused);
    const shot = photo(alex.store, refused);
    const [failed] = await rows(
      "SELECT id FROM checklist_result WHERE step_id = $1",
      w.step,
    );
    await api(
      "Dana",
      "POST",
      `/api/work-orders/${w.order}/checklist/findings/${failed.id}/responses`,
      { id: randomUUID(), kind: "no_action", reason: "Guard is back on" },
    );
    await dropReplyThenRetry(alex);
    const refusal = refusedReceipt(alex.store, "work_order", refused);
    assert.deepEqual(refusal, {
      change_id: refusal.change_id,
      outcome: "refused",
      reason: "invalid",
      detail: "checklist_finding_decided",
      replayed: true,
    });
    alex.store.discard(refusal.change_id);
    await alex.engine.syncUntilDrained();
    await membership("Alex", false);
    await alex.engine.syncUntilDrained();
    alex.restart();
    assert.deepEqual(
      alex.store
        .recoveries()
        .map((r) => [
          r.answer,
          r.accepted_id,
          r.entries.map((e) => e.change.record_id).sort(),
        ]),
      [["decided", null, [time, shot.id].sort()]],
    );
    assert.ok(fs.existsSync(shot.file));
    await membership("Alex", true);
    await alex.engine.syncUntilDrained();
    assert.equal(alex.store.recoveries()[0]?.entries.length, 2);
    assert.deepEqual(
      await rows(
        "SELECT id FROM work_order WHERE follow_up_step_id = $1",
        w.step,
      ),
      [],
    );
  });

  it("brings every phone's entries from one inspection to the one job", async () => {
    const d = await duplicated();
    const marco = await phoneOf("Marco");
    marco.net.setProfile({ offline: true });
    const own = raise(marco.store, d, "Guard rattles");
    const start = marco.store.create("work_order_time", site, {
      work_order_id: own,
      person_id: person("Marco"),
      kind: "start",
      started_at: started,
    }).record_id;
    const stop = marco.store.create("work_order_time", site, {
      work_order_id: own,
      person_id: person("Marco"),
      kind: "stop",
      ended_at: ended,
      stop_reason: "stopped_by_me",
    }).record_id;
    marco.net.setProfile({ offline: false });
    await dropReplyThenRetry(marco);
    assert.equal(marco.store.recoveries()[0]?.accepted_id, d.kept);
    await moveAll(marco, d.kept);
    await moveAll(d.alex, d.kept);
    assert.deepEqual(
      await onJob("work_order_time", d.kept),
      [d.time, start, stop].sort(),
    );
  });

  it("moves comments, costs, parts and stops too, and leaves changes to the refused job itself", async () => {
    const { part, bin } = await withActor(h.appPool, h.admin, async (tx) => {
      const room = await createRecord(tx, "storeroom", {
        site_id: site,
        name: `Store ${randomUUID().slice(0, 4)}`,
      });
      const bin = await createRecord(tx, "storeroom_bin", {
        site_id: site,
        storeroom_id: room.id,
        name: "Bin 1",
      });
      const { rows } = await tx.client.query(
        "SELECT organisation_id FROM site WHERE id = $1",
        [site],
      );
      const part = await createRecord(tx, "part", {
        site_id: site,
        organisation_id: rows[0].organisation_id,
        name: "Guard clip",
        code: `CLIP-${randomUUID().slice(0, 4)}`,
        stock_unit: "each",
      });
      return { bin, part };
    });
    await api("Keeper", "POST", `/api/sites/${site}/parts/opening-balances`, {
      source: "person",
      rows: [
        {
          part_id: part.id,
          bin_id: bin.id,
          quantity: 5,
          unit_cost: 2,
          source_ref: randomUUID(),
        },
      ],
    });
    const stock = (
      await rows("SELECT id FROM part_bin WHERE part_id = $1", part.id)
    )[0].id;
    const w = await inspection();
    const dana = await phoneOf("Dana");
    const alex = await phoneOf("Alex");
    const kept = raise(dana.store, w, "Refit guard");
    const refused = raise(alex.store, w, "Guard loose");
    const make = (table: string, fields: Record<string, Json>) =>
      alex.store.create(table, site, fields).record_id;
    const comment = make("comment", {
      work_order_id: refused,
      body: "Two clips gone",
      mentions: [],
      to_requester: false,
    });
    const edit = make("comment_version", {
      comment_id: comment,
      kind: "edit",
      body: "Three clips gone",
      mentions: [],
    });
    const receipt = photo(alex.store, refused);
    const cost = make("work_order_other_cost", {
      work_order_id: refused,
      description: "Clip set",
      amount: "12.50",
      category_key: "equipment_hire",
      receipt_media_id: receipt.id,
      recorded_at: started,
    });
    const issue = make("part_movement", {
      part_bin_id: stock,
      quantity: 2,
      work_order_id: refused,
      seen_on_hand: 5,
    });
    const stopped = make("asset_downtime", {
      asset_id: w.motor,
      work_order_id: refused,
      stopped_at: started,
      restarted_at: ended,
    });
    alex.store.create(
      "work_order_closeout",
      site,
      { note: "Clips to order" },
      undefined,
      refused,
    );
    alex.store.command("work_order", refused, {
      kind: "plan",
      from: "approved",
    });
    await dana.engine.syncUntilDrained();
    await crewOn(kept);
    await dropReplyThenRetry(alex);
    alex.store.discard(
      refusedReceipt(alex.store, "work_order", refused).change_id,
    );
    await moveAll(alex, kept);

    const left = alex.store
      .notApplied()
      .map((r) => [r.change.table, r.change.op, r.reason, r.detail]);
    assert.deepEqual(await onJob("comment", kept), [comment]);
    assert.deepEqual(
      (
        await rows(
          "SELECT id FROM comment_version WHERE comment_id = $1 AND kind = 'edit'",
          comment,
        )
      ).map((r) => r.id),
      [edit],
    );
    assert.deepEqual(await onJob("work_order_other_cost", kept), [cost]);
    assert.deepEqual(await onJob("part_movement", kept), [issue], `${left}`);
    assert.deepEqual(await onJob("asset_downtime", kept), [stopped]);
    assert.deepEqual(await onJob("media", kept), [receipt.id]);
    // The close-out draft and the move were the refused job's own.
    assert.deepEqual(left.map(([table, op]) => `${table} ${op}`).sort(), [
      "work_order command",
      "work_order_closeout create",
    ]);
  });
});

/** A photo in parts, as a phone sends one too big for a single request. */
function bigPhoto(store: DeviceStore, order: string) {
  const size = 64 * 1024;
  const content = new Uint8Array(size * 2 + 777).map((_, i) => (i * 31) % 253);
  const file = path.join(files, `${randomUUID()}.jpg`);
  fs.writeFileSync(file, content);
  const hashes = [0, 1, 2].map((n) =>
    sha256(content.subarray(n * size, (n + 1) * size)),
  );
  const { media_id } = store.attachMedia({
    siteId: site,
    recordTable: "work_order",
    recordId: order,
    path: file,
    fields: {
      kind: "photo",
      mime_type: "image/jpeg",
      byte_size: content.length,
      part_size: size,
      part_count: 3,
      duration_ms: null,
      digest: mediaDigest(hashes),
    },
  });
  return { id: media_id, file, content };
}

describe("a follow-up refused because a reason came first, moved to a job the person chooses", () => {
  /** An open job at the site that Alex is on, which nothing links to the step. */
  async function openJob(w: Inspection, title = "Grease the chain") {
    const { work_order } = await api(
      "Planner",
      "POST",
      `/api/sites/${site}/work-orders`,
      {
        asset_id: w.motor,
        location_id: w.hall,
        title,
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: null,
        urgency: "normal",
      },
    );
    await crewOn(work_order.id);
    return work_order.id as string;
  }

  /** What the inspection says: its finding, result, sign-off and own row. */
  const inspectionNow = async (w: Inspection) => {
    const list = await api(
      "Planner",
      "GET",
      `/api/work-orders/${w.order}/checklist`,
    );
    return {
      findings: list.findings,
      results: list.results,
      signoff: list.signoff,
      responses: await rows(
        "SELECT * FROM checklist_finding_response WHERE work_order_id = $1 ORDER BY id",
        w.order,
      ),
      order: await rows("SELECT * FROM work_order WHERE id = $1", w.order),
      charged: (
        await rows(
          `SELECT id FROM work_order_time WHERE work_order_id = $1
           UNION ALL SELECT id FROM media WHERE work_order_id = $1`,
          w.order,
        )
      ).length,
    };
  };

  async function decidedFirst(retry = dropReplyThenRetry) {
    const w = await inspection();
    const [chain, belt] = [await openJob(w), await openJob(w, "Swap the belt")];
    const alex = await phoneOf("Alex");
    const refused = raise(alex.store, w, "Guard loose");
    const time = logHour(alex.store, "Alex", refused);
    const shot = bigPhoto(alex.store, refused);
    const [failed] = await rows(
      "SELECT id FROM checklist_result WHERE step_id = $1",
      w.step,
    );
    await api(
      "Dana",
      "POST",
      `/api/work-orders/${w.order}/checklist/findings/${failed.id}/responses`,
      { id: randomUUID(), kind: "no_action", reason: "Guard is back on" },
    );
    await retry(alex);
    assert.equal(
      refusedReceipt(alex.store, "work_order", refused).detail,
      "checklist_finding_decided",
    );
    return { ...w, chain, belt, alex, refused, time, shot };
  }
  const waiting = (alex: Phone) =>
    alex.store
      .recoveries()
      .flatMap((r) => r.entries.map((e) => e.change.change_id));
  const recorded = (alex: Phone) =>
    alex.store
      .recoveries()
      .flatMap((r) => r.entries.map((e) => e.change.record_id))
      .sort();
  const on = async (table: string, order: string) =>
    (await rows(`SELECT id FROM ${table} WHERE work_order_id = $1`, order)).map(
      (r) => r.id,
    );

  it("lands one copy of each with its author, times and exact bytes, and leaves the finding alone", async () => {
    const d = await decidedFirst();
    const { alex, chain, shot } = d;
    const before = await inspectionNow(d);
    assert.equal(before.findings[0].status, "no_action");
    const original = fs.readFileSync(shot.file);
    alex.net.setProfile({ offline: true });
    alex.store.moveEntries(waiting(alex), chain);
    assert.deepEqual(alex.store.moveEntries(waiting(alex), chain), []);
    alex.restart();
    alex.net.setProfile({ offline: false });

    // Hum takes the entries and its answer is lost; the phone sends them again.
    alex.net.setProfile({ dropReplyRate: 1 });
    await alex.engine.push();
    alex.net.setProfile({ dropReplyRate: 0 });
    alex.restart();
    // Then the signal goes after the photo's first part.
    const send = alex.net.putMediaPart.bind(alex.net);
    let parts = 0;
    alex.net.putMediaPart = async (...part) => {
      if (parts++ > 0) throw new TransportError("signal lost");
      return send(...part);
    };
    await alex.engine.push();
    await alex.engine.uploadMedia();
    alex.net.putMediaPart = send;
    assert.ok(parts > 1, "the upload was cut");
    const [half] = await rows("SELECT * FROM media WHERE id = $1", shot.id);
    assert.equal(half.work_order_id, chain);
    assert.equal(half.verified_at, null);
    assert.equal(alex.store.followUpMovedTo(d.refused), null);
    assert.equal(alex.store.verifiedCopies().length, 0);
    assert.ok(fs.existsSync(shot.file), "kept until Hum has all of it");
    alex.restart();
    await alex.engine.syncUntilDrained();

    assert.deepEqual(await on("work_order_time", chain), [d.time]);
    assert.deepEqual(await on("media", chain), [shot.id]);
    const [hour] = await rows(
      "SELECT * FROM work_order_time WHERE id = $1",
      d.time,
    );
    assert.deepEqual(
      [
        hour.created_by,
        hour.person_id,
        hour.started_at.toISOString(),
        hour.ended_at.toISOString(),
      ],
      [person("Alex"), person("Alex"), started, ended],
    );
    const audit = await rows(
      `SELECT table_name, record_id, created_by, made_offline FROM audit_entry
       WHERE action = 'create' AND table_name <> 'sync_change' AND record_id = ANY ($1::uuid[])
       ORDER BY id`,
      [d.time, shot.id],
    );
    assert.deepEqual(
      audit.map((a) => [a.table_name, a.created_by, a.made_offline]),
      [
        ["work_order_time", person("Alex"), true],
        ["media", person("Alex"), true],
      ],
    );
    const res = await h.app.request(`/api/media/${shot.id}/content`, {
      headers: h.bearer(people.get("Planner")?.token ?? ""),
    });
    const stored = new Uint8Array(await res.arrayBuffer());
    assert.equal(stored.length, original.length);
    assert.equal(stored.length, shot.content.length);
    assert.deepEqual(sha256(stored), sha256(original));
    assert.equal(alex.store.followUpMovedTo(d.refused), chain);

    assert.deepEqual(await inspectionNow(d), before);
    const [job] = await rows("SELECT * FROM work_order WHERE id = $1", chain);
    assert.equal(job.follow_up_of, null);
    assert.equal(job.follow_up_step_id, null);
  });

  it("checks the site and the role again when they arrive, and keeps what it refuses", async () => {
    const d = await decidedFirst();
    const { alex } = d;
    const member = (sql: string) =>
      withActor(h.appPool, h.admin, (tx) =>
        tx.client.query(
          `UPDATE site_member SET ${sql} WHERE site_id = $1 AND person_id = $2`,
          [site, person("Alex")],
        ),
      );
    const [{ roles }] = await rows(
      "SELECT to_json(roles) AS roles FROM site_member WHERE site_id = $1 AND person_id = $2",
      site,
      person("Alex"),
    );
    assert.deepEqual(roles, ["Technician"]);
    for (const [lost, back] of [
      ["deleted_at = clock_timestamp()", "deleted_at = NULL"],
      ["roles = '{Viewer}'", "roles = '{Technician}'"],
    ] as const) {
      alex.store.moveEntries(waiting(alex), d.chain);
      await member(lost);
      await alex.engine.syncUntilDrained();
      alex.restart();
      assert.deepEqual(recorded(alex), [d.time, d.shot.id].sort(), lost);
      assert.ok(fs.existsSync(d.shot.file));
      assert.deepEqual(await on("work_order_time", d.chain), [], lost);
      assert.deepEqual(await on("media", d.chain), [], lost);
      await member(back);
      await alex.engine.syncUntilDrained();
    }
    alex.store.moveEntries(waiting(alex), d.chain);
    await alex.engine.syncUntilDrained();
    assert.deepEqual(await on("work_order_time", d.chain), [d.time]);
    assert.deepEqual(await on("media", d.chain), [d.shot.id]);
  });

  it("sends them to review when the job was closed or cancelled after it was chosen", async () => {
    for (const end of ["cancelled", "closed"]) {
      const d = await decidedFirst();
      d.alex.net.setProfile({ offline: true });
      d.alex.store.moveEntries(waiting(d.alex), d.chain);
      const step = (who: string, verb: string, from: string, more = {}) =>
        api(who, "POST", `/api/work-orders/${d.chain}/${verb}`, {
          from,
          ...more,
        });
      if (end === "cancelled")
        await step("Planner", "cancel", "approved", { reason: "Not needed" });
      else {
        await step("Planner", "plan", "approved");
        await readyToSchedule(h.appPool, person("Planner"), d.chain);
        await step("Planner", "schedule", "planned");
        await step("Dana", "start", "scheduled");
        await step("Dana", "complete", "in_progress");
        await step("Supervisor", "close", "complete");
      }
      d.alex.net.setProfile({ offline: false });
      await d.alex.engine.syncUntilDrained();
      const held = await rows(
        `SELECT record_id FROM sync_conflict
         WHERE route = 'review_queue' AND status = 'open'
           AND record_id = ANY ($1::uuid[])`,
        [d.time, d.shot.id],
      );
      assert.equal(held.length, 2, `${end}: both wait for a Supervisor`);
      assert.ok(fs.existsSync(d.shot.file), end);
      assert.equal(d.alex.store.followUpMovedTo(d.refused), null, end);
    }
  });

  it("refuses a job that was removed or is at a site the person can't open, and takes another", async () => {
    const away = (await h.createSite("Other Works", [])).id;
    const elsewhere = await withActor(h.appPool, h.admin, async (tx) => {
      const place = await createRecord(tx, "location", {
        site_id: away,
        name: "Far hall",
      });
      return (
        await createRecord(tx, "work_order", {
          site_id: away,
          location_id: place.id,
          title: "Secret job",
          work_type: "corrective",
          status: "approved",
          urgency: "normal",
          priority: 3,
          target_from: started,
          finish_by: ended,
        })
      ).id;
    });
    const d = await decidedFirst();
    const { alex } = d;
    // As undoing the import that made it leaves one (#1489).
    const client = await h.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL session_replication_role = replica");
      await client.query(
        "UPDATE work_order SET deleted_at = now(), undone_at = now() WHERE id = $1",
        [d.belt],
      );
      await client.query("COMMIT");
    } finally {
      client.release();
    }
    for (const job of [d.belt, elsewhere]) {
      alex.store.moveEntries(waiting(alex), job);
      await alex.engine.syncUntilDrained();
      alex.restart();
      assert.deepEqual(recorded(alex), [d.time, d.shot.id].sort());
      assert.deepEqual(await on("work_order_time", job), []);
      assert.deepEqual(await on("media", job), []);
      assert.ok(!JSON.stringify(alex.store.notApplied()).includes("Secret"));
      assert.equal(alex.store.record("work_order", elsewhere), undefined);
    }
    alex.store.moveEntries(waiting(alex), d.chain);
    await alex.engine.syncUntilDrained();
    assert.deepEqual(await on("work_order_time", d.chain), [d.time]);
    assert.deepEqual(await on("media", d.chain), [d.shot.id]);
  });

  it("keeps the entry one job refuses, to go to another, without sending the landed one again", async () => {
    const d = await decidedFirst();
    const { alex } = d;
    await withActor(h.appPool, h.admin, (tx) =>
      updateRecord(tx, "work_order", d.chain, {
        lead_id: person("Dana"),
        assignee_ids: JSON.stringify([]),
      }),
    );
    alex.store.discard(
      refusedReceipt(alex.store, "work_order", d.refused).change_id,
    );
    alex.store.moveEntries(waiting(alex), d.chain);
    await alex.engine.syncUntilDrained();
    assert.deepEqual(await on("media", d.chain), [d.shot.id]);
    alex.restart();
    assert.deepEqual(recorded(alex), [d.time]);
    const sent = alex.store.moveEntries(waiting(alex), d.belt);
    assert.equal(sent.length, 1);
    await dropReplyThenRetry(alex);
    assert.deepEqual(await on("work_order_time", d.belt), [d.time]);
    assert.deepEqual(await on("work_order_time", d.chain), []);
    assert.deepEqual(await on("media", d.belt), []);
    assert.deepEqual(await on("media", d.chain), [d.shot.id]);
    assert.equal(alex.store.followUpMovedTo(d.refused), null);
    assert.deepEqual(alex.store.notApplied(), []);
  });
});
