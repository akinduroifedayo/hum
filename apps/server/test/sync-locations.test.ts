import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Site } from "@hum/db";
import { locationFromRecord } from "@hum/session";
import type { LocalRecord } from "@hum/sync/device";
import type { Device } from "./sync-harness.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

interface Row {
  id: string;
  parent_id: string | null;
  name: string;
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
