import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  isReportBacklogChart,
  newReportChart,
  parseReportEvidencePage,
  parseReportRun,
  previousReportResult,
  projectReportChart,
  type ReportChart,
  type ReportDefinition,
  type ReportMeasure,
  type ReportResult,
  reportEvidence,
} from "@hum/session";
import type {
  MaintenanceCost,
  MaintenanceCostPosting,
} from "@hum/session/report-cost";
import type {
  ReportComparison,
  ReportPeriod,
} from "@hum/session/report-period";
import { createBacklogService } from "../src/backlog.ts";
import { createPmComplianceService } from "../src/pm-compliance.ts";
import { createReportRuns } from "../src/report-runs.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/** 09:00 on 15 December at the site, so its matched period ends at 09:00 on 15 November. */
const NOW = new Date("2026-12-15T15:00:00.000Z");
const ZONE = "America/Chicago";
const MATCHED_END = "2026-11-15T15:00:00.000Z";
const RECORDED = "2026-10-20T15:00:00.000Z";
const MONTH: ReportPeriod = { kind: "to_date", unit: "month" };
const MEASURES = [
  "downtime",
  "time_to_repair",
  "cost_total",
  "parts_issued",
] as const;
const WORKER = "Example Period Worker";

let h: SyncHarness;
let viewer = "";
let manager = "";
let supervisor = "";
let token = "";
let site = "";
let member = "";

async function dateRecords(at: string) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(
      "UPDATE audit_entry SET created_at = $2 WHERE site_id = $1",
      [site, at],
    );
    await client.query("COMMIT");
  } finally {
    client.release();
  }
}

before(async () => {
  h = await startSyncHarness({ now: () => NOW.getTime() });
  viewer = await h.person("Example Period Viewer");
  manager = await h.person("Example Period Manager");
  supervisor = await h.person("Example Period Supervisor");
  const made = await h.createSite("Example Periods 1", [], ["Viewer"], ZONE);
  site = made.id;
  await withActor(h.pool, h.admin, async (tx) => {
    const join = (person_id: string, role: string) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id,
        roles: [role],
      });
    member = (await join(viewer, "Viewer")).id;
    await join(manager, "Manager");
    await join(supervisor, "Supervisor");

    const line = await createRecord(tx, "location", {
      site_id: site,
      name: "Example Line",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site,
      location_id: line.id,
      name: "Example Filler",
    });
    const order = await createRecord(tx, "work_order", {
      site_id: site,
      asset_id: asset.id,
      title: "Example Seal Change",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2026-11-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
    });
    for (const [stopped_at, restarted_at] of [
      ["2026-11-15T13:00:00Z", "2026-11-15T17:00:00Z"],
      ["2026-12-05T10:00:00Z", "2026-12-05T13:00:00Z"],
    ])
      await createRecord(tx, "asset_downtime", {
        site_id: site,
        asset_id: asset.id,
        work_order_id: order.id,
        stopped_at,
        restarted_at,
      });

    const room = await createRecord(tx, "storeroom", {
      site_id: site,
      name: "Example Stores",
    });
    const shelf = await createRecord(tx, "storeroom_bin", {
      site_id: site,
      storeroom_id: room.id,
      name: "A1",
    });
    const part = await createRecord(tx, "part", {
      site_id: site,
      organisation_id: made.organisation_id,
      name: "Example Seal Kit",
      stock_unit: "each",
    });
    const bin = await createRecord(tx, "part_bin", {
      site_id: site,
      storeroom_id: room.id,
      bin_id: shelf.id,
      part_id: part.id,
      on_hand: "50.000",
    });
    for (const [made_at, amount] of [
      ["2026-10-31T15:00:00Z", "1.0000"],
      ["2026-11-10T15:00:00Z", "2.0000"],
      ["2026-11-15T14:59:59.999Z", "4.0000"],
      [MATCHED_END, "8.0000"],
      ["2026-11-20T15:00:00Z", "16.0000"],
      ["2026-12-10T15:00:00Z", "32.0000"],
    ])
      await createRecord(tx, "part_movement", {
        id: randomUUID(),
        site_id: site,
        part_id: part.id,
        part_bin_id: bin.id,
        quantity: "1.000",
        unit_cost: amount,
        amount,
        currency: "EUR",
        no_cost: false,
        made_at,
        pending: false,
        cost_centre: "Example Training",
        reason: "Practice set",
      });
  });
  await dateRecords(RECORDED);
  token = (await h.signIn(viewer)).token;
});
after(() => h?.close());

function following(measure: ReportMeasure): ReportChart {
  const chart = newReportChart(randomUUID(), measure);
  assert.ok(!isReportBacklogChart(chart));
  return { ...chart, dates: { kind: "inherit" } };
}
const comparing = (
  comparison: ReportComparison,
  charts = MEASURES.map(following),
): ReportDefinition => ({ charts, dates: { period: MONTH, comparison } });

