import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AuditPage,
  dayIn,
  filterReportChart,
  type HomeWidget,
  homeWidgetCard,
  newReportChart,
  parseHomeWidget,
  parseReportExport,
  parseReportRun,
  parseReportSnapshot,
  projectReportChart,
  type ReportChart,
  type ReportResult,
  type Role,
  type SiteInput,
} from "@hum/session";
import {
  parseSitePerformance,
  type SiteFigure,
  type SiteFigureId,
  siteExceptions,
} from "@hum/session/site-performance";
import { parseSiteTargets } from "@hum/session/site-targets";
import { createLabourService } from "../src/labour.ts";
import { createSitesService } from "../src/sites.ts";
import {
  noCloseOutRequired,
  noonZone,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const HOUR = 3_600_000;
const CLOCK = new Date();
const ZONE = noonZone(CLOCK);
const MIDNIGHT = Math.floor(CLOCK.getTime() / HOUR) * HOUR - 12 * HOUR;
const at = (hour: number) => new Date(MIDNIGHT + hour * HOUR).toISOString();
const NONE = {
  currency: "EUR",
  downtime: null,
  time_to_repair: null,
  time_between_stops: null,
  cost: null,
};

let h: SyncHarness;
let site = "";
let asset = "";
let manager = "";
let viewer = "";
let leaver = "";
let requester = "";
let outsider = "";
const tokens = new Map<string, string>();

async function call(
  person: string,
  method: string,
  path: string,
  body?: unknown,
) {
  const res = await h.app.request(`/api/sites/${site}/${path}`, {
    method,
    headers: {
      ...h.bearer(tokens.get(person) ?? ""),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  return {
    status: res.status,
    cache: res.headers.get("cache-control"),
    text,
    data: JSON.parse(text) as unknown,
  };
}
const save = (body: unknown, person = h.admin) =>
  call(person, "PATCH", "metric-targets", body);
async function set(body: object) {
  const res = await save({ currency: "EUR", ...body });
  assert.equal(res.status, 200, res.text);
  return parseSiteTargets(res.data);
}
async function targetsFor(person: string) {
  const res = await call(person, "GET", "metric-targets");
  assert.equal(res.status, 200, res.text);
  assert.equal(res.cache, "no-store");
  return parseSiteTargets(res.data);
}
async function memberId(person: string) {
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, person],
  );
  return rows[0]?.id ?? "";
}
async function setRole(person: string, role: Role) {
  const id = await memberId(person);
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", id, { roles: [role] }),
  );
}
const useCurrency = (currency: string) =>
  withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site", site, { currency }),
  );
const lockRow = (tx: ActorTx, table: "site" | "person", id: string) =>
  tx.client.query(`SELECT 1 FROM ${table} WHERE id = $1 FOR NO KEY UPDATE`, [
    id,
  ]);
