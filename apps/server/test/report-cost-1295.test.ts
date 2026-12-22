import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  createRecord,
  removeRecord,
  type Site,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AllocationInputLine,
  dayIn,
  newReportChart,
  parseReportEvidencePage,
  parseReportRun,
  projectReportChart,
  type ReportDates,
} from "@hum/session";
import {
  type MaintenanceCost,
  type MaintenanceCostChart,
  parseMaintenanceCost,
  projectMaintenanceCost,
} from "@hum/session/report-cost";
import { createLabourService } from "../src/labour.ts";
import { createMaintenanceCostReader } from "../src/report-cost.ts";
import { purchasePhoneData } from "./purchase-phone-data.ts";
import {
  noCloseOutRequired,
  noonZone,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const HOUR = 3_600_000;

const fixed = (from: string, to: string): ReportDates => ({
  kind: "fixed",
  from,
  to,
});

function answered(
  result: MaintenanceCost | { error: string },
): MaintenanceCost {
  assert.ok("postings" in result, JSON.stringify(result));
  assert.deepEqual(
    parseMaintenanceCost(JSON.parse(JSON.stringify(result))),
    result,
  );
  return result;
}

const shown = (
  cost: MaintenanceCost,
  over: Partial<MaintenanceCostChart> = {},
) =>
  projectMaintenanceCost(
    cost,
    {
      measure: "cost_total",
      group: null,
      filters: { asset: null, location: null },
      sort: { field: "date", direction: "desc" },
      ...over,
    },
    null,
  );
const total = (
  cost: MaintenanceCost,
  filters: Partial<MaintenanceCostChart["filters"]> = {},
) =>
  shown(cost, { filters: { asset: null, location: null, ...filters } }).total
    .value;
const groups = (cost: MaintenanceCost, group: MaintenanceCostChart["group"]) =>
  Object.fromEntries(
    shown(cost, { group }).groups.map(({ key, value }) => [key, value]),
  );

/** A part in a bin at a site, and a way to post stock movements of it. */
async function stockAt(h: SyncHarness, site: Site, currency = "EUR") {
  const { part, bin } = await withActor(h.pool, h.admin, async (tx) => {
    const room = await createRecord(tx, "storeroom", {
      site_id: site.id,
      name: "Example Stores",
    });
    const shelf = await createRecord(tx, "storeroom_bin", {
      site_id: site.id,
      storeroom_id: room.id,
      name: "A1",
    });
    const part = await createRecord(tx, "part", {
      site_id: site.id,
      organisation_id: site.organisation_id,
      name: "Example Seal Kit",
      stock_unit: "each",
    });
    const bin = await createRecord(tx, "part_bin", {
      site_id: site.id,
      storeroom_id: room.id,
      bin_id: shelf.id,
      part_id: part.id,
      on_hand: "50.000",
    });
    return { part, bin };
  });
  return (
    person: string,
    amount: string,
    made_at: string,
    fields: Record<string, unknown>,
  ) =>
    withActor(h.pool, person, (tx) =>
      createRecord(tx, "part_movement", {
        id: randomUUID(),
        site_id: site.id,
        part_id: part.id,
        part_bin_id: bin.id,
        quantity: "1.000",
        unit_cost: "8.0000",
        amount,
        currency,
        no_cost: false,
        made_at,
        pending: false,
        ...fields,
      }),
    );
}

test("a site's cost counts each charge once where it belongs, and shows labour only to those allowed", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const manager = await h.person("Example Cost Manager");
  const supervisor = await h.person("Example Cost Supervisor");
  const worker = await h.person("Example Cost Worker");
  const requester = await h.person("Example Cost Requester");
  const leaver = await h.person("Example Cost Leaver");
  const outsider = await h.person("Example Cost Outsider");
  const zone = noonZone();
  const site = await h.createSite(
    "Example Cost Site",
    [manager],
    ["Manager", "Planner"],
    zone,
  );
  const other = await h.createSite("Example Other Site", [outsider], ["Admin"]);
  await noCloseOutRequired(h.pool, site.id);
  const clock = new Date();
  const day = dayIn(zone, clock);
  const midnight = Math.floor(clock.getTime() / HOUR) * HOUR - 12 * HOUR;
  const at = (hour: number) => new Date(midnight + hour * HOUR).toISOString();

  const made = await withActor(h.pool, h.admin, async (tx) => {
    for (const [person, role] of [
      [supervisor, "Supervisor"],
      [worker, "Technician"],
      [requester, "Requester"],
    ])
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role],
      });
    const membership = await createRecord(tx, "site_member", {
      site_id: site.id,
      person_id: leaver,
      roles: ["Manager"],
    });
    const hall = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Example Hall",
    });
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      parent_id: hall.id,
      name: "Example Line",
    });
    const asset = (name: string, parent_id: string | null) =>
      createRecord(tx, "asset", {
        site_id: site.id,
        location_id: line.id,
        parent_id,
        name,
      });
    const filler = await asset("Example Filler", null);
    const pump = await asset("Example Pump", filler.id);
    const motor = await asset("Example Motor", null);
    const order = (asset_id: string, code: string, title: string) =>
      createRecord(tx, "work_order", {
        site_id: site.id,
        asset_id,
        code,
        title,
        status: "approved",
        work_type: "corrective",
        lead_id: worker,
        urgency: "normal",
        priority: 3,
        target_from: at(8),
        finish_by: at(18),
      });
    return {
      membership,
      hall,
      line,
      filler,
      pump,
      motor,
      job: await order(pump.id, "WO-1295", "Example Seal Change"),
      labourOnly: await order(motor.id, "WO-1296", "Example Alignment"),
    };
  });

  const call = async (
    person: string,
    method: string,
    path: string,
    body: object,
    status: number,
  ) => {
    const { token } = await h.signIn(person);
    const reply = await h.app.request(path, {
      method,
      headers: {
        ...h.bearer(token),
        "content-type": "application/json",
        origin: "https://hum.example.test",
      },
      body: JSON.stringify(body),
    });
    const answer = await reply.json();
    assert.equal(reply.status, status, JSON.stringify(answer));
    return answer;
  };
  const routed = (await call(
    manager,
    "POST",
    `/api/sites/${site.id}/routes`,
    {
      location_id: made.hall.id,
      title: "Example Route Check",
      interval_days: 10,
      start_on: new Date(clock.getTime() - 5 * 24 * HOUR)
        .toISOString()
        .slice(0, 10),
      lead_days: 7,
      checkpoints: [{ asset_id: made.motor.id }],
    },
    201,
  )) as { open_work_order: { id: string } };
  const route = routed.open_work_order.id;
  await call(
    manager,
    "PATCH",
    `/api/work-orders/${route}`,
    { lead_id: worker },
    200,
  );
  const checkpoint = (
    await h.pool.query<{ id: string }>(
      "SELECT id FROM work_order_checkpoint WHERE work_order_id = $1",
      [route],
    )
  ).rows[0];
  assert.ok(checkpoint);

  const labour = createLabourService({ pool: h.appPool });
  const rated = await labour.setRate(h.admin, site.id, {
    target: { kind: "site_default" },
    rate: "50.00",
    from: day,
  });
  assert.ok("rates" in rated, JSON.stringify(rated));
  for (const [order, from, to] of [
    [made.job.id, 2, 3],
    [route, 4, 6],
    [made.labourOnly.id, 7, 8],
  ] as const)
    await call(
      worker,
      "POST",
      `/api/work-orders/${order}/time`,
      { kind: "manual", started_at: at(from), ended_at: at(to) },
      201,
    );

  const hire = randomUUID();
  const added = await labour.addOtherCost(worker, made.job.id, {
    id: hire,
    description: "Example lift hire",
    amount: "90.00",
    category_key: "equipment_hire",
    receipt_media_id: null,
  });
  assert.ok("lines" in added, JSON.stringify(added));
  const corrected = await labour.correctOtherCost(supervisor, hire, {
    replaces: hire,
    description: "Example lift hire",
    amount: "30.00",
    category_key: "equipment_hire",
    receipt_media_id: null,
    reason: "Half a day only",
  });
  assert.ok("lines" in corrected, JSON.stringify(corrected));

  const move = await stockAt(h, site);
  const onJob = {
    work_order_id: made.job.id,
    asset_id: made.pump.id,
    location_id: made.line.id,
  };
  const issue = await move(worker, "16.0000", at(3), {
    ...onJob,
    quantity: "2.000",
  });
  await move(worker, "8.0000", at(4), { ...onJob, pending: true });
  await move(worker, "4.0000", at(5), {
    ...onJob,
    issue_id: issue.id,
    quantity: "0.500",
    receipt_unit_cost: "8.0000",
  });
  const moved = await move(worker, "8.0000", at(5), {
    ...onJob,
    recharged_cost_centre: "Example Outage",
  });
  await move(worker, "12.0000", at(6), {
    work_order_id: route,
    checkpoint_id: checkpoint.id,
    asset_id: made.motor.id,
    location_id: made.line.id,
  });
  await move(worker, "20.0000", at(7), {
    asset_id: made.motor.id,
    location_id: made.line.id,
    reason: "Bench swap",
  });
  await move(worker, "7.5000", at(8), {
    cost_centre: "Example Training",
    reason: "Practice set",
  });

  const reader = createMaintenanceCostReader({ pool: h.appPool });
  const today = fixed(day, day);
  const read = async (person: string) =>
    answered(await reader.read(person, site.id, today));

  await t.test("every kind, place and centre reconciles", async () => {
    const cost = await read(manager);
    assert.equal(cost.excludes_labour, false);
    assert.equal(total(cost), 297.5);
    assert.deepEqual(groups(cost, "kind"), {
      labour: 200,
      parts: 67.5,
      other: 30,
    });
    assert.deepEqual(groups(cost, "asset"), {
      [made.pump.id]: 100,
      [made.motor.id]: 82,
      null: 115.5,
    });
    assert.deepEqual(groups(cost, "cost_centre"), {
      "Example Outage": 8,
      "Example Training": 7.5,
      null: 282,
    });
    const recharged = cost.postings.find(({ id }) => id === moved.id);
    assert.equal(recharged?.work_order, null);
    assert.deepEqual(recharged?.assets, []);
    assert.equal(
      cost.postings.find(({ source }) => source === "other_cost")?.id,
      hire,
    );
  });

  await t.test("it agrees with the asset and location cost pages", async () => {
    const period = { from: day, to: day };
    for (const person of [manager, supervisor]) {
      const cost = await read(person);
      for (const asset of [made.filler.id, made.pump.id, made.motor.id]) {
        const page = await labour.assetCost(person, asset, period);
        assert.ok("total" in page, JSON.stringify(page));
        assert.equal(total(cost, { asset }), Number(page.total));
      }
      for (const location of [made.hall.id, made.line.id]) {
        const page = await labour.locationCost(person, location, period);
        assert.ok("total" in page, JSON.stringify(page));
        assert.equal(total(cost, { location }), Number(page.total));
      }
    }
    const cost = await read(manager);
    assert.equal(total(cost, { asset: made.filler.id }), 100);
    assert.equal(total(cost, { location: made.line.id }), 182);
    assert.equal(total(cost, { location: made.hall.id }), 282);
  });

  await t.test("without labour access nothing hints at labour", async () => {
    const full = await read(manager);
    const cost = await read(supervisor);
    assert.equal(cost.excludes_labour, true);
    assert.notEqual(cost.definition, full.definition);
    assert.equal(total(cost), 97.5);
    assert.deepEqual(
      cost.postings,
      full.postings.filter(({ kind }) => kind !== "labour"),
    );
    assert.doesNotMatch(
      JSON.stringify(cost.postings),
      /labour|"time"|Example Cost Worker|WO-1296/,
    );
    assert.deepEqual(shown(cost, { measure: "cost_labour" }).total, {
      value: null,
      records: null,
      counted: null,
    });
  });

  await t.test("a kept answer follows the reader's access now", async () => {
    const open = async (labour_cost_open: boolean) => {
      const setting = await labour.categories(h.admin, site.id);
      assert.ok("version" in setting, JSON.stringify(setting));
      const saved = await labour.saveSetting(h.admin, site.id, {
        version: setting.version,
        labour_cost_open,
        categories: setting.categories.map((category) => ({
          key: category.key,
          name: category.name,
          multiplier: category.multiplier,
          retired: category.retired_at !== null,
        })),
      });
      assert.ok("setting" in saved, JSON.stringify(saved));
    };
    await open(true);
    const kept = await read(supervisor);
    assert.equal(total(kept), 297.5);
    assert.deepEqual(await reader.recheck(supervisor, site.id, kept), kept);

    await open(false);
    const now = await read(supervisor);
    const rechecked = answered(await reader.recheck(supervisor, site.id, kept));
    assert.deepEqual(rechecked, { ...now, as_of: kept.as_of });
    assert.deepEqual(await reader.recheck(manager, site.id, kept), kept);
    assert.deepEqual(
      await reader.recheck(manager, site.id, rechecked),
      rechecked,
    );
    assert.deepEqual(await reader.recheck(outsider, other.id, kept), {
      error: "not_found",
    });
  });

  await t.test("only people who read the site get an answer", async () => {
    const kept = await read(leaver);
    await withActor(h.pool, h.admin, (tx) =>
      removeRecord(tx, "site_member", made.membership.id, { roles: [] }),
    );
    for (const person of [leaver, requester, outsider]) {
      assert.deepEqual(await reader.read(person, site.id, today), {
        error: "not_found",
      });
      assert.deepEqual(await reader.recheck(person, site.id, kept), {
        error: "not_found",
      });
    }
    assert.deepEqual(await reader.read(manager, randomUUID(), today), {
      error: "not_found",
    });
  });

  await t.test("a work order can't be removed, so its cost stays", async () => {
    const before = await read(manager);
    await assert.rejects(
      withActor(h.pool, h.admin, (tx) =>
        removeRecord(tx, "work_order", made.job.id),
      ),
      /work_order_kept/,
    );
    assert.deepEqual((await read(manager)).postings, before.postings);
  });

  await t.test("a removed asset keeps its cost to itself", async () => {
    const before = await read(manager);
    await withActor(h.pool, h.admin, (tx) =>
      removeRecord(tx, "asset", made.pump.id),
    );
    const cost = await read(manager);
    assert.equal(total(cost), 297.5);
    assert.deepEqual(groups(cost, "asset"), groups(before, "asset"));
    assert.deepEqual(
      cost.postings.map(({ id }) => id),
      before.postings.map(({ id }) => id),
    );
    assert.equal(total(cost, { asset: made.pump.id }), 100);
    assert.equal(total(cost, { asset: made.motor.id }), 82);
    assert.equal(total(before, { asset: made.filler.id }), 100);
    assert.equal(total(cost, { asset: made.filler.id }), 0);
    assert.equal(total(cost, { location: made.line.id }), 182);
    assert.equal(total(cost, { location: made.hall.id }), 282);

    const period = { from: day, to: day };
    const parent = await labour.assetCost(manager, made.filler.id, period);
    assert.ok("total" in parent, JSON.stringify(parent));
    assert.equal(Number(parent.total), 0);
    const hall = await labour.locationCost(manager, made.hall.id, period);
    assert.ok("total" in hall, JSON.stringify(hall));
    assert.equal(Number(hall.total), 282);
  });
});

