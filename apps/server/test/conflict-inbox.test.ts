import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createRecord, type Site, withActor } from "@hum/db";
import type { Role } from "@hum/session";
import type { Change, Json, Receipt } from "@hum/sync";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/**
 * The Conflict Inbox on the server (#76): who sees a clash, the first choice
 * to reach Hum stands, nothing is overwritten unseen, and every choice,
 * refusal and discard is in the audit trail (WO rules 19 and 21,
 * Foundation rule 14).
 */
describe("Conflict Inbox on the server (#76)", () => {
  let h: SyncHarness;
  let site: Site;
  let ADA: string;
  let PIA: string;
  let SAM: string;
  let STEVE: string;
  let VIC: string;
  let TOM: string;
  const tokens = new Map<string, string>();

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
    ADA = h.admin;
    PIA = await h.person("Pia Planner");
    SAM = await h.person("Sam Supervisor");
    STEVE = await h.person("Steve Storekeeper");
    VIC = await h.person("Vic Viewer");
    TOM = await h.person("Tom Technician");
    site = await h.createSite("Clash Plant", []);
    await member(PIA, ["Planner"]);
    await member(SAM, ["Supervisor"]);
    await member(STEVE, ["Storekeeper"]);
    await member(VIC, ["Viewer"]);
    await member(TOM, ["Technician"]);
    for (const p of [ADA, PIA, SAM, STEVE, VIC, TOM])
      tokens.set(p, (await h.signIn(p)).token);
  });
  after(() => h.close());

  const token = (person: string) => tokens.get(person) ?? "";

  async function push(
    person: string,
    change: Omit<Change, "change_id" | "made_at"> & { change_id?: string },
  ): Promise<Receipt> {
    const { receipts } = await h.httpTransport(token(person)).push({
      changes: [
        {
          change_id: randomUUID(),
          made_at: new Date().toISOString(),
          ...change,
        },
      ],
    });
    const receipt = receipts[0];
    assert.ok(receipt);
    return receipt;
  }

  async function newLocation(name: string): Promise<string> {
    const id = randomUUID();
    const r = await push(ADA, {
      table: "location",
      record_id: id,
      site_id: site.id,
      op: "create",
      fields: { name, parent_id: null },
      base: {},
    });
    assert.equal(r.outcome, "applied");
    return id;
  }

  const edit = (
    person: string,
    id: string,
    fields: Record<string, Json>,
    base: Record<string, number>,
  ) =>
    push(person, {
      table: "location",
      record_id: id,
      site_id: site.id,
      op: "update",
      fields,
      base,
    });

  async function nameVersion(id: string): Promise<number> {
    const res = await h.pool.query<{ v: number | null }>(
      "SELECT (field_versions ->> 'name')::int AS v FROM location WHERE id = $1",
      [id],
    );
    return res.rows[0]?.v ?? 0;
  }

  async function nameOf(id: string): Promise<string> {
    const res = await h.pool.query<{ name: string }>(
      "SELECT name FROM location WHERE id = $1",
      [id],
    );
    return res.rows[0]?.name ?? "";
  }

  /** Ada renames it in Hum; then `author`'s device, still on the first name, renames it too. */
  async function clash(author: string, server: string, device: string) {
    const id = await newLocation("Pump Room");
    assert.equal(
      (await edit(ADA, id, { name: server }, { name: 0 })).outcome,
      "applied",
    );
    const r = await edit(author, id, { name: device }, { name: 0 });
    assert.equal(r.outcome, "conflict");
    assert.ok(r.outcome === "conflict");
    const conflict = r.conflicts[0]?.id ?? "";
    return { id, conflict };
  }

  const settle = (
    person: string,
    conflict: string,
    fields: Record<string, Json>,
    change_id?: string,
  ) =>
    push(person, {
      ...(change_id ? { change_id } : {}),
      table: "sync_conflict",
      record_id: conflict,
      site_id: site.id,
      op: "command",
      fields,
      base: {},
    });

  async function pulledConflict(person: string, id: string) {
    const { pages } = await h
      .httpTransport(token(person))
      .pull({ cursors: {} });
    return pages
      .find((p) => p.site_id === site.id)
      ?.rows.find((r) => r.table === "sync_conflict" && r.row.id === id)?.row;
  }

  async function inbox(person: string) {
    const res = await h.app.request(`/api/sites/${site.id}/conflicts`, {
      headers: h.bearer(token(person)),
    });
    assert.equal(res.status, 200);
    return (await res.json()) as {
      open: Array<{
        row: Record<string, unknown>;
        record: { value: unknown; field_version: number } | null;
      }>;
      refused: Array<{ change_id: string; fields: Record<string, unknown> }>;
      settled_first: Array<{ row: Record<string, unknown>; change_id: string }>;
      may_settle_own: boolean;
      sees_all: boolean;
    };
  }

  async function trail(person: string, record: string, table = "location") {
    const res = await h.app.request(
      `/api/sites/${site.id}/audit?record=${record}&table=${table}`,
      { headers: h.bearer(token(person)) },
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      entries: Array<{
        action: string;
        actorName: string;
        offline: boolean;
        clash?: true;
        fields: Array<{
          name: string;
          before: string | null;
          after: string | null;
        }>;
      }>;
    };
    return body.entries;
  }

  it("shows both values only to the author and to Supervisors, Managers and Admins; others get the marker", async () => {
    const { id, conflict } = await clash(
      PIA,
      "Pump Room East",
      "Pump Room West",
    );
    for (const person of [PIA, SAM, ADA]) {
      const row = await pulledConflict(person, conflict);
      assert.equal(row?.detail, true, person);
      assert.equal(row?.client_value, "Pump Room West");
      assert.equal(row?.server_value, "Pump Room East");
      assert.equal(row?.client_name, "Pia Planner");
    }
    for (const person of [STEVE, VIC]) {
      const row = await pulledConflict(person, conflict);
      assert.equal(row?.detail, false, person);
      assert.equal(row?.record_id, id);
      assert.equal(row?.status, "open");
      assert.equal("client_value" in (row ?? {}), false);
      assert.equal("client_person_id" in (row ?? {}), false);
    }
    const steve = await inbox(STEVE);
    const marker = steve.open.find((c) => c.row.id === conflict);
    assert.equal(marker?.row.detail, false);
    assert.equal(steve.sees_all, false);
    const sam = await inbox(SAM);
    assert.equal(sam.open.find((c) => c.row.id === conflict)?.row.detail, true);
    assert.equal(sam.sees_all, true);
    assert.equal((await inbox(VIC)).may_settle_own, false);
  });

  it("merges edits to different fields with no conflict", async () => {
    const id = await newLocation("Boiler House");
    const parent = await newLocation("North Wing");
    await edit(ADA, id, { name: "Boiler House 2" }, { name: 0 });
    const r = await edit(PIA, id, { parent_id: parent }, { parent_id: 0 });
    assert.equal(r.outcome, "applied");
    assert.ok(r.outcome === "applied");
    assert.equal(r.conflicts.length, 0);
    assert.equal(await nameOf(id), "Boiler House 2");
  });

  it("counts a field changed and changed back, and one person on two devices (WO rule 19)", async () => {
    const id = await newLocation("Compressor Bay");
    await edit(ADA, id, { name: "Compressor Bay B" }, { name: 0 });
    await edit(
      ADA,
      id,
      { name: "Compressor Bay" },
      { name: await nameVersion(id) },
    );
    const secondDevice = await h.signIn(ADA);
    const {
      receipts: [r],
    } = await h.httpTransport(secondDevice.token).push({
      changes: [
        {
          change_id: randomUUID(),
          made_at: new Date().toISOString(),
          table: "location",
          record_id: id,
          site_id: site.id,
          op: "update",
          fields: { name: "Compressor Bay C" },
          base: { name: 0 },
        },
      ],
    });
    assert.ok(
      r?.outcome === "conflict",
      "Ada's second device clashes with her first",
    );
    const row = await pulledConflict(ADA, r.conflicts[0]?.id ?? "");
    assert.equal(row?.server_value, "Compressor Bay");
    assert.equal(row?.base_value, "Compressor Bay");
    assert.deepEqual(
      ((row?.server_steps ?? []) as Array<{ value: string }>).map(
        (s) => s.value,
      ),
      ["Compressor Bay B", "Compressor Bay"],
    );
    assert.equal(row?.client_person_id, ADA);
    assert.equal(row?.client_device_id, secondDevice.device_id);
    assert.equal(row?.server_updated_by, ADA);
  });

  it("lets only the author or a Supervisor+ choose; the first choice stands and a later one is kept, not applied", async () => {
    const { id, conflict } = await clash(PIA, "Mill East", "Mill West");
    const seen = await nameVersion(id);
    assert.equal(
      (await settle(STEVE, conflict, { kind: "settle", keep: "server", seen }))
        .outcome,
      "refused",
    );
    const viewer = await settle(VIC, conflict, {
      kind: "settle",
      keep: "server",
      seen,
    });
    assert.ok(viewer.outcome === "refused");
    assert.equal(viewer.reason, "not_allowed");

    const first = await settle(SAM, conflict, {
      kind: "settle",
      keep: "device",
      seen,
    });
    assert.equal(first.outcome, "applied");
    assert.equal(await nameOf(id), "Mill West");

    const later = await settle(PIA, conflict, {
      kind: "settle",
      keep: "server",
      seen,
    });
    assert.ok(later.outcome === "refused");
    assert.equal(later.reason, "settled_first");
    assert.equal(await nameOf(id), "Mill West");

    const row = await pulledConflict(PIA, conflict);
    assert.equal(row?.status, "resolved");
    assert.equal(row?.resolution, "device");
    assert.equal(row?.resolved_value, "Mill West");
    assert.equal(row?.resolved_name, "Sam Supervisor");

    const pia = await inbox(PIA);
    const item = pia.settled_first.find((s) => s.row.id === conflict);
    assert.equal(
      item?.change_id,
      later.change_id,
      "Pia's device sees its choice wasn't applied",
    );

    const actions = (await trail(SAM, id)).map((e) => e.action);
    assert.ok(actions.includes("Two values clashed"));
    assert.ok(actions.includes("Conflict settled"));
    assert.ok(actions.includes("Choice not applied, settled first"));
    const settled = (await trail(SAM, id)).find(
      (e) => e.action === "Conflict settled",
    );
    assert.equal(settled?.actorName, "Sam Supervisor");
    assert.ok(
      settled?.fields.some((f) => f.name === "Kept" && f.after === "Mill West"),
    );

    // OK clears it, and the discard is in the trail too.
    const ok = await push(PIA, {
      table: "sync_conflict",
      record_id: conflict,
      site_id: site.id,
      op: "discard",
      fields: { change_id: later.change_id },
      base: {},
    });
    assert.equal(ok.outcome, "applied");
    assert.equal(
      (await inbox(PIA)).settled_first.some((s) => s.row.id === conflict),
      false,
    );
    assert.ok(
      (await trail(PIA, id)).some(
        (e) => e.action === "Not applied change discarded",
      ),
    );
    // Steve didn't make the clash and doesn't settle anyone's: he sees only
    // his own refused attempt, never the values or Pia's choice.
    assert.deepEqual(
      (await trail(STEVE, id))
        .filter((e) => /Conflict|not applied|discarded/i.test(e.action))
        .map((e) => e.action),
      ["Change not applied"],
    );
  });

  it("applies a choice once when it is sent again", async () => {
    const { conflict, id } = await clash(PIA, "Dock A", "Dock B");
    const change_id = randomUUID();
    const seen = await nameVersion(id);
    const one = await settle(
      PIA,
      conflict,
      { kind: "settle", keep: "device", seen },
      change_id,
    );
    const two = await settle(
      PIA,
      conflict,
      { kind: "settle", keep: "device", seen },
      change_id,
    );
    assert.equal(one.outcome, "applied");
    assert.equal(two.replayed, true);
    assert.equal(await nameOf(id), "Dock B");
  });

  it("never overwrites a value changed after the person looked", async () => {
    const { id, conflict } = await clash(PIA, "Tank Farm 1", "Tank Farm 2");
    const seen = await nameVersion(id);
    await edit(ADA, id, { name: "Tank Farm 3" }, { name: seen });
    const stale = await settle(PIA, conflict, {
      kind: "settle",
      keep: "device",
      seen,
    });
    assert.ok(stale.outcome === "refused");
    assert.equal(stale.detail, "conflict_changed");
    assert.equal(await nameOf(id), "Tank Farm 3");
    const fresh = await settle(PIA, conflict, {
      kind: "settle",
      keep: "device",
      seen: await nameVersion(id),
    });
    assert.equal(fresh.outcome, "applied");
    assert.equal(await nameOf(id), "Tank Farm 2");
  });

  it("checks a corrected value like any edit and keeps both originals in the trail", async () => {
    const { id, conflict } = await clash(PIA, "Lab 1", "Lab 2");
    const seen = await nameVersion(id);
    const blank = await settle(PIA, conflict, {
      kind: "settle",
      keep: "corrected",
      value: " ",
      seen,
    });
    assert.ok(blank.outcome === "refused");
    assert.equal(blank.reason, "invalid");
    const parent = await settle(PIA, conflict, {
      kind: "settle",
      keep: "corrected",
      value: null,
      seen: 99,
    });
    assert.ok(parent.outcome === "refused");
    const ok = await settle(PIA, conflict, {
      kind: "settle",
      keep: "corrected",
      value: "Lab 1A",
      seen,
    });
    assert.equal(ok.outcome, "applied");
    assert.equal(await nameOf(id), "Lab 1A");
    const settled = (await trail(PIA, id)).find(
      (e) => e.action === "Conflict settled",
    );
    const names = new Map(settled?.fields.map((f) => [f.name, f.after]));
    assert.equal(names.get("Kept"), "Lab 1A");
    const opened = (await trail(PIA, id)).find(
      (e) => e.action === "Two values clashed",
    );
    assert.equal(opened?.clash, true);
    assert.equal(opened?.actorName, "Pia Planner");
    assert.deepEqual(opened?.fields, [
      { name: "Name", before: "Lab 1", after: "Lab 2" },
    ]);
    const exported = await h.app.request(
      `/api/sites/${site.id}/audit/exports`,
      {
        method: "POST",
        headers: {
          ...h.bearer(token(ADA)),
          "content-type": "application/json",
        },
        body: JSON.stringify({}),
      },
    );
    assert.equal(exported.status, 200);
    const csv = await exported.text();
    assert.match(csv, /"Conflict opened","Value in Hum","","Lab 1"/);
    assert.match(csv, /"Conflict opened","Device value","","Lab 2"/);
  });

  it("shows each historical clash as its field and both values in the record's words, with no ids or keys (#238)", async () => {
    const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-/i;
    const opened = async (record: string, table = "location") => {
      const entries = (await trail(PIA, record, table)).filter(
        (e) => e.action === "Two values clashed",
      );
      assert.equal(entries.length, 1);
      const [entry] = entries;
      assert.ok(entry);
      assert.equal(entry.clash, true);
      assert.doesNotMatch(JSON.stringify(entry.fields), uuid);
      assert.doesNotMatch(
        JSON.stringify(entry.fields),
        /_id|_value|conflict_inbox|serial_number|field_values/,
      );
      return entry.fields;
    };

    // A location's parent: both places by code and name.
    const north = await newLocation("North Hall");
    const south = await newLocation("South Hall");
    const bay = await newLocation("Wash Bay");
    assert.equal(
      (await edit(ADA, bay, { parent_id: north }, { parent_id: 0 })).outcome,
      "applied",
    );
    assert.equal(
      (await edit(PIA, bay, { parent_id: south }, { parent_id: 0 })).outcome,
      "conflict",
    );
    const code = async (id: string) =>
      (
        await h.pool.query<{ code: string }>(
          "SELECT code FROM location WHERE id = $1",
          [id],
        )
      ).rows[0]?.code;
    assert.deepEqual(await opened(bay), [
      {
        name: "Inside",
        before: `${await code(north)} North Hall`,
        after: `${await code(south)} South Hall`,
      },
    ]);

    // An asset's type, install date and type values: names, never ids.
    const types = new Map(
      (
        await h.pool.query<{
          id: string;
          name: string;
          fields: Array<{
            id: string;
            name: string;
            options?: Array<{ id: string; label: string }>;
          }>;
        }>("SELECT id::text, name, fields FROM asset_type")
      ).rows.map((t) => [t.name, t]),
    );
    const pump = types.get("Pump");
    const seal = pump?.fields.find((f) => f.name === "Seal type");
    const fluid = pump?.fields.find((f) => f.name === "Fluid");
    const option = (label: string) =>
      seal?.options?.find((o) => o.label === label)?.id ?? "";
    assert.ok(pump && seal && fluid);
    const asset = async (name: string) => {
      const id = randomUUID();
      const r = await push(ADA, {
        table: "asset",
        record_id: id,
        site_id: site.id,
        op: "create",
        fields: {
          name,
          location_id: north,
          parent_id: null,
          state: "in_service",
          make: null,
          model: null,
          serial_number: null,
          installed_on: null,
          asset_type_id: pump.id,
          field_values: {},
        },
        base: {},
      });
      assert.equal(r.outcome, "applied");
      return id;
    };
    const editAsset = (
      person: string,
      id: string,
      fields: Record<string, Json>,
      base: Record<string, number>,
    ) =>
      push(person, {
        table: "asset",
        record_id: id,
        site_id: site.id,
        op: "update",
        fields,
        base,
      });

    const typed = await asset("Feed Pump");
    for (const [person, type] of [
      [ADA, "Valve"],
      [PIA, "Motor"],
    ] as const)
      await editAsset(
        person,
        typed,
        { asset_type_id: types.get(type)?.id ?? "" },
        { asset_type_id: 0 },
      );
    assert.deepEqual(await opened(typed, "asset"), [
      { name: "Asset type", before: "Valve", after: "Motor" },
    ]);

    const dated = await asset("Return Pump");
    await editAsset(ADA, dated, { installed_on: "2026-01-12" }, {});
    await editAsset(
      PIA,
      dated,
      { installed_on: "2026-02-03" },
      {
        installed_on: 0,
      },
    );
    assert.deepEqual(await opened(dated, "asset"), [
      { name: "Installed", before: "2026-01-12", after: "2026-02-03" },
    ]);

    const numbered = await asset("Serial Pump");
    const originalSerial = "33061d95-6439-4fda-8083-54ff01fbf788";
    const enteredSerial = "26095495-9845-4e7a-a787-4207b5d159e3";
    await editAsset(ADA, numbered, { serial_number: originalSerial }, {});
    await editAsset(
      PIA,
      numbered,
      { serial_number: enteredSerial },
      { serial_number: 0 },
    );
    const serialClash = (await trail(PIA, numbered, "asset")).find(
      (entry) => entry.action === "Two values clashed",
    );
    assert.deepEqual(serialClash?.fields, [
      {
        name: "Serial number",
        before: originalSerial,
        after: enteredSerial,
        format: "code",
      },
    ]);

    const valued = await asset("Dosing Pump");
    await editAsset(
      ADA,
      valued,
      { field_values: { [seal.id]: option("Mechanical") } },
      {},
    );
    await editAsset(
      PIA,
      valued,
      { field_values: { [seal.id]: option("Packing"), [fluid.id]: "Brine" } },
      { field_values: 0 },
    );
    assert.deepEqual(await opened(valued, "asset"), [
      {
        name: "Type fields",
        before: "Seal type: Mechanical",
        after: "Seal type: Packing\nFluid: Brine",
      },
    ]);

    // A reference Hum can't name. A column with no words can't reach a
    // trail: audit-columns.test.ts fails first.
    const [{ change_id } = { change_id: "" }] = (
      await h.pool.query<{ change_id: string }>(
        "SELECT change_id FROM sync_conflict WHERE record_id = $1",
        [bay],
      )
    ).rows;
    const odd = await newLocation("Odd Room");
    await withActor(h.pool, PIA, (tx) =>
      createRecord(tx, "sync_conflict", {
        site_id: site.id,
        table_name: "location",
        record_id: odd,
        field: "parent_id",
        base_value: JSON.stringify(null),
        server_value: JSON.stringify(randomUUID()),
        client_value: JSON.stringify(null),
        base_field_version: 0,
        server_field_version: 1,
        server_updated_by: ADA,
        client_person_id: PIA,
        client_device_id: "device-odd",
        change_id,
      }),
    );
    assert.deepEqual(await opened(odd), [
      { name: "Inside", before: "Not available", after: null },
    ]);
  });

  it("undoes the chooser's own choice while nothing changed since, and opens the conflict again", async () => {
    const { id, conflict } = await clash(PIA, "Yard 1", "Yard 2");
    const seen = await nameVersion(id);
    const chose = await settle(SAM, conflict, {
      kind: "settle",
      keep: "device",
      seen,
    });
    assert.equal(await nameOf(id), "Yard 2");
    const notHis = await settle(PIA, conflict, {
      kind: "undo",
      change_id: chose.change_id,
    });
    assert.ok(notHis.outcome === "refused");
    const undone = await settle(SAM, conflict, {
      kind: "undo",
      change_id: chose.change_id,
    });
    assert.equal(undone.outcome, "applied");
    assert.equal(await nameOf(id), "Yard 1");
    assert.equal((await pulledConflict(SAM, conflict))?.status, "open");
    assert.ok((await trail(SAM, id)).some((e) => e.action === "Choice undone"));

    const again = await settle(SAM, conflict, {
      kind: "settle",
      keep: "device",
      seen: await nameVersion(id),
    });
    await edit(ADA, id, { name: "Yard 9" }, { name: await nameVersion(id) });
    const late = await settle(SAM, conflict, {
      kind: "undo",
      change_id: again.change_id,
    });
    assert.ok(
      late.outcome === "refused",
      "an edit after the choice is never undone",
    );
    assert.equal(await nameOf(id), "Yard 9");
  });

  it("keeps a refused change for its author only, and audits it and its discard (WO rule 21)", async () => {
    const id = await newLocation("Paint Shop");
    const refused = await edit(TOM, id, { name: "Paint Shop 2" }, { name: 0 });
    assert.ok(refused.outcome === "refused");
    assert.equal(refused.reason, "not_allowed");
    const tomTrail = await trail(TOM, id);
    const entry = tomTrail.find((e) => e.action === "Change not applied");
    assert.ok(entry, "the author sees it");
    assert.ok(
      (await trail(SAM, id)).some((e) => e.action === "Change not applied"),
    );
    assert.equal(
      (await trail(STEVE, id)).some((e) => e.action === "Change not applied"),
      false,
    );
    const discard = (person: string) =>
      push(person, {
        table: "location",
        record_id: id,
        site_id: site.id,
        op: "discard",
        fields: { change_id: refused.change_id },
        base: {},
      });
    const notHis = await discard(SAM);
    assert.ok(
      notHis.outcome === "refused",
      "Admin and Supervisor included, only the author discards",
    );
    assert.equal((await discard(TOM)).outcome, "applied");
    assert.equal((await discard(TOM)).outcome, "refused");
    assert.ok(
      (await trail(TOM, id)).some(
        (e) => e.action === "Not applied change discarded",
      ),
    );
  });

  it("does not Undo over an edit that commits while Undo waits for the record", async () => {
    const { id, conflict } = await clash(PIA, "Original at Hum", "On device");
    const choice = await settle(PIA, conflict, {
      kind: "settle",
      keep: "device",
      seen: await nameVersion(id),
    });
    assert.equal(choice.outcome, "applied");
    let pending: Promise<Receipt> | undefined;
    try {
      await withActor(h.pool, ADA, async (tx) => {
        await tx.client.query(
          "SELECT 1 FROM location WHERE id = $1 FOR NO KEY UPDATE",
          [id],
        );
        pending = settle(PIA, conflict, {
          kind: "undo",
          change_id: choice.change_id,
        });
        let waiting = false;
        for (let tries = 0; tries < 40 && !waiting; tries++) {
          const { rowCount } = await h.pool.query(
            "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%FOR NO KEY UPDATE%'",
          );
          waiting = (rowCount ?? 0) > 0;
          if (!waiting) await delay(35);
        }
        assert.ok(waiting, "Undo waits for the other writer's lock");
        await tx.client.query(
          "UPDATE location SET name = 'Newer edit' WHERE id = $1",
          [id],
        );
      });
    } finally {
      await pending;
    }
    assert.equal((await pending)?.outcome, "refused");
    assert.equal(await nameOf(id), "Newer edit");
  });

  it("audits a corrected resend and allows only one decision on the author's refusal", async () => {
    const id = await newLocation("Valve Room");
    const refused = await edit(PIA, id, { name: " " }, { name: 0 });
    assert.equal(refused.outcome, "refused");
    const resend = async (actor: string) =>
      push(actor, {
        table: "location",
        record_id: id,
        site_id: site.id,
        op: "update",
        fields: { name: "Valve Room East" },
        base: { name: await nameVersion(id) },
        resends: refused.change_id,
      });
    const notAuthor = await resend(ADA);
    assert.equal(notAuthor.outcome, "refused");
    assert.equal(await nameOf(id), "Valve Room");
    assert.equal((await resend(PIA)).outcome, "applied");
    assert.equal((await resend(PIA)).outcome, "refused");
    assert.equal(await nameOf(id), "Valve Room East");
    const actions = (await trail(PIA, id)).map((entry) => entry.action);
    assert.equal(
      actions.filter((action) => action === "Corrected change resent").length,
      1,
    );
  });

  it("shows the phone's refusal to its author on web and clears its phone copy after web resends", async () => {
    const id = await newLocation("Turbine Room");
    const phone = await h.device(PIA, "turbine");
    await phone.engine.pull();
    const changeId = phone.store.update("location", id, { name: " " });
    await phone.engine.syncUntilDrained();
    const own = (await inbox(PIA)).refused.find(
      (change) => change.change_id === changeId,
    );
    assert.deepEqual(own?.fields, { name: " " });
    assert.equal(
      (await inbox(SAM)).refused.some(
        (change) => change.change_id === changeId,
      ),
      false,
    );
    const result = await push(PIA, {
      table: "location",
      record_id: id,
      site_id: site.id,
      op: "update",
      fields: { name: "East Turbine Room" },
      base: { name: await nameVersion(id) },
      resends: changeId,
    });
    assert.equal(result.outcome, "applied");
    assert.equal(
      (await inbox(PIA)).refused.some(
        (change) => change.change_id === changeId,
      ),
      false,
    );
    await phone.engine.pull();
    assert.deepEqual(phone.store.refusedChanges("location", id), []);
    assert.equal(
      phone.store.record("location", id)?.data.name,
      "East Turbine Room",
    );
  });

  it("takes a web correction of a phone's move into its own location, and clears the refusal", async () => {
    const id = await newLocation("Invalid Parent Fixture");
    const valid = await newLocation("Valid Parent Fixture");
    const inside = randomUUID();
    await push(ADA, {
      table: "location",
      record_id: inside,
      site_id: site.id,
      op: "create",
      fields: { name: "Inside Fixture", parent_id: id },
      base: {},
    });
    const phone = await h.device(PIA, "invalid-parent");
    await phone.engine.pull();
    const changeId = phone.store.update("location", id, { parent_id: id });
    await phone.engine.syncUntilDrained();
    const refused = (await inbox(PIA)).refused.find(
      (change) => change.change_id === changeId,
    ) as
      | { record: { field_versions: Record<string, number> } | null }
      | undefined;
    assert.ok(refused?.record, "the author sees the refused move on web");
    const resend = (parent: string) =>
      push(PIA, {
        table: "location",
        record_id: id,
        site_id: site.id,
        op: "update",
        fields: { parent_id: parent },
        base: { parent_id: refused.record?.field_versions.parent_id ?? 0 },
        resends: changeId,
      });
    const intoItsOwn = await resend(inside);
    assert.ok(intoItsOwn.outcome === "refused");
    assert.equal(intoItsOwn.detail, "location_cycle");
    const refusedAgain = (await inbox(PIA)).refused.find(
      (change) => change.change_id === intoItsOwn.change_id,
    );
    assert.ok(refusedAgain, "the refused correction replaces the first");
    const corrected = await push(PIA, {
      table: "location",
      record_id: id,
      site_id: site.id,
      op: "update",
      fields: { parent_id: valid },
      base: { parent_id: refused.record?.field_versions.parent_id ?? 0 },
      resends: intoItsOwn.change_id,
    });
    assert.equal(corrected.outcome, "applied");
    const now = await h.pool.query<{ parent_id: string }>(
      "SELECT parent_id FROM location WHERE id = $1",
      [id],
    );
    assert.equal(now.rows[0]?.parent_id, valid);
    assert.deepEqual(
      (await inbox(PIA)).refused.filter((change) =>
        [changeId, intoItsOwn.change_id].includes(change.change_id),
      ),
      [],
    );
    await phone.engine.pull();
    assert.deepEqual(phone.store.refusedChanges("location", id), []);
    assert.equal(phone.store.record("location", id)?.data.parent_id, valid);
  });

  it("refreshes legacy cursors and strips conflict details after the author becomes a Viewer", async () => {
    const author = await h.person("Rae Planner");
    await member(author, ["Planner"]);
    tokens.set(author, (await h.signIn(author)).token);
    const { conflict } = await clash(
      author,
      "Valve on server",
      "Valve on device",
    );
    const transport = h.httpTransport(token(author));
    const { pages } = await transport.pull({ cursors: {} });
    const cursor = pages.find((p) => p.site_id === site.id)?.cursor ?? "";
    assert.equal((await pulledConflict(author, conflict))?.detail, true);
    const {
      rows: [legacy],
    } = await h.pool.query<{ id: string }>("SELECT id FROM sync_epoch");
    assert.ok(legacy);
    await assert.rejects(
      h
        .httpTransport(token(ADA))
        .pull({ cursors: { [site.id]: `${legacy.id}:0..` } }),
      (err: Error & { refusedCursors?: string[] }) =>
        err.refusedCursors?.includes(site.id) === true,
    );
    await withActor(h.pool, ADA, (tx) =>
      tx.client.query(
        "UPDATE site_member SET roles = ARRAY['Viewer'] WHERE site_id = $1 AND person_id = $2",
        [site.id, author],
      ),
    );
    await assert.rejects(
      transport.pull({ cursors: { [site.id]: cursor } }),
      (err: Error & { refusedCursors?: string[] }) =>
        err.refusedCursors?.includes(site.id) === true,
    );
    assert.equal((await pulledConflict(author, conflict))?.detail, false);
    const listed = (await inbox(author)).open.find(
      (item) => item.row.id === conflict,
    );
    assert.equal(listed?.row.detail, false);
    assert.equal("client_value" in (listed?.row ?? {}), false);
  });

  it("lets the author discard, never resend, their refused changes after becoming a Viewer (#259)", async () => {
    const author = await h.person("Rui Planner");
    await member(author, ["Planner"]);
    tokens.set(author, (await h.signIn(author)).token);
    const room = await newLocation("Boiler Room");
    const boiler = (
      await withActor(h.pool, ADA, (tx) =>
        createRecord(tx, "asset", {
          site_id: site.id,
          location_id: room,
          name: "Boiler 1",
        }),
      )
    ).id;
    const { conflict } = await clash(PIA, "Yard on server", "Yard on device");
    const phone = await h.device(author, "rui-phone");
    await phone.engine.pull();
    const rename = phone.store.update("location", room, {
      name: "Boiler Room North",
    });
    const model = phone.store.update("asset", boiler, { model: "BX-200" });
    await withActor(h.pool, ADA, (tx) =>
      tx.client.query(
        "UPDATE site_member SET roles = ARRAY['Viewer'] WHERE site_id = $1 AND person_id = $2",
        [site.id, author],
      ),
    );
    await phone.engine.syncUntilDrained();
    assert.deepEqual(
      phone.store
        .notApplied()
        .map((r) => [r.change.change_id, r.reason])
        .sort(),
      [
        [model, "not_allowed"],
        [rename, "not_allowed"],
      ].sort(),
    );

    const view = await inbox(author);
    assert.equal(view.may_settle_own, false);
    assert.equal(view.sees_all, false);
    assert.ok(view.open.every((item) => item.row.detail === false));
    assert.deepEqual(view.settled_first, []);
    assert.deepEqual(
      view.refused.map((r) => r.change_id).sort(),
      [model, rename].sort(),
    );
    assert.deepEqual((await inbox(VIC)).refused, []);

    const resend = await push(author, {
      table: "location",
      record_id: room,
      site_id: site.id,
      op: "update",
      fields: { name: "Boiler Room N" },
      base: { name: await nameVersion(room) },
      resends: rename,
    });
    assert.ok(resend.outcome === "refused");
    assert.equal(resend.reason, "not_allowed");
    const settled = await settle(author, conflict, {
      kind: "settle",
      keep: "server",
      seen: await nameVersion(room),
    });
    assert.ok(settled.outcome === "refused");
    assert.equal(settled.reason, "not_allowed");
    // The refused resend takes the rename's place, as any refused correction does.
    assert.deepEqual(
      (await inbox(author)).refused.map((r) => r.change_id).sort(),
      [model, resend.change_id].sort(),
    );
    const discardResend = (person: string) =>
      push(person, {
        table: "location",
        record_id: room,
        site_id: site.id,
        op: "discard",
        fields: { change_id: resend.change_id },
        base: {},
      });
    assert.equal((await discardResend(VIC)).outcome, "refused");
    assert.equal((await discardResend(author)).outcome, "applied");
    phone.store.discard(model);
    await phone.engine.syncUntilDrained();
    assert.deepEqual(phone.store.notApplied(), []);
    assert.deepEqual((await inbox(author)).refused, []);
    assert.equal(await nameOf(room), "Boiler Room");
    for (const [table, id] of [
      ["location", room],
      ["asset", boiler],
    ] as const) {
      const discarded = (await trail(author, id, table)).find(
        (e) => e.action === "Not applied change discarded",
      );
      assert.equal(discarded?.actorName, "Rui Planner");
    }
  });

  it("gives a Requester no Conflict Inbox for their refused change, while a Viewer lists it (Settings rule 14, #259)", async () => {
    const author = await h.person("Rhea Planner");
    await member(author, ["Planner"]);
    tokens.set(author, (await h.signIn(author)).token);
    const room = await newLocation("Valve Room");
    const phone = await h.device(author, "rhea-phone");
    await phone.engine.pull();
    const rename = phone.store.update("location", room, {
      name: "Valve Room East",
    });
    const setRoles = (roles: string[]) =>
      withActor(h.pool, ADA, (tx) =>
        tx.client.query(
          "UPDATE site_member SET roles = $3 WHERE site_id = $1 AND person_id = $2",
          [site.id, author, roles],
        ),
      );
    await setRoles(["Requester"]);
    await phone.engine.syncUntilDrained();
    // Hum keeps the refusal for its author; only the Inbox leaves it out.
    const stored = await h.pool.query<{ outcome: string; reason: string }>(
      "SELECT outcome, response ->> 'reason' AS reason FROM sync_change WHERE change_id = $1",
      [rename],
    );
    assert.deepEqual(stored.rows, [
      { outcome: "refused", reason: "not_allowed" },
    ]);

    // A Requester has no Conflict Inbox at all (Settings rule 14).
    const asRequester = await h.app.request(`/api/sites/${site.id}/conflicts`, {
      headers: h.bearer(token(author)),
    });
    assert.equal(asRequester.status, 404);

    await setRoles(["Viewer"]);
    assert.deepEqual(
      (await inbox(author)).refused.map((r) => r.change_id),
      [rename],
    );
  });

  it("re-downloads a site when a role change changes which conflict rows a person sees", async () => {
    const transport = h.httpTransport(token(STEVE));
    const { pages } = await transport.pull({ cursors: {} });
    const cursor = pages.find((p) => p.site_id === site.id)?.cursor ?? "";
    await withActor(h.pool, h.admin, (tx) =>
      tx.client.query(
        `UPDATE site_member SET roles = ARRAY['Supervisor']
         WHERE site_id = $1 AND person_id = $2`,
        [site.id, STEVE],
      ),
    );
    await assert.rejects(
      transport.pull({ cursors: { [site.id]: cursor } }),
      (err: Error & { refusedCursors?: string[] }) =>
        err.refusedCursors?.includes(site.id) === true,
    );
  });
});
