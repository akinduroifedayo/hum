import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type { Role } from "@hum/session";
import sharp from "sharp";
import { actAs, rolesAt } from "../../src/access.ts";
import { pdfOf } from "../pdfs.ts";
import {
  noCloseOutRequired,
  noonZone,
  PASSWORD,
  readyToSchedule,
  type SyncHarness,
} from "../sync-harness.ts";
import { type Answer, LAST_DAY, plantApi } from "./equipment-api.ts";

/**
 * The Equipment part of the invented plant (#1507): a small boiler house's
 * locations, assets, meters, flags, labels and PMs over 60 days, made through
 * the API with the plant's own clock.
 */
export async function seedEquipment(h: SyncHarness): Promise<void> {
  const { id: site } = await h.createSite(
    "EQ Kettle Works",
    [],
    [],
    noonZone(),
  );
  await noCloseOutRequired(h.pool, site);
  const member = async (name: string, role: Role) => {
    const id = await h.person(name);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: id,
        roles: [role],
      }),
    );
    return { id, token: (await h.signIn(id)).token };
  };
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site", site, { code: "EQ" }),
  );
  const planner = await member("EQ Petra Planner", "Planner");
  const supervisor = await member("EQ Sol Supervisor", "Supervisor");
  const technician = await member("EQ Tove Technician", "Technician");
  const admin = (await h.signIn(h.admin)).token;

  const api = plantApi(h, site);
  const { post, day } = api;
  const at = `/sites/${site}`;
  const plan = (path: string, body?: unknown) =>
    post(planner.token, path, body);

  const place = async (name: string, parent_id: string | null = null) =>
    (await plan(`${at}/locations`, { name, parent_id })).location.id as string;
  const boilerHouse = await place("EQ Boiler House");
  const pumpBay = await place("EQ Pump Bay", boilerHouse);
  const fanLoft = await place("EQ Fan Loft", boilerHouse);
  const store = await place("EQ Spares Store");

  const pumpType = await assetTypes();

  const asset = async (name: string, location_id: string, more: object = {}) =>
    (await plan(`${at}/assets`, { name, location_id, ...more })).asset
      .id as string;
  const boiler = await asset("EQ Boiler", boilerHouse, {
    make: "Kestrel",
    model: "KB-9",
    serial_number: "INV-0009",
    installed_on: "2019-04-02",
  });
  const skid = await asset("EQ Feed Water Skid", pumpBay);
  const pump = await asset("EQ Feed Pump", pumpBay, {
    parent_id: skid,
    asset_type_id: pumpType.id,
    field_values: { [pumpType.field]: 45 },
  });
  const compressor = await asset("EQ Air Compressor", boilerHouse);
  const conveyor = await asset("EQ Ash Conveyor", boilerHouse);
  const spare = await asset("EQ Spare Pump", pumpBay);
  await assetHistory();

  const meter = async (
    of: string,
    name: string,
    kind: "hours" | "counter",
    unit: string,
    value: number,
  ) =>
    (
      await plan(`${at}/assets/${of}/meters`, {
        name,
        kind,
        unit,
        starting_reading: {
          id: randomUUID(),
          value,
          source: "typed",
          recorded_at: api.at(0).toISOString(),
        },
      })
    ).meter.id as string;
  const boilerHours = await meter(boiler, "Run hours", "hours", "hr", 1200);
  const strokes = await meter(
    boiler,
    "Damper strokes",
    "counter",
    "strokes",
    1000,
  );
  const loads = await meter(conveyor, "Ash loads", "counter", "loads", 9000);
  const pumpHours = await meter(pump, "Pump hours", "hours", "hr", 300);

  const read = async (
    of: string,
    on: number,
    value: number,
    source = "typed",
  ) => {
    const id = randomUUID();
    await post(technician.token, `${at}/meters/${of}/readings`, {
      id,
      value,
      source,
      recorded_at: api.at(on).toISOString(),
    });
    return id;
  };
  const decide = (of: string, body: object) =>
    post(supervisor.token, `${at}/meters/${of}/decisions`, body);

  const makePm = async (asset_id: string, title: string, fields: object) =>
    (await plan(`${at}/pms`, { asset_id, title, ...fields })).pm.id as string;
  const every = (interval_days: number, lead_days: number) => ({
    interval_days,
    lead_days,
    start_on: api.date(0),
  });
  const filter = await makePm(boiler, "EQ Inspect inlet filter", {
    ...every(10, 4),
    checklist: FILTER_CHECKS,
  });
  const seal = await makePm(pump, "EQ Check pump seal", {
    ...every(10, 4),
    checklist: FILTER_CHECKS,
  });
  const oil = await makePm(
    compressor,
    "EQ Change compressor oil",
    every(20, 5),
  );
  const belt = await makePm(conveyor, "EQ Tension conveyor belt", {
    ...every(30, 3),
    mode: "floating",
  });
  const guard = await makePm(conveyor, "EQ Check guard bolts", every(30, 3));
  const gearbox = await makePm(
    conveyor,
    "EQ Inspect conveyor gearbox",
    every(365, 14),
  );
  const damper = await makePm(boiler, "EQ Grease damper", {
    meter_id: strokes,
    meter_interval: 500,
    start_reading: 1000,
  });
  const round = (
    await plan(`${at}/routes`, {
      location_id: boilerHouse,
      title: "EQ Boiler house round",
      ...every(15, 4),
      checkpoints: [
        {
          asset_id: boiler,
          readings: [{ meter_id: boilerHours, required: true }],
        },
        { asset_id: skid },
      ],
    })
  ).pm.id as string;
  await linkSafetyProcedure();

  await flags();
  await labels();

  const openOrder = async (pm: string): Promise<string> => {
    const kind = pm === round ? "routes" : "pms";
    const found = await api.send(planner.token, "GET", `${at}/${kind}/${pm}`);
    assert.ok(
      found.open_work_order,
      `${found.pm.title} has an open work order`,
    );
    return found.open_work_order.id;
  };
  const move = (token: string, order: string, kind: string, from: string) =>
    post(token, `/work-orders/${order}/${kind}`, { from });
  const begin = async (pm: string) => {
    const order = await openOrder(pm);
    await move(planner.token, order, "plan", "approved");
    await readyToSchedule(h.pool, planner.id, order);
    await move(planner.token, order, "schedule", "planned");
    await move(technician.token, order, "start", "scheduled");
    return order;
  };
  const complete = (order: string) =>
    move(technician.token, order, "complete", "in_progress");
  const work = async (pm: string, pressure?: number) => {
    const order = await begin(pm);
    if (pressure !== undefined) {
      const { steps } = await api.send(
        technician.token,
        "GET",
        `/work-orders/${order}/checklist`,
      );
      for (const step of steps)
        await post(
          technician.token,
          `/work-orders/${order}/checklist/results`,
          {
            id: randomUUID(),
            step_id: step.id,
            ...(step.kind === "reading"
              ? { reading: pressure }
              : { outcome: "pass" }),
          },
        );
    }
    await complete(order);
  };
  const decideInterval = async (how: "approve" | "dismiss", body = {}) => {
    const path = `${at}/pms/${filter}/interval-proposal`;
    const { proposal } = await api.send(planner.token, "GET", path);
    await plan(`${path}/${proposal.id}/${how}`, body);
  };

  await day(5);
  await plan(`${at}/pms/${guard}/switch-off`, {
    reason: "Guards replaced by a sealed cover",
  });
  await retirements();

  await day(10);
  await read(loads, 10, 9200, "scanned");
  await work(filter, 30);
  await work(seal, 62);

  await day(12);
  await read(strokes, 12, 1460);
  await day(14);
  await read(strokes, 14, 1500, "sensor");
  await work(damper);

  await day(15);
  await work(oil);
  const walked = await begin(round);
  await post(technician.token, `${at}/meters/${boilerHours}/readings`, {
    id: randomUUID(),
    value: 1290,
    source: "typed",
    recorded_at: api.at(15).toISOString(),
    work_order_id: walked,
  });
  const { checkpoints } = await api.send(
    technician.token,
    "GET",
    `/work-orders/${walked}/checklist`,
  );
  for (const stop of checkpoints)
    await post(technician.token, `/work-orders/${walked}/checkpoints/results`, {
      id: randomUUID(),
      checkpoint_id: stop.id,
      status: "done",
    });
  await complete(walked);

  await day(20);
  await work(filter, 28);
  await work(seal, 65);
  await read(pumpHours, 20, 360);
  const jump = await read(loads, 20, 9900);
  await decide(loads, { kind: "confirm", reading_id: jump });

  await day(25);
  await setState(compressor, "in_service", "out_of_service");
  const seized = await breakdown(compressor, "EQ Compressor seized", 25);

  await day(27);
  await plan(`${at}/pms/${round}/skip`, {
    cycle_index: 2,
    reason: "Boiler shut for its insurance visit",
  });

  await day(30);
  await work(filter, 31);
  await api.lookAtIntervals({ interval_days: 14, check: "c1", reading: "r1" });
  await decideInterval("dismiss", {
    reason: "Keep it until the summer is over",
  });
  await work(seal, 61);
  await api.lookAtIntervals({ interval_days: 7, reading: "r1" });
  const mistyped = await read(boilerHours, 30, 12_900);
  await decide(boilerHours, {
    kind: "void",
    reading_id: mistyped,
    reason: "A digit was typed twice",
  });
  const wrapped = await read(loads, 30, 40);
  await decide(loads, {
    kind: "rollover",
    reading_id: wrapped,
    old_final: 9999,
    new_start: 0,
    effective_at: api.at(29).toISOString(),
  });

  await day(36);
  await read(pumpHours, 36, 408);
  await work(belt);

  await day(37);
  await contractor();

  await day(40);
  await work(filter, 29);
  await api.lookAtIntervals({ interval_days: 14, check: "c1", reading: "r1" });
  await decideInterval("approve");
  await decide(boilerHours, {
    kind: "replacement",
    old_final: 1500,
    new_start: 0,
    effective_at: api.at(40).toISOString(),
  });

  await day(45);
  await setState(compressor, "out_of_service", "in_service");
  await restart(seized, 45);
  await plan(`${at}/pms/${oil}/raise`);

  await day(50);
  await work(filter, 27);

  await day(LAST_DAY);
  await read(boilerHours, LAST_DAY, 900);
  await read(pumpHours, LAST_DAY, 250);
  await breakdown(boiler, "EQ Boiler feed valve stuck", LAST_DAY - 1);

  await assertCovered(h, site);

  async function assetTypes() {
    const made = await post(admin, `${at}/asset-types`, {
      name: "EQ Centrifugal pump",
      drawing: "05",
    });
    let type = made.type ?? made;
    const change = async (command: object) => {
      const answer = await api.send(
        admin,
        "PATCH",
        `${at}/asset-types/${type.id}`,
        { version: type.version, command },
      );
      type = answer.type ?? answer;
    };
    await change({
      kind: "set-defaults",
      defaults: { safety: 3, production: 4, quality: 2, repairCost: 3 },
    });
    await change({
      kind: "add-field",
      field: { name: "Head", kind: "number", unit: "m", required: false },
    });
    await change({
      kind: "add-default-pm",
      pm: {
        title: "EQ Grease pump bearings",
        interval_days: 90,
        lead_days: 7,
        steps: ["Wipe the nipples", "Two strokes of grease"],
      },
    });
    const old = await post(admin, `${at}/asset-types`, {
      name: "EQ Steam engine",
      drawing: null,
    });
    const { id, version } = old.type ?? old;
    await api.send(admin, "PATCH", `${at}/asset-types/${id}`, {
      version,
      command: { kind: "archive" },
    });
    return { id: type.id as string, field: type.fields[0].id as string };
  }

  async function setState(id: string, from: string, to: string) {
    await plan(`/assets/${id}/state`, { from, to });
  }

  async function assetHistory() {
    await setState(spare, "in_service", "in_storage");
    await plan(`/assets/${spare}/move`, {
      from: { location_id: pumpBay, parent_id: null },
      to: { location_id: store, parent_id: null },
    });
    await plan(`/assets/${skid}/move`, {
      from: { location_id: pumpBay, parent_id: null },
      to: { location_id: boilerHouse, parent_id: null },
    });
    await plan(`/assets/${boiler}/score`, {
      from: null,
      to: { safety: 5, production: 5, quality: 3, repairCost: 4 },
    });
    const idle = await asset("EQ Ash Blower", fanLoft);
    await setState(idle, "in_service", "out_of_service");
  }

  /** A fan whose motor moves up, a dryer retired with its heater, and a hoist retired by mistake. */
  async function retirements() {
    const fan = await asset("EQ Draught Fan", fanLoft);
    const motor = await asset("EQ Fan Motor", fanLoft, { parent_id: fan });
    await makePm(fan, "EQ Balance fan", every(10, 9));
    const dryer = await asset("EQ Ash Dryer", fanLoft);
    const heater = await asset("EQ Dryer Heater", fanLoft, {
      parent_id: dryer,
    });
    const hoist = await asset("EQ Loft Hoist", fanLoft);
    const retire = (id: string, children: string, child_ids: string[]) =>
      post(admin, `/assets/${id}/retire`, {
        reason: "Worn past repair",
        children,
        child_ids,
      });
    await retire(fan, "move_up", [motor]);
    await retire(dryer, "retire", [heater]);
    await retire(hoist, "retire", []);
    await post(admin, `/assets/${hoist}/restore`, {
      reason: "The wrong hoist was retired",
    });
  }

  /**
   * An approved lockout procedure, owned by one PM and linked by another. The
   * linked PM is yearly, so no work order carries a copy of it: the restore
   * reader still refuses a package that holds an issued copy.
   */
  async function linkSafetyProcedure() {
    const lockout = await api.addDocument(
      admin,
      {
        owner: { kind: "pm", id: guard },
        title: "EQ Conveyor lockout",
        safety: true,
      },
      await pdfOf(["Lock and tag the ash conveyor before opening its guard."]),
    );
    await post(admin, `${lockout.version}/approve`, { digest: lockout.digest });
    await withActor(h.appPool, planner.id, async (tx) => {
      await actAs(tx, await rolesAt(tx.client, planner.id, site), "buildPms");
      await createRecord(tx, "pm_procedure", {
        site_id: site,
        pm_id: gearbox,
        document_id: lockout.id,
      });
    });
  }

  async function flags() {
    const jpeg = await sharp({
      create: { width: 48, height: 32, channels: 3, background: "#7a8b99" },
    })
      .jpeg()
      .toBuffer();
    const flag = async (name: string, photo: string | null = null) =>
      (
        await post(technician.token, `${at}/flags`, {
          name,
          location_id: pumpBay,
          near_asset_id: skid,
          note: "No plate on it",
          photo,
        })
      ).flag.id as string;
    const photo = jpeg.toString("base64");
    await flag("EQ Unlabelled valve", photo);
    const tank = await flag("EQ Header tank", photo);
    await plan(`/flags/${tank}/add`, {
      asset_id: await asset("EQ Header Tank", pumpBay),
      keep_photo: true,
    });
    await plan(`/flags/${await flag("EQ Pump by the wall")}/attach`, {
      asset_id: pump,
      from: "waiting",
    });
    await plan(`/flags/${await flag("EQ Yellow ladder")}/dismiss`, {
      reason: "Ladders are not assets",
    });
    await post(
      technician.token,
      `/flags/${await flag("EQ Second skid")}/withdraw`,
    );
  }

  async function labels() {
    const entries = [
      { kind: "asset", id: boiler, copies: 2 },
      { kind: "location", id: pumpBay, copies: 1 },
    ];
    const print = (handoff: string, size: string, stock: string) =>
      plan(`${at}/labels`, {
        entries,
        options: { size, stock, cut_guides: size === "sheet" },
        handoff,
      });
    await print("print", "standard", "avery_5163");
    await print("download", "sheet", "avery_l7173");
    const { asset: labelled } = await api.send(
      planner.token,
      "GET",
      `/assets/${skid}`,
    );
    const shared = await api.phone(planner.token, "/sync/push", {
      table: "label_print",
      op: "create",
      record_id: randomUUID(),
      fields: {
        handoff: "share",
        size: "small",
        stock: "avery_5163",
        cut_guides: false,
        label_count: 1,
        entries: [
          {
            kind: "asset",
            id: skid,
            code: labelled.code,
            name: labelled.name,
            copies: 1,
          },
        ],
      },
    });
    assert.equal(shared.outcome, "applied", JSON.stringify(shared));
  }

  async function breakdown(asset_id: string, title: string, on: number) {
    const { work_order } = await plan(`${at}/work-orders`, {
      asset_id,
      location_id: null,
      title,
      work_type: "breakdown",
      urgency: "high",
    });
    await api.send(planner.token, "PATCH", `/work-orders/${work_order.id}`, {
      lead_id: technician.id,
    });
    const id = randomUUID();
    await post(technician.token, `${at}/asset-downtime`, {
      id,
      asset_id,
      work_order_id: work_order.id,
      stopped_at: api.at(on).toISOString(),
      restarted_at: null,
    });
    return id;
  }

  async function restart(id: string, on: number) {
    const { downtime } = await post(
      technician.token,
      `/asset-downtime/${id}/command`,
      { kind: "downtime_restart", restarted_at: api.at(on).toISOString() },
    );
    await post(supervisor.token, `/asset-downtime/${id}/command`, {
      kind: "downtime_correct",
      from_version: downtime.version,
      stopped_at: api.at(24.5).toISOString(),
      restarted_at: api.at(on).toISOString(),
      reason: "It stopped on the night shift",
    });
  }

  /** Five readings a contractor's phone sent after their access ended: one released, three flagged as they are released, one still held. */
  async function contractor() {
    const order = await openOrder(seal);
    const invited = await plan(`${at}/guests`, {
      name: "EQ Cleo Contractor",
      email: "eq.cleo.contractor@example.test",
      ends_on: "2099-12-31",
    });
    const guest: Answer = await post("", `/links/${invited.link.token}`, {
      password: PASSWORD,
      client: "phone",
      device_id: randomUUID(),
    });
    await api.send(planner.token, "PATCH", `/work-orders/${order}`, {
      assignee_ids: [invited.guest.id],
    });
    await day(38);
    await post(admin, `/people/${invited.guest.id}/end-access`);
    const sendLate = async (value: number, on = 38) => {
      const receipt = await api.phone(guest.token, "/sync/ended-guest", {
        table: "meter_reading",
        op: "create",
        record_id: randomUUID(),
        made_offline: true,
        made_at: api.at(on).toISOString(),
        access: 0,
        fields: {
          meter_id: pumpHours,
          work_order_id: order,
          value,
          source: "typed",
        },
      });
      assert.equal(receipt?.outcome, "late", JSON.stringify(receipt));
      return receipt.review_id as string;
    };
    const accept = async (review: string) => {
      const accepted = await api.phone(supervisor.token, "/sync/push", {
        table: "sync_conflict",
        op: "command",
        record_id: review,
        fields: { kind: "accept", seen: 0 },
      });
      assert.equal(accepted.outcome, "applied", JSON.stringify(accepted));
    };
    await accept(await sendLate(412, 37));
    // Too low, then 23 and 48 hours of running in the day since that reading.
    for (const value of [90, 435, 460]) await accept(await sendLate(value));
    await sendLate(415);
    await day(39);
    await api.settleReviews();
  }
}

