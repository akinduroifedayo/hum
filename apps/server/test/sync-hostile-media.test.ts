import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import type { Role } from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import { FaultInjectingTransport } from "@hum/sync/testing";
import {
  count,
  type Device,
  noCloseOutRequired,
  readyToSchedule,
  startSyncHarness,
} from "./sync-harness.ts";

const PART = 64 * 1024;
const FILES_PER_PHONE = 8;
const MAX_ROUNDS = 60;

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function readPart(file: string, offset: number, length: number) {
  const handle = await fs.promises.open(file, "r");
  try {
    const out = new Uint8Array(length);
    const { bytesRead } = await handle.read(out, 0, length, offset);
    return out.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

interface Phone {
  name: string;
  device: Device;
  faults: FaultInjectingTransport;
  attached: string[];
  restarts: number;
}

test("phones attach photos and recordings offline, then sync through 503s, lost replies and restarts: zero lost, each verified once, Uploading until verified", async (t) => {
  const started = Date.now();
  const random = seeded(160);
  const h = await startSyncHarness();
  const files = fs.mkdtempSync(path.join(os.tmpdir(), "hum-media-files-"));
  t.after(async () => {
    fs.rmSync(files, { recursive: true, force: true });
    await h.close();
  });

  const cast: Array<[string, Role]> = [
    ["Dana Reyes", "Team lead"],
    ["Marco Vélez", "Technician"],
    ["Sam Kim", "Supervisor"],
  ];
  const ids = new Map<string, string>();
  for (const [name] of cast) ids.set(name, await h.person(name));
  const planner = await h.person("Priya Nair");
  const site = await h.createSite("Dallas Plant 02", [], ["Viewer"]);
  // Not about close-out (#162): its work types require none.
  await noCloseOutRequired(h.pool, site.id);
  const orders = await withActor(h.pool, h.admin, async (tx) => {
    for (const [name, role] of cast)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: ids.get(name),
        roles: [role],
      });
    await createRecord(tx, "site_member", {
      site_id: site.id,
      person_id: planner,
      roles: ["Planner"],
    });
    const hall = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Packaging Hall",
    });
    const made: string[] = [];
    for (const title of [
      "Gripper air leak",
      "Seal jaw heater",
      "Bearing noise",
    ])
      made.push(
        (
          await createRecord(tx, "work_order", {
            site_id: site.id,
            location_id: hall.id,
            title,
            work_type: "breakdown",
            urgency: "normal",
            priority: 3,
            target_from: new Date(),
            finish_by: new Date(Date.now() + 7 * 24 * 3600 * 1000),
          })
        ).id,
      );
    return made;
  });
  // The last one is Complete, so Close is tried while files are on their way.
  const closing = orders[2] as string;
  const supervisorToken = (await h.signIn(ids.get("Sam Kim") ?? "")).token;
  await readyToSchedule(h.pool, h.admin, closing);
  for (const [kind, from, role] of [
    ["plan", "approved", "Planner"],
    ["schedule", "planned", "Planner"],
    ["start", "scheduled", "Supervisor"],
    ["complete", "in_progress", "Supervisor"],
  ] as const) {
    const token =
      role === "Planner" ? (await h.signIn(planner)).token : supervisorToken;
    const res = await h.app.request(
      `http://hum.test/api/work-orders/${closing}/${kind}`,
      {
        method: "POST",
        headers: { ...h.bearer(token), "content-type": "application/json" },
        body: JSON.stringify({ from }),
      },
    );
    assert.equal(res.status, 200, kind);
  }
  const close = () =>
    h.app.request(`http://hum.test/api/work-orders/${closing}/close`, {
      method: "POST",
      headers: {
        ...h.bearer(supervisorToken),
        "content-type": "application/json",
      },
      body: JSON.stringify({ from: "complete" }),
    });

  const phones: Phone[] = [];
  for (const [name] of cast) {
    let faults: FaultInjectingTransport | undefined;
    const device = await h.device(
      ids.get(name) ?? "",
      name,
      (inner) => {
        faults = new FaultInjectingTransport(inner, {}, phones.length + 7);
        return faults;
      },
      readPart,
    );
    await device.engine.pull();
    phones.push({
      name,
      device,
      faults: faults as FaultInjectingTransport,
      attached: [],
      restarts: 0,
    });
  }

  // No signal: every phone takes photos and recordings on the work orders.
  let bytes = 0;
  let parts = 0;
  for (const phone of phones) {
    phone.faults.setProfile({ offline: true });
    for (let i = 0; i < FILES_PER_PHONE; i++) {
      const recording = random() < 0.4;
      const size = 1 + Math.floor(random() * PART * 5);
      const content = new Uint8Array(size).map(() =>
        Math.floor(random() * 256),
      );
      const file = path.join(files, `${phone.name}-${i}`);
      fs.writeFileSync(file, content);
      const hashes: Uint8Array[] = [];
      for (let at = 0; at < size; at += PART)
        hashes.push(sha256(content.subarray(at, at + PART)));
      const order = orders[Math.floor(random() * orders.length)] as string;
      const { media_id } = phone.device.store.attachMedia({
        siteId: site.id,
        recordTable: "work_order",
        recordId: order,
        path: file,
        fields: {
          kind: recording ? "recording" : "photo",
          mime_type: recording ? "audio/mp4" : "image/jpeg",
          byte_size: size,
          part_size: PART,
          part_count: hashes.length,
          duration_ms: recording ? 1000 + Math.floor(random() * 60_000) : null,
          digest: mediaDigest(hashes),
        },
      });
      phone.attached.push(media_id);
      bytes += size;
      parts += hashes.length;
    }
    assert.equal(await phone.device.engine.push(), false);
    assert.equal(
      phone.device.store.recordSyncState("work_order", closing),
      phone.device.store.mediaOn("work_order", closing).length > 0
        ? "saved_on_device"
        : "synced",
    );
  }
  const total = phones.reduce((n, p) => n + p.attached.length, 0);

  /** What every phone shows as verified, Hum has verified; a work order it shows as Synced has every file it knows of verified. */
  const checkNoFalseVerified = async () => {
    const verified = new Set(
      (
        await h.pool.query<{ id: string }>(
          "SELECT id FROM media WHERE verified_at IS NOT NULL",
        )
      ).rows.map((r) => r.id),
    );
    for (const phone of phones)
      for (const order of orders) {
        const media = phone.device.store.mediaOn("work_order", order);
        for (const item of media)
          if (item.verified)
            assert.ok(verified.has(item.id), `${phone.name} ${item.id}`);
        if (media.some((m) => !m.verified))
          assert.notEqual(
            phone.device.store.recordSyncState("work_order", order),
            "synced",
            `${phone.name} shows ${order} Synced with a file on its way`,
          );
      }
  };

  // Signal comes back, badly: 503s, lost replies, parts cut off and restarts.
  let rounds = 0;
  let closesRefused = 0;
  for (const phone of phones)
    phone.faults.setProfile({
      offline: false,
      serverErrorRate: 0.2,
      dropReplyRate: 0.15,
    });
  while (rounds < MAX_ROUNDS) {
    rounds += 1;
    for (const phone of phones) {
      const { engine } = phone.device;
      if ((await engine.push()) && (await engine.uploadMedia()))
        await engine.pull().catch(() => false);
      if (random() < 0.25) {
        phone.device.restart();
        phone.restarts += 1;
      }
    }
    await checkNoFalseVerified();
    const waiting = await count(
      h.pool,
      `SELECT count(*) AS n FROM media WHERE work_order_id = $1 AND verified_at IS NULL`,
      [closing],
    );
    if (waiting > 0) {
      const res = await close();
      assert.equal(res.status, 409);
      assert.equal(
        ((await res.json()) as { error: string }).error,
        "work_order_media_uploading",
      );
      closesRefused += 1;
    }
    const left = phones.reduce(
      (n, p) =>
        n + p.device.store.pendingCount() + p.device.store.mediaInFlight(),
      0,
    );
    if (left === 0) break;
  }
  for (const phone of phones) {
    phone.faults.setProfile({ serverErrorRate: 0, dropReplyRate: 0 });
    await phone.device.engine.syncUntilDrained();
  }
  for (const phone of phones) await phone.device.engine.pull();
  await checkNoFalseVerified();

  // Zero lost: every file Hum holds once, whole and verified.
  const attached = phones.flatMap((p) => p.attached).sort();
  const stored = await h.pool.query<{
    id: string;
    verified: boolean;
    parts: string;
    part_count: number;
  }>(
    `SELECT m.id, m.verified_at IS NOT NULL AS verified, m.part_count,
            (SELECT count(*) FROM media_part p WHERE p.media_id = m.id AND p.data IS NOT NULL) AS parts
     FROM media m ORDER BY m.id`,
  );
  assert.deepEqual(
    stored.rows.map((r) => r.id),
    attached,
  );
  for (const row of stored.rows) {
    assert.ok(row.verified, row.id);
    assert.equal(Number(row.parts), row.part_count, row.id);
  }
  const stampedOnce = await count(
    h.pool,
    `SELECT count(*) AS n FROM audit_entry WHERE table_name = 'media' AND action = 'update'
       AND before_value ->> 'verified_at' IS NULL AND after_value ->> 'verified_at' IS NOT NULL`,
  );
  assert.equal(stampedOnce, total);
  for (const phone of phones) {
    assert.equal(phone.device.store.mediaInFlight(), 0, phone.name);
    for (const order of orders) {
      assert.equal(
        phone.device.store.recordSyncState("work_order", order),
        "synced",
        `${phone.name} ${order}`,
      );
      const shown = phone.device.store
        .recordsWithSync("work_order")
        .find((v) => v.record.id === order)?.media;
      const held = await count(
        h.pool,
        "SELECT count(*) AS n FROM media WHERE work_order_id = $1",
        [order],
      );
      assert.deepEqual(
        shown ?? null,
        held ? { verified: held, total: held } : null,
      );
    }
  }
  const closed = await close();
  assert.equal(closed.status, 200);

  const stats = phones.reduce(
    (s, p) => ({
      injected503s: s.injected503s + p.faults.stats.injected503s,
      droppedReplies: s.droppedReplies + p.faults.stats.droppedReplies,
      cutParts: s.cutParts + p.faults.stats.cutParts,
      lostPartReplies: s.lostPartReplies + p.faults.stats.lostPartReplies,
      restarts: s.restarts + p.restarts,
    }),
    {
      injected503s: 0,
      droppedReplies: 0,
      cutParts: 0,
      lostPartReplies: 0,
      restarts: 0,
    },
  );
  assert.ok(
    stats.cutParts > 0 && stats.lostPartReplies > 0 && stats.restarts > 0,
  );
  assert.ok(closesRefused > 0);
  console.log(
    [
      "hostile media sync (#160):",
      `${phones.length} phones, ${total} files (${parts} parts, ${(bytes / 1024 / 1024).toFixed(1)} MB) on ${orders.length} work orders`,
      `${stats.injected503s} injected 503s, ${stats.droppedReplies} lost push replies, ${stats.cutParts} parts cut off, ${stats.lostPartReplies} lost part replies, ${stats.restarts} restarts`,
      `${rounds} hostile rounds, ${closesRefused} Close tries refused while uploading`,
      `lost 0, verified ${stored.rows.filter((r) => r.verified).length}/${total}, each stamped once (${stampedOnce})`,
      `${Date.now() - started} ms`,
    ].join("\n  "),
  );
});

