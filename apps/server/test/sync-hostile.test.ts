import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { type Site, updateRecord, withActor } from "@hum/db";
import type { Json, Receipt } from "@hum/sync";
import type { Transport } from "@hum/sync/device";
import { FaultInjectingTransport } from "@hum/sync/testing";
import {
  ADMIN,
  type Device,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// The proof's hostile test (proofs/offline-sync, #15), ported to the
// product's sync layer on the site table. Invented sample data only.

const ADA = "person:ada-tech"; // two phones: one person on two devices counts
const BEN = "person:ben-tech";
const ZONES = [
  "Asia/Tokyo",
  "America/Chicago",
  "Africa/Lagos",
  "Europe/Lisbon",
];
const CURRENCIES = ["USD", "GBP", "JPY", "NGN"];
const SITE_COUNT = 50;

interface HostileDevice {
  name: string;
  device: Device;
  faults: FaultInjectingTransport;
  killNextPush(): void;
  kills: number;
}

describe("hostile offline sync on the site table", () => {
  let h: SyncHarness;
  const sites: Site[] = [];

  before(async () => {
    h = await startSyncHarness();
    for (let i = 1; i <= SITE_COUNT; i++)
      sites.push(
        await h.createSite(`Plant ${String(i).padStart(2, "0")}`, [ADA, BEN]),
      );
  });
  after(() => h.close());

  function hostileDevice(person: string, name: string, seed: number) {
    let killsDue = 0;
    let faults: FaultInjectingTransport | undefined;
    const hd = { name, kills: 0 } as HostileDevice;
    hd.device = h.device(person, name, (http) => {
      faults = new FaultInjectingTransport(http, {}, seed);
      const inner = faults;
      // A force-kill after the server committed but before the phone
      // stored the receipt: the store closes under the running engine.
      const killer: Transport = {
        async push(request) {
          const response = await inner.push(request);
          if (killsDue > 0) {
            killsDue -= 1;
            hd.kills += 1;
            hd.device.store.close();
            throw new Error("force-killed mid-sync");
          }
          return response;
        },
        pull: (request) => inner.pull(request),
      };
      return killer;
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
      hostileDevice(ADA, "phone-a", 101),
      hostileDevice(ADA, "phone-b", 202),
      hostileDevice(BEN, "phone-c", 303),
    ];
    const [a, b, c] = phones as [HostileDevice, HostileDevice, HostileDevice];
    for (const p of phones) assert.equal(await p.device.engine.pull(), true);
    for (const p of phones) p.faults.setProfile({ offline: true });

    const site = (n: number) => sites[n - 1] as Site;
    const range = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) => from + i);

    // While the phones are offline, a planner edits on the server.
    let serverEdits = 0;
    const serverEdit = (n: number, fields: Record<string, string>) =>
      withActor(h.pool, ADMIN, async (tx) => {
        await updateRecord(tx, "site", site(n).id, fields);
        serverEdits += 1;
      });
    for (const n of range(1, 5)) {
      // Changed and changed back: WO rule 19 still counts it.
      await serverEdit(n, { name: `${site(n).name} (planner)` });
      await serverEdit(n, { name: site(n).name });
    }
    for (const n of range(6, 10))
      await serverEdit(n, { name: `${site(n).name} (planner)` });
    for (const n of range(21, 30)) await serverEdit(n, { currency: "USD" });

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
    // Sites 1-10: every phone renames a site the planner renamed: 30 conflicts.
    for (const n of range(1, 10))
      for (const p of phones) {
        act(p, n, { name: `${site(n).name} (${p.name})` });
        expectedConflicts.serverVsPhone += 1;
      }
    // Sites 11-20: all three phones rename the same site: first in wins, 20 conflicts.
    for (const n of range(11, 20)) {
      for (const p of phones)
        act(p, n, { name: `${site(n).name} (${p.name})` });
      expectedConflicts.phoneVsPhone += 2;
    }
    // Sites 21-30: different fields merge cleanly; phone C's currency clashes
    // with the planner's while its name in the same change is written.
    for (const n of range(21, 30)) {
      act(a, n, { time_zone: ZONES[n % ZONES.length] as string });
      act(c, n, { name: `${site(n).name} (phone-c)`, currency: "GBP" });
      expectedConflicts.merged += 1;
    }
    // Sites 31-50: each phone keeps editing its own sites, the same fields
    // again and again: its own queued edits must never conflict.
    for (let k = 1; k <= 21; k++)
      for (const n of range(31, 50)) {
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

    // Signal returns, hostile: 15% 503s, 12% replies lost after commit, and
    // each phone force-killed mid-sync three times.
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

    // Zero lost: every change made on a phone is in sync_change, and each of
    // its fields is either in the record at the version it made or held by
    // a conflict row.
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

    // Every forced conflict surfaces, open, with both values.
    const outcomes: Record<string, number> = {};
    for (const r of changes.rows)
      outcomes[r.outcome] = (outcomes[r.outcome] ?? 0) + 1;
    const conflictsAt = (from: number, to: number) =>
      conflicts.rows.filter((r) =>
        range(from, to).some((n) => site(n).id === r.record_id),
      ).length;
    assert.equal(conflictsAt(1, 10), expectedConflicts.serverVsPhone);
    assert.equal(conflictsAt(11, 20), expectedConflicts.phoneVsPhone);
    assert.equal(conflictsAt(21, 30), expectedConflicts.merged);
    assert.equal(conflictsAt(31, 50), 0, "a phone's own edits never conflict");
    assert.equal(outcomes.merged, expectedConflicts.merged);
    assert.equal(outcomes.refused, undefined);
    for (const r of conflicts.rows) {
      assert.equal(r.status, "open");
      assert.notDeepEqual(r.server_value, r.client_value);
    }

    // No change applied twice: each write is one version and one audit entry.
    const written = (outcomes.applied ?? 0) + (outcomes.merged ?? 0);
    const versions = await h.pool.query<{ total: string; updates: string }>(
      `SELECT sum(version - 1) AS total,
              (SELECT count(*) FROM audit_entry WHERE table_name = 'site' AND action = 'update') AS updates
       FROM site`,
    );
    assert.equal(Number(versions.rows[0]?.total), serverEdits + written);
    assert.equal(Number(versions.rows[0]?.updates), serverEdits + written);

    // All three phones converge on the server's records.
    const serverSites = await h.pool.query<{ row: Record<string, Json> }>(
      "SELECT to_jsonb(s) - 'sync_txid' AS row FROM site s ORDER BY id",
    );
    const snapshot = (p: HostileDevice) =>
      JSON.stringify({
        sites: p.device.store.records("site").map((r) => r.data),
        conflicts: p.device.store.records("sync_conflict").map((r) => r.data),
      });
    assert.equal(snapshot(a), snapshot(b));
    assert.equal(snapshot(b), snapshot(c));
    assert.deepEqual(
      a.device.store.records("site").map((r) => r.data),
      serverSites.rows.map((r) => r.row),
    );

    // Each record shows one of the five states: conflicts need review.
    for (const p of phones) {
      assert.equal(p.device.store.pendingCount(), 0);
      for (const n of range(1, SITE_COUNT))
        assert.equal(
          p.device.store.recordSyncState("site", site(n).id),
          n <= 30 ? "needs_review" : "synced",
        );
    }

    const faults = phones.reduce(
      (sum, p) => ({
        injected_503s: sum.injected_503s + p.faults.stats.injected503s,
        dropped_replies_after_commit:
          sum.dropped_replies_after_commit + p.faults.stats.droppedReplies,
        replayed_receipts:
          sum.replayed_receipts +
          p.device.store.outbox().filter((e) => e.receipt?.replayed).length,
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
          own_edit_conflicts: conflictsAt(31, 50),
          writes_vs_versions: `${written + serverEdits}/${versions.rows[0]?.total}`,
          phones_converged:
            snapshot(a) === snapshot(b) && snapshot(b) === snapshot(c),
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
