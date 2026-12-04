import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, type Site, withActor } from "@hum/db";
import type { Role } from "@hum/session";
import type { Json, Receipt } from "@hum/sync";
import type { DeviceStore } from "@hum/sync/device";
import { FaultInjectingTransport } from "@hum/sync/testing";
import { inboxOf, mayUndo } from "../../mobile/src/inbox/model.ts";
import {
  type Device,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

/**
 * Phones and the web settling clashes and refused changes through the real
 * server (#76): a choice made with no signal waits with Undo, the first
 * choice to reach Hum stands, refused changes are discarded or corrected
 * and resent, and every device converges at its next sync.
 */
describe("Conflict Inbox choices from phones and the web (#76)", () => {
  let h: SyncHarness;
  let site: Site;
  let PIA: string;
  let SAM: string;
  let TOM: string;
  let samToken: string;

  async function member(person: string, roles: Role[]) {
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles,
      }),
    );
  }

  before(async () => {
    h = await startSyncHarness();
    PIA = await h.person("Pia Planner");
    SAM = await h.person("Sam Supervisor");
    TOM = await h.person("Tom Technician");
    site = await h.createSite("Choice Plant", []);
    await member(PIA, ["Planner"]);
    await member(SAM, ["Supervisor"]);
    await member(TOM, ["Technician"]);
    samToken = (await h.signIn(SAM)).token;
  });
  after(() => h.close());

  async function offlinePhone(person: string, name: string) {
    let faults: FaultInjectingTransport | undefined;
    const device = await h.device(person, name, (t) => {
      faults = new FaultInjectingTransport(t);
      return faults;
    });
    assert.ok(faults);
    await device.engine.syncUntilDrained();
    return { device, faults };
  }

  const api = async (
    path: string,
    method: string,
    body: unknown,
    token = samToken,
  ) => {
    const res = await h.app.request(path, {
      method,
      headers: { ...h.bearer(token), "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return {
      status: res.status,
      body: (await res.json()) as Record<string, unknown>,
    };
  };

  /** The web's choice: one change through the phone's own push route. */
  async function webSettle(
    conflict: string,
    fields: Record<string, Json>,
  ): Promise<Receipt> {
    const { body } = await api("/api/sync/push", "POST", {
      changes: [
        {
          change_id: randomUUID(),
          table: "sync_conflict",
          record_id: conflict,
          site_id: site.id,
          op: "command",
          fields,
          base: {},
          made_at: new Date().toISOString(),
        },
      ],
    });
    const receipt = (body.receipts as Receipt[])[0];
    assert.ok(receipt);
    return receipt;
  }

  const conflictsOn = (store: DeviceStore, record: string) =>
    store
      .records("sync_conflict")
      .filter((c) => c.data.record_id === record && c.data.status === "open");

  const fieldVersion = (
    store: DeviceStore,
    table: string,
    id: string,
    field: string,
  ) => store.record(table, id)?.field_versions[field] ?? 0;

  it("saves a choice made with no signal, undoes it before it sends, and every device converges", async () => {
    const created = await api(`/api/sites/${site.id}/locations`, "POST", {
      name: "Pump Room",
    });
    const id = (created.body.location as { id: string }).id;
    const pia = await offlinePhone(PIA, "pia-phone");
    const sam = await offlinePhone(SAM, "sam-phone");
    pia.faults.setProfile({ offline: true });

    await api(`/api/locations/${id}`, "PATCH", { name: "Pump Room East" });
    pia.device.store.update("location", id, { name: "Pump Room West" });
    pia.faults.setProfile({ offline: false });
    await pia.device.engine.syncUntilDrained();
    await sam.device.engine.syncUntilDrained();

    for (const phone of [pia.device, sam.device])
      assert.equal(phone.store.recordSyncState("location", id), "needs_review");
    const [conflict] = conflictsOn(pia.device.store, id);
    assert.ok(conflict);
    assert.equal(conflict.data.client_value, "Pump Room West");
    assert.equal(
      pia.device.store.record("location", id)?.data.name,
      "Pump Room East",
      "Hum's value shows until someone chooses",
    );

    pia.faults.setProfile({ offline: true });
    const seen = fieldVersion(pia.device.store, "location", id, "name");
    const choice = pia.device.store.command("sync_conflict", conflict.id, {
      kind: "settle",
      keep: "device",
      seen,
    });
    assert.notEqual(
      pia.device.store.recordSyncState("location", id),
      "needs_review",
    );
    assert.equal(
      pia.device.store.withdraw(choice),
      true,
      "Undo before it sends",
    );
    assert.equal(
      pia.device.store.recordSyncState("location", id),
      "needs_review",
    );

    pia.device.store.command("sync_conflict", conflict.id, {
      kind: "settle",
      keep: "device",
      seen,
    });
    pia.device.restart();
    pia.faults.setProfile({ offline: false });
    await pia.device.engine.syncUntilDrained();
    await sam.device.engine.syncUntilDrained();

    for (const phone of [pia.device, sam.device]) {
      assert.equal(
        phone.store.record("location", id)?.data.name,
        "Pump Room West",
      );
      assert.equal(phone.store.recordSyncState("location", id), "synced");
      assert.equal(phone.store.pendingCount(), 0);
    }
    const server = await h.pool.query(
      "SELECT name FROM location WHERE id = $1",
      [id],
    );
    assert.equal(server.rows[0]?.name, "Pump Room West");
  });

  it("keeps Undo on the chooser's phone after its choice syncs, only there, and undoes it on Hum", async () => {
    const created = await api(`/api/sites/${site.id}/locations`, "POST", {
      name: "Boiler House",
    });
    const id = (created.body.location as { id: string }).id;
    const pia = await offlinePhone(PIA, "pia-phone-6");
    const piaTablet = await offlinePhone(PIA, "pia-tablet-6");
    const sam = await offlinePhone(SAM, "sam-phone-6");
    pia.faults.setProfile({ offline: true });
    await api(`/api/locations/${id}`, "PATCH", { name: "Boiler House East" });
    pia.device.store.update("location", id, { name: "Boiler House West" });
    pia.faults.setProfile({ offline: false });
    await pia.device.engine.syncUntilDrained();
    const [conflict] = conflictsOn(pia.device.store, id);
    assert.ok(conflict);

    const choice = pia.device.store.command("sync_conflict", conflict.id, {
      kind: "settle",
      keep: "device",
      seen: fieldVersion(pia.device.store, "location", id, "name"),
    });
    const recent = new Map([[choice, new Date().toISOString()]]);
    for (const device of [pia, piaTablet, sam])
      await device.device.engine.syncUntilDrained();
    assert.deepEqual(
      pia.device.store.outbox(),
      [],
      "the sync drops the choice",
    );

    const [item] = inboxOf(
      pia.device.store,
      site.id,
      ["Planner"],
      recent,
    ).items;
    assert.ok(item?.kind === "clash" && item.choice, "still shown as chosen");
    assert.equal(item.choice.change_id, choice);
    assert.equal(mayUndo(item.choice, Date.now()), true);
    assert.deepEqual(
      inboxOf(piaTablet.device.store, site.id, ["Planner"], new Map()).items,
      [],
    );
    assert.deepEqual(
      inboxOf(sam.device.store, site.id, ["Supervisor"], new Map()).items,
      [],
    );

    assert.equal(pia.device.store.withdraw(choice), false);
    pia.device.store.command("sync_conflict", conflict.id, {
      kind: "undo",
      change_id: choice,
    });
    await pia.device.engine.syncUntilDrained();
    assert.equal(
      pia.device.store.record("location", id)?.data.name,
      "Boiler House East",
    );
    const [reopened] = inboxOf(
      pia.device.store,
      site.id,
      ["Planner"],
      recent,
    ).items;
    assert.ok(reopened?.kind === "clash");
    assert.equal(reopened.conflict.status, "open");
    assert.equal(reopened.choice, null);
  });

  it("keeps a refused change's other fields in a corrected resend, and keeps the correction when it is refused again", async () => {
    const make = async (name: string, parent_id: string | null) =>
      (
        (
          await api(`/api/sites/${site.id}/locations`, "POST", {
            name,
            parent_id,
          })
        ).body.location as { id: string }
      ).id;
    const id = await make("Press Line", null);
    const hall = await make("Press Hall", null);
    const bay = await make("Press Bay", id);
    const pia = await offlinePhone(PIA, "pia-phone-7");
    const refusal = async (fields: Record<string, Json>) => {
      pia.device.store.update("location", id, fields);
      await pia.device.engine.syncUntilDrained().catch(() => {});
      const [refused] = pia.device.store.notApplied();
      assert.equal(refused?.reason, "invalid");
      return refused?.change.change_id ?? "";
    };
    const onHum = async () =>
      (
        await h.pool.query<{ name: string; parent_id: string | null }>(
          "SELECT name, parent_id FROM location WHERE id = $1",
          [id],
        )
      ).rows[0];

    const moved = await refusal({ name: "x".repeat(201), parent_id: hall });
    pia.device.store.resend(moved, { name: "Press Line North" });
    await pia.device.engine.syncUntilDrained();
    assert.deepEqual(await onHum(), {
      name: "Press Line North",
      parent_id: hall,
    });
    assert.deepEqual(pia.device.store.notApplied(), []);

    const intoBay = await refusal({ name: "y".repeat(201), parent_id: bay });
    pia.device.store.resend(intoBay, { name: "Press Line South" });
    await pia.device.engine.syncUntilDrained().catch(() => {});
    const [again] = pia.device.store.notApplied();
    assert.equal(again?.reason, "invalid");
    assert.deepEqual(again?.change.fields, {
      name: "Press Line South",
      parent_id: bay,
    });
    assert.equal(
      pia.device.store.record("location", id)?.data.name,
      "Press Line South",
    );
    assert.deepEqual(await onHum(), {
      name: "Press Line North",
      parent_id: hall,
    });
  });

  it("keeps a newer location move when a refused update is corrected only by name", async () => {
    const make = async (name: string) =>
      (
        (await api(`/api/sites/${site.id}/locations`, "POST", { name })).body
          .location as { id: string }
      ).id;
    const id = await make("Saw Station");
    const requestedParent = await make("Workshop");
    const currentParent = await make("Fabrication");
    const pia = await offlinePhone(PIA, "pia-protect-newer-parent");
    pia.device.store.update("location", id, {
      name: "x".repeat(201),
      parent_id: requestedParent,
    });
    await pia.device.engine.syncUntilDrained();
    const [refused] = pia.device.store.notApplied();
    assert.equal(refused?.reason, "invalid");

    assert.equal(
      (await api(`/api/locations/${id}`, "PATCH", { parent_id: currentParent }))
        .status,
      200,
    );
    await pia.device.engine.syncUntilDrained();
    const inbox = await api(
      `/api/sites/${site.id}/conflicts`,
      "GET",
      undefined,
      pia.device.token,
    );
    assert.equal(inbox.status, 200);
    const visible = (
      inbox.body.refused as Array<{
        change_id: string;
        base: Record<string, number>;
        record: { field_versions: Record<string, number> };
      }>
    ).find(({ change_id }) => change_id === refused.change.change_id);
    assert.deepEqual(visible?.base, refused.change.base);
    assert.ok(
      (visible?.record.field_versions.parent_id ?? 0) >
        (refused.change.base.parent_id ?? 0),
    );

    pia.device.store.resend(refused.change.change_id, {
      name: "Saw Station 2",
    });
    await pia.device.engine.syncUntilDrained();
    assert.deepEqual(pia.device.store.notApplied(), []);
    const record = pia.device.store.record("location", id);
    assert.equal(record?.data.name, "Saw Station 2");
    assert.equal(record?.data.parent_id, currentParent);
    const clash = pia.device.store
      .records("sync_conflict")
      .find(({ data }) => data.record_id === id && data.field === "parent_id");
    assert.equal(clash?.data.client_value, requestedParent);
    assert.equal(clash?.data.server_value, currentParent);
    assert.equal(clash?.data.status, "open");
  });

  it("keeps a later phone choice as not applied when the web settled first, until the person says OK", async () => {
    const created = await api(`/api/sites/${site.id}/locations`, "POST", {
      name: "Mill",
    });
    const id = (created.body.location as { id: string }).id;
    const pia = await offlinePhone(PIA, "pia-phone-2");
    pia.faults.setProfile({ offline: true });
    await api(`/api/locations/${id}`, "PATCH", { name: "Mill North" });
    pia.device.store.update("location", id, { name: "Mill South" });
    pia.faults.setProfile({ offline: false });
    await pia.device.engine.syncUntilDrained();
    const [conflict] = conflictsOn(pia.device.store, id);
    assert.ok(conflict);

    pia.faults.setProfile({ offline: true });
    const seen = fieldVersion(pia.device.store, "location", id, "name");
    const late = pia.device.store.command("sync_conflict", conflict.id, {
      kind: "settle",
      keep: "device",
      seen,
    });
    assert.equal(
      (await webSettle(conflict.id, { kind: "settle", keep: "server", seen }))
        .outcome,
      "applied",
    );
    pia.faults.setProfile({ offline: false });
    await pia.device.engine.push();
    await pia.device.engine.pull();

    const [notApplied] = pia.device.store.notApplied();
    assert.equal(notApplied?.change.change_id, late);
    assert.equal(notApplied?.reason, "settled_first");
    const settled = pia.device.store.record("sync_conflict", conflict.id)?.data;
    assert.equal(settled?.status, "resolved");
    assert.equal(settled?.resolved_name, "Sam Supervisor");
    assert.equal(
      pia.device.store.record("location", id)?.data.name,
      "Mill North",
    );

    pia.device.store.discard(late);
    assert.deepEqual(pia.device.store.notApplied(), []);
    await pia.device.engine.syncUntilDrained();
    assert.deepEqual(pia.device.store.outbox(), []);
    const audit = await h.pool.query(
      `SELECT after_value ->> 'op' AS op, after_value ->> 'reason' AS reason FROM audit_entry
       WHERE table_name = 'sync_change' AND record_id = $1 ORDER BY id`,
      [conflict.id],
    );
    assert.deepEqual(audit.rows, [
      { op: "command", reason: "settled_first" },
      { op: "discard", reason: null },
    ]);
  });

  it("lets the author discard a refused change, or correct and resend it, and leaves nothing behind", async () => {
    const created = await api(`/api/sites/${site.id}/locations`, "POST", {
      name: "Paint Shop",
    });
    const id = (created.body.location as { id: string }).id;
    const tom = await offlinePhone(TOM, "tom-phone");
    tom.device.store.update("location", id, { name: "Paint Shop 2" });
    await tom.device.engine.syncUntilDrained().catch(() => {});
    assert.equal(
      tom.device.store.recordSyncState("location", id),
      "needs_review",
    );
    const [refused] = tom.device.store.notApplied();
    assert.equal(refused?.reason, "not_allowed");
    assert.equal(
      tom.device.store.record("location", id)?.data.name,
      "Paint Shop 2",
      "the device keeps what was entered",
    );
    tom.device.store.discard(refused?.change.change_id ?? "");
    await tom.device.engine.syncUntilDrained();
    assert.equal(
      tom.device.store.record("location", id)?.data.name,
      "Paint Shop",
    );
    assert.equal(tom.device.store.recordSyncState("location", id), "synced");
    assert.deepEqual(tom.device.store.outbox(), []);

    const pia = await offlinePhone(PIA, "pia-phone-3");
    pia.device.store.update("location", id, { name: "x".repeat(201) });
    await pia.device.engine.syncUntilDrained().catch(() => {});
    const [invalid] = pia.device.store.notApplied();
    assert.equal(invalid?.reason, "invalid");
    pia.device.store.resend(invalid?.change.change_id ?? "", {
      name: "Paint Shop North",
    });
    assert.deepEqual(pia.device.store.notApplied(), []);
    await pia.device.engine.syncUntilDrained();
    assert.equal(
      pia.device.store.record("location", id)?.data.name,
      "Paint Shop North",
    );
    assert.equal(pia.device.store.recordSyncState("location", id), "synced");
    assert.deepEqual(pia.device.store.outbox(), []);
  });

  it("settles a clash on an asset's serial number with a corrected value on every device", async () => {
    const loc = await api(`/api/sites/${site.id}/locations`, "POST", {
      name: "Valve Gallery",
    });
    const asset = await api(`/api/sites/${site.id}/assets`, "POST", {
      name: "Intake Pump",
      location_id: (loc.body.location as { id: string }).id,
      serial_number: "HP-240",
    });
    const id = (asset.body.asset as { id: string }).id;
    const pia = await offlinePhone(PIA, "pia-phone-4");
    const sam = await offlinePhone(SAM, "sam-phone-4");
    pia.faults.setProfile({ offline: true });
    assert.equal(
      (await api(`/api/assets/${id}`, "PATCH", { serial_number: "HP-241" }))
        .status,
      200,
    );
    pia.device.store.update("asset", id, { serial_number: "HP-247" });
    pia.faults.setProfile({ offline: false });
    await pia.device.engine.syncUntilDrained();
    await sam.device.engine.syncUntilDrained();
    const [conflict] = conflictsOn(sam.device.store, id);
    assert.equal(conflict?.data.detail, true, "a Supervisor sees both values");
    assert.equal(conflict?.data.client_value, "HP-247");

    const seen = fieldVersion(sam.device.store, "asset", id, "serial_number");
    sam.device.store.command("sync_conflict", conflict?.id ?? "", {
      kind: "settle",
      keep: "corrected",
      value: "HP-248",
      seen,
    });
    await sam.device.engine.syncUntilDrained();
    await pia.device.engine.syncUntilDrained();
    for (const phone of [pia.device, sam.device]) {
      assert.equal(
        phone.store.record("asset", id)?.data.serial_number,
        "HP-248",
      );
      assert.equal(phone.store.recordSyncState("asset", id), "synced");
    }
  });

  it("never lets a Planner's phone hold another person's clash values", async () => {
    const created = await api(`/api/sites/${site.id}/locations`, "POST", {
      name: "Dock",
    });
    const id = (created.body.location as { id: string }).id;
    const sam = await offlinePhone(SAM, "sam-phone-5");
    const pia: Device = (await offlinePhone(PIA, "pia-phone-5")).device;
    sam.faults.setProfile({ offline: true });
    await api(`/api/locations/${id}`, "PATCH", { name: "Dock A" });
    sam.device.store.update("location", id, { name: "Dock B" });
    sam.faults.setProfile({ offline: false });
    await sam.device.engine.syncUntilDrained();
    await pia.engine.syncUntilDrained();
    const [marker] = conflictsOn(pia.store, id);
    assert.equal(marker?.data.detail, false);
    assert.equal(marker?.data.client_value, undefined);
    assert.equal(pia.store.recordSyncState("location", id), "needs_review");
  });
});
