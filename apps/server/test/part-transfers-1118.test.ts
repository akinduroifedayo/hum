import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type { AuditPage } from "@hum/session";
import type { Change, PullResponse, PushResponse } from "@hum/sync";
import { dispatchEvents } from "../src/notifications.ts";
import type { TransferView } from "../src/part-transfer-data.ts";
import { startSyncHarness } from "./sync-harness.ts";

const path = (site: string) => `/api/sites/${site}/part-transfers`;

test("transfers move physical stock once, reconcile cover and book the shipment-date value", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const sender = await h.person("Example Dispatch Technician");
  const recipient = await h.person("Example Receiving Technician");
  const receivingManager = await h.person("Example Receiving Cost Manager");
  const sourceManager = await h.person("Example Source Cost Manager");
  const outsider = await h.person("Example Other Storekeeper");
  const planner = await h.person("Example Transfer Planner");
  const source = await h.createSite(
    "Example North Works",
    [sender],
    ["Technician"],
  );
  const destination = await h.createSite(
    "Example South Works",
    [recipient],
    ["Technician"],
  );
  const other = await h.createSite(
    "Example West Works",
    [outsider],
    ["Storekeeper"],
  );

  const fixture = await withActor(h.pool, h.admin, async (tx) => {
    await updateRecord(tx, "site", source.id, { currency: "USD" });
    for (const [site, person, role] of [
      [source.id, planner, "Planner"],
      [destination.id, planner, "Planner"],
      [source.id, sourceManager, "Manager"],
      [destination.id, receivingManager, "Manager"],
      [destination.id, sender, "Viewer"],
    ]) {
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person,
        roles: [role],
      });
    }
    const part = await createRecord(tx, "part", {
      organisation_id: source.organisation_id,
      site_id: null,
      name: "Example Coupling",
      code: "EX-COUPLING",
      stock_unit: "each",
    });
    async function place(site: string, name: string) {
      const store = await createRecord(tx, "storeroom", {
        site_id: site,
        name,
      });
      const bin = await createRecord(tx, "storeroom_bin", {
        site_id: site,
        storeroom_id: store.id,
        name: "Example Bin",
      });
      const placement = await createRecord(tx, "part_bin", {
        site_id: site,
        storeroom_id: store.id,
        bin_id: bin.id,
        part_id: part.id,
        on_order: 0,
      });
      return { bin: bin.id, placement: placement.id };
    }
    const from = await place(source.id, "Example Dispatch Store");
    const to = await place(destination.id, "Example Receiving Store");
    const local = await place(source.id, "Example Local Store");
    return { part: part.id, from, to, local };
  });

  const tokens = new Map<string, string>();
  async function call<T>(
    person: string,
    url: string,
    body?: unknown,
    status = 200,
  ): Promise<T> {
    let token = tokens.get(person);
    if (!token) {
      token = (await h.signIn(person)).token;
      tokens.set(person, token);
    }
    const response = await h.app.request(url, {
      method: body === undefined ? "GET" : "POST",
      headers: { ...h.bearer(token), "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return result as T;
  }

  const begin = await call<{ reconciliation: { posted_value: number } }>(
    h.admin,
    `/api/sites/${source.id}/parts/opening-balances`,
    {
      source: "person",
      rows: [
        {
          part_id: fixture.part,
          bin_id: fixture.from.bin,
          quantity: 2,
          unit_cost: 100,
        },
      ],
    },
  );
  assert.equal(begin.reconciliation.posted_value, 200);

  async function reserve(site: string, placement: string, units: number) {
    const loc = await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "location", {
        site_id: site,
        name: "Example Repair Bay",
      }),
    );
    const job = await call<{ work_order: { id: string } }>(
      planner,
      `/api/sites/${site}/work-orders`,
      {
        asset_id: null,
        location_id: loc.id,
        title: "Replace example coupling",
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: null,
        urgency: "normal",
      },
      201,
    );
    const id = randomUUID();
    await call(
      planner,
      `/api/work-orders/${job.work_order.id}/part-reservations`,
      {
        kind: "reserve_part",
        reservation_id: id,
        part_bin_id: placement,
        quantity: units,
      },
    );
    return id;
  }
  const sendingHold = await reserve(source.id, fixture.from.placement, 2);
  const receivingHold = await reserve(destination.id, fixture.to.placement, 1);

  const shipment = randomUUID();
  const root = path(source.id);
  const incoming = `${path(destination.id)}/${shipment}`;
  const body = {
    id: shipment,
    source_part_bin_id: fixture.from.placement,
    destination_site_id: destination.id,
    destination_bin_id: fixture.to.bin,
    quantity: 1,
    source_on_hand: 2,
    made_at: "2026-01-02T08:00:00.000Z",
  };
  const { id: _, made_at, ...fields } = body;
  const queued: Change = {
    change_id: randomUUID(),
    record_id: shipment,
    site_id: source.id,
    table: "part_transfer_site",
    op: "command",
    fields: { kind: "dispatch_part_transfer", ...fields },
    base: {},
    made_at,
    made_offline: true,
  };
  const push = (person: string, change: Change) =>
    call<PushResponse>(person, "/api/sync/push", { changes: [change] });
  assert.equal(
    (await push(planner, { ...queued, change_id: randomUUID() })).receipts[0]
      ?.outcome,
    "refused",
  );
  assert.equal((await push(sender, queued)).receipts[0]?.outcome, "applied");
  assert.equal((await push(sender, queued)).receipts[0]?.replayed, true);
  assert.equal(
    (
      await push(sender, {
        ...queued,
        fields: { ...queued.fields, quantity: 2 },
      })
    ).receipts[0]?.outcome,
    "refused",
  );
  const transit = await call<TransferView>(sender, `${root}/${shipment}`);
  assert.equal(transit.status, "in_transit");
  assert.equal(transit.in_transit_quantity, 1);
  assert.equal(transit.cost, null);
  assert.equal(transit.dispatched_by, sender);
  await call(outsider, `${path(other.id)}/${shipment}`, undefined, 404);
  await call(recipient, `${root}/${shipment}`, undefined, 404);

  async function bins() {
    return (
      await h.pool.query<{ on_hand: string; reserved: string }>(
        "SELECT on_hand, reserved FROM part_bin WHERE id IN ($1, $2) ORDER BY id = $2",
        [fixture.from.placement, fixture.to.placement],
      )
    ).rows;
  }
  assert.deepEqual(await bins(), [
    { on_hand: "1.000", reserved: "1.000" },
    { on_hand: "0.000", reserved: "0.000" },
  ]);

  const received = {
    change_id: randomUUID(),
    destination_on_hand: 0,
    made_at: "2026-01-03T08:00:00.000Z",
  };
  assert.deepEqual(
    await call(recipient, `${incoming}/receive`, received, 409),
    { error: "shipment_rate_required" },
  );
  await call(sender, `${incoming}/rate`, { rate: "0.90" }, 403);
  await call(sourceManager, `${incoming}/rate`, { rate: "0.90" }, 404);
  await call(sourceManager, `${root}/${shipment}/rate`, { rate: "0.90" }, 404);
  const rated = await call<TransferView>(receivingManager, `${incoming}/rate`, {
    rate: "0.90",
  });
  assert.equal(rated.shipment_date, "2026-01-02");
  assert.equal(rated.cost?.original_value, "100.0000");
  assert.equal(rated.cost?.converted_value, "90.0000");
  assert.equal(rated.cost?.rate, "0.90000000");
  assert.equal(rated.cost?.rate_recorded_by, receivingManager);
  await call(receivingManager, `${incoming}/rate`, { rate: "0.92" }, 409);

  await call(receivingManager, `${incoming}/receive`, received, 403);
  const receipt: Change = {
    change_id: received.change_id,
    record_id: rated.sync_id,
    site_id: destination.id,
    table: "part_transfer_site",
    op: "command",
    fields: { kind: "receive_part_transfer", destination_on_hand: 0 },
    base: {},
    made_at: received.made_at,
    made_offline: true,
  };
  assert.equal(
    (await push(recipient, receipt)).receipts[0]?.outcome,
    "applied",
  );
  assert.equal((await push(recipient, receipt)).receipts[0]?.replayed, true);
  const arrival = await call<TransferView>(recipient, incoming);
  assert.equal(arrival.status, "received");
  assert.equal(arrival.in_transit_quantity, 0);
  assert.equal(arrival.received_at, received.made_at);
  assert.equal(arrival.received_by, recipient);
  assert.deepEqual(await bins(), [
    { on_hand: "1.000", reserved: "1.000" },
    { on_hand: "1.000", reserved: "1.000" },
  ]);
  const reservations = await h.pool.query<{ shortage: string }>(
    "SELECT shortage FROM work_order_part_reservation WHERE id IN ($1, $2) ORDER BY id = $2",
    [sendingHold, receivingHold],
  );
  assert.deepEqual(
    reservations.rows.map((r) => r.shortage),
    ["1.000", "0.000"],
  );

  async function books() {
    return (
      await h.pool.query<{
        currency: string;
        on_hand: string;
        stock_value: string;
      }>(
        "SELECT currency, on_hand, stock_value FROM part_site_cost WHERE part_id = $1 ORDER BY currency",
        [fixture.part],
      )
    ).rows;
  }
  const balances = [
    { currency: "EUR", on_hand: "1.000", stock_value: "90.0000" },
    { currency: "USD", on_hand: "1.000", stock_value: "100.0000" },
  ];
  assert.deepEqual(await books(), balances);

  for (const [person, site] of [
    [sender, source.id],
    [recipient, destination.id],
  ] as const) {
    const pulled = await call<PullResponse>(person, "/api/sync/pull", {
      cursors: {},
    });
    const row = pulled.pages
      .find((page) => page.site_id === site)
      ?.rows.find((r) => r.table === "part_transfer_site");
    assert.ok(row);
    const snapshot = row.row.snapshot as unknown as TransferView;
    assert.equal(snapshot.id, shipment);
    assert.equal(snapshot.cost, null);
    assert.equal(snapshot.status, "received");
    const activity = await call<AuditPage>(
      person,
      `/api/sites/${site}/audit?table=part&record=${fixture.part}`,
    );
    assert.equal(
      activity.entries.filter((entry) => entry.table === "part_transfer_site")
        .length,
      3,
    );
  }
  const audit = await h.pool.query<{
    created_by: string;
    made_offline: boolean;
  }>(
    "SELECT created_by, made_offline FROM audit_entry WHERE table_name = 'part_transfer' AND record_id = $1 ORDER BY id",
    [shipment],
  );
  assert.deepEqual(audit.rows, [
    { created_by: sender, made_offline: true },
    { created_by: receivingManager, made_offline: null },
    { created_by: recipient, made_offline: true },
  ]);
  const dispatches = (await dispatchEvents(h.pool)).filter(
    (row) => row.record_table === "part_transfer_site",
  );
  assert.deepEqual(dispatches, []);
  await dispatchEvents(h.pool);
  const notices = await h.pool.query<{ person_id: string; kind: string }>(
    "SELECT person_id, kind FROM notification WHERE record_id IN ($1, $2) ORDER BY kind, person_id",
    [shipment, rated.sync_id],
  );
  assert.deepEqual(
    notices.rows.filter((n) => n.person_id === recipient),
    [{ person_id: recipient, kind: "part_transfer_dispatched" }],
  );
  assert.deepEqual(
    notices.rows.filter((n) => n.person_id === sender),
    [{ person_id: sender, kind: "part_transfer_received" }],
  );
  assert.ok(!notices.rows.some((n) => n.person_id === outsider));

  const localBody = {
    ...body,
    id: randomUUID(),
    destination_site_id: source.id,
    destination_bin_id: fixture.local.bin,
  };
  await call(sender, root, { ...localBody, source_on_hand: 0 }, 409);
  const local = await call<TransferView>(
    sender,
    root,
    { ...localBody, source_on_hand: 1 },
    201,
  );
  assert.equal(local.needs_rate, false);
  assert.deepEqual(await books(), [
    balances[0],
    { currency: "USD", on_hand: "0.000", stock_value: "0.0000" },
  ]);
  const localValue = await call<TransferView>(
    sourceManager,
    `${root}/${local.id}`,
  );
  assert.equal(localValue.cost?.original_value, "100.0000");
  assert.equal(localValue.cost?.converted_value, "100.0000");
  await call(sender, `${root}/${local.id}/receive`, {
    ...received,
    change_id: randomUUID(),
  });
  assert.deepEqual(await books(), balances);

  // Physical issue leaves one unit outstanding at EUR 90. The next
  // shipment fills it at EUR 92 and leaves EUR 2 variance, never a new charge.
  const charge = randomUUID();
  await call(recipient, `/api/sites/${destination.id}/part-issues`, {
    id: charge,
    part_bin_id: fixture.to.placement,
    quantity: 2,
    seen_on_hand: 1,
    reason: "Example repair",
    cost_centre: "Example bench",
  });
  const second = randomUUID();
  await call(
    sender,
    root,
    {
      ...body,
      id: second,
      source_part_bin_id: fixture.local.placement,
      source_on_hand: 1,
    },
    201,
  );
  const arrivalPath = `${path(destination.id)}/${second}`;
  await call(receivingManager, arrivalPath + "/rate", { rate: "0.92" });
  const arrivalBody = {
    ...received,
    change_id: randomUUID(),
    destination_on_hand: -1,
  };
  await call(recipient, arrivalPath + "/receive", arrivalBody);
  await call(recipient, arrivalPath + "/receive", arrivalBody);
  const closed = await h.pool.query(
    "SELECT c.stock_value,c.on_hand,c.variance,h.remaining,m.amount FROM part_site_cost c JOIN part_issue_hole h USING(site_id,part_id) JOIN part_movement m ON m.id=h.id WHERE m.id=$1",
    [charge],
  );
  assert.deepEqual(closed.rows, [
    {
      stock_value: "0.0000",
      on_hand: "0.000",
      variance: "2.0000",
      remaining: "0.000",
      amount: "180.0000",
    },
  ]);
});

