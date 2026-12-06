import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { removeRecord, type Site, updateRecord, withActor } from "@hum/db";
import type {
  Change,
  Json,
  PullResponse,
  PushResponse,
  Receipt,
  SyncedTable,
} from "@hum/sync";
import { FaultInjectingTransport } from "@hum/sync/testing";
import {
  count,
  type SignedIn,
  type SyncHarness,
  startSyncHarness,
  WRITABLE_SITES,
} from "./sync-harness.ts";

const PROBE: SyncedTable = {
  table: "sync_probe",
  scope: "site_id",
  ops: ["create", "update", "remove"],
  writable: ["label"],
  needs: "membership",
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
  let ADA: string;
  let BEN: string;
  let CARA: string;
  const phoneOne = new Map<string, SignedIn>();

  before(async () => {
    h = await startSyncHarness({
      registry: [...WRITABLE_SITES, PROBE],
      pageSize: 3,
    });
    ADA = await h.person("Ada Tech");
    BEN = await h.person("Ben Tech");
    CARA = await h.person("Cara Tech");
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

  /** Pushes as `person` from one signed-in phone per person. */
  async function push(person: string, changes: Change[]): Promise<Receipt[]> {
    let session = phoneOne.get(person);
    if (!session) {
      session = await h.signIn(person);
      phoneOne.set(person, session);
    }
    return pushWith(h.bearer(session.token), changes);
  }

  async function pushWith(
    credentials: Record<string, string>,
    changes: Change[],
  ): Promise<Receipt[]> {
    const res = await h.app.request("/api/sync/push", {
      method: "POST",
      headers: { ...credentials, "content-type": "application/json" },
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

  async function outcomesFrom(deviceId: string) {
    const res = await h.pool.query<{ outcome: string }>(
      "SELECT outcome FROM sync_change WHERE device_id = $1 ORDER BY created_at",
      [deviceId],
    );
    return res.rows.map((r) => r.outcome);
  }

  describe("every sync request carries a session", () => {
    async function answers(credentials: Record<string, string>) {
      const out: Array<[number, unknown]> = [];
      for (const [path, body] of [
        ["/api/sync/push", { changes: [] }],
        ["/api/sync/pull", { cursors: {} }],
      ] as const) {
        const res = await h.app.request(path, {
          method: "POST",
          headers: { ...credentials, "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        out.push([res.status, await res.json()]);
      }
      return out;
    }
    const refused = (error: string) => [
      [401, { error }],
      [401, { error }],
    ];

    it("refuses a request with no credentials", async () => {
      assert.deepEqual(await answers({}), refused("signed_out"));
    });

    it("refuses a made-up token, as a bearer or a cookie", async () => {
      const madeUp = "A".repeat(43);
      assert.deepEqual(await answers(h.bearer(madeUp)), refused("signed_out"));
      assert.deepEqual(
        await answers({ cookie: `hum_session=${madeUp}` }),
        refused("signed_out"),
      );
    });

    it("refuses the person and device headers sync used to trust before sign-in", async () => {
      const old = "placeholder";
      assert.deepEqual(
        await answers({
          [`x-hum-${old}-person`]: ADA,
          [`x-hum-${old}-device`]: randomUUID(),
        }),
        refused("signed_out"),
      );
    });

    it("refuses a session that was signed out", async () => {
      const session = await h.signIn(ADA);
      assert.equal((await answers(h.bearer(session.token)))[0]?.[0], 200);
      await h.auth.signOut(session.token);
      assert.deepEqual(
        await answers(h.bearer(session.token)),
        refused("signed_out"),
      );
    });

    it("refuses a session idle for 30 days with session_ended", async () => {
      const session = await h.signIn(ADA);
      await withActor(h.pool, "test:clock", (tx) =>
        tx.client.query(
          `UPDATE auth_session SET last_seen_at = now() - interval '31 days'
           WHERE device_id = $1`,
          [session.device_id],
        ),
      );
      assert.deepEqual(
        await answers(h.bearer(session.token)),
        refused("session_ended"),
      );
    });

    it("acts as the session's person and device, whatever the request says", async () => {
      const site = await h.createSite("Identity Plant", [ADA]);
      const session = await h.signIn(ADA);
      const change = siteChange(site, { name: "Identity Plant 2" });
      const [receipt] = await pushWith(
        { ...h.bearer(session.token), "x-hum-person": BEN },
        [change],
      );
      assert.equal(receipt?.outcome, "applied");
      const kept = await h.pool.query(
        "SELECT person_id, device_id, created_by FROM sync_change WHERE change_id = $1",
        [change.change_id],
      );
      assert.deepEqual(kept.rows[0], {
        person_id: ADA,
        device_id: session.device_id,
        created_by: ADA,
      });
    });

    it("answers 400 for a push that isn't one", async () => {
      const session = await h.signIn(ADA);
      const res = await h.app.request("/api/sync/push", {
        method: "POST",
        headers: {
          ...h.bearer(session.token),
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
      const [first] = await push(ADA, [change]);
      const [second] = await push(ADA, [change]);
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

    it("a change_id already stored for another person or device is refused, not replayed", async () => {
      const site = await h.createSite("Taken Plant", [ADA, BEN]);
      const change = siteChange(site, { name: "Taken Plant A" });
      const [first] = await push(ADA, [change]);
      assert.equal(first?.outcome, "applied");

      const otherPerson = await h.signIn(BEN);
      const otherDevice = await h.signIn(ADA);
      for (const session of [otherPerson, otherDevice]) {
        const [receipt] = await pushWith(h.bearer(session.token), [
          { ...change, fields: { name: "Taken Plant B" } },
        ]);
        assert.deepEqual(receipt, {
          change_id: change.change_id,
          outcome: "refused",
          reason: "change_id_taken",
        });
      }
      assert.equal((await siteRow(site.id)).name, "Taken Plant A");
      const [again] = await push(ADA, [change]);
      assert.deepEqual(again, { ...first, replayed: true });
    });

    it("two concurrent pushes of the same change apply it once", async () => {
      const site = await h.createSite("Race Plant", [ADA]);
      const change = siteChange(site, { name: "Race Plant A" });
      const results = await Promise.all([
        push(ADA, [change]),
        push(ADA, [change]),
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
      const phone = await h.device(ADA, "phone-drop", (t) => {
        faults = new FaultInjectingTransport(t, { dropReplyRate: 1 });
        return faults;
      });
      assert.equal(await phone.engine.pull(), true);
      phone.store.update("site", site.id, { name: "Dropped Plant A" });

      assert.equal(await phone.engine.push(), false);
      assert.equal(faults?.stats.droppedReplies, 1);
      assert.equal(
        phone.store.recordSyncState("site", site.id),
        "saved_on_device",
      );
      assert.equal((await siteRow(site.id)).name, "Dropped Plant A");

      faults?.setProfile({ dropReplyRate: 0 });
      assert.equal(await phone.engine.push(), true);
      assert.equal(phone.store.outbox()[0]?.receipt?.replayed, true);
      assert.equal(phone.store.recordSyncState("site", site.id), "uploading");
      assert.equal(await phone.engine.pull(), true);
      assert.equal(phone.store.recordSyncState("site", site.id), "synced");
      assert.equal((await siteRow(site.id)).version, 2);
    });
  });

  describe("clashing edits (WO rule 19)", () => {
    it("two devices changing a field to different values open a conflict that keeps both", async () => {
      const site = await h.createSite("Clash Plant", [ADA, BEN]);
      const ada = await h.device(ADA, "phone-clash-a");
      const ben = await h.device(BEN, "phone-clash-b");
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
      assert.equal(conflict.client_device_id, ben.id);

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
      const first = await h.device(ADA, "phone-two-1");
      const second = await h.device(ADA, "phone-two-2");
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
      const phone = await h.device(ADA, "phone-back");
      await phone.engine.pull();
      phone.store.update("site", site.id, { name: "Back Plant (offline)" });
      await withActor(h.pool, h.admin, async (tx) => {
        await updateRecord(tx, "site", site.id, {
          name: "Back Plant (renamed)",
        });
      });
      await withActor(h.pool, h.admin, async (tx) => {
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
      const ada = await h.device(ADA, "phone-merge-a");
      const ben = await h.device(BEN, "phone-merge-b");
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
      const phone = await h.device(ADA, "phone-own");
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
      assert.deepEqual(await outcomesFrom(phone.id), [
        "applied",
        "applied",
        "applied",
      ]);
      assert.deepEqual(phone.store.outbox(), []);
      assert.equal(phone.store.recordSyncState("site", site.id), "synced");
    });

    it("a change with clashing and clean fields writes the clean ones and is merged", async () => {
      const site = await h.createSite("Half Plant", [ADA, BEN]);
      const ada = await h.device(ADA, "phone-half-a");
      const ben = await h.device(BEN, "phone-half-b");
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
      assert.deepEqual(await outcomesFrom(ben.id), ["merged"]);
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
      const phone = await h.device(CARA, "phone-only");
      await withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site", theirs.id, { name: "Ben's Plant 2" }),
      );
      const only = await h.createSite("Cara's Plant", [CARA]);
      await phone.engine.pull();
      assert.deepEqual(
        phone.store.records("site").map((r) => r.id),
        [only.id],
      );
      assert.notEqual(mine.id, only.id);
    });

    it("a queued change from a person removed from the site is refused and kept on the server", async () => {
      const site = await h.createSite("Left Plant", [ADA]);
      const phone = await h.device(ADA, "phone-left");
      await phone.engine.pull();
      const changeId = phone.store.update("site", site.id, {
        name: "Left Plant (queued)",
      });
      await withActor(h.pool, h.admin, async (tx) => {
        const member = await tx.client.query<{ id: string }>(
          "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
          [site.id, ADA],
        );
        await removeRecord(tx, "site_member", member.rows[0]?.id ?? "");
      });

      await phone.engine.syncUntilDrained();

      const kept = await h.pool.query(
        "SELECT outcome, response, person_id, payload FROM sync_change WHERE change_id = $1",
        [changeId],
      );
      assert.equal(kept.rows[0]?.outcome, "refused");
      assert.equal(kept.rows[0]?.response.reason, "not_a_member");
      assert.equal(kept.rows[0]?.person_id, ADA);
      assert.deepEqual(kept.rows[0]?.payload.fields, {
        name: "Left Plant (queued)",
      });
      assert.equal((await siteRow(site.id)).name, "Left Plant");
      assert.equal(phone.store.record("site", site.id), undefined);
      assert.deepEqual(phone.store.outbox(), []);
    });

    it("a change naming one site but touching another site's record is refused", async () => {
      const mine = await h.createSite("Own Site", [ADA]);
      const other = await h.createSite("Other Site", [BEN]);
      const [receipt] = await push(ADA, [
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
      const ada = await h.device(ADA, "phone-probe-a");
      const ben = await h.device(BEN, "phone-probe-b");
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
      const [badZone] = await push(ADA, [
        siteChange(site, { time_zone: "Mars/Olympus" }),
      ]);
      const [notWritable] = await push(ADA, [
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
    async function pullWith(token: string, cursors: Record<string, string>) {
      const res = await h.app.request("/api/sync/pull", {
        method: "POST",
        headers: { ...h.bearer(token), "content-type": "application/json" },
        body: JSON.stringify({ cursors }),
      });
      return { status: res.status, body: await res.json() };
    }

    async function thisEpoch(): Promise<string> {
      const res = await h.pool.query<{ id: string }>(
        "SELECT id::text FROM sync_epoch",
      );
      return res.rows[0]?.id ?? "";
    }

    it("refuses a cursor the server never gave out, naming its site", async () => {
      const site = await h.createSite("Cursor Plant", [ADA]);
      const session = await h.signIn(ADA);
      const epoch = await thisEpoch();
      const refused = {
        status: 400,
        body: { error: "cursor_refused", sites: [site.id] },
      };
      for (const form of [
        "garbage",
        "",
        "12.34",
        "12.34.",
        "12..56",
        "-1..",
        "007..",
        `${2n ** 64n}..`,
        `0.${2n ** 63n}.1`,
        `0.1.${2n ** 64n}`,
      ])
        for (const cursor of [form, `${epoch}:${form}`])
          assert.deepEqual(
            await pullWith(session.token, { [site.id]: cursor }),
            refused,
            cursor,
          );
      assert.deepEqual(
        await pullWith(session.token, {
          [site.id]: `${epoch.toUpperCase()}:0..`,
        }),
        refused,
      );
    });

    it("refuses a cursor from another install, and one from before install ids, naming every such site", async () => {
      const site = await h.createSite("Foreign Plant", [ADA]);
      const other = await h.createSite("Old Cursor Plant", [ADA]);
      const session = await h.signIn(ADA);
      const first = await pullWith(session.token, {});
      const given = (first.body as PullResponse).pages.find(
        (p) => p.site_id === site.id,
      )?.cursor;
      assert.ok(given);
      const floor = given.slice(given.indexOf(":") + 1);

      const refused = (...sites: string[]) => ({
        status: 400,
        body: { error: "cursor_refused", sites },
      });
      assert.deepEqual(
        await pullWith(session.token, { [other.id]: floor }),
        refused(other.id),
      );
      assert.deepEqual(
        await pullWith(session.token, {
          [site.id]: `${randomUUID()}:${floor}`,
          [other.id]: given,
        }),
        refused(site.id),
      );
      assert.deepEqual(
        await pullWith(session.token, {
          [site.id]: `${randomUUID()}:${floor}`,
          [other.id]: `${randomUUID()}:${floor}`,
        }),
        refused(site.id, other.id),
      );
    });

    it("a cursor the server gave out still pulls from where it left off", async () => {
      const site = await h.createSite("Resume Plant", [ADA]);
      const session = await h.signIn(ADA);
      const first = await pullWith(session.token, {});
      assert.equal(first.status, 200);
      const cursor = (first.body as PullResponse).pages.find(
        (p) => p.site_id === site.id,
      )?.cursor;
      assert.ok(cursor);

      await withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site", site.id, { name: "Resume Plant 2" }),
      );
      const next = await pullWith(session.token, { [site.id]: cursor });
      assert.equal(next.status, 200);
      // Only the site row: a pull may resend rows from a transaction still
      // running when it last read, such as the member row from #157.
      assert.deepEqual(
        (next.body as PullResponse).pages
          .find((p) => p.site_id === site.id)
          ?.rows.filter((r) => r.table === "site")
          .map((r) => r.row.name),
        ["Resume Plant 2"],
      );

      // A Viewer's cursors carry the epoch of the conflict rows they see.
      const epoch = cursor.split(":")[0];
      const highest = `${epoch}:${2n ** 64n - 1n}.${2n ** 63n - 1n}.${2n ** 64n - 1n}`;
      assert.equal(
        (await pullWith(session.token, { [site.id]: highest })).status,
        200,
      );
    });

    it("pulls page by page until every row is on the device", async () => {
      const site = await h.createSite("Paged Plant", [ADA]);
      const phone = await h.device(ADA, "phone-paged");
      await withActor(h.pool, h.admin, async (tx) => {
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
      const phone = await h.device(ADA, "phone-late");
      await phone.engine.pull();

      const slow = await h.pool.connect();
      try {
        await slow.query("BEGIN");
        await slow.query("SELECT set_config('hum.actor', $1, true)", [h.admin]);
        const early = await slow.query<{ id: string; sync_seq: string }>(
          "INSERT INTO sync_probe (site_id, label) VALUES ($1, 'Committed late') RETURNING id, sync_seq",
          [site.id],
        );
        const later = await withActor(h.pool, h.admin, (tx) =>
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
