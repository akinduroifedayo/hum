import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { pmDay, pmIsoDay } from "@hum/session";
import {
  parseReliabilityAnswer,
  projectReliabilityChart,
  type ReliabilityMeasure,
  reliabilityEvidence,
} from "@hum/session/report-reliability";
import { createReliabilityService } from "../src/report-reliability.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const DAY = pmIsoDay(pmDay(new Date().toISOString().slice(0, 10)) + 3);
const NEXT = pmIsoDay(pmDay(DAY) + 1);
const at = (time: string, day = DAY) => `${day}T${time}:00.000Z`;
const ON_DAY = { from: DAY, to: DAY };
const NO_TARGETS = {
  downtime: null,
  time_to_repair: null,
  time_between_stops: null,
};

let h: SyncHarness;
let reader = "";

before(async () => {
  h = await startSyncHarness();
  reader = await h.person("Sample Reader");
});
after(() => h?.close());

const newSite = async (name: string) =>
  (await h.createSite(name, [reader], ["Viewer"], "UTC")).id;

type Targets = Parameters<typeof createReliabilityService>[0]["targets"];
const service = (targets: Targets = async () => NO_TARGETS) =>
  createReliabilityService({
    pool: h.appPool,
    targets,
    now: () => Date.parse(at("12:00", NEXT)),
  });

const addAsset = (site: string, name: string) =>
  withActor(h.appPool, h.admin, async (tx) => {
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: `Line of ${name}`,
    });
    const asset = await createRecord<{ id: string; created_at: Date }>(
      tx,
      "asset",
      { site_id: site, location_id: line.id, name },
    );
    const order = await createRecord(tx, "work_order", {
      id: randomUUID(),
      site_id: site,
      asset_id: asset.id,
      title: "Sample work",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2026-12-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
      estimated_hours: 40,
    });
    return {
      site_id: site,
      id: asset.id,
      created_at: asset.created_at,
      location_id: line.id,
      order: order.id,
    };
  });
type Asset = Awaited<ReturnType<typeof addAsset>>;

const addStop = (asset: Asset, stopped_at: string, restarted_at: string) =>
  withActor(h.appPool, h.admin, (tx) =>
    createRecord(tx, "asset_downtime", {
      site_id: asset.site_id,
      asset_id: asset.id,
      work_order_id: asset.order,
      stopped_at,
      restarted_at,
    }),
  );

async function read(site: string, targets?: Targets) {
  const found = await service(targets).read(reader, site, ON_DAY);
  assert.ok(!("error" in found), JSON.stringify(found));
  return parseReliabilityAnswer(JSON.parse(JSON.stringify(found)));
}
const show = (
  answer: Awaited<ReturnType<typeof read>>,
  measure: ReliabilityMeasure,
) =>
  projectReliabilityChart(answer, {
    measure,
    filters: { asset: null },
    group: null,
  });
const values = (answer: Awaited<ReturnType<typeof read>>) => [
  show(answer, "downtime").total.value,
  show(answer, "time_to_repair").total.value,
  show(answer, "time_between_stops").total.value,
];

it("works from the asset's stops, follows a correction and names each source", async () => {
  const site = await newSite("Example Reliability 1");
  assert.deepEqual(values(await read(site)), [0, null, null]);

  const filler = await addAsset(site, "Filler F-1");
  const first = await addStop(filler, at("08:00"), at("10:00"));
  const second = await addStop(filler, at("16:00"), at("17:00"));
  const answer = await read(site);
  assert.deepEqual(values(answer), [3, 1.5, 6]);
  assert.equal(show(answer, "downtime").comparison.change, 3);
  assert.deepEqual(
    reliabilityEvidence(answer, {
      measure: "time_between_stops",
      filters: { asset: null },
      group: null,
    }).map((event) => [
      event.asset.id,
      event.stops.map((stop) => [stop.id, stop.work_order.id]),
    ]),
    [
      [
        filler.id,
        [
          [first.id, filler.order],
          [second.id, filler.order],
        ],
      ],
    ],
  );

  await withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "asset_downtime", second.id, {
      restarted_at: at("18:00"),
      correction_reason: "Wrong restart time",
    }),
  );
  assert.deepEqual(values(await read(site)), [4, 2, 6]);
});

it("reads the site's own target from the same snapshot", async () => {
  const site = await newSite("Example Reliability 2");
  await addStop(await addAsset(site, "Capper C-1"), at("08:00"), at("10:00"));
  const answer = await read(site, async (_db, asked) => ({
    ...NO_TARGETS,
    downtime: asked === site ? 10 : null,
  }));
  assert.deepEqual(show(answer, "downtime").target, {
    state: "off_target",
    direction: "at_most",
    entered: 10,
    applied: 1.4,
    days: 1,
  });
  assert.match(answer.definition.downtime.target ?? "", /10\.0/);
  assert.equal(answer.definition.time_to_repair.target, null);
  assert.equal(show(answer, "time_to_repair").target.state, "no_target_set");
});

it("leaves out a gap that spans a time the asset was retired", async () => {
  const site = await newSite("Example Reliability 3");
  const sealer = await addAsset(site, "Sealer S-1");
  const made = sealer.created_at.getTime();
  await addStop(
    sealer,
    new Date(made).toISOString(),
    new Date(made + 1).toISOString(),
  );
  await withActor(h.pool, h.admin, async ({ client }) => {
    for (const [kind, from, to] of [
      ["retire", "in_service", "retired"],
      ["restore", "retired", "in_service"],
    ])
      await client.query(
        `INSERT INTO asset_event (site_id, asset_id, kind, from_state, to_state,
           from_location_id, to_location_id, reason, role, company_role, actor_name)
         VALUES ($1, $2, $3, $4, $5, $6, $6, 'Sample reason', 'Admin', true, 'Ada Admin')`,
        [site, sealer.id, kind, from, to, sealer.location_id],
      );
  });
  await addStop(sealer, at("08:00"), at("10:00"));
  const shown = show(await read(site), "time_between_stops");
  assert.deepEqual(shown.total, { value: null, records: 1, counted: 0 });
});

it("shows another site's stops to nobody, and checks access on every read", async () => {
  const site = await newSite("Example Reliability 4");
  const other = await newSite("Example Reliability 5");
  const labeller = await addAsset(site, "Labeller L-1");
  await addStop(labeller, at("08:00"), at("10:00"));
  assert.ok(!JSON.stringify(await read(other)).includes(labeller.id));

  const outsider = await h.person("Sample Outsider");
  let targetsRead = 0;
  const counting = service(async () => {
    targetsRead += 1;
    return NO_TARGETS;
  });
  assert.deepEqual(await counting.read(outsider, site, ON_DAY), {
    error: "not_found",
  });

  const member = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, reader],
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", member.rows[0]?.id ?? "", {
      roles: ["Requester"],
    }),
  );
  assert.deepEqual(await counting.read(reader, site, ON_DAY), {
    error: "not_found",
  });
  assert.equal(targetsRead, 0);
});

it("refuses dates it can't count instead of answering with zero", async () => {
  const site = await newSite("Example Reliability 6");
  const later = pmIsoDay(pmDay(NEXT) + 1);
  assert.deepEqual(
    await service().read(reader, site, { from: DAY, to: later }),
    { error: "bad_request", field: "to", problem: "after_today" },
  );
});
