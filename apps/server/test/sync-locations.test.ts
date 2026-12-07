import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, type Site, withActor } from "@hum/db";
import { pseudo } from "@hum/i18n";
import { forReader } from "@hum/i18n/server";
import {
  labelToken,
  locationFromRecord,
  parseLocationsView,
} from "@hum/session";
import type { Change } from "@hum/sync";
import type { LocalRecord } from "@hum/sync/device";
import type { Device } from "./sync-harness.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

interface Row {
  id: string;
  parent_id: string | null;
  name: string;
}

function locationChange(siteId: string, name: string): Change {
  return {
    change_id: randomUUID(),
    record_id: randomUUID(),
    site_id: siteId,
    table: "location",
    op: "create",
    fields: { name, parent_id: null },
    base: {},
    made_at: new Date().toISOString(),
  };
}

describe("locations sync from phones (Assets rule 1, Foundation rule 10)", () => {
  let h: SyncHarness;
  let PIA: string;
  let SAM: string;
  let TOM: string;
  let site: Site;

  before(async () => {
    h = await startSyncHarness();
    PIA = await h.person("Pia Planner", "Planner");
    SAM = await h.person("Sam Supervisor", "Supervisor");
    TOM = await h.person("Tom Technician", "Technician");
    site = await h.createSite("Tree Plant", [PIA, SAM, TOM]);
  });
  after(() => h.close());

  async function serverRow(id: string): Promise<Row | undefined> {
    const res = await h.pool.query<Row>(
      "SELECT id, parent_id, name FROM location WHERE id = $1",
      [id],
    );
    return res.rows[0];
  }

  const add = (phone: Device, name: string, parent: string | null = null) =>
    phone.store.create("location", site.id, { name, parent_id: parent })
      .record_id;

  it("shows the migration location in the reader language and keeps an offline rename after reconnecting", async () => {
    const location = await withActor(h.pool, "system:migration", (tx) =>
      createRecord(tx, "location", {
        site_id: site.id,
        name: "Unplaced assets",
        name_message_key: "session.records.unplacedAssets",
      }),
    );
    const child = await withActor(h.pool, PIA, (tx) =>
      createRecord(tx, "location", {
        site_id: site.id,
        name: "Receiving",
        parent_id: location.id,
      }),
    );
    const phone = await h.device(PIA, "place-keys");
    await phone.engine.syncUntilDrained();
    const read = () => {
      const row = phone.store
        .records("location")
        .find((l) => l.id === location.id);
      assert.ok(row);
      return locationFromRecord(row).name;
    };
    await forReader("pseudo", async () => {
      const list = await h.app.request(`/api/sites/${site.id}/locations`, {
        headers: h.bearer(phone.token),
      });
      assert.equal(
        parseLocationsView(await list.json()).locations.find(
          (p) => p.id === location.id,
        )?.name,
        pseudo("Unplaced assets"),
      );
      assert.equal(read(), pseudo("Unplaced assets"));
      const expected = JSON.stringify(pseudo("Unplaced assets"));
      for (const path of [
        `/api/labels/${labelToken({ kind: "location", id: location.id })}`,
        `/api/locations/${location.id}/documents`,
        `/api/public/labels/${labelToken({ kind: "location", id: child.id })}`,
      ]) {
        const answer = await h.app.request(
          path,
          path.startsWith("/api/public/")
            ? {}
            : { headers: h.bearer(phone.token) },
        );
        assert.equal(answer.status, 200, path);
        const body = await answer.text();
        assert.ok(body.includes(expected), `${path}: ${body}`);
      }
      phone.store.update("location", location.id, { name: "Unplaced assets" });
      assert.equal(read(), "Unplaced assets");
      await phone.engine.syncUntilDrained();
      assert.equal(read(), "Unplaced assets");
      const after = await h.pool.query(
        "SELECT name_message_key FROM location WHERE id = $1",
        [location.id],
      );
      assert.equal(after.rows[0]?.name_message_key, null);
    });
  });

  it("pulls the company's sites and lets a company Planner create a location without site membership", async () => {
    const unassigned = await h.createSite("Unassigned Plant", []);
    const { token } = await h.signIn(PIA);
    const transport = h.httpTransport(token);
    const change = locationChange(unassigned.id, "Pump Room");
    const { receipts } = await transport.push({ changes: [change] });
    assert.equal(receipts[0]?.outcome, "applied");

    const { sites, pages } = await transport.pull({ cursors: {} });
    assert.ok(sites.includes(unassigned.id));
    assert.ok(
      pages
        .find((page) => page.site_id === unassigned.id)
        ?.rows.some(
          ({ table, row }) =>
            table === "location" &&
            row.id === change.record_id &&
            row.name === "Pump Room",
        ),
    );
  });

  it("excludes a site from another company from a company Planner's pull and refuses its push", async () => {
    const foreignSite = await withActor(h.pool, h.admin, async (tx) => {
      const organisation = await createRecord(tx, "organisation", {
        name: "Example Materials",
      });
      return createRecord<Site>(tx, "site", {
        organisation_id: organisation.id,
        name: "Other Company Plant",
        code: "OTHER",
        time_zone: "Europe/Berlin",
        currency: "EUR",
      });
    });
    const { token } = await h.signIn(PIA);
    const transport = h.httpTransport(token);
    const { sites, pages } = await transport.pull({ cursors: {} });
    assert.ok(!sites.includes(foreignSite.id));
    assert.ok(!pages.some((page) => page.site_id === foreignSite.id));

    const change = locationChange(foreignSite.id, "Foreign Room");
    const { receipts } = await transport.push({ changes: [change] });
    assert.deepEqual(receipts, [
      {
        change_id: change.change_id,
        outcome: "refused",
        reason: "not_a_member",
      },
    ]);
    assert.equal(await serverRow(change.record_id), undefined);
  });

  it("limits a person without a company role to member sites and still requires a location edit role", async () => {
    const member = await h.person("Mel Member");
    const memberSite = await h.createSite("Member Plant", [member]);
    const { token } = await h.signIn(member);
    const transport = h.httpTransport(token);
    const { sites } = await transport.pull({ cursors: {} });
    assert.deepEqual(sites, [memberSite.id]);

    const own = locationChange(memberSite.id, "Member Room");
    const other = locationChange(site.id, "Nonmember Room");
    const { receipts } = await transport.push({ changes: [own, other] });
    assert.deepEqual(receipts, [
      { change_id: own.change_id, outcome: "refused", reason: "not_allowed" },
      {
        change_id: other.change_id,
        outcome: "refused",
        reason: "not_a_member",
      },
    ]);
  });

  it("creates, renames and moves offline, children under parents made offline, and they reach the server", async () => {
    const phone = await h.device(PIA, "pia-phone");
    await phone.engine.pull();
    const chain: string[] = [];
    for (let level = 1; level <= 5; level++)
      chain.push(add(phone, `Level ${level}`, chain.at(-1) ?? null));
    const store = add(phone, "Store");
    phone.store.update("location", chain[2] as string, { name: "Mezzanine" });
    phone.store.update("location", store, { parent_id: chain[0] as string });

    await phone.engine.syncUntilDrained();

    assert.deepEqual(
      await Promise.all(chain.map(serverRow)),
      chain.map((id, i) => ({
        id,
        parent_id: i === 0 ? null : chain[i - 1],
        name: i === 2 ? "Mezzanine" : `Level ${i + 1}`,
      })),
    );
    assert.deepEqual(await serverRow(store), {
      id: store,
      parent_id: chain[0],
      name: "Store",
    });
    for (const id of [...chain, store])
      assert.equal(phone.store.recordSyncState("location", id), "synced");
  });

  it("refuses a Technician's create with not_allowed and keeps it on the phone for review", async () => {
    const phone = await h.device(TOM, "tom-phone");
    await phone.engine.pull();
    const id = add(phone, "Tom's corner");
    await phone.engine.syncUntilDrained();

    assert.equal(await serverRow(id), undefined);
    assert.equal(phone.store.recordSyncState("location", id), "needs_review");
    assert.deepEqual(
      phone.store.refusedChanges("location", id).map((r) => r.reason),
      ["not_allowed"],
    );
    assert.equal(phone.store.record("location", id)?.data.name, "Tom's corner");
  });

  it("applies one of two crossing moves from two phones and refuses the other as a cycle", async () => {
    const pia = await h.device(PIA, "pia-cross");
    const sam = await h.device(SAM, "sam-cross");
    const a = add(pia, "Area A");
    const b = add(pia, "Area B");
    await pia.engine.syncUntilDrained();
    await sam.engine.pull();

    pia.store.update("location", a, { parent_id: b });
    sam.store.update("location", b, { parent_id: a });
    await pia.engine.syncUntilDrained();
    await sam.engine.syncUntilDrained();

    assert.equal((await serverRow(a))?.parent_id, b);
    assert.equal((await serverRow(b))?.parent_id, null);
    assert.deepEqual(
      sam.store.refusedChanges("location", b).map((r) => [r.reason, r.detail]),
      [["invalid", "location_cycle"]],
    );
    assert.equal(sam.store.recordSyncState("location", b), "needs_review");
  });

  it("gives a location made offline its code once it has uploaded and pulled", async () => {
    const phone = await h.device(PIA, "pia-codes");
    await phone.engine.pull();
    const id = add(phone, "Offline room");
    const local = () =>
      locationFromRecord(phone.store.record("location", id) as LocalRecord);
    assert.equal(local().code, null);

    await phone.engine.syncUntilDrained();

    const server = await h.pool.query<{ code: string }>(
      "SELECT code FROM location WHERE id = $1",
      [id],
    );
    assert.match(server.rows[0]?.code ?? "", /^LOC-\d{4,}$/);
    assert.equal(local().code, server.rows[0]?.code);
  });

  it("refuses a code sent from a phone with field_not_writable", async () => {
    const phone = await h.device(PIA, "pia-sends-code");
    await phone.engine.pull();
    const id = phone.store.create("location", site.id, {
      name: "Coded room",
      parent_id: null,
      code: "LOC-0500",
    }).record_id;
    await phone.engine.syncUntilDrained();

    assert.equal(await serverRow(id), undefined);
    assert.deepEqual(
      phone.store
        .refusedChanges("location", id)
        .map((r) => [r.reason, r.detail]),
      [["field_not_writable", "code"]],
    );
  });
});
