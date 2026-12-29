import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  createRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import { csv, idIn, importRunner, upload } from "./import-runner.ts";
import { noCloseOutRequired, startSyncHarness } from "./sync-harness.ts";

function files(next: boolean) {
  const suffix = next ? " revised" : "";
  const omitted = (row: string[]) => (next ? [] : [row]);
  return [
    upload(
      csv("places.csv", [
        ["ID", "Name"],
        ["L1", `Dock${suffix}`],
        ...omitted(["L2", "Annex"]),
      ]),
      { kind: "location", heads: { Name: "name" } },
    ),
    upload(
      csv("assets.csv", [
        ["ID", "Name", "Place"],
        ["A1", `Press${suffix}`, "L1"],
        ...omitted(["A2", "Lathe", "L2"]),
      ]),
      { kind: "asset", heads: { Name: "name", Place: "location" } },
    ),
    upload(
      csv("parts.csv", [
        ["ID", "Name", "Unit", "Store", "Bin", "Qty", "Cost"],
        [
          "B1",
          `Seal${suffix}`,
          "each",
          "Spares",
          "Blue",
          next ? "99" : "4",
          next ? "31" : "2",
        ],
        ...omitted(["B2", "Ring", "each", "Spares", "Blue", "1", "3"]),
      ]),
      {
        kind: "part",
        heads: {
          Name: "name",
          Unit: "stock_unit",
          Store: "storeroom",
          Bin: "bin",
          Qty: "quantity",
          Cost: "unit_cost",
        },
      },
    ),
    upload(
      csv("meters.csv", [
        ["ID", "Name", "Asset", "Kind", "Unit", "Reading"],
        [
          "M1",
          `Cycles${suffix}`,
          "A1",
          "counter",
          "strokes",
          next ? "88" : "12",
        ],
        [next ? "M4" : "M2", "Other", next ? "A1" : "A2", "hours", "h", "7"],
      ]),
      {
        kind: "meter",
        heads: {
          Name: "name",
          Asset: "asset",
          Kind: "meter_kind",
          Unit: "unit",
          Reading: "latest_reading",
        },
      },
    ),
    upload(
      csv("plans.csv", [
        ["ID", "Title", "Asset", "Days", "Steps"],
        ["P1", "Inspect", "A1", next ? "14" : "7", "Isolate at Q4"],
        ["P3", "Guard", "A1", "5", next ? "Changed procedure" : "Keep the key"],
        [next ? "P4" : "P2", "Oil", next ? "A1" : "A2", "8", "Stop"],
      ]),
      {
        kind: "pm",
        heads: {
          Title: "title",
          Asset: "asset",
          Days: "interval_days",
          Steps: "steps",
        },
      },
    ),
    upload(
      csv("jobs.csv", [
        ["ID", "Title", "Asset", "Status", "Priority", "Type"],
        ...(next ? [["W6", "Replace", "A1", "Open", "Red", "Fix"]] : []),
        ["W1", `Repair${suffix}`, "A1", "Open", "Red", "Fix"],
        ["W3", `Prior${suffix}`, "A1", "Done", "Red", "Fix"],
        ["W4", `Check${suffix}`, "A1", "Open", "Red", "Fix"],
        [
          next ? "W5" : "W2",
          next ? "Extra" : "Old",
          "A1",
          "Open",
          "Red",
          "Fix",
        ],
      ]),
      {
        kind: "work_order",
        heads: {
          Title: "name",
          Asset: "asset",
          Status: "status",
          Priority: "priority",
          Type: "work_type",
        },
        words: {
          Status: { Open: "approved", Done: "closed" },
          Priority: { Red: "high" },
          Type: { Fix: "corrective" },
        },
      },
    ),
  ];
}

