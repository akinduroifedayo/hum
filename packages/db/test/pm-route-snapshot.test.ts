import assert from "node:assert/strict";
import { after, before, it } from "node:test";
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

let pool: pg.Pool;
let close = async () => {};

before(async () => {
  ({ pool, close } = await freshDatabase());
});
after(() => close());

it("a PM version keeps the meter trigger (#519) and the route's stops (#522)", async () => {
  const { metered, route, hall, pump, meter } = await withActor(
    pool,
    PLANNER,
    async (tx) => {
      const org = await createRecord<Organisation>(tx, "organisation", {
        name: "Riverside Mills",
      });
      const site = await createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "Riverside North",
        code: "RN",
        time_zone: "UTC",
        currency: "USD",
      });
      const at = { site_id: site.id };
      const hall = await createRecord<RecordFields>(tx, "location", {
        ...at,
        name: "Pump house",
      });
      const pump = await createRecord<RecordFields>(tx, "asset", {
        ...at,
        location_id: hall.id,
        name: "Feed pump P-4",
      });
      const meter = await createRecord<RecordFields>(tx, "meter", {
        ...at,
        asset_id: pump.id,
        name: "Run hours",
        kind: "hours",
        unit: "hr",
      });
      const metered = await createRecord<RecordFields>(tx, "pm", {
        ...at,
        asset_id: pump.id,
        title: "Change pump oil",
        meter_id: meter.id,
        meter_interval: 500,
        start_reading: 20,
        meter_lead_percent: 15,
      });
      const route = await createRecord<RecordFields>(tx, "pm", {
        ...at,
        kind: "route",
        location_id: hall.id,
        title: "Pump house round",
        interval_days: 30,
        start_on: "2026-12-08",
        lead_days: 3,
        checkpoints: JSON.stringify([
          { asset_id: pump.id, checklist: [], readings: [] },
        ]),
      });
      return { metered, route, hall, pump, meter };
    },
  );
  const versions = async (id: string) =>
    (
      await pool.query<{ snapshot: Record<string, unknown> }>(
        "SELECT snapshot FROM pm_version WHERE pm_id=$1 ORDER BY number",
        [id],
      )
    ).rows.map((row) => row.snapshot);

  const [oil] = await versions(metered.id);
  assert.ok(oil);
  assert.partialDeepStrictEqual(oil, {
    meter_id: meter.id,
    meter_interval: 500,
    start_reading: 20,
    meter_lead_percent: 15,
  });
  assert.equal("checkpoints" in oil, false);

  const [round] = await versions(route.id);
  assert.ok(round);
  assert.partialDeepStrictEqual(round, {
    kind: "route",
    location_id: hall.id,
    checkpoints: [{ asset_id: pump.id, checklist: [], readings: [] }],
  });
  assert.equal("meter_id" in round, false);

  // An edit to either one makes a version.
  await withActor(pool, PLANNER, async (tx) => {
    await updateRecord(tx, "pm", metered.id, { meter_interval: 400 });
    await updateRecord(tx, "pm", route.id, {
      checkpoints: JSON.stringify([
        {
          asset_id: pump.id,
          checklist: [],
          readings: [{ meter_id: meter.id, required: true }],
        },
      ]),
    });
  });
  assert.equal((await versions(metered.id))[1]?.meter_interval, 400);
  assert.deepEqual((await versions(route.id))[1]?.checkpoints, [
    {
      asset_id: pump.id,
      checklist: [],
      readings: [{ meter_id: meter.id, required: true }],
    },
  ]);
});