async function saveQueuedBehind(
  hold: (tx: ActorTx) => Promise<unknown>,
  body: unknown,
  person = h.admin,
  whileQueued = async () => {},
) {
  const { queued } = await withActor(h.pool, h.admin, async (tx) => {
    await hold(tx);
    const { rows } = await tx.client.query<{ pid: number }>(
      "SELECT pg_backend_pid() AS pid",
    );
    const queued = save(body, person);
    let waiting = false;
    for (let tries = 0; tries < 200 && !waiting; tries += 1) {
      const blocked = await h.pool.query(
        `SELECT 1 FROM pg_stat_activity
         WHERE datname = current_database() AND $1 = ANY(pg_blocking_pids(pid))`,
        [rows[0]?.pid],
      );
      waiting = blocked.rowCount !== 0;
      if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.ok(waiting, "the save waits for the change before it");
    await whileQueued();
    return { queued };
  });
  return queued;
}

before(async () => {
  h = await startSyncHarness();
  manager = await h.person("Sample Manager");
  viewer = await h.person("Sample Viewer");
  leaver = await h.person("Sample Leaver");
  requester = await h.person("Sample Requester");
  outsider = await h.person("Sample Outsider");
  const worker = await h.person("Sample Worker");
  site = (
    await h.createSite("Example Targets", [manager, leaver], ["Manager"], ZONE)
  ).id;
  await h.createSite("Example Elsewhere", [outsider], ["Manager"], ZONE);
  await noCloseOutRequired(h.pool, site);
  const { job, labourOnly } = await withActor(h.pool, h.admin, async (tx) => {
    for (const [person, role] of [
      [viewer, "Viewer"],
      [requester, "Requester"],
      [worker, "Technician"],
    ])
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person,
        roles: [role],
      });
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: "Example Line",
    });
    asset = (
      await createRecord(tx, "asset", {
        site_id: site,
        location_id: line.id,
        name: "Example Filler",
      })
    ).id;
    const order = (title: string) =>
      createRecord<RecordFields>(tx, "work_order", {
        site_id: site,
        asset_id: asset,
        title,
        status: "approved",
        work_type: "corrective",
        lead_id: worker,
        urgency: "normal",
        priority: 3,
        target_from: at(8),
        finish_by: at(18),
      });
    const repaired = await order("Example Seal Change");
    for (const [from, to] of [
      [1, 2],
      [3, 6],
    ] as const)
      await createRecord(tx, "asset_downtime", {
        site_id: site,
        asset_id: asset,
        work_order_id: repaired.id,
        stopped_at: at(from),
        restarted_at: at(to),
      });
    return {
      job: repaired.id,
      labourOnly: (await order("Example Alignment")).id,
    };
  });
  for (const person of [
    h.admin,
    manager,
    viewer,
    leaver,
    requester,
    outsider,
    worker,
  ])
    tokens.set(person, (await h.signIn(person)).token);

  const labour = createLabourService({ pool: h.appPool });
  const rated = await labour.setRate(h.admin, site, {
    target: { kind: "site_default" },
    rate: "50.00",
    from: dayIn(ZONE, CLOCK),
  });
  assert.ok("rates" in rated, JSON.stringify(rated));
  const timed = await h.app.request(`/api/work-orders/${labourOnly}/time`, {
    method: "POST",
    headers: {
      ...h.bearer(tokens.get(worker) ?? ""),
      "content-type": "application/json",
    },
    body: JSON.stringify({
      kind: "manual",
      started_at: at(5),
      ended_at: at(6),
    }),
  });
  assert.equal(timed.status, 201, await timed.text());
  const hired = await labour.addOtherCost(worker, job, {
    id: randomUUID(),
    description: "Example lift hire",
    amount: "30.00",
    category_key: "equipment_hire",
    receipt_media_id: null,
  });
  assert.ok("lines" in hired, JSON.stringify(hired));
});
after(() => h?.close());
beforeEach(async () => {
  await set({
    downtime: null,
    time_to_repair: null,
    time_between_stops: null,
    cost: null,
  });
});

it("sets, changes and clears each target without touching the others", async () => {
  assert.deepEqual(await targetsFor(h.admin), NONE);
  for (const [body, change] of [
    [{ downtime: 12.5 }, { downtime: 12.5 }],
    [{ cost: "4200.5" }, { downtime: 12.5, cost: "4200.50" }],
    [{ downtime: 10 }, { downtime: 10, cost: "4200.50" }],
    [
      { time_to_repair: 2.1, time_between_stops: 120 },
      {
        downtime: 10,
        cost: "4200.50",
        time_to_repair: 2.1,
        time_between_stops: 120,
      },
    ],
    [
      { downtime: null },
      { cost: "4200.50", time_to_repair: 2.1, time_between_stops: 120 },
    ],
    [{ cost: null }, { time_to_repair: 2.1, time_between_stops: 120 }],
  ] as const) {
    assert.deepEqual(await set(body), { ...NONE, ...change });
    assert.deepEqual(await targetsFor(h.admin), { ...NONE, ...change });
  }
});

it("stores the largest targets exactly", async () => {
  const largest = {
    downtime: 99_999_999.9,
    time_to_repair: 99_999_999.9,
    time_between_stops: 99_999_999.9,
    cost: "99999999999.99",
  };
  assert.deepEqual(await set(largest), { ...NONE, ...largest });
  assert.deepEqual(await targetsFor(manager), { ...NONE, ...largest });
});

it("keeps both targets when two Admins save at once", async () => {
  await Promise.all([set({ downtime: 8 }), set({ cost: "900" })]);
  assert.deepEqual(await targetsFor(h.admin), {
    ...NONE,
    downtime: 8,
    cost: "900.00",
  });
});

