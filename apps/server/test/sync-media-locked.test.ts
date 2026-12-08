import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type TestContext, test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { mediaDigest, sha256 } from "@hum/sync";
import { FaultInjectingTransport } from "@hum/sync/testing";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import {
  noCloseOutRequired,
  readyToSchedule,
  startSyncHarness,
} from "./sync-harness.ts";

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

type Ending = "close" | "cancel";

/**
 * Dana takes a photo on a work order with no signal; meanwhile it is closed
 * or cancelled on the web; then the phone syncs several times over.
 */
async function photoAfter(t: TestContext, ending: Ending) {
  // Hum's clock, moved past a review decision's Undo time by `pastUndo`.
  let skew = 0;
  const h = await startSyncHarness({ now: () => Date.now() + skew });
  const pastUndo = async () => {
    skew += REVIEW_UNDO_GRACE_MS + 1;
    await h.sync.finalizeDue();
  };
  const files = fs.mkdtempSync(path.join(os.tmpdir(), "hum-media-locked-"));
  t.after(async () => {
    fs.rmSync(files, { recursive: true, force: true });
    await h.close();
  });

  const tech = await h.person("Dana Reyes");
  const supervisor = await h.person("Sam Kim");
  const planner = await h.person("Priya Nair");
  const site = await h.createSite("Dallas Plant 02", [], ["Viewer"]);
  // Not about close-out (#162): its work types require none.
  await noCloseOutRequired(h.pool, site.id);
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

  const plannerToken = (await h.signIn(planner)).token;
  const supervisorToken = (await h.signIn(supervisor)).token;
  const moves =
    ending === "close"
      ? ([
          ["plan", { from: "approved" }, plannerToken],
          ["schedule", { from: "planned" }, plannerToken],
          ["start", { from: "scheduled" }, supervisorToken],
          ["complete", { from: "in_progress" }, supervisorToken],
          ["close", { from: "complete" }, supervisorToken],
        ] as const)
      : ([
          [
            "cancel",
            { from: "approved", reason: "Duplicate of another job" },
            plannerToken,
          ],
        ] as const);
  await readyToSchedule(h.pool, h.admin, order);
  for (const [kind, body, token] of moves) {
    const res = await h.app.request(
      `http://hum.test/api/work-orders/${order}/${kind}`,
      {
        method: "POST",
        headers: { ...h.bearer(token), "content-type": "application/json" },
        body: JSON.stringify(body),
      },
    );
    assert.equal(res.status, 200, kind);
  }

  faults?.setProfile({ offline: false });
  for (let round = 0; round < 3; round++) {
    await phone.engine.syncUntilDrained();
    await phone.engine.uploadMedia();
  }
  await phone.engine.syncUntilDrained();

  const statusNow = async () =>
    (
      await h.pool.query<{ status: string }>(
        "SELECT status FROM work_order WHERE id = $1",
        [order],
      )
    ).rows[0]?.status;
  return {
    h,
    phone,
    order,
    media_id,
    file,
    statusNow,
    pastUndo,
    supervisorToken,
    siteId: site.id,
  };
}

// WO rule 20 (#278): a file that reaches a Closed work order late attaches
// and verifies; the work order stays Closed.
test("a photo taken offline on a work order closed meanwhile attaches and verifies, and the work order stays Closed", async (t) => {
  const { h, phone, order, media_id, statusNow } = await photoAfter(t, "close");
  const [photo] = phone.store.mediaOn("work_order", order);
  assert.equal(photo?.id, media_id);
  assert.equal(photo?.verified, true);
  assert.equal(photo?.sync, "synced");
  assert.equal(phone.store.recordSyncState("work_order", order), "synced");
  const held = await h.pool.query<{ verified: boolean }>(
    "SELECT verified_at IS NOT NULL AS verified FROM media WHERE id = $1",
    [media_id],
  );
  assert.equal(held.rows[0]?.verified, true);
  assert.equal(await statusNow(), "closed");
});

// WO rule 18 (#177): a photo taken with no signal on a work order cancelled
// meanwhile is a late entry. It waits in the review queue with its bytes on
// the phone; Hum keeps no file until a Supervisor accepts, and then the
// phone sends its parts and the work order stays Cancelled.
test("a photo taken offline on a work order cancelled meanwhile waits in review, then attaches with the status unchanged", async (t) => {
  const {
    h,
    phone,
    order,
    media_id,
    file,
    statusNow,
    pastUndo,
    supervisorToken,
    siteId,
  } = await photoAfter(t, "cancel");
  const kept = phone.store.mediaOn("work_order", order);
  assert.equal(kept.length, 1, "the photo still shows on the work order");
  assert.equal(kept[0]?.id, media_id);
  assert.equal(kept[0]?.path, file, "the phone still knows its file");
  assert.ok(fs.existsSync(file), "the file is still on the phone");
  assert.equal(
    (await h.pool.query("SELECT 1 FROM media WHERE id = $1", [media_id]))
      .rowCount,
    0,
    "nothing is kept before a decision",
  );
  const entry = await h.pool.query<{ id: string; late_reason: string }>(
    `SELECT id, late_reason FROM sync_conflict
     WHERE route = 'review_queue' AND table_name = 'media' AND record_id = $1`,
    [media_id],
  );
  assert.equal(entry.rows[0]?.late_reason, "cancelled");

  phone.restart();
  assert.equal(phone.store.mediaOn("work_order", order).length, 1);

  const decided = await h.httpTransport(supervisorToken).push({
    changes: [
      {
        change_id: randomUUID(),
        table: "sync_conflict",
        record_id: entry.rows[0]?.id as string,
        site_id: siteId,
        op: "command",
        fields: { kind: "accept", seen: 0 },
        base: {},
        made_at: new Date().toISOString(),
      },
    ],
  });
  assert.notEqual(decided.receipts[0]?.outcome, "refused");
  await pastUndo();

  for (let round = 0; round < 2; round++) {
    await phone.engine.syncUntilDrained();
    await phone.engine.uploadMedia();
  }
  const held = await h.pool.query<{ verified: boolean }>(
    "SELECT verified_at IS NOT NULL AS verified FROM media WHERE id = $1",
    [media_id],
  );
  assert.equal(held.rows[0]?.verified, true, "its bytes followed the accept");
  assert.equal(await statusNow(), "cancelled");
});
