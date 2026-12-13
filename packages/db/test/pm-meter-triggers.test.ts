import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import {
  createRecord,
  type Organisation,
  type RecordFields,
  type Site,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

const PLANNER = "person:pat-planner";

interface Pm extends RecordFields {
  site_id: string;
  interval_days: number | null;
  meter_interval: number | null;
  meter_lead_percent: number;
}

describe("meter and whichever-first PM triggers (#519, 0085)", () => {
  let pool: pg.Pool;
  let close = async () => {};
  let site = "";
  let compressor = "";
  let pump = "";
  let runHours = "";
  let pumpHours = "";

  before(async () => {
    ({ pool, close } = await freshDatabase());
    await withActor(pool, PLANNER, async (tx) => {
      const org = await createRecord<Organisation>(tx, "organisation", {
        name: "Riverside Mills",
      });
      const made = await createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "Riverside North",
        code: "RN",
        time_zone: "UTC",
        currency: "USD",
      });
      site = made.id;
      const hall = await createRecord<RecordFields>(tx, "location", {
        site_id: site,
        name: "Compressor house",
      });
      const asset = (name: string) =>
        createRecord<RecordFields>(tx, "asset", {
          site_id: site,
          location_id: hall.id,
          name,
        });
      compressor = (await asset("Air compressor AC-2")).id;
      pump = (await asset("Feed pump P-4")).id;
      const meter = (asset_id: string, name: string) =>
        createRecord<RecordFields>(tx, "meter", {
          site_id: site,
          asset_id,
          name,
          kind: "hours",
          unit: "hr",
        });
      runHours = (await meter(compressor, "Run hours")).id;
      pumpHours = (await meter(pump, "Pump hours")).id;
    });
  });
  after(() => close());

  const pm = (values: Record<string, unknown>) =>
    withActor(pool, PLANNER, (tx) =>
      createRecord<Pm>(tx, "pm", {
        site_id: site,
        asset_id: compressor,
        title: "Change compressor oil",
        ...values,
      }),
    );
  const versions = async (id: string) =>
    (
      await pool.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM pm_version WHERE pm_id=$1",
        [id],
      )
    ).rows[0]?.n;
  const snapshot = async (id: string) =>
    (
      await pool.query<{ snapshot: Record<string, unknown> }>(
        "SELECT snapshot FROM pm_version WHERE pm_id=$1 ORDER BY number DESC LIMIT 1",
        [id],
      )
    ).rows[0]?.snapshot;

  it("keeps a time-only PM as it was: no meter keys in its version", async () => {
    const made = await pm({
      interval_days: 90,
      start_on: "2026-12-08",
      lead_days: 7,
    });
    const shown = await snapshot(made.id);
    assert.equal(shown?.interval_days, 90);
    assert.equal("meter_id" in (shown ?? {}), false);
  });

  it("takes a meter-only PM and a combined one on a meter of the PM's own asset", async () => {
    const meterOnly = await pm({
      meter_id: runHours,
      meter_interval: 500,
      start_reading: 14_020,
    });
    assert.equal(meterOnly.meter_lead_percent, 10);
    assert.equal(meterOnly.interval_days, null);
    const combined = await pm({
      interval_days: 90,
      start_on: "2026-12-08",
      lead_days: 7,
      meter_id: runHours,
      meter_interval: 12.5,
      start_reading: 0,
      meter_lead_percent: 0,
    });
    assert.equal(combined.meter_interval, 12.5);
    assert.equal((await snapshot(combined.id))?.meter_interval, 12.5);
  });

  it("refuses a meter on another asset, a part trigger, no trigger and out-of-range numbers", async () => {
    await assert.rejects(
      pm({ meter_id: pumpHours, meter_interval: 500, start_reading: 0 }),
      /pm_meter_not_on_asset/,
    );
    await assert.rejects(
      pm({ meter_id: runHours, meter_interval: 500 }),
      /pm_meter_trigger_whole/,
    );
    await assert.rejects(
      pm({ interval_days: 90, lead_days: 7 }),
      /pm_time_trigger_whole/,
    );
    await assert.rejects(pm({}), /pm_has_trigger/);
    for (const bad of [
      { meter_interval: 0 },
      { start_reading: -1 },
      { meter_lead_percent: 100 },
      { meter_lead_percent: -1 },
    ])
      await assert.rejects(
        pm({
          meter_id: runHours,
          meter_interval: 500,
          start_reading: 0,
          ...bad,
        }),
        /violates check constraint/,
      );
  });

  it("makes one version for a meter edit and none for the scheduler's own columns", async () => {
    const made = await pm({
      meter_id: runHours,
      meter_interval: 500,
      start_reading: 14_020,
    });
    assert.equal(await versions(made.id), 1);
    await withActor(pool, PLANNER, (tx) =>
      updateRecord(tx, "pm", made.id, {
        next_due_reading: 14_520,
        meter_adjustment: -9_999,
        last_completed_at: new Date().toISOString(),
      }),
    );
    assert.equal(await versions(made.id), 1);
    await withActor(pool, PLANNER, (tx) =>
      updateRecord(tx, "pm", made.id, { meter_lead_percent: 20 }),
    );
    assert.equal(await versions(made.id), 2);
    assert.equal((await snapshot(made.id))?.meter_lead_percent, 20);
  });
});