it("refuses a target it can't use, says why and changes nothing", async () => {
  await set({ downtime: 8, cost: "900.00" });
  for (const [body, field, problem] of [
    [{ downtime: 0 }, "downtime", "not_positive"],
    [{ time_to_repair: -1 }, "time_to_repair", "not_positive"],
    [{ time_between_stops: 1.25 }, "time_between_stops", "not_one_decimal"],
    [{ downtime: "8" }, "downtime", "not_one_decimal"],
    [{ downtime: 100_000_000 }, "downtime", "too_high"],
    [{ currency: "EUR", cost: "0" }, "cost", "not_positive"],
    [{ currency: "EUR", cost: 900 }, "cost", "not_an_amount"],
    [{ currency: "EUR", cost: "900.005" }, "cost", "too_precise"],
    [{ currency: "EUR", cost: "100000000000" }, "cost", "too_high"],
    [{ currency: "EUR", downtime: 5, cost: "-1" }, "cost", "not_positive"],
    [{ downtime: 5, cost: "100" }, "currency", "not_site_currency"],
    [{ currency: "JPY", cost: "100" }, "currency", "not_site_currency"],
    [{ currency: "JPY", cost: null }, "currency", "not_site_currency"],
    [{ currency: "EUR" }, "targets", "missing"],
    [{}, "targets", "missing"],
    [[], "targets", "missing"],
  ] as const) {
    const res = await save(body);
    assert.deepEqual(
      [res.status, res.data],
      [400, { error: "bad_request", field, problem }],
      JSON.stringify(body),
    );
  }
  assert.deepEqual(await targetsFor(h.admin), {
    ...NONE,
    downtime: 8,
    cost: "900.00",
  });
});

it("lets only an Admin change targets, and shows the cost target only with labour cost", async () => {
  await set({ downtime: 8, cost: "777.00" });
  for (const person of [manager, viewer]) {
    const res = await save({ downtime: 5 }, person);
    assert.deepEqual([res.status, res.data], [403, { error: "role_refused" }]);
  }
  for (const person of [requester, outsider]) {
    assert.equal((await save({ downtime: 5 }, person)).status, 404);
    assert.equal((await call(person, "GET", "metric-targets")).status, 404);
  }
  assert.equal(
    (await h.app.request(`/api/sites/${site}/metric-targets`)).status,
    401,
  );
  assert.equal((await targetsFor(manager)).cost, "777.00");
  const { cost: _, ...others } = NONE;
  assert.deepEqual(await targetsFor(viewer), { ...others, downtime: 8 });
});

it("refuses an Admin who loses the role while their save waits for the site", async () => {
  await set({ downtime: 8, cost: "900.00" });
  await setRole(leaver, "Admin");
  try {
    const res = await saveQueuedBehind(
      (tx) => lockRow(tx, "site", site),
      { currency: "EUR", downtime: 5, cost: "100.00" },
      leaver,
      () => setRole(leaver, "Manager"),
    );
    assert.deepEqual([res.status, res.data], [403, { error: "role_refused" }]);
  } finally {
    await setRole(leaver, "Manager");
  }
  assert.deepEqual(await targetsFor(h.admin), {
    ...NONE,
    downtime: 8,
    cost: "900.00",
  });
});

it("waits for a role change already under way, then refuses the save", async () => {
  await set({ downtime: 8 });
  await setRole(leaver, "Admin");
  try {
    const res = await saveQueuedBehind(
      async (tx) => {
        await lockRow(tx, "person", leaver);
        await updateRecord(tx, "site_member", await memberId(leaver), {
          roles: ["Manager"],
        });
      },
      { downtime: 5 },
      leaver,
    );
    assert.deepEqual([res.status, res.data], [403, { error: "role_refused" }]);
  } finally {
    await setRole(leaver, "Manager");
  }
  assert.deepEqual(await targetsFor(h.admin), { ...NONE, downtime: 8 });
});

it("refuses a waiting cost target once the site's currency has changed", async () => {
  try {
    const res = await saveQueuedBehind(
      (tx) => updateRecord(tx, "site", site, { currency: "JPY" }),
      { currency: "EUR", downtime: 5, cost: "900" },
    );
    assert.deepEqual(
      [res.status, res.data],
      [
        400,
        {
          error: "bad_request",
          field: "currency",
          problem: "not_site_currency",
        },
      ],
    );
    assert.deepEqual(await targetsFor(h.admin), { ...NONE, currency: "JPY" });
    const precise = await save({ currency: "JPY", cost: "900.50" });
    assert.deepEqual(
      [precise.status, precise.data],
      [400, { error: "bad_request", field: "cost", problem: "too_precise" }],
    );
    assert.deepEqual(await set({ currency: "JPY", cost: "900" }), {
      ...NONE,
      currency: "JPY",
      cost: "900",
    });
  } finally {
    await useCurrency("EUR");
  }
});

