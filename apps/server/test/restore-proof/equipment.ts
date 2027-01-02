import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type { Role } from "@hum/session";
import type pg from "pg";
import sharp from "sharp";
import { actAs, rolesAt } from "../../src/access.ts";
import { failuresReceived } from "../../src/stop-interruption.ts";
import { pdfOf } from "../pdfs.ts";
import {
  noCloseOutRequired,
  noonZone,
  PASSWORD,
  readyToSchedule,
  type SyncHarness,
} from "../sync-harness.ts";
import type { Answer } from "./answer.ts";
import { LAST_DAY, plantApi } from "./equipment-api.ts";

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
    idIn(await plan(`${at}/locations`, { name, parent_id }), "location");
  const boilerHouse = await place("EQ Boiler House");
  const pumpBay = await place("EQ Pump Bay", boilerHouse);
  const fanLoft = await place("EQ Fan Loft", boilerHouse);
  const store = await place("EQ Spares Store");

  const pumpType = await assetTypes();

  const asset = async (name: string, location_id: string, more: object = {}) =>
    idIn(await plan(`${at}/assets`, { name, location_id, ...more }), "asset");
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
    idIn(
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
      }),
      "meter",
    );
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
    idIn(await plan(`${at}/pms`, { asset_id, title, ...fields }), "pm");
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
    every(40, 14),
  );
  const damper = await makePm(boiler, "EQ Grease damper", {
    meter_id: strokes,
    meter_interval: 500,
    start_reading: 1000,
  });
  // Runs on both, and its days are up long before its strokes are.
  const housing = await makePm(boiler, "EQ Clean damper housing", {
    ...every(20, 5),
    meter_id: strokes,
    meter_interval: 50_000,
    start_reading: 1000,
  });
  const round = idIn(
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
    }),
    "pm",
  );
  await linkSafetyProcedure();

  await flags();
  await labels();

  const openOrder = async (pm: string): Promise<string> => {
    const kind = pm === round ? "routes" : "pms";
    const found = await api.send(planner.token, "GET", `${at}/${kind}/${pm}`);
    const order = found.get("open_work_order");
    const title = found.get("pm").get("title").text();
    assert.ok(order.value, `${title} has an open work order`);
    return order.get("id").text();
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
      const checklist = await api.send(
        technician.token,
        "GET",
        `/work-orders/${order}/checklist`,
      );
      for (const step of checklist.get("steps").list())
        await post(
          technician.token,
          `/work-orders/${order}/checklist/results`,
          {
            id: randomUUID(),
            step_id: step.get("id").text(),
            ...(step.get("kind").text() === "reading"
              ? { reading: pressure }
              : { outcome: "pass" }),
          },
        );
    }
    await complete(order);
  };
  const decideInterval = async (how: "approve" | "dismiss", body = {}) => {
    const path = `${at}/pms/${filter}/interval-proposal`;
    const found = await api.send(planner.token, "GET", path);
    await plan(`${path}/${idIn(found, "proposal")}/${how}`, body);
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
  const walk = await api.send(
    technician.token,
    "GET",
    `/work-orders/${walked}/checklist`,
  );
  for (const stop of walk.get("checkpoints").list())
    await post(technician.token, `/work-orders/${walked}/checkpoints/results`, {
      id: randomUUID(),
      checkpoint_id: stop.get("id").text(),
      status: "done",
    });
  await complete(walked);

  await day(20);
  await work(housing);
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

  await exceptions();
  await assertCovered(h, site);
  const carried = await carriedSafety(h.pool);
  assert.deepEqual(carried.map(({ pm, linked }) => [pm, linked]).sort(), [
    ["EQ Inspect conveyor gearbox", true],
    ["EQ Tension conveyor belt", false],
  ]);

  async function assetTypes() {
    let type = await post(admin, `${at}/asset-types`, {
      name: "EQ Centrifugal pump",
      drawing: "05",
    });
    const change = async (command: object) => {
      type = await api.send(
        admin,
        "PATCH",
        `${at}/asset-types/${idIn(type, "type")}`,
        { version: type.get("type").get("version").number(), command },
      );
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
    await api.send(admin, "PATCH", `${at}/asset-types/${idIn(old, "type")}`, {
      version: old.get("type").get("version").number(),
      command: { kind: "archive" },
    });
    return {
      id: idIn(type, "type"),
      field: type.get("type").get("fields").get(0).get("id").text(),
    };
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
   * An approved lockout procedure, owned by one PM and linked by another. Each
   * PM's next work order carries its own issued copy of it, which holds no
   * bytes and points at the approved original.
   */
  async function linkSafetyProcedure() {
    const lockout = await api.addDocument(
      admin,
      {
        owner: { kind: "pm", id: belt },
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
      idIn(
        await post(technician.token, `${at}/flags`, {
          name,
          location_id: pumpBay,
          near_asset_id: skid,
          note: "No plate on it",
          photo,
        }),
        "flag",
      );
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
    const labelled = (
      await api.send(planner.token, "GET", `/assets/${skid}`)
    ).get("asset");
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
            code: labelled.get("code").text(),
            name: labelled.get("name").text(),
            copies: 1,
          },
        ],
      },
    });
    assertOutcome(shared, "applied");
  }

  /** Two machines nothing looks after, with the reason why: one stands and one was withdrawn. */
  async function exceptions() {
    const except = async (name: string, reason: string) => {
      const asset_id = await asset(name, boilerHouse);
      const id = randomUUID();
      await post(supervisor.token, `${at}/pm-coverage/exceptions`, {
        id,
        asset_id,
        reason,
      });
      return id;
    };
    await except("EQ Hired Chiller", "The hire company maintains it");
    const withdrawn = await except("EQ Old Hoist", "Leaves in the spring");
    await post(
      supervisor.token,
      `${at}/pm-coverage/exceptions/${withdrawn}/withdraw`,
      { version: 1 },
    );
  }

  async function breakdown(asset_id: string, title: string, on: number) {
    const made = await plan(`${at}/work-orders`, {
      asset_id,
      location_id: null,
      title,
      work_type: "breakdown",
      urgency: "high",
    });
    const order = idIn(made, "work_order");
    await api.send(planner.token, "PATCH", `/work-orders/${order}`, {
      lead_id: technician.id,
    });
    const id = randomUUID();
    await post(technician.token, `${at}/asset-downtime`, {
      id,
      asset_id,
      work_order_id: order,
      stopped_at: api.at(on).toISOString(),
      restarted_at: null,
    });
    await seenByAnother(asset_id, on);
    return id;
  }

  /** The operator's own report of a stop Hum holds, and an earlier one no job covers (#1734). */
  async function seenByAnother(asset_id: string, on: number) {
    const operator = await member(`EQ Ona Operator ${on}`, "Viewer");
    await api.send(admin, "PATCH", `/people/${operator.id}/roles`, {
      scope: "site",
      site_id: site,
      from: ["Viewer"],
      roles: ["Viewer"],
      may_record_stops: true,
    });
    const reasons = await api.send(admin, "GET", `${at}/stop-reasons`);
    const version = reasons.get("version").number();
    const listed = await api.send(admin, "PUT", `${at}/stop-reasons`, {
      version,
      reasons: [
        ...reasons
          .get("reasons")
          .list()
          .map((r) => ({
            key: r.get("key").text(),
            name: r.get("name").text(),
            retired: true,
          })),
        { key: null, name: `EQ Jam ${on}`, retired: false },
      ],
    });
    const jam = {
      key: listed.get("reasons").list().at(-1)?.get("key").text() ?? "",
      text: `EQ Jam ${on}`,
    };
    const unknown = { key: "unknown", text: "Unknown reason" };
    const ruled: [string, number, number, string][] = [];
    for (const [stopped, restarted, planned, failed, stop_reason] of [
      [on + 0.01, null, "unknown", "yes", jam],
      [on + 0.01, null, "planned", "no", unknown],
      [on + 0.01, null, "unplanned", "unknown", null],
      [on - 0.5, on - 0.4, "planned", "no", jam],
      [on - 0.3, on - 0.2, "unplanned", "yes", unknown],
      [on - 0.15, on - 0.1, "unplanned", "unknown", null],
      [on - 0.48, on - 0.42, "unplanned", "yes", jam],
    ] as const) {
      const record_id = randomUUID();
      const sent = await api.phone(operator.token, "/sync/push", {
        op: "create",
        table: "asset_downtime",
        record_id,
        made_at: api.at(on + 0.02).toISOString(),
        made_offline: true,
        base: {},
        fields: {
          asset_id,
          work_order_id: null,
          stopped_at: api.at(stopped).toISOString(),
          restarted_at: restarted && api.at(restarted).toISOString(),
          planned,
          start_uncertain: restarted === null,
          failed,
          stop_reason,
        },
      });
      assertOutcome(sent, "applied");
      if (restarted && (stopped === on - 0.5 || stopped === on - 0.48))
        ruled.push([record_id, stopped, restarted, failed]);
    }
    await ruledApart(ruled);
  }

  /** Two corrections that disagree on one outage, and one made with both in view (#1736). */
  async function ruledApart(
    stops: [id: string, from: number, to: number, failed: string][],
  ) {
    let evidence: { id: string; revision: string }[] | undefined;
    const correct = async (n: 0 | 1, from_version: number) => {
      const [id, from, to, failed] = stops[n] as (typeof stops)[number];
      await post(supervisor.token, `/asset-downtime/${id}/command`, {
        kind: "downtime_correct",
        from_version,
        stopped_at: api.at(from).toISOString(),
        restarted_at: api.at(to).toISOString(),
        failed,
        ...(evidence && { evidence }),
        reason: `EQ Checked ${n}`,
      });
      const { rows } = await h.pool.query<{ revision: string }>(
        `SELECT e.sync_seq::text AS revision FROM audit_entry e
           JOIN asset_downtime d ON d.id = e.record_id
         WHERE d.id = $1 AND e.table_name = 'asset_downtime'
           AND e.after_value -> 'version' = to_jsonb(d.failed_correction_version)`,
        [id],
      );
      return { id, revision: rows[0]?.revision ?? "" };
    };
    await correct(0, 1);
    evidence = [await correct(1, 1)];
    await correct(0, 2);
  }

  async function restart(id: string, on: number) {
    const restarted = await post(
      technician.token,
      `/asset-downtime/${id}/command`,
      { kind: "downtime_restart", restarted_at: api.at(on).toISOString() },
    );
    await post(supervisor.token, `/asset-downtime/${id}/command`, {
      kind: "downtime_correct",
      from_version: restarted.get("downtime").get("version").number(),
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
    const link = invited.get("link").get("token").text();
    const guest = await post("", `/links/${link}`, {
      password: PASSWORD,
      client: "phone",
      device_id: randomUUID(),
    });
    await api.send(planner.token, "PATCH", `/work-orders/${order}`, {
      assignee_ids: [idIn(invited, "guest")],
    });
    await day(38);
    await post(admin, `/people/${idIn(invited, "guest")}/end-access`);
    const sendLate = async (value: number, on = 38) => {
      const receipt = await api.phone(
        guest.get("token").text(),
        "/sync/ended-guest",
        {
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
        },
      );
      assertOutcome(receipt, "late");
      return receipt.get("review_id").text();
    };
    const accept = async (review: string) => {
      const accepted = await api.phone(supervisor.token, "/sync/push", {
        table: "sync_conflict",
        op: "command",
        record_id: review,
        fields: { kind: "accept", seen: 0 },
      });
      assertOutcome(accepted, "applied");
    };
    await accept(await sendLate(412, 37));
    // Too low, then 23 and 48 hours of running in the day since that reading.
    for (const value of [90, 435, 460]) await accept(await sendLate(value));
    await sendLate(415);
    await day(39);
    await api.settleReviews();
  }
}

/** Each correction of whether a machine failed, as Hum reads it: its place, its reason and what it was made knowing (#1736). */
export async function failureRulings(pool: pg.Pool) {
  const { rows } = await pool.query<{
    id: string;
    failed_evidence: unknown;
    failed_correction_version: number | null;
  }>(
    `SELECT id, failed_evidence, failed_correction_version FROM asset_downtime
     WHERE answered #> '{failed,corrected}' = 'true' ORDER BY id`,
  );
  const client = await pool.connect();
  try {
    const ids = rows.map(({ id }) => id);
    return [rows, [...(await failuresReceived(client, ids))].sort()];
  } finally {
    client.release();
  }
}

/** The safety documents that PM work orders carry, each a copy the PM sweep issued from an approved original. */
export async function carriedSafety(pool: pg.Pool) {
  const { rows } = await pool.query<{
    work_order_id: string;
    document_id: string;
    version_id: string;
    original_id: string;
    pm: string;
    linked: boolean;
  }>(
    `SELECT w.id AS work_order_id, d.id AS document_id, c.id AS version_id,
       c.copied_from_id AS original_id, p.title AS pm,
       EXISTS (SELECT FROM pm_procedure l WHERE l.pm_id = p.id
         AND l.document_id = o.document_id AND l.deleted_at IS NULL) AS linked
     FROM document_version c
     JOIN document_version o ON o.id = c.copied_from_id AND o.approved_at IS NOT NULL
     JOIN document d ON d.id = c.document_id AND d.safety
     JOIN work_order w ON w.id = d.work_order_id
     JOIN pm p ON p.id = w.pm_id
     WHERE c.created_by = 'system:pm' ORDER BY c.id`,
  );
  return rows;
}

const idIn = (answer: Answer, record: string) =>
  answer.get(record).get("id").text();

function assertOutcome(receipt: Answer, outcome: string) {
  const { value } = receipt;
  assert.equal(receipt.get("outcome").text(), outcome, JSON.stringify(value));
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
  "asset_downtime.(work_order_id IS NULL)": "false true",
  "asset_downtime.planned": "planned unknown unplanned",
  "asset_downtime.failed": "no unknown yes",
  "asset_downtime.(stop_reason IS NULL)": "false true",
  "asset_downtime.(failed_evidence IS NULL)": "false true",
  "stop_answer.failed": "no unknown yes",
  "stop_answer.(stop_reason IS NULL)": "false true",
  "stop_observation.failed": "no unknown yes",
  "stop_observation.(stop_reason IS NULL)": "false true",
  "stop_observation.start_uncertain": "true",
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
  "pm_cycle_outcome.governing": "meter time",
  "pm_interval_proposal.state": "approved dismissed ready",
  "pm_coverage_exception.(deleted_at IS NULL)": "false true",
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