test("a kept answer tells only an Admin which time had no rate", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const admin = await h.person("Example Rate Admin");
  const manager = await h.person("Example Rate Manager");
  const supervisor = await h.person("Example Rate Supervisor");
  const worker = await h.person("Example Rate Worker");
  const zone = noonZone();
  const site = await h.createSite(
    "Example Rate Site",
    [admin],
    ["Admin"],
    zone,
  );
  await noCloseOutRequired(h.pool, site.id);
  const clock = new Date();
  const day = dayIn(zone, clock);
  const midnight = Math.floor(clock.getTime() / HOUR) * HOUR - 12 * HOUR;
  const at = (hour: number) => new Date(midnight + hour * HOUR).toISOString();
  const { location, asset, job } = await withActor(
    h.pool,
    h.admin,
    async (tx) => {
      for (const [person, role] of [
        [manager, "Manager"],
        [supervisor, "Supervisor"],
        [worker, "Technician"],
      ])
        await createRecord(tx, "site_member", {
          site_id: site.id,
          person_id: person,
          roles: [role],
        });
      const location = await createRecord(tx, "location", {
        site_id: site.id,
        name: "Example Hall",
      });
      const asset = await createRecord(tx, "asset", {
        site_id: site.id,
        location_id: location.id,
        name: "Example Pump",
      });
      const job = await createRecord(tx, "work_order", {
        site_id: site.id,
        asset_id: asset.id,
        code: "WO-1295",
        title: "Example Seal Change",
        status: "approved",
        work_type: "corrective",
        lead_id: worker,
        urgency: "normal",
        priority: 3,
        target_from: at(8),
        finish_by: at(18),
      });
      return { location, asset, job };
    },
  );

  const { token } = await h.signIn(worker);
  const addTime = async (from: number, to: number) => {
    const reply = await h.app.request(`/api/work-orders/${job.id}/time`, {
      method: "POST",
      headers: {
        ...h.bearer(token),
        "content-type": "application/json",
        origin: "https://hum.example.test",
      },
      body: JSON.stringify({
        kind: "manual",
        started_at: at(from),
        ended_at: at(to),
      }),
    });
    assert.equal(reply.status, 201, await reply.text());
  };
  const labour = createLabourService({ pool: h.appPool });
  await addTime(2, 3);
  const rated = await labour.setRate(admin, site.id, {
    target: { kind: "site_default" },
    rate: "0.00",
    from: day,
  });
  assert.ok("rates" in rated, JSON.stringify(rated));
  await addTime(4, 5);
  const move = await stockAt(h, site);
  const unpriced = await move(worker, "0.0000", at(6), {
    asset_id: asset.id,
    location_id: location.id,
    unit_cost: "0.0000",
    no_cost: true,
    reason: "Bench swap",
  });

  const reader = createMaintenanceCostReader({ pool: h.appPool });
  const read = async (person: string) =>
    answered(await reader.read(person, site.id, fixed(day, day)));
  const recheck = async (person: string, kept: MaintenanceCost) =>
    answered(await reader.recheck(person, site.id, kept));
  const labourOf = (cost: MaintenanceCost) =>
    cost.postings
      .filter(({ kind }) => kind === "labour")
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
      .map(({ amount, no_cost }) => ({ amount, no_cost }));
  const alike = [
    { amount: "0.00", no_cost: false },
    { amount: "0.00", no_cost: false },
  ];

  const kept = await read(admin);
  assert.deepEqual(labourOf(kept), [
    { amount: "0.00", no_cost: true },
    { amount: "0.00", no_cost: false },
  ]);
  assert.deepEqual(shown(kept).gaps, [{ kind: "no_cost", count: 2 }]);
  assert.deepEqual(await recheck(admin, kept), kept);

  const matchesFreshRead = async (person: string) => {
    const now = await read(person);
    const rechecked = await recheck(person, kept);
    assert.deepEqual(rechecked, { ...now, as_of: kept.as_of });
    for (const group of [
      null,
      "kind",
      "asset",
      "location",
      "cost_centre",
      "month",
    ] as const) {
      const chart = { measure: "cost_total", group } as const;
      assert.deepEqual(shown(rechecked, chart), shown(now, chart));
    }
    return rechecked;
  };

  await t.test("a Manager can't tell a zero rate from no rate", async () => {
    const rechecked = await matchesFreshRead(manager);
    assert.deepEqual(labourOf(rechecked), alike);
    const own = shown(rechecked, { measure: "cost_labour" });
    assert.deepEqual(own.total, { value: 0, records: 2, counted: 2 });
    assert.deepEqual(own.gaps, []);
    assert.deepEqual(shown(rechecked).gaps, [{ kind: "no_cost", count: 1 }]);
    assert.deepEqual(
      rechecked.postings.filter(({ no_cost }) => no_cost).map(({ id }) => id),
      [unpriced.id],
    );
    assert.deepEqual(await recheck(manager, rechecked), rechecked);
    assert.deepEqual(labourOf(await recheck(admin, rechecked)), alike);
  });

  await t.test("nor can a reader the site opened labour cost to", async () => {
    assert.deepEqual(labourOf(await matchesFreshRead(supervisor)), []);
    const setting = await labour.categories(admin, site.id);
    assert.ok("version" in setting, JSON.stringify(setting));
    const saved = await labour.saveSetting(admin, site.id, {
      version: setting.version,
      labour_cost_open: true,
      categories: setting.categories.map((category) => ({
        key: category.key,
        name: category.name,
        multiplier: category.multiplier,
        retired: category.retired_at !== null,
      })),
    });
    assert.ok("setting" in saved, JSON.stringify(saved));
    assert.deepEqual(labourOf(await matchesFreshRead(supervisor)), alike);
  });

  await t.test(
    "nor can an Admin made a Manager in a finished run",
    async () => {
      const member = (
        await h.pool.query<{ id: string }>(
          "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
          [site.id, manager],
        )
      ).rows[0];
      assert.ok(member);
      const become = (role: string) =>
        withActor(h.pool, h.admin, (tx) =>
          updateRecord(tx, "site_member", member.id, { roles: [role] }),
        );
      await become("Admin");
      const session = await h.signIn(manager);
      const call = async (method: string, path: string, body?: object) => {
        const reply = await h.app.request(
          `/api/sites/${site.id}/report-runs${path}`,
          {
            method,
            headers: {
              ...h.bearer(session.token),
              "content-type": "application/json",
            },
            ...(body && { body: JSON.stringify(body) }),
          },
        );
        const answer = await reply.json();
        assert.ok(reply.ok, JSON.stringify(answer));
        return answer;
      };
      const everything = newReportChart(randomUUID(), "cost_total");
      const labourOnly = newReportChart(randomUUID(), "cost_labour");
      const run = randomUUID();
      await call("POST", "", {
        id: run,
        source: {
          kind: "definition",
          name: "Example rate check",
          definition: { charts: [everything, labourOnly] },
        },
      });
      const readRun = async (query = "") =>
        parseReportRun(await call("GET", `/${run}${query}`));
      for (let tries = 0; tries < 200; tries += 1) {
        if ((await readRun()).state !== "running") break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      const gapsIn = async (query: string) =>
        (await readRun(query)).results?.map(
          (result) => projectReportChart(result).gaps,
        );
      for (const query of ["", "?limit=1"])
        assert.deepEqual(await gapsIn(query), [
          [{ kind: "no_cost", count: 2 }],
          [{ kind: "no_cost", count: 1 }],
        ]);

      await become("Manager");
      for (const query of ["", "?limit=1"])
        assert.deepEqual(await gapsIn(query), [
          [{ kind: "no_cost", count: 1 }],
          [],
        ]);
      const page = parseReportEvidencePage(
        await call(
          "GET",
          `/${run}/evidence?chart=${everything.id}&from=0&limit=100`,
        ),
      );
      assert.ok(page.source === "maintenance_cost");
      assert.equal(page.rows.length, 3);
      assert.deepEqual(
        page.rows.filter(({ no_cost }) => no_cost).map(({ id }) => id),
        [unpriced.id],
      );
    },
  );
});