it("clears only the cost target when site settings change the currency, and audits it in the old one", async () => {
  const others = { downtime: 8, time_to_repair: 2.1, time_between_stops: 120 };
  await set({ ...others, cost: "4200.50" });
  const sites = createSitesService({ pool: h.appPool });
  const settings = async (changes: Partial<SiteInput>) => {
    const updated = await sites.update(h.admin, site, changes);
    assert.ok(!("error" in updated), JSON.stringify(updated));
  };
  await settings({ name: "Example Targets Renamed", currency: "EUR" });
  assert.equal((await targetsFor(h.admin)).cost, "4200.50");
  try {
    await settings({ currency: "JPY" });
    assert.deepEqual(await targetsFor(h.admin), {
      ...NONE,
      ...others,
      currency: "JPY",
    });
    for (const [person, before, after] of [
      [manager, "At most €4,200.50 a month", null],
      [viewer, "Hidden", "Hidden"],
    ] as const) {
      const res = await call(
        person,
        "GET",
        `audit?${new URLSearchParams({ table: "site", record: site })}`,
      );
      assert.equal(res.status, 200, res.text);
      const [latest] = (res.data as AuditPage).entries;
      assert.deepEqual(
        latest?.fields.filter(({ name }) => name === "Cost target"),
        [{ name: "Cost target", before, after }],
      );
      assert.equal(latest?.fields.length, 2);
    }
  } finally {
    await useCurrency("EUR");
  }
  assert.deepEqual(await targetsFor(h.admin), { ...NONE, ...others });
});

it("audits each change, and hides cost amounts from readers without labour cost", async () => {
  const entries = async () =>
    (
      await h.pool.query<{
        by: string;
        before: Record<string, unknown>;
        after: Record<string, unknown>;
      }>(
        `SELECT created_by AS by, before_value AS before, after_value AS after
         FROM audit_entry
         WHERE table_name = 'site' AND record_id = $1 AND action = 'update'
         ORDER BY id`,
        [site],
      )
    ).rows;
  const earlier = (await entries()).length;
  await set({ downtime: 8 });
  await set({ downtime: 8 });
  await set({ cost: "777.00" });
  await set({ cost: "888.00" });
  assert.deepEqual(
    (await entries())
      .slice(earlier)
      .map(({ by, before: was, after: now }) => [
        by,
        [was.downtime_target_hours, now.downtime_target_hours],
        [was.cost_target_monthly, now.cost_target_monthly],
      ]),
    [
      [h.admin, [null, 8], [null, null]],
      [h.admin, [8, 8], [null, 777]],
      [h.admin, [8, 8], [777, 888]],
    ],
  );

  const trail = async (person: string) => {
    const res = await call(
      person,
      "GET",
      `audit?${new URLSearchParams({ table: "site", record: site })}`,
    );
    assert.equal(res.status, 200, res.text);
    const { entries: shown } = res.data as AuditPage;
    return {
      text: res.text,
      fields: shown.slice(0, 3).map(({ fields }) => fields),
    };
  };
  const words = (name: string, was: string | null, now: string | null) => [
    { name, before: was, after: now },
  ];
  const downtime = words("Downtime target", null, "At most 8.0 h a week");
  assert.deepEqual((await trail(manager)).fields, [
    words("Cost target", "At most €777.00 a month", "At most €888.00 a month"),
    words("Cost target", null, "At most €777.00 a month"),
    downtime,
  ]);
  const seen = await trail(viewer);
  assert.deepEqual(seen.fields, [
    words("Cost target", "Hidden", "Hidden"),
    words("Cost target", "Hidden", "Hidden"),
    downtime,
  ]);
  assert.doesNotMatch(seen.text, /777\.00|888\.00/);
});

