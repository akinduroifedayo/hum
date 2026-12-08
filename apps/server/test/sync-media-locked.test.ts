import assert from "node:assert/strict";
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
  let now = Date.now();
  const h = await startSyncHarness({ now: () => now });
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
  const accept = async (reviewId: string) => {
    const reviewer = await h.device(supervisor, "Sam Kim");
    await reviewer.engine.syncUntilDrained();
    reviewer.store.command("sync_conflict", reviewId, {
      kind: "accept",
      seen: 0,
    });
    await reviewer.engine.syncUntilDrained();
    now += REVIEW_UNDO_GRACE_MS + 1;
    assert.equal(await h.sync.finalizeDue(), 1);
  };
  return { h, phone, order, media_id, file, statusNow, accept };
}

// Rule 18 applies to a new attachment whose metadata wasn't already on the
// work order. The separate Missing-file tests exercise rule 20's bytes path.
for (const ending of ["close", "cancel"] as const) {
  test(`a new offline photo after ${ending} waits for Review and keeps its file until acceptance`, async (t) => {
    const { h, phone, order, media_id, file, statusNow, accept } =
      await photoAfter(t, ending);
    const before = await h.pool.query<{
      id: string;
      late_reason: string;
      route: string;
    }>(
      "SELECT id, late_reason, route FROM sync_conflict WHERE table_name = 'media' AND record_id = $1",
      [media_id],
    );
    const queued = before.rows[0];
    assert(queued, "the new attachment is waiting in Review");
    const locked = ending === "close" ? "closed" : "cancelled";
    assert.equal(queued.late_reason, locked);
    assert.equal(queued.route, "review_queue");
    assert.equal(await statusNow(), locked);
    assert.ok(fs.existsSync(file), "the originating device still has the file");
    assert.equal(
      (await h.pool.query("SELECT 1 FROM media WHERE id = $1", [media_id]))
        .rowCount,
      0,
    );

    assert.equal(
      phone.store.mediaOn("work_order", order)[0]?.sync,
      "needs_review",
    );
    phone.restart();
    assert.equal(phone.store.mediaOn("work_order", order)[0]?.path, file);
    await accept(queued.id);
    await phone.engine.syncUntilDrained();
    await phone.engine.uploadMedia();
    await phone.engine.syncUntilDrained();
    const after = await h.pool.query<{ verified: boolean }>(
      "SELECT verified_at IS NOT NULL AS verified FROM media WHERE id = $1",
      [media_id],
    );
    assert.equal(after.rows[0]?.verified, true);
    assert.equal(
      await statusNow(),
      ending === "close" ? "in_progress" : "cancelled",
    );
    assert.equal(phone.store.mediaOn("work_order", order)[0]?.id, media_id);
  });
}