test("one source refreshes all six kinds and Undo keeps history, edits and references", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const planner = await h.person("Example Planner");
  const site = (await h.createSite("Test Yard", [planner], ["Planner"], "UTC"))
    .id;
  await noCloseOutRequired(h.appPool, site);
  await withActor(h.pool, h.admin, async (tx) => {
    const store = await createRecord(tx, "storeroom", {
      site_id: site,
      name: "Spares",
    });
    await createRecord(tx, "storeroom_bin", {
      site_id: site,
      storeroom_id: store.id,
      name: "Blue",
    });
  });
  const api = importRunner(h, (await h.signIn(h.admin)).token, site);
  const first = await api.load(...files(false));
  assert.equal(first.counts.new, 15, JSON.stringify(first.outcomes));
  const id = (key: string) => idIn(first, key);
  const row = async (table: string, key: string) =>
    (await h.pool.query(`SELECT * FROM ${table} WHERE id=$1`, [id(key)]))
      .rows[0];
  const protectedRows = async () => [
    await row("work_order", "W3"),
    await row("pm", "P3"),
    (
      await h.pool.query("SELECT * FROM meter_reading WHERE meter_id=$1", [
        id("M1"),
      ])
    ).rows,
    (
      await h.pool.query("SELECT * FROM part_site_cost WHERE part_id=$1", [
        id("B1"),
      ])
    ).rows,
    (
      await h.pool.query(
        "SELECT * FROM work_order_import WHERE work_order_id=$1",
        [id("W3")],
      )
    ).rows,
  ];
  const state = async (added = false) => {
    const order = await row("work_order", "W1");
    const asset = await row("asset", "A1");
    const pm = await row("pm", "P1");
    assert.equal(order.deleted_at, null);
    assert.equal(order.undone_at, null);
    assert.equal(order.asset_id, id("A1"));
    assert.equal(order.location_id, id("L1"));
    assert.equal(asset.location_id, id("L1"));
    assert.equal(pm.asset_id, id("A1"));
    assert.deepEqual(
      (
        await h.pool.query(
          `SELECT p.switched_off,v.approved_at FROM pm p JOIN document d ON d.pm_id=p.id JOIN document_version v ON v.document_id=d.id WHERE p.site_id=$1 AND p.deleted_at IS NULL`,
          [site],
        )
      ).rows,
      Array(added ? 4 : 3).fill({ switched_off: true, approved_at: null }),
    );
    return [
      (await row("location", "L1")).name,
      asset.name,
      (await row("part", "B1")).name,
      (await row("meter", "M1")).name,
      pm.interval_days,
      order.title,
    ];
  };
  const before = await state();
  assert.deepEqual(before, ["Dock", "Press", "Seal", "Cycles", 7, "Repair"]);
  assert.deepEqual(
    (
      await h.pool.query(
        "SELECT on_hand::float, average_cost::float, stock_value::float FROM part_site_cost WHERE part_id=$1",
        [id("B1")],
      )
    ).rows,
    [{ on_hand: 4, average_cost: 2, stock_value: 8 }],
  );
  assert.equal((await row("work_order", "W3")).status, "closed");
  const history = await protectedRows();
  const phone = await h.device(planner, randomUUID());
  await phone.engine.syncUntilDrained();
  phone.store.update("work_order", id("W1"), { title: "Offline repair" });
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "work_order", id("W4"), { title: "Local check" }),
  );
  const newer = files(true).map((f) => ({
    ...f,
    sources: f.sources.map((s) => ({
      ...s,
      continues: first.id,
      continues_file: f.file_name,
    })),
  }));
  const preview = await api.preview(...newer);
  assert.equal(preview.counts.refreshed, 6, JSON.stringify(preview.outcomes));
  const noise = async () =>
    (
      await h.pool.query(
        `SELECT (SELECT count(*) FROM hum_event) AS events,
            (SELECT count(*) FROM notification) AS notes,
            (SELECT count(*) FROM mail_queue) AS mail`,
      )
    ).rows;
  const quiet = await noise();
  const batch = await api.load(...newer);
  assert.deepEqual(await noise(), quiet);
  assert.equal(batch.counts.new, 4);
  assert.equal(batch.missing.length, 6);
  assert.equal((await api.look(first.id)).state, "later");
  assert.deepEqual(new Set(batch.missing), new Set(preview.missing));
  const keys = {
    location: "L",
    asset: "A",
    part: "B",
    meter: "M",
    pm: "P",
    work_order: "W",
  };
  for (const [kind, key] of Object.entries(keys)) {
    assert.deepEqual(
      batch.missing.filter((r) => r.kind === kind).map((r) => r.id),
      [id(`${key}2`)],
    );
    assert.equal((await row(kind, `${key}2`)).deleted_at, null);
    assert.equal(idIn(batch, `${key}1`), id(`${key}1`));
    assert.equal(
      batch.outcomes.find((o) => o.source_id === `${key}1`)?.result,
      "refreshed",
    );
  }
  assert.deepEqual(
    batch.outcomes
      .filter((o) => o.result === "skipped")
      .map((o) => o.source_id)
      .sort(),
    ["P3", "W3", "W4"],
  );
  assert.deepEqual(await state(true), [
    "Dock revised",
    "Press revised",
    "Seal revised",
    "Cycles revised",
    14,
    "Repair revised",
  ]);
  assert.deepEqual(await protectedRows(), history);
  await phone.engine.syncUntilDrained();
  const conflict = async () =>
    assert.deepEqual(
      (
        await h.pool.query(
          "SELECT client_value,status FROM sync_conflict WHERE record_id=$1 AND route='conflict_inbox'",
          [id("W1")],
        )
      ).rows,
      [{ client_value: "Offline repair", status: "open" }],
    );
  await conflict();
  assert.equal((await row("work_order", "W1")).title, "Repair revised");
  assert.equal((await row("work_order", "W4")).title, "Local check");
  const extra = idIn(batch, "W5");
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "meter", id("M1"), { name: "Local cycles" }),
  );
  await withActor(h.appPool, planner, async (tx) => {
    await setAuditContext(tx, { role: { role: "Planner", company: false } });
    await tx.client.query("SELECT set_config('hum.reason','Duplicate',true)");
    await updateRecord(tx, "work_order", extra, { status: "cancelled" });
  });
  const beforeUndo = await noise();
  const undo = await api.undo(batch.id);
  assert.deepEqual(await noise(), beforeUndo);
  assert.equal(
    (
      await h.pool.query(
        "SELECT id FROM audit_entry WHERE record_id=$1 AND source='import' AND source_id=$2 AND created_by=$3",
        [id("W1"), batch.id, h.admin],
      )
    ).rowCount,
    2,
  );
  assert.equal(undo.refreshes?.restored, 5);
  for (const [table, key] of [
    ["work_order", "W6"],
    ["meter", "M4"],
    ["pm", "P4"],
  ] as const)
    assert.ok(
      (
        await h.pool.query(`SELECT deleted_at FROM ${table} WHERE id=$1`, [
          idIn(batch, key),
        ])
      ).rows[0].deleted_at,
    );
  assert.equal((await row("asset", "A2")).location_id, id("L2"));
  assert.equal((await row("work_order", "W2")).location_id, id("L1"));
  assert.deepEqual(
    undo.refreshes?.edited.map((r) => r.id),
    [id("M1")],
  );
  assert.deepEqual(await state(), before.with(3, "Local cycles"));
  assert.equal((await row("work_order", "W4")).title, "Local check");
  await conflict();
  assert.deepEqual(await protectedRows(), history);
  const kept = async () =>
    (
      await h.pool.query(
        "SELECT status, undone_at FROM work_order WHERE id=$1",
        [extra],
      )
    ).rows[0];
  const hidden = await kept();
  assert.ok(hidden.undone_at);
  const again = await api.load(...newer);
  assert.equal(idIn(again, "W5"), extra);
  assert.deepEqual(await kept(), { status: "cancelled", undone_at: null });
  await api.undo(again.id);
  assert.deepEqual(await kept(), hidden);
  assert.deepEqual(await state(), before.with(3, "Local cycles"));
  assert.deepEqual(await protectedRows(), history);
});
