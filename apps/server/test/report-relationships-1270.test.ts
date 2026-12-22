import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type CombinedReport,
  type CreditMethod,
  creditMethods,
  dayIn,
  newReportChart,
  parseCombinedReportFields,
  parseReportCombinationAnswer,
  parseSavedReport,
  parseSavedReportDraft,
  type ReportAnswer,
  type ReportCombination,
  type ReportDefinition,
  type Role,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { createAssetTypesService } from "../src/asset-types.ts";
import {
  type CombinedReportAnswer,
  createReportRelationshipsService,
  type ReportRelationshipsService,
} from "../src/report-relationships.ts";
import {
  noonZone,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const HOUR = 3_600_000;
const zone = noonZone();
const today = () => dayIn(zone, new Date());
const daysAway = (days: number) =>
  dayIn(zone, new Date(Date.now() + days * 24 * HOUR));

let h: SyncHarness;
let reports: ReportRelationshipsService;
let site = "";
let elsewhere = "";
let power = "";
let pressType = "";
let conveyorType = "";
let conveyor = "";
let shared = "";
let unlogged = "";
let viewerMembership = "";
const people = new Map<string, string>();
const id = (name: string) => people.get(name) ?? "";

const staff: Record<string, Role[]> = {
  Planner: ["Manager", "Planner"],
  Dana: ["Technician"],
  Marco: ["Technician"],
  Ines: ["Technician"],
  Viewer: ["Viewer"],
  Requester: ["Requester"],
};

const logTime = (who: string, order: string, hours: number) => {
  const ended = Date.now();
  return withActor(h.appPool, id(who), (tx) =>
    createRecord(tx, "work_order_time", {
      site_id: site,
      work_order_id: order,
      person_id: id(who),
      kind: "manual",
      started_at: new Date(ended - hours * HOUR).toISOString(),
      ended_at: new Date(ended).toISOString(),
    }),
  );
};

before(async () => {
  h = await startSyncHarness();
  reports = createReportRelationshipsService({ pool: h.appPool });
  for (const name of [...Object.keys(staff), "Outsider"])
    people.set(name, await h.person(`Sample ${name}`));
  const made = await h.createSite("Example Bottling 1", [], undefined, zone);
  site = made.id;
  elsewhere = (await h.createSite("Example Bottling 2", [], undefined, zone))
    .id;

  const types = createAssetTypesService({ pool: h.appPool });
  const created = await types.create(h.admin, site, {
    name: "Sample press",
    drawing: null,
  });
  assert.ok("type" in created, JSON.stringify(created));
  const changed = await types.change(h.admin, site, created.type.id, {
    version: created.type.version,
    command: {
      kind: "add-field",
      field: { name: "Power", kind: "number", required: false, unit: "kW" },
    },
  });
  assert.ok("type" in changed, JSON.stringify(changed));
  pressType = changed.type.id;
  power = changed.type.fields[0]?.id ?? "";
  const second = await types.create(h.admin, site, {
    name: "Sample conveyor",
    drawing: null,
  });
  assert.ok("type" in second, JSON.stringify(second));
  conveyorType = second.type.id;

  const { line, assets } = await withActor(h.appPool, h.admin, async (tx) => {
    for (const [name, roles] of Object.entries(staff)) {
      const member = await createRecord(tx, "site_member", {
        site_id: site,
        person_id: id(name),
        roles,
      });
      if (name === "Viewer") viewerMembership = member.id;
    }
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: "Line 3",
    });
    const assets: string[] = [];
    for (let n = 0; n < 100; n++)
      assets.push(
        (
          await createRecord(tx, "asset", {
            site_id: site,
            location_id: line.id,
            name: `Sample asset ${n}`,
            ...(n < 2
              ? {
                  asset_type_id: pressType,
                  field_values: JSON.stringify({ [power]: n === 0 ? 10 : 5 }),
                }
              : {}),
            ...(n === 68 ? { asset_type_id: conveyorType } : {}),
          })
        ).id,
      );
    const crew = await createRecord(tx, "site_crew", {
      site_id: site,
      name: "Crew A",
      member_ids: JSON.stringify([id("Dana"), id("Ines")]),
    });
    for (let n = 0; n < 68; n++) {
      const order = await createRecord(tx, "work_order", {
        site_id: site,
        asset_id: assets[n],
        title: `Sample work ${n}`,
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        target_from: "2026-12-01T00:00:00Z",
        finish_by: "2026-12-31T00:00:00Z",
        ...(n < 2 ? { lead_id: id("Dana") } : {}),
        ...(n === 0
          ? {
              assignee_ids: JSON.stringify([id("Marco")]),
              crew_id: crew.id,
            }
          : {}),
      });
      if (n === 0) shared = order.id;
      if (n === 1) unlogged = order.id;
    }
    return { line: line.id, assets };
  });

  conveyor = assets[68] ?? "";
  const route = await h.app.request(`/api/sites/${site}/routes`, {
    method: "POST",
    headers: {
      ...h.bearer((await h.signIn(id("Planner"))).token),
      "content-type": "application/json",
    },
    body: JSON.stringify({
      location_id: line,
      title: "Sample route",
      interval_days: 10,
      start_on: daysAway(-5),
      lead_days: 7,
      checkpoints: [{ asset_id: assets[68] }, { asset_id: assets[69] }],
    }),
  });
  assert.equal(route.status, 201, await route.text());

  await logTime("Dana", shared, 1);
  await logTime("Dana", shared, 2);
  await logTime("Marco", shared, 1);

  await withActor(h.pool, h.admin, async (tx) => {
    const room = await createRecord(tx, "storeroom", {
      site_id: site,
      name: "Sample stores",
    });
    const shelf = await createRecord(tx, "storeroom_bin", {
      site_id: site,
      storeroom_id: room.id,
      name: "A1",
    });
    const seal = await createRecord(tx, "part", {
      site_id: site,
      organisation_id: made.organisation_id,
      name: "Sample seal",
      code: "PRT-SEAL",
      stock_unit: "each",
    });
    const bin = await createRecord(tx, "part_bin", {
      site_id: site,
      storeroom_id: room.id,
      bin_id: shelf.id,
      part_id: seal.id,
      on_hand: "50.000",
    });
    const move = (returned?: string) =>
      createRecord(tx, "part_movement", {
        id: randomUUID(),
        site_id: site,
        part_id: seal.id,
        part_bin_id: bin.id,
        work_order_id: shared,
        asset_id: assets[0],
        location_id: line,
        quantity: "1.000",
        unit_cost: "8.0000",
        amount: "8.0000",
        currency: "EUR",
        no_cost: false,
        made_at: new Date().toISOString(),
        ...(returned
          ? { issue_id: returned, receipt_unit_cost: "8.0000" }
          : {}),
      });
    const issued = await move();
    for (let n = 0; n < 3; n++) await move();
    await move(issued.id);
  });
});
after(() => h?.close());