for (const crossSite of [false, true]) {
  test(`serial transfer preserves identity ${crossSite ? "across sites and currencies" : "between bins at one site"}`, async (t) => {
    const h = await startSyncHarness();
    t.after(() => h.close());
    const sender = await h.person("Example Dispatch Keeper");
    const recipient = crossSite
      ? await h.person("Example Receiving Keeper")
      : sender;
    const source = await h.createSite(
      "Example Source",
      [sender],
      ["Storekeeper"],
    );
    const destination = crossSite
      ? await h.createSite("Example Destination", [recipient], ["Storekeeper"])
      : source;
    const { part, from, to } = await withActor(h.pool, h.admin, async (tx) => {
      if (crossSite) {
        await updateRecord(tx, "site", source.id, { currency: "USD" });
        await updateRecord(tx, "site", destination.id, { currency: "EUR" });
        await createRecord(tx, "site_member", {
          site_id: destination.id,
          person_id: sender,
          roles: ["Viewer"],
        });
      }
      const part = await createRecord(tx, "part", {
        organisation_id: source.organisation_id,
        site_id: null,
        name: "Example Tracked Chuck",
        code: "EX-TRACKED",
        stock_unit: "each",
        tracks_serial_spares: true,
      });
      async function place(site: string, name: string) {
        const store = await createRecord(tx, "storeroom", {
          site_id: site,
          name,
        });
        const bin = await createRecord(tx, "storeroom_bin", {
          site_id: site,
          storeroom_id: store.id,
          name: "Example Bin",
        });
        const placement = await createRecord(tx, "part_bin", {
          site_id: site,
          storeroom_id: store.id,
          bin_id: bin.id,
          part_id: part.id,
        });
        return { bin: bin.id, placement: placement.id };
      }
      const from = await place(source.id, "Example Dispatch Store");
      const to = await place(destination.id, "Example Receiving Store");
      return { part: part.id, from, to };
    });
    const tokens = new Map<string, string>();
    async function call<T = unknown>(
      person: string,
      url: string,
      body?: unknown,
      status = 200,
    ) {
      let token = tokens.get(person);
      if (!token) {
        token = (await h.signIn(person)).token;
        tokens.set(person, token);
      }
      const response = await h.app.request(url, {
        method: body === undefined ? "GET" : "POST",
        headers: { ...h.bearer(token), "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const result = await response.json();
      assert.equal(response.status, status, JSON.stringify(result));
      return result as T;
    }
    const serial = "EX-TRANSFER-A";
    const stays = "EX-TRANSFER-B";
    await call(h.admin, `/api/sites/${source.id}/parts/opening-balances`, {
      source: "person",
      rows: [serial, stays].map((serial_number) => ({
        part_id: part,
        bin_id: from.bin,
        quantity: 1,
        unit_cost: 100,
        source_ref: serial_number,
        serial_number,
      })),
    });
    const picker = (site: string, bin: string) =>
      `/api/sites/${site}/part-bins/${bin}/available-serials`;
    const atSource = () => call(sender, picker(source.id, from.placement));
    const atDestination = () =>
      call(recipient, picker(destination.id, to.placement));
    assert.deepEqual(await atSource(), { serials: [serial, stays] });
    const shipment = {
      id: randomUUID(),
      source_part_bin_id: from.placement,
      destination_site_id: destination.id,
      destination_bin_id: to.bin,
      quantity: 1,
      source_on_hand: 2,
    };
    await call(sender, path(source.id), shipment, 400);
    await call(
      sender,
      path(source.id),
      { ...shipment, quantity: 2, serial_numbers: [serial, serial] },
      400,
    );
    assert.deepEqual(
      await call(
        sender,
        path(source.id),
        { ...shipment, serial_numbers: ["UNKNOWN"] },
        409,
      ),
      { error: "transfer_serials_changed" },
    );
    const dispatch = { ...shipment, serial_numbers: [serial] };
    const madeAt = new Date().toISOString();
    if (crossSite) {
      const { id, ...fields } = dispatch;
      const change: Change = {
        change_id: randomUUID(),
        record_id: id,
        site_id: source.id,
        table: "part_transfer_site",
        op: "command",
        fields: { ...fields, kind: "dispatch_part_transfer" },
        base: {},
        made_at: madeAt,
        made_offline: true,
      };
      const push = () =>
        call<PushResponse>(sender, "/api/sync/push", { changes: [change] });
      assert.equal((await push()).receipts[0]?.outcome, "applied");
      assert.equal((await push()).receipts[0]?.replayed, true);
    }
    const transit = await call<TransferView>(
      sender,
      path(source.id),
      { ...dispatch, made_at: madeAt },
      201,
    );
    assert.deepEqual(transit.serial_numbers, [serial]);
    await call(sender, path(source.id), { ...dispatch, made_at: madeAt }, 201);
    assert.deepEqual(await atSource(), { serials: [stays] });
    assert.deepEqual(await atDestination(), { serials: [] });

    const incoming = `${path(destination.id)}/${shipment.id}`;
    const receipt = { change_id: randomUUID(), destination_on_hand: 0 };
    if (crossSite) {
      await call(sender, `${incoming}/receive`, receipt, 403);
      assert.deepEqual(
        await call(recipient, `${incoming}/receive`, receipt, 409),
        {
          error: "shipment_rate_required",
        },
      );
      await call(h.admin, `${incoming}/rate`, { rate: "0.90" });
      assert.deepEqual(await atDestination(), { serials: [] });
    }
    const received = await call<TransferView>(
      recipient,
      `${incoming}/receive`,
      receipt,
    );
    assert.equal(received.status, "received");
    assert.deepEqual(received.serial_numbers, [serial]);
    await call(recipient, `${incoming}/receive`, receipt);
    assert.deepEqual(
      await call(
        recipient,
        `${incoming}/receive`,
        { ...receipt, change_id: randomUUID() },
        409,
      ),
      { error: "transfer_already_received" },
    );
    assert.deepEqual(await atSource(), { serials: [stays] });
    assert.deepEqual(await atDestination(), { serials: [serial] });
    const { rows } = await h.pool.query(
      "SELECT on_hand FROM part_bin WHERE id = $1",
      [to.placement],
    );
    assert.equal(rows[0]?.on_hand, "1.000");
  });
}