const FILTER_CHECKS = [
  {
    section: "Checks",
    kind: "pass_fail",
    title: "Element clean",
    required: true,
    reading_min: null,
    reading_max: null,
    reading_unit: null,
  },
  {
    section: "Checks",
    kind: "reading",
    title: "Pressure drop",
    required: true,
    reading_min: null,
    reading_max: 50,
    reading_unit: "mbar",
  },
];

/** The states this data set stands for. One that goes missing here would go unproved after a restore. */
const COVERED = {
  "asset.state": "in_service in_storage out_of_service retired",
  "asset_event.kind":
    "move moved_up moved_with_parent restore retire retired_with_parent state",
  "asset_downtime.(restarted_at IS NULL)": "false true",
  "equipment_flag.status": "added dismissed waiting",
  "equipment_flag.added_new": "false true",
  "equipment_flag.withdrawn": "false true",
  "label_print.handoff": "download print share",
  "meter.kind": "counter hours",
  "meter_reading.source": "route_checkpoint scanned sensor typed",
  "meter_reading.flag": "high_use hours_per_day lower",
  "meter_reading.held": "false true",
  "meter_decision.kind": "confirm release replacement rollover void",
  "meter_decision.flag": "high_use hours_per_day lower",
  "pm.kind": "asset route",
  "pm.mode": "fixed floating",
  "pm.switched_off": "false true",
  "pm.not_switched_on_yet": "false true",
  "pm_cycle_outcome.outcome":
    "early late on_time overdue paused skipped switched_off",
  "pm_interval_proposal.state": "approved dismissed ready",
};

async function assertCovered(h: SyncHarness, site: string) {
  const covered: Record<string, string> = {};
  for (const key of Object.keys(COVERED)) {
    const [table, value] = key.split(".");
    const { rows } = await h.pool.query<{ held: string }>(
      `SELECT string_agg(DISTINCT (${value})::text, ' ' ORDER BY (${value})::text) AS held
        FROM ${table} WHERE site_id = $1`,
      [site],
    );
    covered[key] = rows[0]?.held ?? "";
  }
  assert.deepEqual(covered, COVERED);
}