async function call(method: string, to: string, body?: unknown, as = token) {
  const res = await h.app.request(`/api/sites/${site}/${to}`, {
    method,
    headers: { ...h.bearer(as), "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json() };
}

async function runOf(definition: ReportDefinition) {
  const id = randomUUID();
  const started = await call("POST", "report-runs", {
    id,
    source: { kind: "definition", name: "Example periods", definition },
  });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  for (let tries = 0; tries < 500; tries += 1) {
    const run = parseReportRun((await call("GET", `report-runs/${id}`)).body);
    if (run.state !== "running") {
      assert.equal(run.state, "ready");
      return { id, results: run.results ?? [] };
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the run never finished");
}

const chartValueOf = (result: ReportResult | null) =>
  result && projectReportChart(result).total.value;
function earlierOf(result: ReportResult): ReportResult {
  const previous = previousReportResult(result);
  assert.ok(previous, result.chart.measure);
  return previous;
}

it("compares the month so far with the same days and hours of the month before", async () => {
  const { results } = await runOf(comparing({ kind: "matched_elapsed" }));
  assert.deepEqual(results.map(chartValueOf), [3, 3, 32, 1]);
  assert.deepEqual(
    results.map((result) => chartValueOf(earlierOf(result))),
    [2, null, 6, 2],
  );
  for (const { period } of results) {
    assert.ok(period?.dates.state === "dated");
    assert.partialDeepStrictEqual(period.dates.previous, {
      from: "2026-11-01",
      to: "2026-11-15",
      end: MATCHED_END,
    });
  }
});

it("compares with the whole month before when asked", async () => {
  const { results } = await runOf(comparing({ kind: "full_previous" }));
  assert.deepEqual(
    results.map((result) => chartValueOf(earlierOf(result))),
    [4, 4, 30, 4],
  );
});

it("compares nothing for a chart on its own days, or when nothing is asked", async () => {
  const own = MEASURES.map((measure) => newReportChart(randomUUID(), measure));
  for (const definition of [
    comparing({ kind: "full_previous" }, own),
    comparing({ kind: "none" }),
  ]) {
    const { results } = await runOf(definition);
    assert.equal(results.length, MEASURES.length);
    for (const result of results) assert.ok(!("period" in result));
  }
});

it("says why an earlier period has no figure, and keeps the current one", async () => {
  const reasonsIn = async (comparison: ReportComparison) => {
    const { results } = await runOf(comparing(comparison));
    assert.deepEqual(results.map(chartValueOf), [3, 3, 32, 1]);
    return results.map((result) => {
      const previous = earlierOf(result);
      assert.equal(chartValueOf(previous), null);
      assert.deepEqual(reportEvidence(previous), []);
      return previous.source === "unavailable" && previous.reason;
    });
  };
  const each = (reason: string) => MEASURES.map(() => reason);
  try {
    await dateRecords("2026-12-01T06:00:00.000Z");
    assert.deepEqual(
      await reasonsIn({ kind: "full_previous" }),
      each("before_history"),
    );
    await dateRecords("2026-11-05T15:00:00.000Z");
    assert.deepEqual(
      await reasonsIn({ kind: "full_previous" }),
      each("incomplete_history"),
    );
  } finally {
    await dateRecords(RECORDED);
  }
  assert.deepEqual(
    await reasonsIn({ kind: "custom", from: "2027-01-01", to: "2027-01-31" }),
    each("dates_not_reached"),
  );
});

it("pages the earlier period's own records, only for the run's reader", async () => {
  const charts = [following("cost_total"), following("parts_issued")];
  const { id, results } = await runOf(
    comparing({ kind: "matched_elapsed" }, charts),
  );
  const cut = parseReportRun(
    (await call("GET", `report-runs/${id}?limit=1`)).body,
  );
  const pathOf = (chart: ReportChart, rest = "") =>
    `report-runs/${id}/evidence?chart=${chart.id}&period=previous${rest}`;
  for (const [n, whole] of results.entries()) {
    const short = cut.results?.[n];
    assert.ok(short);
    const previous = earlierOf(whole);
    assert.equal(reportEvidence(earlierOf(short)).length, 1);
    assert.deepEqual(
      projectReportChart(earlierOf(short)),
      projectReportChart(previous),
    );
    const rows: unknown[] = [];
    for (let from: number | null = 0; from !== null; ) {
      const sent = await call(
        "GET",
        pathOf(whole.chart, `&from=${from}&limit=1`),
      );
      assert.equal(sent.status, 200, JSON.stringify(sent.body));
      const page = parseReportEvidencePage(sent.body);
      rows.push(...page.rows);
      from = page.next;
    }
    assert.equal(rows.length, 2);
    assert.deepEqual(rows, reportEvidence(previous));
  }

  const [chart] = charts;
  assert.ok(chart);
  const other = (await h.signIn(manager)).token;
  const refused = await call("GET", pathOf(chart), undefined, other);
  assert.equal(refused.status, 404);
  const become = (role: string) =>
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member, { roles: [role] }),
    );
  await become("Requester");
  try {
    assert.equal((await call("GET", pathOf(chart))).status, 404);
  } finally {
    await become("Viewer");
  }
});

const posting = (
  at: string,
  over: Partial<MaintenanceCostPosting>,
): MaintenanceCostPosting => ({
  id: randomUUID(),
  source: "stock",
  kind: "parts",
  at,
  amount: "8.0000",
  no_cost: false,
  name: "Example Seal Kit",
  work_order: null,
  assets: [],
  locations: [],
  cost_centre: null,
  ...over,
});

/** Runs as `person` over costs read while labour was open to them. */
async function keptWithLabour(person: string) {
  const now = () => NOW.getTime();
  const pool = h.appPool;
  const runs = createReportRuns({
    pool,
    backlog: createBacklogService({ pool, now }),
    pmCompliance: createPmComplianceService({ pool, now }),
    maintenanceCost: {
      async read(_person, site_id, dates): Promise<MaintenanceCost> {
        assert.ok(dates.kind === "fixed");
        const { from, to } = dates;
        const at = `${from}T18:00:00.000Z`;
        return {
          site_id,
          as_of: NOW.toISOString(),
          definition: "Cost with labour",
          currency: "EUR",
          time_zone: ZONE,
          range: { from, to, today: "2026-12-15" },
          excludes_labour: false,
          monthly_target: "100.00",
          postings: [
            posting(at, {}),
            posting(at, {
              source: "time",
              kind: "labour",
              amount: "50.00",
              name: WORKER,
            }),
          ],
        };
      },
    },
    now,
  });
  const id = randomUUID();
  const chart = following("cost_total");
  const started = await runs.start(person, site, id, {
    kind: "definition",
    name: "Example labour",
    definition: comparing({ kind: "matched_elapsed" }, [chart]),
  });
  assert.ok(!("error" in started), JSON.stringify(started));
  await runs.idle();
  const run = parseReportRun(
    JSON.parse(JSON.stringify(await runs.read(person, site, id))),
  );
  const [result] = run.results ?? [];
  assert.ok(result, run.state);
  const rows = await runs.evidence(person, site, id, chart.id, {
    period: "previous",
    from: 0,
    limit: 100,
  });
  return { result, previous: earlierOf(result), rows };
}

it("takes labour out of the earlier period too, for a reader who may not see it", async () => {
  const open = await keptWithLabour(manager);
  assert.deepEqual([open.result, open.previous].map(chartValueOf), [58, 58]);
  assert.ok(JSON.stringify(open.rows).includes(WORKER));
  assert.ok(projectReportChart(open.result).target);
  assert.ok(!("target" in projectReportChart(open.previous)));

  const closed = await keptWithLabour(supervisor);
  assert.deepEqual([closed.result, closed.previous].map(chartValueOf), [8, 8]);
  assert.deepEqual(projectReportChart(closed.previous).gaps, [
    { kind: "excludes_labour" },
  ]);
  assert.ok(!JSON.stringify(closed).includes(WORKER));
});

it("keeps one set of site days for a run that crosses the site's midnight", async () => {
  let at = Date.parse("2026-12-16T05:59:59.000Z"); // 23:59:59 on 15 December
  const now = () => at;
  const pool = h.appPool;
  const runs = createReportRuns({
    pool,
    backlog: createBacklogService({ pool, now }),
    pmCompliance: createPmComplianceService({ pool, now }),
    now,
    step: async () => {
      at = Date.parse("2026-12-16T06:00:01.000Z");
    },
  });
  const charts = (["cost_total", "pm_compliance", "parts_issued"] as const).map(
    (measure) => newReportChart(randomUUID(), measure),
  );
  const id = randomUUID();
  const started = await runs.start(manager, site, id, {
    kind: "definition",
    name: "Example midnight",
    definition: { charts },
  });
  assert.ok(!("error" in started), JSON.stringify(started));
  await runs.idle();
  const run = parseReportRun(
    JSON.parse(JSON.stringify(await runs.read(manager, site, id))),
  );
  assert.equal(run.state, "ready");
  const ranges = (run.results ?? []).map((result) => {
    const { from, to } =
      result.source === "pm_compliance"
        ? result.compliance.range
        : result.source === "maintenance_cost"
          ? result.cost.range
          : result.source === "part_usage"
            ? result.usage.range
            : assert.fail(result.source);
    return { from, to };
  });
  assert.equal(ranges.length, 3);
  for (const range of ranges)
    assert.deepEqual(range, { from: "2026-11-16", to: "2026-12-15" });
});
