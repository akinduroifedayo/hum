import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { mediaDigest, sha256 } from "@hum/sync";
import { FaultInjectingTransport } from "@hum/sync/testing";
import { startSyncHarness } from "./sync-harness.ts";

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

// WO rule 18: an entry is never lost. Until #177 routes a late file to the
// review queue, a photo refused because its work order closed while the
// phone had no signal stays on that phone, file and all, as Needs review.
test("a photo taken offline on a work order closed meanwhile is refused and kept on the phone, never discarded", async (t) => {
  const h = await startSyncHarness();
  const files = fs.mkdtempSync(path.join(os.tmpdir(), "hum-media-locked-"));
  t.after(async () => {
    fs.rmSync(files, { recursive: true, force: true });
    await h.close();
  });

  const tech = await h.person("Dana Reyes");
  const supervisor = await h.person("Sam Kim");
  const planner = await h.person("Priya Nair");
  const site = await h.createSite("Dallas Plant 02", [], ["Viewer"]);
  const order = await withActor(h.pool, h.admin, async (tx) => {
    for (const [person, role] of [
      [tech, "Technician"],
      [supervisor, "Supervisor"],
      [planner, "Planner"],
    ] as const)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role],
      });
    const hall = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Packaging Hall",
    });
    return (
      await createRecord(tx, "work_order", {
        site_id: site.id,
        location_id: hall.id,
        title: "Gripper air leak",
        work_type: "breakdown",
        urgency: "normal",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      })
    ).id as string;
  });

  let faults: FaultInjectingTransport | undefined;
  const phone = await h.device(
    tech,
    "Dana Reyes",
    (inner) => {
      faults = new FaultInjectingTransport(inner, {}, 177);
      return faults;
    },
    readPart,
  );
  await phone.engine.pull();

  // No signal: Dana takes a photo on the work order.
  faults?.setProfile({ offline: true });
  const content = new Uint8Array(5000).map((_, i) => i % 251);
  const file = path.join(files, "photo.jpg");
  fs.writeFileSync(file, content);
  const { media_id } = phone.store.attachMedia({
    siteId: site.id,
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

  // Meanwhile the work order is finished and closed on the web.
  const plannerToken = (await h.signIn(planner)).token;
  const supervisorToken = (await h.signIn(supervisor)).token;
  for (const [kind, from, token] of [
    ["plan", "approved", plannerToken],
    ["schedule", "planned", plannerToken],
    ["start", "scheduled", supervisorToken],
    ["complete", "in_progress", supervisorToken],
    ["close", "complete", supervisorToken],
  ] as const) {
    const res = await h.app.request(
      `http://hum.test/api/work-orders/${order}/${kind}`,
      {
        method: "POST",
        headers: { ...h.bearer(token), "content-type": "application/json" },
        body: JSON.stringify({ from }),
      },
    );
    assert.equal(res.status, 200, kind);
  }

  // Signal returns; the phone syncs several times over.
  faults?.setProfile({ offline: false });
  for (let round = 0; round < 3; round++) {
    await phone.engine.syncUntilDrained();
    await phone.engine.uploadMedia();
  }

  const kept = phone.store.mediaOn("work_order", order);
  assert.equal(kept.length, 1, "the photo still shows on the work order");
  const [photo] = kept;
  assert.equal(photo?.id, media_id);
  assert.equal(photo?.sync, "needs_review");
  assert.equal(photo?.refusal?.reason, "invalid");
  assert.equal(photo?.refusal?.detail, "work_order_locked");
  assert.equal(photo?.path, file, "the phone still knows its file");
  assert.ok(fs.existsSync(file), "the file is still on the phone");
  assert.equal(
    phone.store.recordSyncState("work_order", order),
    "needs_review",
  );
  assert.ok(
    phone.store
      .outbox()
      .some((e) => e.change.record_id === media_id && e.change.op === "create"),
    "the refused create stays in the outbox for a later resend",
  );

  // A restart keeps it too.
  phone.restart();
  assert.equal(phone.store.mediaOn("work_order", order).length, 1);

  // Hum holds no file for it, and Close stood.
  assert.equal(
    (await h.pool.query("SELECT 1 FROM media WHERE id = $1", [media_id]))
      .rowCount,
    0,
  );
  assert.equal(
    (
      await h.pool.query<{ status: string }>(
        "SELECT status FROM work_order WHERE id = $1",
        [order],
      )
    ).rows[0]?.status,
    "closed",
  );
});
