import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import type { Role } from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import { FaultInjectingTransport } from "@hum/sync/testing";
import { count, type Device, startSyncHarness } from "./sync-harness.ts";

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
