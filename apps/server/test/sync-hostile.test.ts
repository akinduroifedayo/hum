import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { createRecord, type Site, updateRecord, withActor } from "@hum/db";
import type { Json, Receipt } from "@hum/sync";
import type { Transport } from "@hum/sync/device";
import { FaultInjectingTransport } from "@hum/sync/testing";
import {
  conflictsHeld,
  type Device,
  type SyncHarness,
  startSyncHarness,
  WRITABLE_SITES,
} from "./sync-harness.ts";

const ZONES = [
  "Asia/Tokyo",
  "America/Chicago",
  "Africa/Lagos",
  "Europe/Lisbon",
];
const CURRENCIES = ["USD", "GBP", "JPY", "NGN"];
const SITE_COUNT = 50;
const SERVER_EDITED_BACK = [1, 5] as const;
const SERVER_EDITED = [6, 10] as const;
const SERVER_VS_PHONE = [1, 10] as const;
const PHONE_VS_PHONE = [11, 20] as const;
const MERGED = [21, 30] as const;
const OWN_EDITS = [31, 50] as const;

interface HostileDevice {
  name: string;
  device: Device;
  faults: FaultInjectingTransport;
  killNextPush(): void;
  kills: number;
  replayedReceipts: number;
}

describe("hostile offline sync on the site table", () => {
  let h: SyncHarness;
  let ADA: string;
  let BEN: string;
  const sites: Site[] = [];
  let meterId: string;
  let meterSite: string;

  before(async () => {
    h = await startSyncHarness({ registry: WRITABLE_SITES });
    ADA = await h.person("Ada Tech");
    BEN = await h.person("Ben Tech");
    meterSite = (await h.createSite("Dial works", [ADA, BEN], ["Technician"]))
      .id;
    meterId = await withActor(h.pool, h.admin, async (tx) => {
      const loc = await createRecord(tx, "location", {
        site_id: meterSite,
        name: "Finishing",
      });
      const asset = await createRecord(tx, "asset", {
        site_id: meterSite,
        location_id: loc.id,
        name: "Press",
      });
      return (
        await createRecord(tx, "meter", {
          site_id: meterSite,
          asset_id: asset.id,
          name: "Strokes",
          kind: "counter",
          unit: "cycles",
        })
      ).id;
    });
    for (let i = 1; i <= SITE_COUNT; i++)
      sites.push(
        await h.createSite(`Plant ${String(i).padStart(2, "0")}`, [ADA, BEN]),
      );
  });
  after(() => h.close());

  async function hostileDevice(person: string, name: string, seed: number) {
    let killsDue = 0;
    let faults: FaultInjectingTransport | undefined;
    const hd = { name, kills: 0, replayedReceipts: 0 } as HostileDevice;
    hd.device = await h.device(person, name, (http) => {
      faults = new FaultInjectingTransport(http, {}, seed);
      const inner = faults;
      const killAfterCommitBeforeReceipt: Transport = {
        async push(request) {
          const response = await inner.push(request);
          if (killsDue > 0) {
            killsDue -= 1;
            hd.kills += 1;
            hd.device.store.close();
            throw new Error("force-killed mid-sync");
          }
          hd.replayedReceipts += response.receipts.filter(
            (r) => r.replayed,
          ).length;
          return response;
        },
        pull: (request) => inner.pull(request),
      };
      return killAfterCommitBeforeReceipt;
    });
    assert.ok(faults);
    hd.faults = faults;
    hd.killNextPush = () => {
      killsDue += 1;
    };
    return hd;
  }

  it("500 offline actions on three phones through 503s, dropped replies and force-kills lose nothing", async () => {
    const started = Date.now();
    const role = await h.appPool.query<{ rolsuper: boolean }>(
      "SELECT rolsuper FROM pg_roles WHERE rolname = current_user",
    );
    assert.equal(
      role.rows[0]?.rolsuper,
      false,
      "sync server must not be a superuser",
    );

    const phones = [
      await hostileDevice(ADA, "phone-a", 101),
      await hostileDevice(ADA, "phone-b", 202),
      await hostileDevice(BEN, "phone-c", 303),
    ];
    const [a, b, c] = phones as [HostileDevice, HostileDevice, HostileDevice];
    for (const p of phones) assert.equal(await p.device.engine.pull(), true);
    for (const p of phones) p.faults.setProfile({ offline: true });

    const site = (n: number) => sites[n - 1] as Site;
    const range = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) => from + i);

    let serverEdits = 0;
    const serverEdit = (n: number, fields: Record<string, string>) =>
      withActor(h.pool, h.admin, async (tx) => {
        await updateRecord(tx, "site", site(n).id, fields);
        serverEdits += 1;
      });
    for (const n of range(...SERVER_EDITED_BACK)) {
      await serverEdit(n, { name: `${site(n).name} (planner)` });
      await serverEdit(n, { name: site(n).name });
    }
    for (const n of range(...SERVER_EDITED))
      await serverEdit(n, { name: `${site(n).name} (planner)` });
    for (const n of range(...MERGED)) await serverEdit(n, { currency: "USD" });

    const made: string[] = [];
    let offlineKills = 0;
    const act = (p: HostileDevice, n: number, fields: Record<string, Json>) => {
      made.push(p.device.store.update("site", site(n).id, fields));
      if (made.length % 50 === 0) {
        p.device.restart();
        offlineKills += 1;
      }
    };

    const expectedConflicts = { serverVsPhone: 0, phoneVsPhone: 0, merged: 0 };
    for (const n of range(...SERVER_VS_PHONE))
      for (const p of phones) {
        act(p, n, { name: `${site(n).name} (${p.name})` });
        expectedConflicts.serverVsPhone += 1;
      }
    for (const n of range(...PHONE_VS_PHONE)) {
      for (const p of phones)
        act(p, n, { name: `${site(n).name} (${p.name})` });
      expectedConflicts.phoneVsPhone += 2;
    }
    for (const n of range(...MERGED)) {
      act(a, n, { time_zone: ZONES[n % ZONES.length] as string });
      act(c, n, { name: `${site(n).name} (phone-c)`, currency: "GBP" });
      expectedConflicts.merged += 1;
    }
    for (let k = 1; k <= 21; k++)
      for (const n of range(...OWN_EDITS)) {
        if (k === 21 && n >= 48) {
          const phone = phones[n - 48] as HostileDevice;
          const entry = phone.device.store.create("meter_reading", meterSite, {
            meter_id: meterId,
            value: n,
            source: "scanned",
            recorded_at: new Date().toISOString(),
          });
          made.push(entry.change_id);
          if (made.length % 50 === 0) {
            phone.device.restart();
            offlineKills++;
          }
          continue;
        }
        const owner = phones[n % 3] as HostileDevice;
        const field = (["name", "time_zone", "currency"] as const)[k % 3];
        const round = Math.floor(k / 3);
        act(owner, n, {
          [field as string]:
            field === "name"
              ? `${site(n).name} rev ${k}`
              : field === "time_zone"
                ? (ZONES[round % ZONES.length] as string)
                : (CURRENCIES[round % CURRENCIES.length] as string),
        });
      }

    assert.equal(
      made.length,
      500,
      "the workload makes exactly 500 offline actions",
    );
    assert.equal(
      phones.reduce((sum, p) => sum + p.device.store.pendingCount(), 0),
      500,
      "every action is saved on its phone before any signal",
    );
    for (const p of phones)
      for (const r of p.device.store.records("site"))
        assert.ok(
          ["saved_on_device", "synced"].includes(
            p.device.store.recordSyncState("site", r.id) ?? "",
          ),
        );

    for (const p of phones)
      p.faults.setProfile({
        offline: false,
        serverErrorRate: 0.15,
        dropReplyRate: 0.12,
      });
    let hostileRounds = 0;
    for (
      let round = 0;
      round < 100 && phones.some((p) => p.device.store.pendingCount() > 0);
      round++, hostileRounds++
    ) {
      if (round === 0 || round === 2 || round === 4)
        for (const p of phones) p.killNextPush();
      await Promise.all(
        phones.map(async (p) => {
          await p.device.engine.push().catch(() => p.device.restart());
          await p.device.engine.pull();
        }),
      );
    }
    for (const p of phones)
      p.faults.setProfile({ serverErrorRate: 0, dropReplyRate: 0 });
    for (const p of phones) await p.device.engine.syncUntilDrained();
    for (const p of phones) assert.equal(await p.device.engine.pull(), true);

    const changes = await h.pool.query<{
      change_id: string;
      record_id: string;
      outcome: Receipt["outcome"];
      response: Receipt;
      payload: { fields: Record<string, Json> };
    }>(
      "SELECT change_id, record_id, outcome, response, payload FROM sync_change",
    );
    const byId = new Map(changes.rows.map((r) => [r.change_id, r]));
    assert.equal(changes.rows.length, 500);
    assert.deepEqual([...byId.keys()].sort(), [...made].sort());

    const conflicts = await h.pool.query<{
      change_id: string;
      record_id: string;
      field: string;
      client_value: Json;
      server_value: Json;
      status: string;
    }>(
      "SELECT change_id, record_id, field, client_value, server_value, status FROM sync_conflict",
    );
    const conflictOf = new Map(
      conflicts.rows.map((r) => [`${r.change_id}/${r.field}`, r]),
    );
    const audit = await h.pool.query<{
      record_id: string;
      version: number;
      after_value: Record<string, Json>;
    }>(
      `SELECT record_id, (after_value ->> 'version')::int AS version, after_value
       FROM audit_entry WHERE table_name = 'site'`,
    );
    const meterWrites = changes.rows.filter(
      (r) => r.payload.fields.meter_id === meterId,
    ).length;
    assert.equal(meterWrites, 3);
    const versionOf = new Map(
      audit.rows.map((r) => [`${r.record_id}/${r.version}`, r.after_value]),
    );

    let lost = 0;
    for (const id of made) {
      const change = byId.get(id);
      if (!change) {
        lost += 1;
        continue;
      }
      if (change.payload.fields.meter_id === meterId) {
        const kept = await h.pool.query(
          "SELECT value,source,recorded_at FROM meter_reading WHERE site_id=$1 AND meter_id=$2 AND id=$3",
          [meterSite, meterId, change.record_id],
        );
        assert.equal(kept.rowCount, 1);
        assert.equal(kept.rows[0].value, change.payload.fields.value);
        assert.equal(kept.rows[0].source, change.payload.fields.source);
        assert.equal(
          kept.rows[0].recorded_at.toISOString(),
          change.payload.fields.recorded_at,
        );
        assert.equal(change.response.outcome, "applied");
        assert.ok(
          !conflicts.rows.some((c) => c.record_id === change.record_id),
        );
        continue;
      }
      const receipt = change.response;
      for (const [field, value] of Object.entries(change.payload.fields)) {
        const conflict = conflictOf.get(`${id}/${field}`);
        const written =
          receipt.outcome !== "refused" &&
          versionOf.get(`${change.record_id}/${receipt.record_version}`)?.[
            field
          ];
        const kept =
          (conflict && isDeepStrictEqual(conflict.client_value, value)) ||
          isDeepStrictEqual(written, value);
        if (!kept) lost += 1;
      }
    }
    assert.equal(lost, 0, "no change and no field value is lost");

    const outcomes: Record<string, number> = {};
    for (const r of changes.rows)
      outcomes[r.outcome] = (outcomes[r.outcome] ?? 0) + 1;
    const conflictsAt = (from: number, to: number) =>
      conflicts.rows.filter((r) =>
        range(from, to).some((n) => site(n).id === r.record_id),
      ).length;
    assert.equal(
      conflictsAt(...SERVER_VS_PHONE),
      expectedConflicts.serverVsPhone,
    );
    assert.equal(
      conflictsAt(...PHONE_VS_PHONE),
      expectedConflicts.phoneVsPhone,
    );
    assert.equal(conflictsAt(...MERGED), expectedConflicts.merged);
    assert.equal(
      conflictsAt(...OWN_EDITS),
      0,
      "a phone's own edits never conflict",
    );
    assert.equal(outcomes.merged, expectedConflicts.merged);
    assert.equal(outcomes.refused, undefined);
    for (const r of conflicts.rows) {
      assert.equal(r.status, "open");
      assert.notDeepEqual(r.server_value, r.client_value);
    }

    const written = (outcomes.applied ?? 0) + (outcomes.merged ?? 0);
    const versions = await h.pool.query<{ total: string; updates: string }>(
      `SELECT sum(version - 1) AS total,
              (SELECT count(*) FROM audit_entry WHERE table_name = 'site' AND action = 'update') AS updates
       FROM site`,
    );
    assert.equal(
      Number(versions.rows[0]?.total),
      serverEdits + written - meterWrites,
    );
    assert.equal(
      Number(versions.rows[0]?.updates),
      serverEdits + written - meterWrites,
    );

    const serverSites = await h.pool.query<{ row: Record<string, Json> }>(
      "SELECT to_jsonb(s) - 'sync_txid' AS row FROM site s WHERE id = ANY ($1) ORDER BY id",
      [[...sites.map((x) => x.id), meterSite]],
    );
    const snapshot = (p: HostileDevice) =>
      JSON.stringify({
        readings: p.device.store.records("meter_reading").map((r) => r.data),
        sites: p.device.store.records("site").map((r) => r.data),
        conflicts: conflictsHeld(p.device.store).markers,
      });
    assert.equal(snapshot(a), snapshot(b));
    assert.equal(snapshot(b), snapshot(c));
    for (const p of phones)
      assert.deepEqual(
        conflictsHeld(p.device.store).detailed,
        [],
        `${p.name} has Viewer access and holds only review markers`,
      );
    assert.deepEqual(
      a.device.store.records("site").map((r) => r.data),
      serverSites.rows.map((r) => r.row),
    );

    for (const p of phones) {
      assert.equal(p.device.store.pendingCount(), 0);
      assert.deepEqual(
        p.device.store
          .outbox()
          .filter((e) => e.receipt?.outcome !== "refused")
          .map((e) => e.change.change_id),
        [],
        "only refused changes stay on a phone once the server's copy is pulled",
      );
      assert.ok(
        p.device.store.outbox().length <= (outcomes.refused ?? 0),
        "a phone's outbox is no bigger than its refused changes",
      );
      for (const n of range(1, SITE_COUNT))
        assert.equal(
          p.device.store.recordSyncState("site", site(n).id),
          n < OWN_EDITS[0] ? "needs_review" : "synced",
        );
    }

    const faults = phones.reduce(
      (sum, p) => ({
        injected_503s: sum.injected_503s + p.faults.stats.injected503s,
        dropped_replies_after_commit:
          sum.dropped_replies_after_commit + p.faults.stats.droppedReplies,
        replayed_receipts: sum.replayed_receipts + p.replayedReceipts,
        force_kills_mid_sync: sum.force_kills_mid_sync + p.kills,
      }),
      {
        injected_503s: 0,
        dropped_replies_after_commit: 0,
        replayed_receipts: 0,
        force_kills_mid_sync: 0,
      },
    );
    assert.ok(faults.injected_503s > 0, "503s were injected");
    assert.ok(faults.dropped_replies_after_commit > 0, "replies were dropped");
    assert.equal(faults.force_kills_mid_sync, 9);
    assert.ok(
      faults.replayed_receipts >= faults.dropped_replies_after_commit,
      "every lost reply was answered from the stored receipt on retry",
    );

    console.log(
      JSON.stringify(
        {
          test: "#63 hostile offline sync (product layer, site table)",
          offline_actions: made.length,
          stored_in_sync_change: changes.rows.length,
          lost: lost,
          outcomes,
          open_conflicts_surfaced: `${conflicts.rows.length}/${
            expectedConflicts.serverVsPhone +
            expectedConflicts.phoneVsPhone +
            expectedConflicts.merged
          }`,
          own_edit_conflicts: conflictsAt(...OWN_EDITS),
          writes_vs_versions: `${written + serverEdits - meterWrites}/${versions.rows[0]?.total}`,
          phones_converged:
            snapshot(a) === snapshot(b) && snapshot(b) === snapshot(c),
          outbox_after_sync: phones.map((p) => p.device.store.outbox().length),
          hostile_faults: { ...faults, force_kills_offline: offlineKills },
          hostile_rounds: hostileRounds,
          duration_ms: Date.now() - started,
        },
        null,
        2,
      ),
    );
  });
});