it("never sends the cost target to a device", async () => {
  await set({ downtime: 8, cost: "777.00" });
  for (const person of [manager, viewer]) {
    const { transport } = await h.device(person, `targets-${person}`);
    const rows: Record<string, unknown>[] = [];
    let cursors: Record<string, string> = {};
    for (let more = true; more; ) {
      const { pages } = await transport.pull({ cursors });
      for (const page of pages)
        for (const { table, row } of page.rows)
          if (table === "site") rows.push(row);
      cursors = {
        ...cursors,
        ...Object.fromEntries(
          pages.map(({ site_id, cursor }) => [site_id, cursor]),
        ),
      };
      more = pages.some((page) => page.more);
    }
    const own = rows.filter(({ id }) => id === site);
    assert.ok(own.length > 0);
    for (const row of own) {
      assert.equal(row.downtime_target_hours, 8);
      assert.ok(!("cost_target_monthly" in row));
    }
  }
});

async function performance(person: string) {
  const res = await call(person, "GET", "performance");
  assert.equal(res.status, 200, res.text);
  return { text: res.text, figures: parseSitePerformance(res.data).figures };
}
function figure(figures: readonly SiteFigure[], id: SiteFigureId) {
  const found = figures.find((each) => each.id === id);
  assert.ok(found?.state === "read", `${id} was not read`);
  return found;
}

it("judges and ranks site performance by the stored targets, scaled to its 30 days", async () => {
  await set({
    downtime: 0.5,
    time_to_repair: 2,
    time_between_stops: 2,
    cost: "10.00",
  });
  const { figures } = await performance(manager);
  assert.partialDeepStrictEqual(figure(figures, "downtime"), {
    value: 4,
    target: { state: "off_target", entered: 0.5, applied: 2.1 },
  });
  assert.partialDeepStrictEqual(figure(figures, "time_to_repair"), {
    value: 2,
    target: { state: "on_target", entered: 2, applied: 2 },
  });
  // The asset was added after its first restart, so its one gap doesn't count.
  assert.partialDeepStrictEqual(figure(figures, "time_between_stops"), {
    value: null,
    target: { state: "no_data", entered: 2, applied: 2 },
  });
  const cost = figure(figures, "cost");
  assert.partialDeepStrictEqual(cost, {
    value: 80,
    target: { state: "off_target", entered: 10 },
  });
  assert.equal(cost.definition.at(-1), "Target: at most €10.00 a month.");
  assert.equal(
    figure(figures, "downtime").definition.at(-1),
    "Target: at most 0.5 hours a week.",
  );
  assert.deepEqual(
    siteExceptions(figures).map(({ id }) => id),
    ["cost", "downtime"],
  );

  const seen = await performance(viewer);
  assert.partialDeepStrictEqual(figure(seen.figures, "cost"), {
    value: 30,
    target: null,
  });
  assert.deepEqual(
    siteExceptions(seen.figures).map(({ id }) => id),
    ["downtime"],
  );
  assert.doesNotMatch(seen.text, /€10\.00/);

  await set({ downtime: null, cost: null });
  const cleared = await performance(manager);
  for (const id of ["downtime", "cost"] as const)
    assert.deepEqual(figure(cleared.figures, id).target, {
      state: "no_target_set",
    });
});