const report = (over: Partial<CombinedReport> = {}): CombinedReport => ({
  activity: "all",
  filters: [],
  group: null,
  measures: [{ kind: "count", record: "asset" }],
  ...over,
});

const ask = (
  settings: CombinedReport,
  {
    who = "Viewer",
    at = site,
    period = { from: today(), to: today() },
    credit,
  }: {
    who?: string;
    at?: string;
    period?: { from: string; to: string };
    credit?: CreditMethod;
  } = {},
) =>
  reports.combine(id(who), at, {
    period,
    report: settings,
    ...(credit ? { credit } : {}),
  });

async function answered(...asked: Parameters<typeof ask>): Promise<
  CombinedReportAnswer & {
    report: Extract<ReportAnswer, { state: "available" }>;
  }
> {
  const answer = await ask(...asked);
  assert.ok("report" in answer, JSON.stringify(answer));
  const { report: found } = answer;
  assert.ok(found.state === "available", JSON.stringify(found));
  return { ...answer, report: found };
}

/** The two presses: one shared work order, and one nobody logged time on. */
const pressReport = () =>
  report({
    filters: [{ field: power, from: 1, to: null }],
    measures: [
      { kind: "count", record: "work_order" },
      { kind: "count", record: "labour" },
      { kind: "hours_worked" },
      { kind: "count", record: "part" },
      { kind: "parts_quantity" },
      { kind: "parts_cost" },
    ],
  });

