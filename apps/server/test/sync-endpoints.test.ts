import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { removeRecord, type Site, updateRecord, withActor } from "@hum/db";
import {
  type Change,
  type Json,
  type PushResponse,
  type Receipt,
  SYNC_REGISTRY,
  type SyncedTable,
} from "@hum/sync";
import { FaultInjectingTransport } from "@hum/sync/testing";
import { createApp } from "../src/app.ts";
import {
  ADMIN,
  count,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// Invented sample data only.
const ADA = "person:ada-tech";
const BEN = "person:ben-tech";

// A second, site-scoped table registered only in this test, to show the
// layer is the same for every record: create, update and remove included.
const PROBE: SyncedTable = {
  table: "sync_probe",
  scope: "site_id",
  ops: ["create", "update", "remove"],
  writable: ["label"],
};

function siteChange(
  site: Site,
  fields: Record<string, Json>,
  base: Record<string, number> = {},
): Change {
  return {
    change_id: randomUUID(),
    table: "site",
    record_id: site.id,
    site_id: site.id,
    op: "update",
    fields,
    base,
    made_at: new Date().toISOString(),
  };
}

describe("sync endpoints", () => {
  let h: SyncHarness;

  before(async () => {
    h = await startSyncHarness({
      registry: [...SYNC_REGISTRY, PROBE],
      pageSize: 3,
    });
    await h.pool.query(`
      CREATE TABLE sync_probe (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        site_id uuid NOT NULL REFERENCES site (id),
        label text NOT NULL CHECK (length(label) > 0),
        version integer NOT NULL DEFAULT 1,
        field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
        sync_seq bigint NOT NULL DEFAULT 0,
        sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
        deleted_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        created_by text NOT NULL DEFAULT '',
        updated_at timestamptz NOT NULL DEFAULT now(),
        updated_by text NOT NULL DEFAULT '');
      SELECT hum_attach_record_table('sync_probe');
    `);
  });
  after(() => h.close());

  async function push(
    person: string,
    device: string,
    changes: Change[],
  ): Promise<Receipt[]> {
    const res = await h.app.request("/api/sync/push", {
      method: "POST",
      headers: {
        ...h.headers(person, device),
        "content-type": "application/json",
      },
      body: JSON.stringify({ changes }),
    });
    assert.equal(res.status, 200, await res.clone().text());
    return ((await res.json()) as PushResponse).receipts;
  }

  async function siteRow(id: string) {
    const res = await h.pool.query<Site>("SELECT * FROM site WHERE id = $1", [
      id,
    ]);
    const row = res.rows[0];
    assert.ok(row);
    return row;
  }

  async function conflictsOn(recordId: string) {
    const res = await h.pool.query(
      "SELECT * FROM sync_conflict WHERE record_id = $1 ORDER BY created_at",
      [recordId],
    );
    return res.rows;
  }

  describe("placeholder identity (PLACEHOLDER, #64 removes)", () => {
    it("answers 401 when the server has no identity check", async () => {
      const app = createApp({
        checkDatabase: async () => ({ version: "test" }),
        sync: h.sync,
      });
      for (const path of ["/api/sync/push", "/api/sync/pull"]) {
        const res = await app.request(path, {
          method: "POST",
          headers: {
            ...h.headers(ADA, "phone-1"),
            "content-type": "application/json",
          },
          body: "{}",
        });
        assert.equal(res.status, 401);
      }
    });

    it("answers 401 without the placeholder headers", async () => {
      const res = await h.app.request("/api/sync/pull", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cursors: {} }),
      });
      assert.equal(res.status, 401);
    });

    it("answers 400 for a push that isn't one", async () => {
      const res = await h.app.request("/api/sync/push", {
        method: "POST",
        headers: {
          ...h.headers(ADA, "phone-1"),
          "content-type": "application/json",
        },
        body: JSON.stringify({ changes: [{ op: "upsert" }] }),
      });
      assert.equal(res.status, 400);
    });
  });

  it("the sync server connects as a role that is not a superuser", async () => {
    const res = await h.appPool.query<{ rolsuper: boolean }>(
      "SELECT rolsuper FROM pg_roles WHERE rolname = current_user",
    );
    assert.equal(res.rows[0]?.rolsuper, false);
  });

  describe("sending is safe to repeat", () => {
    it("a change sent twice is applied once", async () => {
      const site = await h.createSite("Twice Plant", [ADA]);
      const change = siteChange(site, { name: "Twice Plant A" });
      const [first] = await push(ADA, "phone-1", [change]);
      const [second] = await push(ADA, "phone-1", [change]);
      assert.equal(first?.outcome, "applied");
      assert.equal(first?.replayed, undefined);
      assert.deepEqual(second, { ...first, replayed: true });
      assert.equal((await siteRow(site.id)).version, 2);
      assert.equal(
        await count(
          h.pool,
          "SELECT count(*) AS n FROM sync_change WHERE change_id = $1",
          [change.change_id],
        ),
        1,
      );
    });

    it("two concurrent pushes of the same change apply it once", async () => {
      const site = await h.createSite("Race Plant", [ADA]);
      const change = siteChange(site, { name: "Race Plant A" });
      const results = await Promise.all([
        push(ADA, "phone-1", [change]),
        push(ADA, "phone-1", [change]),
      ]);
      const receipts = results.flat();
      assert.deepEqual(
        receipts.map((r) => r.outcome),
        ["applied", "applied"],
      );
      assert.equal(receipts.filter((r) => r.replayed).length, 1);
      assert.equal((await siteRow(site.id)).version, 2);
      assert.equal(
        await count(
          h.pool,
          "SELECT count(*) AS n FROM audit_entry WHERE record_id = $1 AND action = 'update'",
          [site.id],
        ),
        1,
      );
    });

    it("a change whose reply was dropped is sent again and applied once", async () => {
      const site = await h.createSite("Dropped Plant", [ADA]);
      let faults: FaultInjectingTransport | undefined;
      const phone = h.device(ADA, "phone-drop", (t) => {
        faults = new FaultInjectingTransport(t, { dropReplyRate: 1 });
        return faults;
      });
      assert.equal(await phone.engine.pull(), true);
      phone.store.update("site", site.id, { name: "Dropped Plant A" });

      assert.equal(await phone.engine.push(), false);
      assert.equal(faults?.stats.droppedReplies, 1);
      assert.equal(phone.store.recordSyncState("site", site.id), "queued");
      assert.equal((await siteRow(site.id)).name, "Dropped Plant A");

      faults?.setProfile({ dropReplyRate: 0 });
      assert.equal(await phone.engine.push(), true);
      assert.equal(phone.store.outbox()[0]?.receipt?.replayed, true);
      assert.equal(phone.store.recordSyncState("site", site.id), "synced");
      assert.equal((await siteRow(site.id)).version, 2);
    });
  });

  describe("clashing edits (WO rule 19)", () => {
    it("two devices changing a field to different values open a conflict that keeps both", async () => {
      const site = await h.createSite("Clash Plant", [ADA, BEN]);
      const ada = h.device(ADA, "phone-clash-a");
      const ben = h.device(BEN, "phone-clash-b");
      await ada.engine.pull();
      await ben.engine.pull();
      ada.store.update("site", site.id, { name: "Clash Plant (Ada)" });
      ben.store.update("site", site.id, { name: "Clash Plant (Ben)" });

      await ada.engine.syncUntilDrained();
      await ben.engine.syncUntilDrained();

      assert.equal((await siteRow(site.id)).name, "Clash Plant (Ada)");
      const [conflict, ...rest] = await conflictsOn(site.id);
      assert.equal(rest.length, 0);
      assert.equal(conflict.status, "open");
      assert.equal(conflict.route, "conflict_inbox");
      assert.equal(conflict.field, "name");
      assert.equal(conflict.base_value, "Clash Plant");
      assert.equal(conflict.server_value, "Clash Plant (Ada)");
      assert.equal(conflict.client_value, "Clash Plant (Ben)");
      assert.equal(conflict.server_updated_by, ADA);
      assert.equal(conflict.client_person_id, BEN);
      assert.equal(conflict.client_device_id, "phone-clash-b");

      await ada.engine.pull();
      for (const phone of [ada, ben]) {
        assert.equal(
          phone.store.recordSyncState("site", site.id),
          "needs_review",
        );
        assert.equal(
          phone.store.record("site", site.id)?.data.name,
          "Clash Plant (Ada)",
        );
      }
    });

    it("one person on two devices counts", async () => {
      const site = await h.createSite("Two Phones Plant", [ADA]);
      const first = h.device(ADA, "phone-two-1");
      const second = h.device(ADA, "phone-two-2");
      await first.engine.pull();
      await second.engine.pull();
      first.store.update("site", site.id, { currency: "USD" });
      second.store.update("site", site.id, { currency: "GBP" });
      await first.engine.syncUntilDrained();
      await second.engine.syncUntilDrained();

      assert.equal((await siteRow(site.id)).currency, "USD");
      const conflicts = await conflictsOn(site.id);
      assert.deepEqual(
        conflicts.map((c) => [
          c.field,
          c.server_value,
          c.client_value,
          c.client_person_id,
        ]),
        [["currency", "USD", "GBP", ADA]],
      );
    });

    it("a field changed and changed back still counts", async () => {
      const site = await h.createSite("Back Plant", [ADA]);
      const phone = h.device(ADA, "phone-back");
      await phone.engine.pull();
      phone.store.update("site", site.id, { name: "Back Plant (offline)" });
      await withActor(h.pool, ADMIN, async (tx) => {
        await updateRecord(tx, "site", site.id, {
          name: "Back Plant (renamed)",
        });
      });
      await withActor(h.pool, ADMIN, async (tx) => {
        await updateRecord(tx, "site", site.id, { name: "Back Plant" });
      });

      await phone.engine.syncUntilDrained();

      assert.equal((await siteRow(site.id)).name, "Back Plant");
      const conflicts = await conflictsOn(site.id);
      assert.deepEqual(
        conflicts.map((c) => [c.server_value, c.client_value, c.base_value]),
        [["Back Plant", "Back Plant (offline)", "Back Plant"]],
      );
      assert.equal(
        phone.store.recordSyncState("site", site.id),
        "needs_review",
      );
    });

    it("different fields of the same record merge with no conflict", async () => {
      const site = await h.createSite("Merge Plant", [ADA, BEN]);
      const ada = h.device(ADA, "phone-merge-a");
      const ben = h.device(BEN, "phone-merge-b");
      await ada.engine.pull();
      await ben.engine.pull();
      ada.store.update("site", site.id, { name: "Merge Plant North" });
      ben.store.update("site", site.id, { time_zone: "Asia/Tokyo" });
      await ada.engine.syncUntilDrained();
      await ben.engine.syncUntilDrained();
      await ada.engine.pull();

      const row = await siteRow(site.id);
      assert.equal(row.name, "Merge Plant North");
      assert.equal(row.time_zone, "Asia/Tokyo");
      assert.deepEqual(await conflictsOn(site.id), []);
      for (const phone of [ada, ben]) {
        assert.equal(phone.store.recordSyncState("site", site.id), "synced");
        assert.equal(
          phone.store.record("site", site.id)?.data.time_zone,
          "Asia/Tokyo",
        );
      }
    });

    it("a device's own second queued edit to a field does not conflict with its first", async () => {
      const site = await h.createSite("Own Plant", [ADA]);
      const phone = h.device(ADA, "phone-own");
      await phone.engine.pull();
      phone.store.update("site", site.id, { name: "Own Plant 1" });
      phone.store.update("site", site.id, { name: "Own Plant 2" });
      phone.store.update("site", site.id, {
        name: "Own Plant 3",
        currency: "CHF",
      });
      assert.equal(
        phone.store.recordSyncState("site", site.id),
        "saved_on_device",
      );

      await phone.engine.syncUntilDrained();

      const row = await siteRow(site.id);
      assert.equal(row.name, "Own Plant 3");
      assert.equal(row.currency, "CHF");
      assert.equal(row.version, 4);
      assert.deepEqual(await conflictsOn(site.id), []);
      assert.deepEqual(
        phone.store.outbox().map((e) => e.receipt?.outcome),
        ["applied", "applied", "applied"],
      );
      assert.equal(phone.store.recordSyncState("site", site.id), "synced");
    });

    it("a change with clashing and clean fields writes the clean ones and is merged", async () => {
      const site = await h.createSite("Half Plant", [ADA, BEN]);
      const ada = h.device(ADA, "phone-half-a");
      const ben = h.device(BEN, "phone-half-b");
      await ada.engine.pull();
      await ben.engine.pull();
      ada.store.update("site", site.id, { name: "Half Plant (Ada)" });
      ben.store.update("site", site.id, {
        name: "Half Plant (Ben)",
        currency: "SEK",
      });
      await ada.engine.syncUntilDrained();
      await ben.engine.syncUntilDrained();

      const row = await siteRow(site.id);
      assert.equal(row.name, "Half Plant (Ada)");
      assert.equal(row.currency, "SEK");
      assert.equal(ben.store.outbox()[0]?.receipt?.outcome, "merged");
      assert.deepEqual(
        (await conflictsOn(site.id)).map((c) => c.field),
        ["name"],
      );
    });
  });

  describe("sites a person belongs to (Sites rule 10)", () => {
    it("a device only receives records of sites its person belongs to", async () => {
      const mine = await h.createSite("Ada's Plant", [ADA]);
      const theirs = await h.createSite("Ben's Plant", [BEN]);
      const phone = h.device("person:cara-tech", "phone-only");
      await withActor(h.pool, ADMIN, (tx) =>
        updateRecord(tx, "site", theirs.id, { name: "Ben's Plant 2" }),
      );
      const only = await h.createSite("Cara's Plant", ["person:cara-tech"]);
      await phone.engine.pull();
      assert.deepEqual(
        phone.store.records("site").map((r) => r.id),
        [only.id],
      );
      assert.notEqual(mine.id, only.id);
    });

    it("a queued change from a person removed from the site is refused and kept on the server", async () => {
      const site = await h.createSite("Left Plant", [ADA]);
      const phone = h.device(ADA, "phone-left");
      await phone.engine.pull();
      phone.store.update("site", site.id, { name: "Left Plant (queued)" });
      await withActor(h.pool, ADMIN, async (tx) => {
        const member = await tx.client.query<{ id: string }>(
          "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
          [site.id, ADA],
        );
        await removeRecord(tx, "site_member", member.rows[0]?.id ?? "");
      });

      await phone.engine.syncUntilDrained();

      const [entry] = phone.store.outbox();
      assert.deepEqual(entry?.receipt, {
        change_id: entry?.change.change_id,
        outcome: "refused",
        reason: "not_a_member",
      });
      const kept = await h.pool.query(
        "SELECT outcome, person_id, payload FROM sync_change WHERE change_id = $1",
        [entry?.change.change_id],
      );
      assert.equal(kept.rows[0]?.outcome, "refused");
      assert.equal(kept.rows[0]?.person_id, ADA);
      assert.deepEqual(kept.rows[0]?.payload.fields, {
        name: "Left Plant (queued)",
      });
      assert.equal((await siteRow(site.id)).name, "Left Plant");
      assert.equal(phone.store.record("site", site.id), undefined);
    });

    it("a change naming one site but touching another site's record is refused", async () => {
      const mine = await h.createSite("Own Site", [ADA]);
      const other = await h.createSite("Other Site", [BEN]);
      const [receipt] = await push(ADA, "phone-1", [
        { ...siteChange(other, { name: "Hijacked" }), site_id: mine.id },
      ]);
      assert.equal(receipt?.outcome, "refused");
      assert.equal(
        receipt?.outcome === "refused" && receipt.reason,
        "wrong_site",
      );
      assert.equal((await siteRow(other.id)).name, "Other Site");
    });
  });

  describe("one layer for every record", () => {
    it("creates, updates and removes a record of any registered table", async () => {
      const site = await h.createSite("Probe Plant", [ADA, BEN]);
      const ada = h.device(ADA, "phone-probe-a");
      const ben = h.device(BEN, "phone-probe-b");
      await ada.engine.pull();
      const { record_id } = ada.store.create("sync_probe", site.id, {
        label: "Pump 7",
      });
      await ada.engine.syncUntilDrained();

      await ben.engine.pull();
      assert.equal(
        ben.store.record("sync_probe", record_id)?.data.label,
        "Pump 7",
      );
      ben.store.update("sync_probe", record_id, { label: "Pump 7B" });
      await ben.engine.syncUntilDrained();
      ada.store.remove("sync_probe", record_id);
      await ada.engine.syncUntilDrained();
      await ben.engine.pull();

      const row = await h.pool.query(
        "SELECT label, site_id, deleted_at, created_by FROM sync_probe WHERE id = $1",
        [record_id],
      );
      assert.equal(row.rows[0]?.label, "Pump 7B");
      assert.equal(row.rows[0]?.site_id, site.id);
      assert.equal(row.rows[0]?.created_by, ADA);
      assert.notEqual(row.rows[0]?.deleted_at, null);
      assert.notEqual(
        ben.store.record("sync_probe", record_id)?.data.deleted_at,
        null,
      );
    });

    it("a change that breaks a record rule is refused and kept, not retried forever", async () => {
      const site = await h.createSite("Rule Plant", [ADA]);
      const [badZone] = await push(ADA, "phone-1", [
        siteChange(site, { time_zone: "Mars/Olympus" }),
      ]);
      const [notWritable] = await push(ADA, "phone-1", [
        siteChange(site, { organisation_id: randomUUID() }),
      ]);
      assert.equal(badZone?.outcome === "refused" && badZone.reason, "invalid");
      assert.equal(
        notWritable?.outcome === "refused" && notWritable.reason,
        "field_not_writable",
      );
      assert.equal((await siteRow(site.id)).version, 1);
      assert.equal(
        await count(
          h.pool,
          "SELECT count(*) AS n FROM sync_change WHERE record_id = $1 AND outcome = 'refused'",
          [site.id],
        ),
        2,
      );
    });
  });

  describe("pull", () => {
    it("pulls page by page until every row is on the device", async () => {
      const site = await h.createSite("Paged Plant", [ADA]);
      const phone = h.device(ADA, "phone-paged");
      await withActor(h.pool, ADMIN, async (tx) => {
        for (let i = 1; i <= 7; i++)
          await tx.client.query(
            "INSERT INTO sync_probe (site_id, label) VALUES ($1, $2)",
            [site.id, `Bin ${i}`],
          );
      });
      assert.equal(await phone.engine.pull(), true);
      assert.deepEqual(
        phone.store
          .records("sync_probe")
          .filter((r) => r.site_id === site.id)
          .map((r) => r.data.label)
          .sort(),
        ["Bin 1", "Bin 2", "Bin 3", "Bin 4", "Bin 5", "Bin 6", "Bin 7"],
      );
    });

    it("a transaction that took a lower sync_seq and commits after a pull saw a higher one still reaches the device", async () => {
      const site = await h.createSite("Late Plant", [ADA]);
      const phone = h.device(ADA, "phone-late");
      await phone.engine.pull();

      const slow = await h.pool.connect();
      try {
        await slow.query("BEGIN");
        await slow.query("SELECT set_config('hum.actor', $1, true)", [ADMIN]);
        const early = await slow.query<{ id: string; sync_seq: string }>(
          "INSERT INTO sync_probe (site_id, label) VALUES ($1, 'Committed late') RETURNING id, sync_seq",
          [site.id],
        );
        const later = await withActor(h.pool, ADMIN, (tx) =>
          updateRecord<Site>(tx, "site", site.id, { name: "Late Plant 2" }),
        );
        assert.ok(
          BigInt(early.rows[0]?.sync_seq ?? 0) < BigInt(later.sync_seq),
        );

        await phone.engine.pull();
        assert.equal(
          phone.store.record("site", site.id)?.data.name,
          "Late Plant 2",
        );
        assert.deepEqual(
          phone.store
            .records("sync_probe")
            .filter((r) => r.site_id === site.id),
          [],
        );

        await slow.query("COMMIT");
        await phone.engine.pull();
        assert.equal(
          phone.store.record("sync_probe", early.rows[0]?.id ?? "")?.data.label,
          "Committed late",
        );
      } finally {
        await slow.query("ROLLBACK").catch(() => {});
        slow.release();
      }
    });
  });
});