test("months and currencies follow each site's own calendar and money", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const manager = await h.person("Example Calendar Manager");
  const berlin = await h.createSite(
    "Example Berlin Site",
    [manager],
    ["Manager"],
  );
  const tokyo = await withActor(h.pool, h.admin, async (tx) => {
    const made = await createRecord<Site>(tx, "site", {
      organisation_id: berlin.organisation_id,
      name: "Example Tokyo Site",
      code: "TKY",
      time_zone: "Asia/Tokyo",
      currency: "JPY",
    });
    await createRecord(tx, "site_member", {
      site_id: made.id,
      person_id: manager,
      roles: ["Manager"],
    });
    return made;
  });
  const centre = { cost_centre: "Example Bench", reason: "Bench stock" };
  const inBerlin = await stockAt(h, berlin);
  for (const [amount, made_at] of [
    ["1.0000", "2025-12-31T22:59:59Z"],
    ["2.0000", "2025-12-31T23:00:00Z"],
    ["4.0000", "2026-01-31T22:59:59Z"],
    ["8.0000", "2026-01-31T23:00:00Z"],
    ["16.0000", "2026-02-28T22:59:59Z"],
    ["32.0000", "2026-02-28T23:00:00Z"],
  ] as const)
    await inBerlin(manager, amount, made_at, centre);
  const inTokyo = await stockAt(h, tokyo, "JPY");
  await inTokyo(manager, "1200.0000", "2026-01-31T15:00:00Z", centre);
  await inTokyo(manager, "0.5000", "2026-02-10T03:00:00Z", centre);
  await inTokyo(manager, "0.0000", "2026-02-11T03:00:00Z", {
    ...centre,
    unit_cost: "0.0000",
    no_cost: true,
  });

  const reader = createMaintenanceCostReader({
    pool: h.appPool,
    now: () => Date.parse("2026-03-10T12:00:00Z"),
  });
  const across = answered(
    await reader.read(manager, berlin.id, fixed("2026-01-01", "2026-02-28")),
  );
  assert.equal(across.currency, "EUR");
  assert.equal(across.range.today, "2026-03-10");
  assert.deepEqual(groups(across, "month"), { "2026-01": 6, "2026-02": 24 });
  assert.equal(total(across), 30);

  const yen = answered(
    await reader.read(manager, tokyo.id, fixed("2026-02-01", "2026-02-28")),
  );
  const projected = shown(yen);
  assert.equal(projected.currency, "JPY");
  assert.deepEqual(projected.total, { value: 1201, records: 3, counted: 2 });
  assert.deepEqual(projected.gaps, [{ kind: "no_cost", count: 1 }]);

  assert.deepEqual(
    await reader.read(manager, berlin.id, fixed("2026-03-11", "2026-03-12")),
    { error: "bad_request", field: "dates", problem: "after_today" },
  );
});