async function credited(credit: CreditMethod) {
  const answer = await answered(pressReport(), { credit });
  assert.ok(answer.credit);
  const names = new Map(answer.people.map((p) => [p.id, p.name]));
  return {
    ...answer.credit,
    shares: Object.fromEntries(
      answer.credit.people.map((person) => [
        names.get(person.person_id),
        person.credit,
      ]),
    ),
  };
}

it("splits 100 assets into 70 with work orders, a route's included, and 30 without", async () => {
  const counts = async (activity: CombinedReport["activity"]) =>
    (await answered(report({ activity }))).report.totals[0]?.value;
  assert.equal(await counts("all"), 100);
  assert.equal(await counts("with_work_orders"), 70);
  assert.equal(await counts("without_work_orders"), 30);
});

it("sums three labour and five parts entries once beside one shared work order", async () => {
  const { report: found } = await answered({
    ...pressReport(),
    group: "asset.type",
  });
  assert.deepEqual(
    found.totals.map((figure) => figure.value),
    [2, 3, 4, 5, 3, 2400],
  );
  assert.equal(found.totals[2]?.missing, 1);
  assert.deepEqual(
    found.groups.map((group) => [group.label, group.figures]),
    [["Sample press", found.totals]],
  );
  assert.deepEqual(
    found.work_orders.map((order) => order.id).sort(),
    [shared, unlogged].sort(),
  );
});

it("won't say which assets had no work orders before Hum's records start", async () => {
  const period = { from: daysAway(-30), to: today() };
  const without = await ask(report({ activity: "without_work_orders" }), {
    period,
  });
  assert.ok("report" in without);
  assert.deepEqual(without.report, {
    state: "unavailable",
    coverage: {
      complete: false,
      reason: "before_history",
      recorded_from: today(),
    },
  });
  const known = await answered(report({ activity: "with_work_orders" }), {
    period,
  });
  assert.equal(known.report.totals[0]?.value, 70);
  assert.equal(known.report.coverage.complete, false);
});

it("answers nobody who can't read the site's records", async () => {
  for (const [who, at] of [
    ["Requester", site],
    ["Outsider", site],
    ["Viewer", elsewhere],
  ] as const) {
    assert.deepEqual(await ask(report(), { who, at }), { error: "not_found" });
    assert.deepEqual(await reports.fields(id(who), at), {
      error: "not_found",
    });
  }
});

it("refuses a period or field it can't use", async () => {
  for (const period of [
    { from: today(), to: daysAway(-1) },
    { from: daysAway(1), to: daysAway(2) },
  ])
    assert.deepEqual(await ask(report(), { period }), {
      error: "bad_request",
      field: "period",
    });
  assert.deepEqual(await ask(report({ group: power })), {
    error: "bad_request",
    field: power,
    problem: "needs_ranges",
  });
});

it("credits the shared work order four ways", async () => {
  const shares = Object.fromEntries(
    await Promise.all(
      creditMethods.map(async (method) => [
        method,
        (await credited(method)).shares,
      ]),
    ),
  );
  assert.deepEqual(shares, {
    lead: { "Sample Dana": 2 },
    assigned: { "Sample Dana": 2, "Sample Marco": 1, "Sample Ines": 1 },
    logged: { "Sample Dana": 1, "Sample Marco": 1 },
    hours: { "Sample Dana": 0.75, "Sample Marco": 0.25 },
  });
});

