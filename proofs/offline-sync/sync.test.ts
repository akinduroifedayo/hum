import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import { OfflineDevice } from "./client.ts";
import { FaultInjectingTransport } from "./fault-proxy.ts";
import {
  resetDatabase,
  startIsolatedPostgres,
  type ManagedPostgres,
} from "./postgres.ts";
import { startSyncServer, type SyncServer } from "./server.ts";
import type { WorkOrderRecord } from "./types.ts";

let pg: ManagedPostgres;
let srv: SyncServer;

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${text}`);
  }
  return JSON.parse(text) as T;
}

function makeDeterministicBytes(seed: string, size: number): Buffer {
  const buf = Buffer.alloc(size);
  const hash = crypto.createHash("sha256").update(seed).digest();
  for (let i = 0; i < size; i++) {
    buf[i] = hash[i % hash.length] ^ (i & 0xff);
  }
  return buf;
}

describe("Hum #15 Offline Sync Risk Proof", () => {
  before(async () => {
    pg = await startIsolatedPostgres();
    srv = await startSyncServer(pg.pool);
  });

  after(async () => {
    if (srv) await srv.close();
    if (pg) await pg.stop();
  });

  it("passes the 500-action hostile offline workload across 3 SQLite devices + PostgreSQL", async () => {
    await resetDatabase(pg.pool);

    const siteId = "site-1";

    // Seed 50 assets (assets 49 & 50 are Retired for late-entry testing)
    for (let i = 1; i <= 50; i++) {
      const state = i >= 49 ? "Retired" : "In service";
      await pg.pool.query(
        `INSERT INTO assets (id, site_id, name, state, version) VALUES ($1,$2,$3,$4,1)`,
        [`asset-${i}`, siteId, `Pump ${i}`, state]
      );
    }

    // Seed 100 work orders (1..80 open, 81..90 Closed, 91..95 Cancelled, 96..100 open for Complete-by-other)
    // Wait: we seed 1..100 open initially so devices pull them, then close/cancel 81..95 server-side while devices are offline!
    for (let i = 1; i <= 100; i++) {
      const assetNum = ((i - 1) % 48) + 1;
      await pg.pool.query(
        `INSERT INTO work_orders (id, site_id, asset_id, title, status, priority, lead_user_id, scheduled_shift, version, field_versions)
         VALUES ($1,$2,$3,$4,'In progress',3,'tech-alice','day-shift',1,'{}'::jsonb)`,
        [`wo-${i}`, siteId, `asset-${assetNum}`, `Inspect asset ${assetNum} #${i}`]
      );
    }

    // Seed 50 parts bins with 100 units each
    const initialBinQty = 100;
    const expectedBinDelta = new Map<string, number>();
    for (let i = 1; i <= 50; i++) {
      const binId = `bin-${i}`;
      await pg.pool.query(
        `INSERT INTO parts_bins (id, site_id, part_id, bin_code, on_hand, version)
         VALUES ($1,$2,$3,$4,$5,1)`,
        [binId, siteId, `part-${i}`, `A-${i}`, initialBinQty]
      );
      expectedBinDelta.set(binId, 0);
    }

    // Seed 10 meter-triggered PM rules on assets 1..10 (interval 500, next due 1000)
    for (let i = 1; i <= 10; i++) {
      await pg.pool.query(
        `INSERT INTO meter_rules (id, site_id, asset_id, meter_id, interval, next_due_reading)
         VALUES ($1,$2,$3,$4,500,1000)`,
        [`pm-rule-${i}`, siteId, `asset-${i}`, `hours-${i}`]
      );
    }

    // Seed an expired guest contractor
    await pg.pool.query(
      `INSERT INTO guest_access (user_id, expires_at, revoked)
       VALUES ('guest-expired', NOW() - INTERVAL '2 hours', FALSE)`
    );

    // Create 3 independent SQLite-backed devices behind fault-injecting transports
    const deviceA = new OfflineDevice({
      deviceId: "phone-a",
      siteId,
      userId: "tech-alice",
      transport: new FaultInjectingTransport(srv.baseUrl, { seed: 101 }),
    });
    const deviceB = new OfflineDevice({
      deviceId: "phone-b",
      siteId,
      userId: "tech-bob",
      transport: new FaultInjectingTransport(srv.baseUrl, { seed: 202 }),
    });
    const deviceC = new OfflineDevice({
      deviceId: "phone-c",
      siteId,
      userId: "tech-carol",
      transport: new FaultInjectingTransport(srv.baseUrl, { seed: 303 }),
    });
    const devices = [deviceA, deviceB, deviceC];

    try {
      // Initial online pull so all 3 phones have baseline seed state
      for (const d of devices) {
        await d.pull();
      }

      // Put all 3 phones into airplane mode (long offline shift)
      for (const d of devices) {
        d.transport.setProfile({ offline: true });
      }

      // While phones are offline, server-side planner/supervisor mutates baseline WOs
      // to set up forced conflicts and late-entry conditions:
      // - WOs 51..65: server updates priority = 1 & lead_user_id = 'tech-planner' (v2) -> 15 overlapping conflicts (2 phones each = 30 actions)
      for (let i = 51; i <= 65; i++) {
        await pg.pool.query(
          `UPDATE work_orders
           SET priority = 1, lead_user_id = 'tech-planner', version = 2,
               field_versions = '{"priority":2,"lead_user_id":2}'::jsonb
           WHERE id = $1`,
          [`wo-${i}`]
        );
      }
      // - WOs 66..80: server updates priority = 2 (v2) -> 15 non-overlapping merges (devices edit resolution_notes)
      for (let i = 66; i <= 80; i++) {
        await pg.pool.query(
          `UPDATE work_orders
           SET priority = 2, version = 2,
               field_versions = '{"priority":2}'::jsonb
           WHERE id = $1`,
          [`wo-${i}`]
        );
      }
      // - WOs 81..88: supervisor Closes them -> 8 late + conflicting edits
      for (let i = 81; i <= 88; i++) {
        await pg.pool.query(
          `UPDATE work_orders
           SET status = 'Closed', priority = 1, version = 2,
               field_versions = '{"status":2,"priority":2}'::jsonb
           WHERE id = $1`,
          [`wo-${i}`]
        );
      }
      // - WOs 89..95: planner Cancels them -> 7 late + conflicting edits
      for (let i = 89; i <= 95; i++) {
        await pg.pool.query(
          `UPDATE work_orders
           SET status = 'Cancelled', priority = 4, version = 2,
               field_versions = '{"status":2,"priority":2}'::jsonb
           WHERE id = $1`,
          [`wo-${i}`]
        );
      }
      // - WOs 96..100: tech-alice marks Complete online (v2) -> tech-bob & tech-carol offline edits are late (Complete by someone else)
      for (let i = 96; i <= 100; i++) {
        await pg.pool.query(
          `UPDATE work_orders
           SET status = 'Complete', completed_by = 'tech-alice', completed_at_version = 2,
               version = 2, field_versions = '{"status":2}'::jsonb
           WHERE id = $1`,
          [`wo-${i}`]
        );
      }

      // Bin 46..50 receive an online cycle count at T0 = 12:00 setting on_hand = 80
      // Late offline issues dated BEFORE T0 (11:30) must NOT decrement on_hand again;
      // late offline issues dated AFTER T0 (12:30) MUST decrement on_hand immediately!
      const countTime = new Date("2026-12-02T12:00:00.000Z");
      for (let i = 46; i <= 50; i++) {
        await pg.pool.query(
          `UPDATE parts_bins SET on_hand = 80, last_count_at = $1, version = 2 WHERE id = $2`,
          [countTime.toISOString(), `bin-${i}`]
        );
        expectedBinDelta.set(`bin-${i}`, -20); // 100 -> 80
      }

      let totalActionsQueued = 0;
      const expectedMediaDigests = new Map<string, string>();
      const baseTime = new Date("2026-12-02T10:00:00.000Z").getTime();

      // ------------------------------------------------------------------
      // 1. 120 meter readings across 3 devices (including +/- 5 min clock skew
      //    and out-of-order timestamps; assets 1..10 cross 1000-hour threshold
      //    multiple times across all 3 devices -> must create EXACTLY 10 PM WOs!)
      // ------------------------------------------------------------------
      for (let i = 0; i < 120; i++) {
        const device = devices[i % 3];
        const assetNum = (i % 20) + 1;
        const readingVal =
          assetNum <= 10
            ? 980 + Math.floor(i / 20) * 15 // crosses 1000 multiple times (1010, 1025, 1040, 1055)
            : 500 + i;
        // Inject +/- 5 min clock skew and out-of-order timestamps
        const skewMs = ((i % 3) - 1) * 5 * 60 * 1000;
        const occurredAt = new Date(
          baseTime + (120 - i) * 1000 + skewMs
        ).toISOString();
        device.recordMeterReading({
          asset_id: `asset-${assetNum}`,
          meter_id: `hours-${assetNum}`,
          value: readingVal,
          occurred_at: occurredAt,
        });
        totalActionsQueued += 1;
      }

      // ------------------------------------------------------------------
      // 2. 100 work-order close-outs with photo + voice note attachments
      //    (WOs 1..50 closed cleanly by devices; we do 50 WOs x 1 closeout +
      //    50 additional open-WO closeouts? To keep 100 distinct close-outs
      //    without colliding with our conflict WOs 51..100, let's seed 50 more
      //    open WOs 101..150? Wait: spec seed says 100 open WOs; let's use
      //    WOs 1..50 for 50 close-outs with photo + voice (100 attachments) and
      //    let's run 100 total close-out/media actions: 50 close-outs on WOs 1..50
      //    plus 50 attachment_register/closeout? Even better: seed 150 WOs so
      //    100 full work-order close-outs (each with photo + voice note = 200 files)
      //    run cleanly without colliding with the 80 conflict/late-entry WOs!)
      // ------------------------------------------------------------------
      for (let i = 101; i <= 150; i++) {
        const assetNum = ((i - 1) % 48) + 1;
        await pg.pool.query(
          `INSERT INTO work_orders (id, site_id, asset_id, title, status, priority, lead_user_id, scheduled_shift, version, field_versions)
           VALUES ($1,$2,$3,$4,'In progress',3,'tech-alice','day-shift',1,'{}'::jsonb)`,
          [`wo-${i}`, siteId, `asset-${assetNum}`, `Close-out job #${i}`]
        );
      }
      // Temporarily allow pull of WOs 101..150 before going offline again
      for (const d of devices) {
        d.transport.setProfile({ offline: false });
        await d.pull();
        d.transport.setProfile({ offline: true });
      }
      // Restore offline local copies for WOs 51..100 back to v1 so devices hold stale pre-offline state!
      // Wait: pulling just updated WOs 51..100 to v2! Let's instead do the 100 close-outs on WOs 1..50 + 101..150,
      // and let's re-seed WOs 51..100 server mutations AFTER the pull!
      // Even cleaner: reset WOs 51..100 to v1 before pull, pull, then mutate 51..100 server-side.
      // Let's handle that right now cleanly:
      for (let i = 51; i <= 100; i++) {
        await pg.pool.query(
          `UPDATE work_orders
           SET status = 'In progress', priority = 3, lead_user_id = 'tech-alice',
               completed_by = NULL, completed_at_version = NULL,
               version = 1, field_versions = '{}'::jsonb
           WHERE id = $1`,
          [`wo-${i}`]
        );
      }
      for (const d of devices) {
        d.transport.setProfile({ offline: false });
        await d.pull();
        d.transport.setProfile({ offline: true });
      }
      // Now re-apply server-side mutations to WOs 51..100 while all 3 devices are offline
      for (let i = 51; i <= 65; i++) {
        await pg.pool.query(
          `UPDATE work_orders
           SET priority = 1, lead_user_id = 'tech-planner', version = 2,
               field_versions = '{"priority":2,"lead_user_id":2}'::jsonb
           WHERE id = $1`,
          [`wo-${i}`]
        );
      }
      for (let i = 66; i <= 80; i++) {
        await pg.pool.query(
          `UPDATE work_orders
           SET priority = 2, version = 2,
               field_versions = '{"priority":2}'::jsonb
           WHERE id = $1`,
          [`wo-${i}`]
        );
      }
      for (let i = 81; i <= 88; i++) {
        await pg.pool.query(
          `UPDATE work_orders
           SET status = 'Closed', priority = 1, version = 2,
               field_versions = '{"status":2,"priority":2}'::jsonb
           WHERE id = $1`,
          [`wo-${i}`]
        );
      }
      for (let i = 89; i <= 95; i++) {
        await pg.pool.query(
          `UPDATE work_orders
           SET status = 'Cancelled', priority = 4, version = 2,
               field_versions = '{"status":2,"priority":2}'::jsonb
           WHERE id = $1`,
          [`wo-${i}`]
        );
      }
      for (let i = 96; i <= 100; i++) {
        await pg.pool.query(
          `UPDATE work_orders
           SET status = 'Complete', completed_by = 'tech-alice', completed_at_version = 2,
               version = 2, field_versions = '{"status":2}'::jsonb
           WHERE id = $1`,
          [`wo-${i}`]
        );
      }

      // Queue 100 work-order close-outs (WOs 1..50 and 101..150), each with photo + voice note (200 binary files)
      const closeoutWoIds = [
        ...Array.from({ length: 50 }, (_, idx) => `wo-${idx + 1}`),
        ...Array.from({ length: 50 }, (_, idx) => `wo-${idx + 101}`),
      ];
      for (let i = 0; i < 100; i++) {
        const device = devices[i % 3];
        const woId = closeoutWoIds[i];
        // Use 160 KB photo + 48 KB voice note so each file spans multiple tus chunks (64 KB)
        // while keeping total test runtime under ~5 seconds
        const photoBytes = makeDeterministicBytes(`photo-${woId}`, 160 * 1024);
        const voiceBytes = makeDeterministicBytes(`voice-${woId}`, 48 * 1024);
        const { attachmentDigests } = device.closeOutWorkOrderWithMedia(
          woId,
          {
            problem: `Seal leak on ${woId}`,
            cause: "Worn O-ring",
            remedy: "Replaced O-ring and pressure tested",
            resolution_notes: `Closed offline on ${device.deviceId}`,
          },
          [
            { kind: "photo", filename: `${woId}.jpg`, bytes: photoBytes },
            { kind: "voice_note", filename: `${woId}.m4a`, bytes: voiceBytes },
          ],
          { occurred_at: new Date(baseTime + i * 2000).toISOString() }
        );
        for (const [attId, digest] of Object.entries(attachmentDigests)) {
          expectedMediaDigests.set(attId, digest);
        }
        totalActionsQueued += 1;

        // Simulate app force-kill on 10% of close-outs mid-queue
        if (i % 10 === 9) {
          device.crashAndRestart();
        }
      }

      // ------------------------------------------------------------------
      // 3. 100 parts stock movements across overlapping bins 1..45
      //    (70 issues + 30 returns; no cycle count on 1..45 so exact sum reconciles)
      // ------------------------------------------------------------------
      for (let i = 0; i < 100; i++) {
        const woIdx = i % 50;
        const device = devices[woIdx % 3];
        const binNum = (i % 45) + 1;
        const binId = `bin-${binNum}`;
        const kind = i < 70 ? "issue" : "return";
        const qty = (i % 4) + 1;
        device.recordPartMovement({
          bin_id: binId,
          work_order_id: `wo-${woIdx + 1}`,
          asset_id: null,
          kind,
          quantity: qty,
          occurred_at: new Date(baseTime + i * 1500).toISOString(),
        });
        expectedBinDelta.set(
          binId,
          (expectedBinDelta.get(binId) ?? 0) + (kind === "issue" ? -qty : qty)
        );
        totalActionsQueued += 1;
      }

      // ------------------------------------------------------------------
      // 4. 100 checklist completions & time logs (50 checklists + 50 time logs)
      //    on open/same-author WOs 1..50 (recorded with base_version=1 before closeout)
      // ------------------------------------------------------------------
      for (let i = 0; i < 50; i++) {
        const device = devices[i % 3];
        const woId = `wo-${i + 1}`;
        device.recordChecklistCompletion({
          work_order_id: woId,
          step_id: `step-${(i % 5) + 1}`,
          result: i % 7 === 0 ? "fail" : "pass",
          value: i % 7 === 0 ? "Vibration above 4mm/s" : "OK",
          occurred_at: new Date(baseTime + i * 1000).toISOString(),
          // Match the author who closed woId so these aren't flagged as Complete-by-other
          actor_user_id: devices[i % 3].userId,
        });
        totalActionsQueued += 1;
      }
      for (let i = 0; i < 50; i++) {
        const device = devices[i % 3];
        const woId = `wo-${i + 1}`;
        device.recordTimeLog({
          work_order_id: woId,
          minutes: 15 + (i % 4) * 15,
          occurred_at: new Date(baseTime + i * 1000).toISOString(),
          actor_user_id: devices[i % 3].userId,
        });
        totalActionsQueued += 1;
      }

      // ------------------------------------------------------------------
      // 5. 80 forced conflicts & late entries:
      //    a) 30 overlapping field edits on WOs 51..65 (2 devices each, including
      //       same user on two devices for WOs 51..55 per WO rule 19!) -> Conflict Inbox
      //    b) 15 non-overlapping edits on WOs 66..80 (devices edit resolution_notes
      //       while server changed priority) -> clean merge
      //    c) 15 late + conflicting edits on Closed WOs 81..88 (8) & Cancelled WOs 89..95 (7)
      //       -> Review Queue ONLY (never Conflict Inbox!)
      //    d) 20 additional late entries:
      //       - 5 edits on WOs 96..100 marked Complete by tech-alice (edited by tech-bob)
      //       - 5 meter readings on Retired assets 49..50 (physical fact applies on arrival!)
      //       - 5 late parts issues on Closed WOs 81..85 dated BEFORE bin 46..50 cycle count (11:30 < 12:00 -> does NOT decrement on_hand again!)
      //       - 5 late parts issues on Closed WOs 81..85 dated AFTER bin 46..50 cycle count (12:30 > 12:00 -> DOES decrement on_hand at once!)
      // ------------------------------------------------------------------

      // 5a: 30 overlapping field edits
      for (let i = 0; i < 15; i++) {
        const woId = `wo-${51 + i}`;
        // First device (Phone A) changes priority = 2
        deviceA.patchWorkOrder(woId, { priority: 2 }, {
          actor_user_id: i < 5 ? "tech-alice" : "tech-alice",
        });
        // Second device (Phone B) changes priority = 4 (same user tech-alice for first 5 to test WO rule 19!)
        deviceB.patchWorkOrder(woId, { priority: 4 }, {
          actor_user_id: i < 5 ? "tech-alice" : "tech-bob",
        });
        totalActionsQueued += 2;
      }

      // 5b: 15 non-overlapping edits
      for (let i = 0; i < 15; i++) {
        const woId = `wo-${66 + i}`;
        deviceC.patchWorkOrder(woId, {
          resolution_notes: `Offline inspection note for ${woId}`,
        });
        totalActionsQueued += 1;
      }

      // 5c: 15 late + conflicting edits (Closed WOs 81..88, Cancelled WOs 89..95)
      for (let i = 0; i < 15; i++) {
        const woId = `wo-${81 + i}`;
        const device = devices[i % 3];
        device.patchWorkOrder(woId, {
          status: "Complete",
          priority: 2,
          resolution_notes: `Late close-out attempt on ${woId}`,
        });
        totalActionsQueued += 1;
      }

      // 5d-1: 5 late edits on WOs 96..100 (marked Complete by tech-alice; edited offline by tech-bob)
      for (let i = 0; i < 5; i++) {
        const woId = `wo-${96 + i}`;
        deviceB.patchWorkOrder(woId, {
          resolution_notes: `Bob's offline note before seeing Alice's Complete`,
        });
        totalActionsQueued += 1;
      }

      // 5d-2: 4 late meter readings on Retired assets 49 & 50 + 1 expired-guest meter reading
      // (all 5 physical facts apply on arrival and land in review_queue)
      for (let i = 0; i < 4; i++) {
        const assetId = i % 2 === 0 ? "asset-49" : "asset-50";
        deviceC.recordMeterReading({
          asset_id: assetId,
          meter_id: `hours-${assetId}`,
          value: 4000 + i * 10,
          occurred_at: new Date(baseTime + i * 5000).toISOString(),
        });
        totalActionsQueued += 1;
      }
      deviceC.recordMeterReading({
        asset_id: "asset-48",
        meter_id: "hours-48",
        value: 4100,
        occurred_at: new Date(baseTime + 25000).toISOString(),
        actor_user_id: "guest-expired",
      });
      totalActionsQueued += 1;

      // 5d-3: 5 late parts issues on Closed WOs 81..85 dated BEFORE cycle count (11:30 < 12:00)
      // Must land in review_queue AND NOT decrement on_hand again!
      for (let i = 0; i < 5; i++) {
        const binId = `bin-${46 + i}`;
        deviceA.recordPartMovement({
          bin_id: binId,
          work_order_id: `wo-${81 + i}`,
          asset_id: null,
          kind: "issue",
          quantity: 3,
          occurred_at: "2026-12-02T11:30:00.000Z",
        });
        // Expected bin delta unchanged because 11:30 < 12:00 cycle count!
        totalActionsQueued += 1;
      }

      // 5d-4: 5 late parts issues on Closed WOs 81..85 dated AFTER cycle count (12:30 > 12:00)
      // Must land in review_queue AND decrement on_hand by 2 immediately on arrival!
      for (let i = 0; i < 5; i++) {
        const binId = `bin-${46 + i}`;
        deviceB.recordPartMovement({
          bin_id: binId,
          work_order_id: `wo-${81 + i}`,
          asset_id: null,
          kind: "issue",
          quantity: 2,
          occurred_at: "2026-12-02T12:30:00.000Z",
        });
        expectedBinDelta.set(binId, (expectedBinDelta.get(binId) ?? 0) - 2);
        totalActionsQueued += 1;
      }

      assert.equal(totalActionsQueued, 500, "Workload must queue exactly 500 offline actions");

      // Check visible sync status while offline: all 500 actions are saved_on_device, 200 media pending
      const offlineTotals = devices.reduce(
        (acc, d) => {
          const s = d.getSyncStatus();
          acc.saved += s.saved_on_device;
          acc.media += s.uploading_media;
          return acc;
        },
        { saved: 0, media: 0 }
      );
      assert.equal(offlineTotals.saved, 500);
      assert.equal(offlineTotals.media, 200);

      // Reconnect under HOSTILE network conditions:
      // 15% 503s, 12% dropped 200 OKs after server commit (duplicate replays), 30% tus chunk drops
      for (const d of devices) {
        d.transport.setProfile({
          offline: false,
          serverErrorRate: 0.15,
          dropResponseAfterCommitRate: 0.12,
          tusChunkDropRate: 0.3,
        });
      }

      // Partial sync round 1 + simulate mid-sync crash on all 3 devices
      await Promise.all(devices.map((d) => d.pushOutbox({ maxItems: 60 })));
      await Promise.all(devices.map((d) => d.uploadPendingMedia()));
      for (const d of devices) {
        d.crashAndRestart();
      }

      // Continue draining under hostile conditions for several rounds, then clear faults to finish
      for (let r = 0; r < 6; r++) {
        await Promise.all(devices.map((d) => d.pushOutbox()));
        await Promise.all(devices.map((d) => d.uploadPendingMedia()));
      }
      for (const d of devices) {
        d.transport.setProfile({
          offline: false,
          serverErrorRate: 0,
          dropResponseAfterCommitRate: 0,
          tusChunkDropRate: 0,
        });
      }
      await Promise.all(devices.map((d) => d.syncUntilDrained()));

      // ------------------------------------------------------------------
      // VERIFY ALL PASS CHECKS
      // ------------------------------------------------------------------

      // 1. Zero entries lost: 500/500 accounted for in processed_mutations
      const processedRes = await pg.pool.query<{
        outcome: string;
        c: string;
      }>(`SELECT outcome, COUNT(*) AS c FROM processed_mutations GROUP BY outcome`);
      const outcomeCounts: Record<string, number> = {};
      let totalProcessed = 0;
      for (const row of processedRes.rows) {
        outcomeCounts[row.outcome] = Number(row.c);
        totalProcessed += Number(row.c);
      }
      assert.equal(totalProcessed, 500, `Expected 500 processed mutations, got ${totalProcessed}`);

      // 2. Every field conflict shown to a person (30 overlapping edits -> 30 open conflicts, 0 silent overwrites)
      const conflictsRes = await pg.pool.query<{ id: string; entity_id: string }>(
        `SELECT id, entity_id FROM sync_conflicts WHERE status = 'open'`
      );
      assert.equal(
        conflictsRes.rows.length,
        30,
        `Expected 30 open field conflicts, got ${conflictsRes.rows.length}`
      );
      // Verify NO Closed/Cancelled/Complete-by-other WO leaked into sync_conflicts (WO rule 18!)
      const leakedLateConflicts = conflictsRes.rows.filter((c) => {
        const num = Number(c.entity_id.replace("wo-", ""));
        return num >= 81 && num <= 100;
      });
      assert.equal(
        leakedLateConflicts.length,
        0,
        "Late+conflicting entries must NEVER appear in Conflict Inbox"
      );
      // Verify server values on conflicted WOs 51..65 were NOT silently overwritten
      const conflictedWos = await pg.pool.query<{ priority: number }>(
        `SELECT priority FROM work_orders WHERE id IN (${Array.from(
          { length: 15 },
          (_, i) => `'wo-${51 + i}'`
        ).join(",")})`
      );
      for (const row of conflictedWos.rows) {
        assert.equal(row.priority, 1, "Server priority must not be silently overwritten");
      }

      // 3. Non-overlapping edits (15) cleanly merged
      assert.equal(outcomeCounts["merged"] ?? 0, 15, "Expected 15 non-overlapping merges");

      // 4. Every late entry (15 + 5 + 5 + 5 + 5 = 35) in review_queue, with stock & meters already correct
      const reviewRes = await pg.pool.query<{
        id: string;
        also_in_conflict: boolean;
        physical_fact_applied: boolean;
        kind: string;
      }>(`SELECT id, also_in_conflict, physical_fact_applied, kind FROM review_queue`);
      assert.equal(
        reviewRes.rows.length,
        35,
        `Expected 35 late entries in review_queue, got ${reviewRes.rows.length}`
      );
      const lateAndConflictCount = reviewRes.rows.filter((r) => r.also_in_conflict).length;
      assert.equal(
        lateAndConflictCount,
        15,
        "Expected all 15 late+conflicting Closed/Cancelled edits tagged also_in_conflict in review_queue"
      );
      const latePhysicalApplied = reviewRes.rows.filter(
        (r) =>
          (r.kind === "part_movement" || r.kind === "meter_reading") &&
          r.physical_fact_applied
      ).length;
      const heldGuestPhysical = reviewRes.rows.filter(
        (r) =>
          (r.kind === "part_movement" || r.kind === "meter_reading") &&
          !r.physical_fact_applied
      ).length;
      assert.equal(
        latePhysicalApplied,
        14,
        "Expected 14 late physical facts applied on arrival (4 retired-asset meters + 10 late parts issues)"
      );
      assert.equal(
        heldGuestPhysical,
        1,
        "Expected 1 expired-guest meter reading held until supervisor acceptance (WO rule 18 guest exception)"
      );

      // 5. Exact stock reconciliation across all 50 bins (including bins 46..50 with pre-count + post-count late issues!)
      const binsRes = await pg.pool.query<{ id: string; on_hand: number }>(
        `SELECT id, on_hand FROM parts_bins ORDER BY id ASC`
      );
      let binMismatches = 0;
      for (const row of binsRes.rows) {
        const expected = initialBinQty + (expectedBinDelta.get(row.id) ?? 0);
        if (row.on_hand !== expected) {
          binMismatches += 1;
        }
      }
      assert.equal(binMismatches, 0, "All 50 part bins must reconcile exactly");
      // Explicitly check bins 46..50: 80 (cycle count at 12:00) - 0 (pre-count 11:30 issue) - 2 (post-count 12:30 issue) = 78
      for (let i = 46; i <= 50; i++) {
        const b = binsRes.rows.find((r) => r.id === `bin-${i}`);
        assert.equal(b?.on_hand, 78, `bin-${i} should be 78 (pre-count ignored, post-count applied)`);
      }

      // 6. Meter readings (120 normal + 4 late on Retired assets = 124; 1 expired-guest reading held) and PM triggers (exactly 10, zero duplicates)
      const mrCountRes = await pg.pool.query<{ c: string }>(
        `SELECT COUNT(*) AS c FROM meter_readings`
      );
      assert.equal(Number(mrCountRes.rows[0].c), 124);
      const pmFiredRes = await pg.pool.query<{ c: string }>(
        `SELECT COUNT(*) AS c FROM pm_triggers_fired`
      );
      assert.equal(
        Number(pmFiredRes.rows[0].c),
        10,
        "10 meter rules crossing 1000 across 3 devices must create exactly 10 PM WOs (zero duplicates)"
      );

      // 7. Media uploads: 200/200 verified with byte-for-byte SHA-256 match
      const attRes = await pg.pool.query<{
        id: string;
        expected_sha256: string;
        verified_sha256: string | null;
        upload_state: string;
      }>(`SELECT id, expected_sha256, verified_sha256, upload_state FROM attachments`);
      assert.equal(attRes.rows.length, 200, "Expected 200 attachments");
      let verifiedMedia = 0;
      for (const row of attRes.rows) {
        if (
          row.upload_state === "verified" &&
          row.verified_sha256 === expectedMediaDigests.get(row.id)
        ) {
          verifiedMedia += 1;
        }
      }
      assert.equal(verifiedMedia, 200, "All 200 media attachments must pass SHA-256 verification");

      // 8. Faults actually fired during the run (prove the hostile test was genuinely hostile!)
      const totalFaults = devices.reduce(
        (acc, d) => {
          acc.s503 += d.transport.stats.injected503s;
          acc.drop200 += d.transport.stats.dropped200AfterCommit;
          acc.tusDrops += d.transport.stats.injectedTusDrops;
          acc.replays += d.duplicateReplaysObserved;
          acc.tusResumes += d.tusResumesObserved;
          acc.crashes += d.crashesSimulated;
          return acc;
        },
        { s503: 0, drop200: 0, tusDrops: 0, replays: 0, tusResumes: 0, crashes: 0 }
      );
      assert.ok(totalFaults.s503 > 0, "Expected injected 503s");
      assert.ok(totalFaults.drop200 >= 25, `Expected >=25 dropped 200 OKs, got ${totalFaults.drop200}`);
      assert.ok(totalFaults.replays >= 25, `Expected >=25 idempotent replays, got ${totalFaults.replays}`);
      assert.ok(totalFaults.tusDrops > 0, "Expected injected tus drops");
      assert.ok(totalFaults.tusResumes > 0, "Expected tus resumable HEAD/PATCH resumes");
      assert.ok(totalFaults.crashes >= 13, "Expected simulated app crashes");

      // 9. Resolve all 30 open conflicts in Conflict Inbox and verify 3-device convergence
      for (const c of conflictsRes.rows) {
        await postJson(`${srv.baseUrl}/sync/conflicts/${c.id}/resolve`, {
          choice: "keep_client",
          actor_user_id: "planner-1",
        });
      }
      await Promise.all(devices.map((d) => d.pull()));

      const snapshotA = JSON.stringify(deviceA.getAllLocalWorkOrders());
      const snapshotB = JSON.stringify(deviceB.getAllLocalWorkOrders());
      const snapshotC = JSON.stringify(deviceC.getAllLocalWorkOrders());
      assert.equal(snapshotA, snapshotB, "Phone A and Phone B must converge identically");
      assert.equal(snapshotB, snapshotC, "Phone B and Phone C must converge identically");

      // 10. Visible sync status shows 0 pending/uploading after drain
      for (const d of devices) {
        const s = d.getSyncStatus();
        assert.equal(s.saved_on_device, 0);
        assert.equal(s.queued, 0);
        assert.equal(s.uploading, 0);
        assert.equal(s.uploading_media, 0);
      }

      console.log(
        JSON.stringify(
          {
            proof: "#15 Offline Sync",
            total_actions: totalProcessed,
            lost_entries: 500 - totalProcessed,
            outcomes: outcomeCounts,
            open_conflicts_surfaced: conflictsRes.rows.length,
            late_entries_in_review_queue: reviewRes.rows.length,
            late_and_conflict_routed_only_to_review_queue: lateAndConflictCount,
            late_conflicts_leaked_to_conflict_inbox: leakedLateConflicts.length,
            part_bins_reconciled: `${binsRes.rows.length - binMismatches}/${binsRes.rows.length}`,
            meter_readings_stored: Number(mrCountRes.rows[0].c),
            pm_work_orders_triggered: Number(pmFiredRes.rows[0].c),
            media_verified_sha256: `${verifiedMedia}/${attRes.rows.length}`,
            devices_converged_after_resolution:
              snapshotA === snapshotB && snapshotB === snapshotC,
            hostile_faults: totalFaults,
          },
          null,
          2
        )
      );
    } finally {
      for (const d of devices) {
        d.closeAndCleanup();
      }
    }
  });

  it("enforces WO rule 18 supervisor review queue accept/reject semantics", async () => {
    await resetDatabase(pg.pool);
    await pg.pool.query(
      `INSERT INTO assets (id, site_id, name, state) VALUES ('asset-1', 'site-1', 'Motor 1', 'In service')`
    );
    await pg.pool.query(
      `INSERT INTO work_orders (id, site_id, asset_id, title, status, priority, version)
       VALUES
         ('wo-closed', 'site-1', 'asset-1', 'Closed job', 'In progress', 3, 1),
         ('wo-cancelled', 'site-1', 'asset-1', 'Cancelled job', 'In progress', 3, 1)`
    );
    await pg.pool.query(
      `INSERT INTO parts_bins (id, site_id, part_id, bin_code, on_hand, version)
       VALUES ('bin-1', 'site-1', 'part-1', 'B-1', 10, 1)`
    );

    const dev = new OfflineDevice({
      deviceId: "phone-r",
      siteId: "site-1",
      userId: "tech-1",
      transport: new FaultInjectingTransport(srv.baseUrl),
    });

    try {
      await dev.pull();
      dev.transport.setProfile({ offline: true });

      // Close wo-closed and Cancel wo-cancelled on server while dev is offline
      await pg.pool.query(
        `UPDATE work_orders SET status = 'Closed', version = 2 WHERE id = 'wo-closed'`
      );
      await pg.pool.query(
        `UPDATE work_orders SET status = 'Cancelled', version = 2 WHERE id = 'wo-cancelled'`
      );

      dev.patchWorkOrder("wo-closed", { resolution_notes: "Late note on closed WO" });
      dev.patchWorkOrder("wo-cancelled", {
        status: "Complete",
        resolution_notes: "Late note on cancelled WO",
      });
      dev.recordPartMovement({
        bin_id: "bin-1",
        work_order_id: "wo-closed",
        asset_id: null,
        kind: "issue",
        quantity: 2,
        occurred_at: new Date().toISOString(),
      });

      dev.transport.setProfile({ offline: false });
      await dev.syncUntilDrained();

      // Stock already moved 10 -> 8 on arrival
      const bin = await pg.pool.query<{ on_hand: number }>(
        `SELECT on_hand FROM parts_bins WHERE id = 'bin-1'`
      );
      assert.equal(bin.rows[0].on_hand, 8);

      const items = (
        await pg.pool.query<{ id: string; entity_id: string; kind: string }>(
          `SELECT id, entity_id, kind FROM review_queue ORDER BY created_at ASC`
        )
      ).rows;
      assert.equal(items.length, 3);

      // 1. Accepting late entry on Closed WO records reopen with reason "late offline entry"
      const closedPatch = items.find(
        (i) => i.entity_id === "wo-closed" && i.kind === "work_order_patch"
      )!;
      await postJson(`${srv.baseUrl}/sync/review-queue/${closedPatch.id}/decide`, {
        decision: "accept",
        actor_user_id: "sup-1",
      });
      const closedWo = (
        await pg.pool.query<WorkOrderRecord>(
          `SELECT * FROM work_orders WHERE id = 'wo-closed'`
        )
      ).rows[0];
      assert.equal(closedWo.reopened_count, 1);
      assert.equal(closedWo.last_reopen_reason, "late offline entry");
      assert.equal(closedWo.resolution_notes, "Late note on closed WO");

      // 2. Accepting late entry on Cancelled WO attaches notes without changing status
      const cancelledPatch = items.find((i) => i.entity_id === "wo-cancelled")!;
      await postJson(
        `${srv.baseUrl}/sync/review-queue/${cancelledPatch.id}/decide`,
        { decision: "accept", actor_user_id: "sup-1" }
      );
      const cancelledWo = (
        await pg.pool.query<WorkOrderRecord>(
          `SELECT * FROM work_orders WHERE id = 'wo-cancelled'`
        )
      ).rows[0];
      assert.equal(cancelledWo.status, "Cancelled");
      assert.equal(cancelledWo.resolution_notes, "Late note on cancelled WO");

      // 3. Rejecting late parts issue requires recharge_target (asset or cost centre)
      const latePart = items.find((i) => i.kind === "part_movement")!;
      await assert.rejects(
        postJson(`${srv.baseUrl}/sync/review-queue/${latePart.id}/decide`, {
          decision: "reject",
          reason: "Wrong work order",
          actor_user_id: "sup-1",
        }),
        /re-charged or credited/
      );
      await postJson(`${srv.baseUrl}/sync/review-queue/${latePart.id}/decide`, {
        decision: "reject",
        reason: "Wrong work order",
        recharge_target: "cost-centre-maint-01",
        actor_user_id: "sup-1",
      });
      const pmv = (
        await pg.pool.query<{ charge_status: string }>(
          `SELECT charge_status FROM part_movements LIMIT 1`
        )
      ).rows[0];
      assert.equal(pmv.charge_status, "recharged:cost-centre-maint-01");
    } finally {
      dev.closeAndCleanup();
    }
  });

  // =========================================================================
  // DIRECT COMPLIANCE TESTS FOR DECIDED RULES (PR #45: WO RULES 18, 19, 20)
  // =========================================================================

  it("WO rule 18: late-after-Complete only when entry was made before device saw Complete", async () => {
    await resetDatabase(pg.pool);
    await pg.pool.query(
      `INSERT INTO assets (id, site_id, name, state) VALUES ('asset-1', 'site-1', 'Pump 1', 'In service')`
    );
    await pg.pool.query(
      `INSERT INTO work_orders (id, site_id, asset_id, title, status, priority, version)
       VALUES ('wo-1', 'site-1', 'asset-1', 'WO 1', 'In progress', 3, 1)`
    );

    const devStale = new OfflineDevice({
      deviceId: "phone-stale",
      siteId: "site-1",
      userId: "tech-bob",
      transport: new FaultInjectingTransport(srv.baseUrl),
    });
    const devFresh = new OfflineDevice({
      deviceId: "phone-fresh",
      siteId: "site-1",
      userId: "tech-carol",
      transport: new FaultInjectingTransport(srv.baseUrl),
    });

    try {
      // Bob pulls v1 before Alice marks Complete
      await devStale.pull();
      await pg.pool.query(
        `UPDATE work_orders
         SET status = 'Complete', completed_by = 'tech-alice', completed_at_version = 2, version = 2
         WHERE id = 'wo-1'`
      );
      // Carol pulls v2 (sees Complete, which stays editable until Closed)
      await devFresh.pull();

      // Bob's entry made before seeing Complete -> late (review_queued)
      devStale.recordTimeLog({
        work_order_id: "wo-1",
        minutes: 20,
        occurred_at: new Date().toISOString(),
      });
      const resStale = await devStale.pushOutbox();
      assert.equal(resStale[0].outcome, "review_queued");
      assert.deepEqual(resStale[0].late_reasons, ["work_order_completed_by_other"]);

      // Carol's entry made after seeing Complete -> normal (applied)
      devFresh.recordTimeLog({
        work_order_id: "wo-1",
        minutes: 15,
        occurred_at: new Date().toISOString(),
      });
      const resFresh = await devFresh.pushOutbox();
      assert.equal(resFresh[0].outcome, "applied");
    } finally {
      devStale.closeAndCleanup();
      devFresh.closeAndCleanup();
    }
  });

  it("WO rule 18 guest exception: expired guest counts and meter readings are held until accepted", async () => {
    await resetDatabase(pg.pool);
    await pg.pool.query(
      `INSERT INTO assets (id, site_id, name, state) VALUES ('asset-1', 'site-1', 'Pump 1', 'In service')`
    );
    await pg.pool.query(
      `INSERT INTO parts_bins (id, site_id, part_id, bin_code, on_hand, version)
       VALUES ('bin-1', 'site-1', 'part-1', 'B-1', 50, 1)`
    );
    await pg.pool.query(
      `INSERT INTO guest_access (user_id, expires_at, revoked)
       VALUES ('guest-1', NOW() - INTERVAL '1 day', FALSE)`
    );

    const devGuest = new OfflineDevice({
      deviceId: "phone-guest",
      siteId: "site-1",
      userId: "guest-1",
      transport: new FaultInjectingTransport(srv.baseUrl),
    });

    try {
      devGuest.recordPartMovement({
        bin_id: "bin-1",
        work_order_id: null,
        asset_id: null,
        kind: "cycle_count",
        quantity: 0,
        occurred_at: new Date().toISOString(),
      });
      devGuest.recordMeterReading({
        asset_id: "asset-1",
        meter_id: "hours-1",
        value: 9999,
        occurred_at: new Date().toISOString(),
      });
      const receipts = await devGuest.pushOutbox();
      assert.equal(receipts.length, 2);
      assert.equal(receipts[0].outcome, "review_queued");
      assert.equal(receipts[0].physical_fact_applied, false);
      assert.equal(receipts[1].outcome, "review_queued");
      assert.equal(receipts[1].physical_fact_applied, false);

      // Live stock remains 50 and meter_readings remains 0 while held
      const binBefore = (
        await pg.pool.query<{ on_hand: number }>(
          `SELECT on_hand FROM parts_bins WHERE id = 'bin-1'`
        )
      ).rows[0].on_hand;
      assert.equal(binBefore, 50);
      const mrBefore = Number(
        (await pg.pool.query<{ c: string }>(`SELECT COUNT(*) AS c FROM meter_readings`))
          .rows[0].c
      );
      assert.equal(mrBefore, 0);

      // Supervisor accepts the held count -> stock now updates to 0
      await postJson(
        `${srv.baseUrl}/sync/review-queue/${receipts[0].review_item_id}/decide`,
        { decision: "accept", actor_user_id: "sup-1" }
      );
      const binAfter = (
        await pg.pool.query<{ on_hand: number }>(
          `SELECT on_hand FROM parts_bins WHERE id = 'bin-1'`
        )
      ).rows[0].on_hand;
      assert.equal(binAfter, 0);
    } finally {
      devGuest.closeAndCleanup();
    }
  });

  it("WO rule 18: rejected late count is reversed by adjustment and rejected reading is voided (neither deleted)", async () => {
    await resetDatabase(pg.pool);
    await pg.pool.query(
      `INSERT INTO assets (id, site_id, name, state) VALUES ('asset-ret', 'site-1', 'Old Pump', 'Retired')`
    );
    await pg.pool.query(
      `INSERT INTO parts_bins (id, site_id, part_id, bin_code, on_hand, version)
       VALUES ('bin-1', 'site-1', 'part-1', 'B-1', 20, 1)`
    );

    const dev = new OfflineDevice({
      deviceId: "phone-late-rev",
      siteId: "site-1",
      userId: "tech-1",
      transport: new FaultInjectingTransport(srv.baseUrl),
    });

    try {
      // Late cycle count on Retired asset (applied on arrival: 20 -> 14, delta = -6)
      dev.recordPartMovement({
        bin_id: "bin-1",
        work_order_id: null,
        asset_id: "asset-ret",
        kind: "cycle_count",
        quantity: 14,
        occurred_at: new Date().toISOString(),
      });
      // Late meter reading on Retired asset (applied on arrival)
      dev.recordMeterReading({
        asset_id: "asset-ret",
        meter_id: "hours-ret",
        value: 8888,
        occurred_at: new Date().toISOString(),
      });
      const receipts = await dev.pushOutbox();
      assert.equal(receipts[0].physical_fact_applied, true);
      assert.equal(receipts[1].physical_fact_applied, true);

      const onHandApplied = (
        await pg.pool.query<{ on_hand: number }>(
          `SELECT on_hand FROM parts_bins WHERE id = 'bin-1'`
        )
      ).rows[0].on_hand;
      assert.equal(onHandApplied, 14);

      // Supervisor rejects the late count -> reversed by +6 adjustment, original count row preserved
      await postJson(
        `${srv.baseUrl}/sync/review-queue/${receipts[0].review_item_id}/decide`,
        {
          decision: "reject",
          reason: "Miscounted wrong shelf",
          actor_user_id: "sup-1",
        }
      );
      const onHandReversed = (
        await pg.pool.query<{ on_hand: number }>(
          `SELECT on_hand FROM parts_bins WHERE id = 'bin-1'`
        )
      ).rows[0].on_hand;
      assert.equal(onHandReversed, 20);
      const movements = (
        await pg.pool.query<{ kind: string; applied_delta: number; reason: string | null }>(
          `SELECT kind, applied_delta, reason FROM part_movements WHERE bin_id = 'bin-1' ORDER BY created_at ASC`
        )
      ).rows;
      assert.equal(movements.length, 2, "Original count must be kept, not deleted");
      assert.equal(movements[0].kind, "cycle_count");
      assert.equal(movements[1].kind, "adjustment");
      assert.equal(movements[1].applied_delta, 6);
      assert.equal(movements[1].reason, "Miscounted wrong shelf");

      // Supervisor rejects the late meter reading -> marked voided, not deleted
      await postJson(
        `${srv.baseUrl}/sync/review-queue/${receipts[1].review_item_id}/decide`,
        {
          decision: "reject",
          reason: "Typo on retired asset",
          actor_user_id: "sup-1",
        }
      );
      const mrRows = (
        await pg.pool.query<{ voided: boolean; void_reason: string | null }>(
          `SELECT voided, void_reason FROM meter_readings WHERE asset_id = 'asset-ret'`
        )
      ).rows;
      assert.equal(mrRows.length, 1, "Rejected meter reading must be kept, not deleted");
      assert.equal(mrRows[0].voided, true);
      assert.equal(mrRows[0].void_reason, "Typo on retired asset");
    } finally {
      dev.closeAndCleanup();
    }
  });

  it("WO rule 18: late count replays later movements and flags recount when within 5 minutes", async () => {
    await resetDatabase(pg.pool);
    await pg.pool.query(
      `INSERT INTO parts_bins (id, site_id, part_id, bin_code, on_hand, version)
       VALUES
         ('bin-far', 'site-1', 'part-1', 'B-1', 10, 1),
         ('bin-close', 'site-1', 'part-2', 'B-2', 10, 1)`
    );

    const devOnline = new OfflineDevice({
      deviceId: "phone-online",
      siteId: "site-1",
      userId: "tech-b",
      transport: new FaultInjectingTransport(srv.baseUrl),
    });
    const devLate = new OfflineDevice({
      deviceId: "phone-late",
      siteId: "site-1",
      userId: "storekeeper-a",
      transport: new FaultInjectingTransport(srv.baseUrl),
    });

    try {
      // bin-far: 10:30 issue of 3, then late 10:00 count of 8 (30 min apart -> replay 8 - 3 = 5, NO recount flag)
      devOnline.recordPartMovement({
        bin_id: "bin-far",
        work_order_id: null,
        asset_id: null,
        kind: "issue",
        quantity: 3,
        occurred_at: "2026-12-02T10:30:00.000Z",
      });
      // bin-close: 10:03 issue of 2, then late 10:00 count of 8 (3 min apart <= 5 min -> replay 8 - 2 = 6, AND flag recount!)
      devOnline.recordPartMovement({
        bin_id: "bin-close",
        work_order_id: null,
        asset_id: null,
        kind: "issue",
        quantity: 2,
        occurred_at: "2026-12-02T10:03:00.000Z",
      });
      await devOnline.pushOutbox();

      devLate.recordPartMovement({
        bin_id: "bin-far",
        work_order_id: null,
        asset_id: null,
        kind: "cycle_count",
        quantity: 8,
        occurred_at: "2026-12-02T10:00:00.000Z",
      });
      devLate.recordPartMovement({
        bin_id: "bin-close",
        work_order_id: null,
        asset_id: null,
        kind: "cycle_count",
        quantity: 8,
        occurred_at: "2026-12-02T10:00:00.000Z",
      });
      const res = await devLate.pushOutbox();
      assert.equal(res[0].recount_flagged, false);
      assert.equal(res[1].recount_flagged, true);

      const bins = (
        await pg.pool.query<{ id: string; on_hand: number; needs_recount: boolean }>(
          `SELECT id, on_hand, needs_recount FROM parts_bins ORDER BY id ASC`
        )
      ).rows;
      const binFar = bins.find((b) => b.id === "bin-far")!;
      const binClose = bins.find((b) => b.id === "bin-close")!;
      assert.equal(binFar.on_hand, 5);
      assert.equal(binFar.needs_recount, false);
      assert.equal(binClose.on_hand, 6);
      assert.equal(binClose.needs_recount, true);
    } finally {
      devOnline.closeAndCleanup();
      devLate.closeAndCleanup();
    }
  });

  it("WO rule 19: field-version conflict detects change-and-change-back (3 -> 1 -> 3 vs offline 3 -> 2)", async () => {
    await resetDatabase(pg.pool);
    await pg.pool.query(
      `INSERT INTO assets (id, site_id, name, state) VALUES ('asset-1', 'site-1', 'Pump 1', 'In service')`
    );
    await pg.pool.query(
      `INSERT INTO work_orders (id, site_id, asset_id, title, status, priority, version, field_versions)
       VALUES ('wo-1', 'site-1', 'asset-1', 'WO 1', 'In progress', 3, 1, '{"priority":1}'::jsonb)`
    );

    const devA = new OfflineDevice({
      deviceId: "phone-a",
      siteId: "site-1",
      userId: "tech-a",
      transport: new FaultInjectingTransport(srv.baseUrl),
    });

    try {
      await devA.pull();
      // Server changes priority 3 -> 1 (v2) then explicitly reverts 1 -> 3 (v3)
      await pg.pool.query(
        `UPDATE work_orders SET priority = 3, version = 3, field_versions = '{"priority":3}'::jsonb WHERE id = 'wo-1'`
      );

      devA.patchWorkOrder("wo-1", { priority: 2 });
      const res = await devA.pushOutbox();
      assert.equal(res[0].outcome, "conflict_open");
      assert.equal(res[0].conflict_ids?.length, 1);

      const wo = (
        await pg.pool.query<{ priority: number }>(
          `SELECT priority FROM work_orders WHERE id = 'wo-1'`
        )
      ).rows[0];
      assert.equal(wo.priority, 3, "Server value must not be silently overwritten");
    } finally {
      devA.closeAndCleanup();
    }
  });

  it("WO rule 20: work order shows Uploading until all media are verified and cannot be Closed before then", async () => {
    await resetDatabase(pg.pool);
    await pg.pool.query(
      `INSERT INTO assets (id, site_id, name, state) VALUES ('asset-1', 'site-1', 'Pump 1', 'In service')`
    );
    await pg.pool.query(
      `INSERT INTO work_orders (id, site_id, asset_id, title, status, priority, version)
       VALUES ('wo-1', 'site-1', 'asset-1', 'WO 1', 'In progress', 3, 1)`
    );

    const dev = new OfflineDevice({
      deviceId: "phone-media",
      siteId: "site-1",
      userId: "tech-1",
      transport: new FaultInjectingTransport(srv.baseUrl),
    });

    try {
      await dev.pull();
      dev.closeOutWorkOrderWithMedia(
        "wo-1",
        { problem: "Leak", cause: "Gasket", remedy: "Replaced" },
        [
          {
            kind: "photo",
            filename: "gasket.jpg",
            bytes: makeDeterministicBytes("gasket", 128 * 1024),
          },
        ]
      );

      // Push structured close-out metadata only; photo has not uploaded yet
      await dev.pushOutbox();
      assert.equal(dev.getWorkOrderSyncState("wo-1"), "uploading");

      // Supervisor attempt to Close while photo is unverified MUST be rejected (HTTP 409)
      await assert.rejects(
        postJson(`${srv.baseUrl}/work-orders/wo-1/close`, {
          actor_user_id: "sup-1",
        }),
        /409.*WO rule 20/
      );

      // Complete resumable media upload & SHA-256 verification
      await dev.uploadPendingMedia();
      assert.equal(dev.getWorkOrderSyncState("wo-1"), "synced");

      // Supervisor can now Close the work order
      const closed = await postJson<WorkOrderRecord>(
        `${srv.baseUrl}/work-orders/wo-1/close`,
        { actor_user_id: "sup-1" }
      );
      assert.equal(closed.status, "Closed");
    } finally {
      dev.closeAndCleanup();
    }
  });
});