test("a direct purchase counts once, as parts or services on its work order", async (t) => {
  const { h, buyer, reviewer, lead, site, fixture } = await purchasePhoneData();
  t.after(() => h.close());
  const { purchasing } = h;
  assert.ok(purchasing);
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "part_vendor", fixture.first.id, {
      pack_size: 1,
      whole_pack_only: false,
      last_price: "5.00",
    }),
  );
  const choice = { part_vendor_id: fixture.first.id };
  const selected: AllocationInputLine[] = [];
  for (const [line_kind, units] of [
    ["item", 2],
    ["service", 1],
  ] as const) {
    const sent = await purchasing.submit(buyer, site.id, {
      ...choice,
      part_bin_id: null,
      destination: {
        work_order_id: fixture.job.id,
        line_kind,
        part_id: fixture.part.id,
      },
      units,
      jobs: [],
    });
    assert.ok("request" in sent, JSON.stringify(sent));
    const reviewed = await purchasing.decideRequest(
      reviewer,
      site.id,
      sent.request.id,
      sent.request.version,
      { decision: "approve", reason: null },
    );
    assert.ok("request" in reviewed, JSON.stringify(reviewed));
    selected.push({
      request_id: reviewed.request.id,
      version: reviewed.request.version,
      ...choice,
      units,
      jobs: [{ work_order_id: fixture.job.id, units }],
    });
  }
  const combined = await purchasing.createAllocatedOrders(buyer, site.id, [
    selected,
  ]);
  assert.ok("orders" in combined, JSON.stringify(combined));
  const [order] = combined.orders;
  assert.ok(order);
  const detail = await purchasing.allocatedOrderDetail(
    buyer,
    site.id,
    order.id,
  );
  assert.ok("lines" in detail, JSON.stringify(detail));
  const lineOf = (kind: "item" | "service") => {
    const line = detail.lines.find(
      ({ destination }) => destination?.line_kind === kind,
    );
    assert.ok(line);
    return line.id;
  };
  const booked = await purchasing.saveServiceDate(
    buyer,
    site.id,
    order.id,
    lineOf("service"),
    { vendor_date: "2028-03-05", version: 0 },
  );
  assert.ok(!("error" in booked), JSON.stringify(booked));
  let { version } = order;
  if (order.status === "pending") {
    const approved = await purchasing.decideAllocatedOrder(
      reviewer,
      site.id,
      order.id,
      version,
      { decision: "approve", reason: null },
    );
    assert.ok("order" in approved, JSON.stringify(approved));
    version = approved.order.version;
  }
  const dispatched = await purchasing.dispatchAllocatedFixture(
    buyer,
    site.id,
    order.id,
    version,
  );
  assert.ok("order" in dispatched, JSON.stringify(dispatched));
  for (const [kind, due] of [
    ["item", 2],
    ["item", 1],
    ["service", 1],
  ] as const) {
    const received = await purchasing.receiveAllocatedLine(
      buyer,
      site.id,
      order.id,
      lineOf(kind),
      randomUUID(),
      { packs: 1, looseUnits: 0, damagedUnits: 0 },
      due,
    );
    assert.ok("receipt" in received, JSON.stringify(received));
  }

  const reader = createMaintenanceCostReader({ pool: h.appPool });
  for (const person of [reviewer, lead]) {
    const cost = answered(
      await reader.read(person, site.id, fixed("2020-01-01", "2030-12-31")),
    );
    assert.deepEqual(groups(cost, "kind"), { parts: 10, services: 5 });
    assert.equal(cost.postings.length, 3);
    assert.ok(
      cost.postings.every(
        ({ source, work_order }) =>
          source === "purchase" && work_order?.id === fixture.job.id,
      ),
    );
    assert.doesNotMatch(JSON.stringify(cost), /order_code|order_id/);
  }
});