async function send(who: string, method: string, path: string, body?: unknown) {
  const { token } = await h.signIn(id(who));
  const res = await h.app.request(path, {
    method,
    headers: { ...h.bearer(token), "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, headers: res.headers, body: await res.json() };
}
const combinations = (at = site) => `/api/sites/${at}/report-combinations`;
const combination = (
  over: Partial<ReportCombination> = {},
): ReportCombination => ({
  id: randomUUID(),
  title: null,
  chart: "table",
  dates: { kind: "days", days: 7 },
  report: { ...pressReport(), group: "asset.type" },
  credit: "hours",
  ...over,
});

it("serves the site's fields and a combination's real totals over HTTP", async () => {
  const offered = await send("Viewer", "GET", `${combinations()}/fields`);
  assert.equal(offered.status, 200);
  assert.ok(
    parseCombinedReportFields(offered.body).some((field) => field.id === power),
  );

  const res = await send("Viewer", "POST", combinations(), combination());
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.headers.get("cache-control"), "no-store");
  const answer = parseReportCombinationAnswer(res.body);
  assert.deepEqual(answer.period, { from: daysAway(-6), to: today() });
  assert.ok(answer.figures.state === "available");
  assert.deepEqual(
    answer.figures.totals.map((figure) => figure.value),
    [2, 3, 4, 5, 3, 2400],
  );
  assert.deepEqual(
    answer.figures.groups.map((group) => group.label),
    ["Sample press"],
  );
  assert.deepEqual(
    answer.credit?.people.map(({ name, credit }) => [name, credit]),
    [
      ["Sample Dana", 0.75],
      ["Sample Marco", 0.25],
    ],
  );
  assert.deepEqual(
    answer.credit?.uncredited.rows.map((row) => row.id),
    [unlogged],
  );
});

it("gives nothing over HTTP to someone who can't read the site's records", async () => {
  for (const [who, at] of [
    ["Requester", site],
    ["Outsider", site],
    ["Viewer", elsewhere],
  ] as const) {
    const asked = await send(who, "POST", combinations(at), combination());
    assert.ok([403, 404].includes(asked.status), `${who} ${asked.status}`);
    assert.ok(asked.body && typeof asked.body === "object");
    assert.equal("figures" in asked.body, false);
    const offered = await send(who, "GET", `${combinations(at)}/fields`);
    assert.ok([403, 404].includes(offered.status), `${who} ${offered.status}`);
    assert.ok(offered.body && typeof offered.body === "object");
    assert.equal("fields" in offered.body, false);
  }
});

it("names the setting it refuses", async () => {
  const refusal = async (body: unknown) => {
    const res = await send("Viewer", "POST", combinations(), body);
    assert.equal(res.status, 400);
    return res.body;
  };
  assert.deepEqual(await refusal({ ...combination(), extra: 1 }), {
    error: "bad_request",
    field: "combined",
  });
  assert.deepEqual(
    await refusal(combination({ report: { ...pressReport(), group: power } })),
    { error: "bad_request", field: power, problem: "needs_ranges" },
  );
  assert.deepEqual(
    await refusal(
      combination({
        dates: { kind: "fixed", from: daysAway(2), to: daysAway(3) },
      }),
    ),
    { error: "bad_request", field: "period" },
  );
});

it("keeps combined records in a report from draft to published", async () => {
  const at = `/api/sites/${site}/report-drafts/${randomUUID()}`;
  const definition: ReportDefinition = {
    charts: [newReportChart(randomUUID(), "backlog_count")],
    combined: [combination({ title: "Sample presses" })],
  };
  const draft = await send("Viewer", "PUT", at, {
    name: "Sample combined report",
    revision: 0,
    definition,
    report_id: randomUUID(),
    base: 0,
  });
  assert.equal(draft.status, 200, JSON.stringify(draft.body));
  assert.deepEqual(
    parseSavedReportDraft(draft.body).definition.combined,
    definition.combined,
  );
  const published = await send("Viewer", "POST", `${at}/publish`, {
    revision: parseSavedReportDraft(draft.body).revision,
  });
  assert.equal(published.status, 200, JSON.stringify(published.body));
  const saved = parseSavedReport(published.body);
  const opened = await send(
    "Viewer",
    "GET",
    `/api/sites/${site}/reports/${saved.id}`,
  );
  assert.deepEqual(
    parseSavedReport(opened.body).definition.combined,
    definition.combined,
  );
});

it("holds unlogged work apart, then credits it once time and lead are corrected", async () => {
  const first = await credited("hours");
  assert.equal(first.work_orders, 2);
  assert.deepEqual(first.uncredited, [unlogged]);

  await logTime("Marco", unlogged, 2);
  const corrected = await credited("hours");
  assert.deepEqual(corrected.uncredited, []);
  assert.deepEqual(corrected.shares, {
    "Sample Dana": 0.75,
    "Sample Marco": 1.25,
  });

  await withActor(h.appPool, id("Planner"), (tx) =>
    updateRecord(tx, "work_order", unlogged, { lead_id: id("Ines") }),
  );
  assert.deepEqual((await credited("lead")).shares, {
    "Sample Dana": 1,
    "Sample Ines": 1,
  });
});

it("credits a route's time only where the report counts its hours", async () => {
  const { rows } = await h.pool.query<{ work_order_id: string }>(
    "SELECT work_order_id FROM work_order_checkpoint WHERE asset_id = $1",
    [conveyor],
  );
  const route = rows[0]?.work_order_id ?? "";
  await logTime("Marco", route, 2);

  const settings = report({
    filters: [{ field: "asset.type", is: [conveyorType] }],
    measures: [
      { kind: "count", record: "work_order" },
      { kind: "hours_worked" },
    ],
  });
  for (const credit of ["logged", "hours"] as const) {
    const answer = await answered(settings, { credit });
    assert.deepEqual(
      answer.report.totals.map((figure) => figure.value),
      [1, 0],
    );
    assert.deepEqual(answer.report.left_out, { labour: 1, parts: 0 });
    assert.deepEqual(answer.credit?.people, []);
    assert.deepEqual(answer.credit?.uncredited, []);
    assert.deepEqual(answer.people, []);
  }

  const lead = await answered(settings, { credit: "lead" });
  assert.deepEqual(lead.credit?.uncredited, [route]);

  const whole = await answered(
    report({ measures: [{ kind: "hours_worked" }] }),
    { credit: "hours" },
  );
  assert.ok(
    whole.credit?.people.some(
      (person) =>
        person.person_id === id("Marco") && person.work_orders.includes(route),
    ),
  );
});

const viewerRoles = (roles: Role[]) =>
  withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "site_member", viewerMembership, { roles }),
  );

