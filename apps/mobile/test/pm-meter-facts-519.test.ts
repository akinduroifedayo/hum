import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, it } from "node:test";
import { pmDueView, readPmRow } from "@hum/session";
import type { Json } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { recordReadings } from "../src/meters/data.ts";
import { pmMetersOf, withMeterFacts } from "../src/pms/meter-facts.ts";
import { pmNodesOf } from "../src/pms/store.ts";

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a51";
const ASSET = "7a2c2a52-0d0e-4b65-9a57-1f0d7c3b9a52";
const METER = "8b3c2a52-0d0e-4b65-9a57-1f0d7c3b9a53";
const PM = "2c3d4e5f-6071-4829-93a4-b5c6d7e8f901";
const me = { id: "p-me", name: "Robin Tech" };
const now = new Date("2026-12-11T12:00:00.000Z");

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const sync = { version: 1, field_versions: {}, deleted_at: null };
let seq = 0;

function reading(
  n: number,
  value: number,
  day: string,
  flag: string | null = null,
) {
  return {
    table: "meter_reading",
    row: {
      ...sync,
      id: `00000000-0000-4000-8000-00000000000${n}`,
      site_id: SITE,
      meter_id: METER,
      work_order_id: null,
      value,
      source: "typed",
      recorded_at: `${day}T08:00:00.000Z`,
      created_by: "p-sam",
      created_at: `${day}T08:00:00.000Z`,
      sync_seq: ++seq,
      flag,
      flag_multiple: flag ? 3 : null,
      flag_rate: null,
      held: false,
    },
  };
}

function storeWith(readings: ReturnType<typeof reading>[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-pm-facts-"));
  dirs.push(dir);
  const store = DeviceStore.open(
    nodeSqliteDriver(path.join(dir, "phone.sqlite")),
  );
  store.applyPull({
    sites: [SITE],
    pages: [
      {
        site_id: SITE,
        cursor: "c1",
        more: false,
        rows: [
          {
            table: "meter",
            row: {
              ...sync,
              id: METER,
              site_id: SITE,
              asset_id: ASSET,
              name: "Run hours",
              kind: "hours",
              unit: "hr",
              flag_multiple: 3,
              created_at: "2026-11-01T08:00:00.000Z",
            },
          },
          ...readings,
        ],
      },
    ],
  });
  return store;
}

/** A PM as a pull sends it: next due points, and no `triggers` or `meter`. */
function syncedPm(more: Record<string, Json> = {}) {
  const pm = readPmRow({
    id: PM,
    site_id: SITE,
    asset_id: ASSET,
    code: "PM-0001",
    title: "Change compressor oil",
    sub_type_id: null,
    mode: "fixed",
    interval_days: 90,
    start_on: "2026-11-01",
    lead_days: 7,
    meter_id: METER,
    meter_interval: 500,
    start_reading: 14_000,
    meter_lead_percent: 10,
    next_due_on: "2027-01-30",
    next_due_reading: 14_500,
    estimated_hours: null,
    default_crew_id: null,
    urgency: "normal",
    tolerance_share: null,
    switched_off: false,
    cycle_index: 1,
    version: 1,
    ...more,
  });
  assert.ok(pm);
  return pm;
}

function viewOf(
  store: DeviceStore,
  pm = syncedPm(),
  open: { due_on: string | null; due_reading: number | null } | null = null,
) {
  return pmDueView(
    withMeterFacts(pm, {
      state: "on",
      siteShare: 0.1,
      meters: pmMetersOf(store, SITE, [pm], me, now),
      open,
      today: "2026-12-11",
    }),
    now.toISOString(),
    "2026-12-11",
  );
}

const use = [
  reading(1, 14_000, "2026-11-21"),
  reading(2, 14_200, "2026-12-01"),
  reading(3, 14_400, "2026-12-11"),
];

it("an offline phone shows the next due reading, its forecast date and where the work order opens", () => {
  const view = viewOf(storeWith(use));
  const [first, second] = view.rows;
  assert.ok(first?.kind === "meter" && second?.kind === "time");
  assert.equal(first.due, 14_500);
  assert.equal(first.used, 400);
  assert.deepEqual(first.forecast, {
    kind: "date",
    on: "2026-12-16",
    average: 20,
  });
  assert.equal(first.likely_first, true);
  assert.equal(second.due_on, "2027-01-30");
  assert.deepEqual(view.opens_at, { reading: 14_450, on: "2027-01-23" });
});

it("no forecast says why, and a flagged reading counts only as one to check", () => {
  const none = viewOf(storeWith([])).rows.find((r) => r.kind === "meter");
  assert.ok(none?.kind === "meter" && none.forecast.kind === "no_forecast");
  assert.equal(none.forecast.reason, "no_readings");
  const view = viewOf(
    storeWith([...use, reading(4, 99_000, "2026-12-11", "high_use")]),
  );
  assert.equal(view.readings_to_check, 1);
  const meter = view.rows.find((r) => r.kind === "meter");
  assert.ok(meter?.kind === "meter");
  assert.equal(meter.used, 400);
});

it("a reading still on the phone moves nothing until Hum has it", () => {
  const store = storeWith(use);
  const before = viewOf(store);
  recordReadings(
    store,
    SITE,
    [{ meter_id: METER, value: 14_460 }],
    "typed",
    now,
  );
  assert.deepEqual(viewOf(store), before);
});

it("a combined PM with its work order open shows the time grid's date and no meter point", () => {
  const view = viewOf(
    storeWith(use),
    syncedPm({ next_due_on: "2027-04-30", next_due_reading: null }),
    { due_on: "2027-01-30", due_reading: 14_500 },
  );
  assert.deepEqual(
    view.rows.map((r) => r.kind),
    ["time", "meter_later"],
  );
  assert.equal(view.opens_at, null);
  assert.equal(view.open_order?.due_reading, 14_500);
});

it("a meter-only PM reads from its synced row", () => {
  const view = viewOf(
    storeWith(use),
    syncedPm({
      interval_days: null,
      start_on: null,
      lead_days: null,
      next_due_on: null,
    }),
  );
  assert.deepEqual(
    view.rows.map((r) => r.kind),
    ["meter"],
  );
  assert.deepEqual(view.opens_at, { reading: 14_450, on: null });
});

it("knows a PM that still has its first meter", () => {
  const row = (id: string, field_versions: Record<string, number>) => ({
    table: "pm",
    row: {
      ...(syncedPm() as unknown as Record<string, Json>),
      ...sync,
      id,
      field_versions,
    },
  });
  const changed = "2c3d4e5f-6071-4829-93a4-b5c6d7e8f902";
  const store = storeWith([]);
  store.applyPull({
    sites: [SITE],
    pages: [
      {
        site_id: SITE,
        cursor: "c2",
        more: false,
        rows: [row(PM, { title: 2 }), row(changed, { meter_id: 2 })],
      },
    ],
  });
  assert.deepEqual(
    pmNodesOf(store, SITE).map((n) => [n.pm.id, n.firstMeter]),
    [
      [PM, true],
      [changed, false],
    ],
  );
});