async function readRun(person: string, id: string, query = "") {
  const res = await call(person, "GET", `report-runs/${id}${query}`);
  assert.equal(res.status, 200, res.text);
  return { text: res.text, run: parseReportRun(res.data) };
}
async function run(person: string, source: object) {
  const id = randomUUID();
  const started = await call(person, "POST", "report-runs", { id, source });
  assert.equal(started.status, 202, started.text);
  for (let tries = 0; tries < 200; tries += 1) {
    const { run: now } = await readRun(person, id);
    if (now.state !== "running") {
      assert.equal(now.state, "ready");
      return id;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the run never finished");
}
const runCharts = (person: string, charts: readonly ReportChart[]) =>
  run(person, {
    kind: "definition",
    name: "Example targets",
    definition: { charts },
  });
const targetsIn = (results: readonly ReportResult[] | null) =>
  results?.map((result) => projectReportChart(result).target);

it("carries the targets into report runs, cut or whole, as site performance shows them", async () => {
  await set({ downtime: 0.5, cost: "10.00" });
  const downtime = newReportChart(randomUUID(), "downtime");
  const total = newReportChart(randomUUID(), "cost_total");
  const id = await runCharts(manager, [
    downtime,
    total,
    { ...filterReportChart(downtime, { asset }), id: randomUUID() },
    { ...filterReportChart(total, { asset }), id: randomUUID() },
    newReportChart(randomUUID(), "cost_parts"),
    newReportChart(randomUUID(), "time_to_repair"),
  ]);
  const { figures } = await performance(manager);
  const judged = figure(figures, "cost").target;
  assert.ok(judged && judged.state !== "no_target_set");
  for (const query of ["", "?limit=1"]) {
    const { results } = (await readRun(manager, id, query)).run;
    assert.deepEqual(targetsIn(results), [
      {
        state: "off_target",
        direction: "at_most",
        entered: 0.5,
        applied: 2.1,
        days: 30,
      },
      { state: "off_target", monthly: 10, scaled: judged.applied },
      { state: "whole_site_only" },
      { state: "whole_site_only" },
      undefined,
      { state: "no_target_set" },
    ]);
    const [stops] = results ?? [];
    assert.ok(stops?.source === "asset_stops");
    assert.equal(stops.comparison?.missing_history, true);
    assert.equal(stops.comparison?.change, null);
  }
});

it("gives a reader without labour cost no cost target in a run, even one kept from before", async () => {
  await set({ downtime: 0.5, cost: "777.00" });
  const total = newReportChart(randomUUID(), "cost_total");
  const charts = [
    total,
    { ...filterReportChart(total, { asset }), id: randomUUID() },
  ];
  const withheld = async (person: string, id: string) => {
    for (const query of ["", "?limit=1"]) {
      const { text, run: kept } = await readRun(person, id, query);
      assert.deepEqual(targetsIn(kept.results), [undefined, undefined]);
      assert.doesNotMatch(text, /777\.00|monthly_target|"target"|whole_site/);
    }
  };
  await withheld(viewer, await runCharts(viewer, charts));

  const kept = await runCharts(leaver, charts);
  const before = await readRun(leaver, kept);
  assert.match(before.text, /"monthly_target":"777\.00"/);
  await setRole(leaver, "Viewer");
  try {
    await withheld(leaver, kept);
  } finally {
    await setRole(leaver, "Manager");
  }
});

async function runSaved(person: string, charts: readonly ReportChart[]) {
  const report = randomUUID();
  const saved = await call(person, "PUT", `reports/${report}`, {
    name: `Example targets ${report}`,
    revision: 0,
    definition: { charts },
  });
  assert.equal(saved.status, 200, saved.text);
  return run(person, { kind: "report", report_id: report, view_id: null });
}
async function capture(person: string, run_id: string) {
  const path = `report-snapshots/${randomUUID()}`;
  const kept = await call(person, "PUT", path, { name: "Example", run_id });
  assert.equal(kept.status, 200, kept.text);
  return path;
}
async function snapshot(person: string, path: string) {
  const res = await call(person, "GET", path);
  assert.equal(res.status, 200, res.text);
  const { content } = parseReportSnapshot(res.data);
  assert.ok(content);
  return { text: res.text, results: content.results };
}
async function exportSummary(
  person: string,
  run_id: string,
  charts: readonly { id: string }[],
) {
  const id = randomUUID();
  const all = `report-runs/${run_id}/exports`;
  const started = await call(person, "POST", all, {
    id,
    format: "summary_csv",
    handoff: "download",
    charts: charts.map((chart) => chart.id),
  });
  assert.equal(started.status, 202, started.text);
  for (let tries = 0; tries < 200; tries += 1) {
    const { data } = await call(person, "GET", `${all}/${id}`);
    const { state } = parseReportExport(data);
    if (state === "ready") return `${all}/${id}`;
    assert.equal(state, "preparing");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the export never finished");
}
async function file(person: string, path: string) {
  const res = await h.app.request(`/api/sites/${site}/${path}/file`, {
    headers: h.bearer(tokens.get(person) ?? ""),
  });
  return { status: res.status, text: await res.text() };
}

it("keeps a snapshot's targets and limits while exports follow the site's own now", async () => {
  const limitTo = async (count: number | null) => {
    const res = await call(h.admin, "PATCH", "backlog-limits", { count });
    assert.equal(res.status, 200, res.text);
  };
  const charts = (["downtime", "cost_total", "backlog_count"] as const).map(
    (measure) => newReportChart(randomUUID(), measure),
  );
  const heldIn = (results: readonly ReportResult[]) =>
    results.map((result) =>
      result.source === "backlog"
        ? result.backlog.limits.count
        : projectReportChart(result).target?.state,
    );
  await set({ downtime: 0.5, cost: "10.00" });
  await limitTo(1);
  try {
    const ran = await runSaved(manager, charts);
    const path = await capture(manager, ran);
    const before = await snapshot(manager, path);
    assert.deepEqual(heldIn(before.results), ["off_target", "off_target", 1]);

    await set({ downtime: 100, cost: "9000.00" });
    await limitTo(9);
    assert.equal((await snapshot(manager, path)).text, before.text);
    const now = await file(manager, await exportSummary(manager, ran, charts));
    assert.equal(now.status, 200, now.text);
    assert.match(
      now.text,
      /"At most 100\.0 h a week, 428\.6 h for these 30 days","On target"/,
    );
    assert.match(
      now.text,
      /"At most €9,000\.00 a month, €[\d,.]+ for these 30 days","On target"/,
    );
    assert.match(now.text, /"At most 9","On target"/);
    const later = await runSaved(manager, charts);
    const { results } = (await readRun(manager, later)).run;
    assert.deepEqual(heldIn(results ?? []), ["on_target", "on_target", 9]);

    for (const currency of ["USD", "JPY"]) {
      await useCurrency(currency);
      assert.equal((await snapshot(manager, path)).text, before.text);
      const other = await file(
        manager,
        await exportSummary(manager, ran, charts),
      );
      assert.match(other.text, /"80","EUR"/);
      assert.doesNotMatch(other.text, /a month,|9,000/);
    }
  } finally {
    await useCurrency("EUR");
    await limitTo(null);
  }
});

it("takes the cost target out of snapshots and files once labour is closed to their reader", async () => {
  await set({ cost: "777.00" });
  const total = newReportChart(randomUUID(), "cost_total");
  const ran = await runSaved(leaver, [total]);
  const path = await capture(leaver, ran);
  const day = "2999-01-01";
  const ahead = {
    ...newReportChart(randomUUID(), "cost_total"),
    dates: { kind: "fixed", from: day, to: day },
  };
  const early = await run(leaver, {
    kind: "definition",
    name: "Example dates ahead",
    definition: { charts: [ahead] },
  });
  const files = [
    await exportSummary(leaver, ran, [total]),
    await exportSummary(leaver, early, [ahead]),
  ];
  assert.match((await snapshot(leaver, path)).text, /777\.00/);
  for (const each of files)
    assert.match((await file(leaver, each)).text, /At most €777\.00 a month/);

  await setRole(leaver, "Viewer");
  try {
    for (const query of ["", "?limit=1"]) {
      const kept = await snapshot(leaver, `${path}${query}`);
      assert.deepEqual(targetsIn(kept.results), [undefined]);
      assert.doesNotMatch(kept.text, /777\.00|monthly_target|"target"/);
    }
    for (const each of files) {
      const { status, text } = await file(leaver, each);
      assert.deepEqual([status, JSON.parse(text)], [409, { error: "changed" }]);
    }
    for (const [from, chart] of [
      [ran, total],
      [early, ahead],
    ] as const) {
      const again = await file(
        leaver,
        await exportSummary(leaver, from, [chart]),
      );
      assert.equal(again.status, 200, again.text);
      assert.doesNotMatch(again.text, /777\.00|At most|No target set/);
    }
  } finally {
    await setRole(leaver, "Manager");
  }
});

it("shows the targets on a Home widget, and only to those who may see them", async () => {
  await set({ downtime: 0.5, cost: "777.00" });
  const cards = async (person: string) => {
    const widgets: HomeWidget[] = [];
    for (const measure of ["downtime", "cost_total"] as const) {
      const id = randomUUID();
      const saved = await call(person, "PUT", `home-widgets/${id}`, {
        revision: 0,
        chart: { ...newReportChart(id, measure), title: measure },
        home: [],
      });
      assert.equal(saved.status, 200, saved.text);
      widgets.push(parseHomeWidget(saved.data));
    }
    const id = await run(person, {
      kind: "home",
      widgets: widgets.map((widget) => widget.id),
    });
    const { results } = (await readRun(person, id)).run;
    return widgets.map((widget) => {
      const card = homeWidgetCard(widget, {}, results);
      assert.ok(card.state === "shown");
      return card.figures.target?.state;
    });
  };
  assert.deepEqual(await cards(manager), ["off_target", "on_target"]);
  assert.deepEqual(await cards(viewer), ["off_target", undefined]);
});