/** The app's pool, running `change` once, right after a query containing `text`. */
function changedAfter(text: string, change: () => Promise<unknown>): Pool {
  let waiting = true;
  const watch = <T extends Pool | PoolClient>(db: T): T =>
    new Proxy(db, {
      get(target, key) {
        if (key === "query")
          return async (sql: string, values?: unknown[]) => {
            const result = await target.query(sql, values);
            if (waiting && sql.includes(text)) {
              waiting = false;
              await change();
            }
            return result;
          };
        if (key === "connect")
          return async () => watch(await (target as Pool).connect());
        const value = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  return watch(h.appPool);
}

it("gives nothing when the reader's role is taken away during the read", async () => {
  const period = { from: today(), to: today() };
  const reading: [
    text: string,
    read: (service: ReportRelationshipsService) => Promise<object>,
  ][] = [
    ["FROM asset_type t", (service) => service.fields(id("Viewer"), site)],
    [
      "FROM work_order w",
      (service) =>
        service.combine(id("Viewer"), site, {
          period,
          report: pressReport(),
          credit: "hours",
        }),
    ],
    [
      "FROM work_order w",
      (service) => service.answer(id("Viewer"), site, combination()),
    ],
  ];
  for (const [text, read] of reading) {
    let revoked = false;
    const service = createReportRelationshipsService({
      pool: changedAfter(text, async () => {
        await viewerRoles(["Requester"]);
        revoked = true;
      }),
    });
    const found = await read(service);
    assert.ok(revoked, "the role was taken away during the read");
    assert.deepEqual(found, { error: "not_found" });
    await viewerRoles(["Viewer"]);
  }
});

it("stops answering as soon as the reader's role is taken away", async () => {
  assert.ok("report" in (await ask(report())));
  await viewerRoles(["Requester"]);
  assert.deepEqual(await ask(report()), { error: "not_found" });
});