// WO rule 20 (#278): the phone is lost partway through its uploads. A
// Supervisor marks what never arrived Missing and closes the work order.
// The phone turns up again, finishes through 503s, lost replies and
// restarts: every file attaches, every mark clears, and the work order
// stays Closed.
test("a phone lost mid-upload: its files are marked Missing so Close goes through, then arrive later, attach and clear the marks with the work order still Closed", async (t) => {
  const started = Date.now();
  const random = seeded(278);
  const h = await startSyncHarness();
  const files = fs.mkdtempSync(path.join(os.tmpdir(), "hum-media-lost-"));
  t.after(async () => {
    fs.rmSync(files, { recursive: true, force: true });
    await h.close();
  });

  const dana = await h.person("Dana Reyes");
  const sam = await h.person("Sam Kim");
  const site = await h.createSite("Dallas Plant 02", [], ["Viewer"]);
  // Not about close-out (#162): its work types require none.
  await noCloseOutRequired(h.pool, site.id);
  const order = await withActor(h.pool, h.admin, async (tx) => {
    for (const [person, roles] of [
      [dana, ["Technician"]],
      [sam, ["Supervisor", "Planner"]],
    ] as const)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles,
      });
    const hall = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Packaging Hall",
    });
    return (
      await createRecord(tx, "work_order", {
        site_id: site.id,
        location_id: hall.id,
        title: "Seal jaw heater",
        work_type: "breakdown",
        urgency: "normal",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      })
    ).id as string;
  });
  const samToken = (await h.signIn(sam)).token;
  const post = (path: string, body: unknown) =>
    h.app.request(`http://hum.test${path}`, {
      method: "POST",
      headers: { ...h.bearer(samToken), "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  await readyToSchedule(h.pool, h.admin, order);
  for (const [kind, from] of [
    ["plan", "approved"],
    ["schedule", "planned"],
    ["start", "scheduled"],
    ["complete", "in_progress"],
  ] as const)
    assert.equal(
      (await post(`/api/work-orders/${order}/${kind}`, { from })).status,
      200,
      kind,
    );

  // The phone dies after reading this many parts off its storage.
  let partsRead = 0;
  let lostAfter = Number.POSITIVE_INFINITY;
  let faults: FaultInjectingTransport | undefined;
  const phone = await h.device(
    dana,
    "Dana Reyes",
    (inner) => {
      faults = new FaultInjectingTransport(inner, {}, 278);
      return faults;
    },
    async (file, offset, length) => {
      partsRead += 1;
      if (partsRead > lostAfter) faults?.setProfile({ offline: true });
      return readPart(file, offset, length);
    },
  );
  await phone.engine.pull();

  // No signal: Dana takes photos and recordings on the work order.
  faults?.setProfile({ offline: true });
  const attached: string[] = [];
  let parts = 0;
  for (let i = 0; i < 6; i++) {
    const recording = i % 3 === 2;
    const size = PART * 2 + Math.floor(random() * PART * 3);
    const content = new Uint8Array(size).map(() => Math.floor(random() * 256));
    const file = path.join(files, `lost-${i}`);
    fs.writeFileSync(file, content);
    const hashes: Uint8Array[] = [];
    for (let at = 0; at < size; at += PART)
      hashes.push(sha256(content.subarray(at, at + PART)));
    attached.push(
      phone.store.attachMedia({
        siteId: site.id,
        recordTable: "work_order",
        recordId: order,
        path: file,
        fields: {
          kind: recording ? "recording" : "photo",
          mime_type: recording ? "audio/mp4" : "image/jpeg",
          byte_size: size,
          part_size: PART,
          part_count: hashes.length,
          duration_ms: recording ? 30_000 : null,
          digest: mediaDigest(hashes),
        },
      }).media_id,
    );
    parts += hashes.length;
  }

  // A little signal: the details go up, then part of the bytes, then the
  // phone is gone.
  faults?.setProfile({ offline: false });
  while (phone.store.pendingCount() > 0) await phone.engine.push();
  lostAfter = Math.floor(parts / 2);
  await phone.engine.uploadMedia().catch(() => false);
  const heldWhenLost = await count(
    h.pool,
    "SELECT count(*) AS n FROM media_part WHERE data IS NOT NULL",
  );
  const unarrived = (
    await h.pool.query<{ id: string }>(
      "SELECT id FROM media WHERE work_order_id = $1 AND verified_at IS NULL ORDER BY id",
      [order],
    )
  ).rows.map((r) => r.id);
  assert.ok(heldWhenLost > 0 && heldWhenLost < parts, `${heldWhenLost}`);
  assert.ok(unarrived.length > 0);

  // On the web: Close waits; Sam marks what never arrived, then closes.
  const closeTry = () =>
    post(`/api/work-orders/${order}/close`, { from: "complete" });
  const early = await closeTry();
  assert.equal(early.status, 409);
  for (const [i, id] of unarrived.entries()) {
    assert.equal(
      (await closeTry()).status,
      409,
      "Close waits until the last file is marked",
    );
    const marked = await post(`/api/media/${id}/missing`, {
      reason: `Dana's phone was lost on the line (${i + 1})`,
    });
    assert.equal(marked.status, 200);
  }
  assert.equal((await closeTry()).status, 200);

  // The phone turns up and syncs through a bad connection.
  faults?.setProfile({
    offline: false,
    serverErrorRate: 0.2,
    dropReplyRate: 0.15,
  });
  lostAfter = Number.POSITIVE_INFINITY;
  let rounds = 0;
  let restarts = 0;
  while (rounds < MAX_ROUNDS) {
    rounds += 1;
    const { engine } = phone;
    if ((await engine.push()) && (await engine.uploadMedia()))
      await engine.pull().catch(() => false);
    if (random() < 0.25) {
      phone.restart();
      restarts += 1;
    }
    if (phone.store.pendingCount() + phone.store.mediaInFlight() === 0) break;
  }
  faults?.setProfile({ serverErrorRate: 0, dropReplyRate: 0 });
  await phone.engine.syncUntilDrained();
  await phone.engine.pull();

  // Zero lost: every file whole and verified, every mark cleared and both
  // in the audit trail, the work order still Closed.
  const stored = await h.pool.query<{
    id: string;
    verified: boolean;
    marked: boolean;
    parts: string;
    part_count: number;
  }>(
    `SELECT m.id, m.verified_at IS NOT NULL AS verified, m.missing_at IS NOT NULL AS marked,
            m.part_count,
            (SELECT count(*) FROM media_part p WHERE p.media_id = m.id AND p.data IS NOT NULL) AS parts
     FROM media m ORDER BY m.id`,
  );
  assert.deepEqual(
    stored.rows.map((r) => r.id),
    [...attached].sort(),
  );
  for (const row of stored.rows) {
    assert.ok(row.verified, row.id);
    assert.equal(row.marked, false, row.id);
    assert.equal(Number(row.parts), row.part_count, row.id);
  }
  const trail = await h.pool.query<{ marks: string; clears: string }>(
    `SELECT count(*) FILTER (WHERE after_value ->> 'missing_at' IS NOT NULL
                               AND before_value ->> 'missing_at' IS NULL) AS marks,
            count(*) FILTER (WHERE before_value ->> 'missing_at' IS NOT NULL
                               AND after_value ->> 'missing_at' IS NULL) AS clears
     FROM audit_entry WHERE table_name = 'media'`,
  );
  const marks = Number(trail.rows[0]?.marks);
  const clears = Number(trail.rows[0]?.clears);
  assert.equal(marks, unarrived.length);
  assert.equal(clears, unarrived.length);
  const status = (
    await h.pool.query<{ status: string }>(
      "SELECT status FROM work_order WHERE id = $1",
      [order],
    )
  ).rows[0]?.status;
  assert.equal(status, "closed");
  assert.equal(phone.store.mediaInFlight(), 0);
  assert.equal(phone.store.recordSyncState("work_order", order), "synced");
  assert.deepEqual(
    phone.store.recordsWithSync("work_order").find((v) => v.record.id === order)
      ?.media,
    { verified: attached.length, total: attached.length },
  );
  assert.ok(
    phone.store.mediaOn("work_order", order).every((m) => m.missing === null),
  );

  const stats = faults?.stats;
  console.log(
    [
      "hostile media sync, a lost phone (#278):",
      `1 phone, ${attached.length} files (${parts} parts) on 1 work order`,
      `lost after ${heldWhenLost} of ${parts} parts; ${unarrived.length} files marked Missing, then Closed`,
      `back: ${stats?.injected503s} injected 503s, ${stats?.droppedReplies} lost push replies, ${stats?.cutParts} parts cut off, ${stats?.lostPartReplies} lost part replies, ${restarts} restarts, ${rounds} rounds`,
      `lost 0, verified ${stored.rows.filter((r) => r.verified).length}/${attached.length}, ${marks} marks and ${clears} clears in the audit trail, status ${status}`,
      `${Date.now() - started} ms`,
    ].join("\n  "),
  );
});
