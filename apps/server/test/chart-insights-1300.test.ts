import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type ChartInsightAnswer,
  type ChartObservation,
  chartInsightQuery,
  filterReportChart,
  groupReportChart,
  newReportChart,
  parseChartInsightAnswer,
  parsePmComplianceAnswer,
  parseReportChart,
  parseReportRun,
  type ReportChart,
  type ReportChartChoice,
  type Role,
  startReportPages,
} from "@hum/session";
import { parseAiConfig } from "../src/ai.ts";
import { createChartInsights } from "../src/chart-insights.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
const people = { owner: "", reader: "" };
const tokens = { owner: "", reader: "" };
type Who = keyof typeof tokens;
let providerCalls = 0;

before(async () => {
  h = await startSyncHarness({
    ai: {
      config: parseAiConfig(
        {
          install: "cloud",
          managed: {
            id: "sample",
            label: "Sample provider",
            base_url: "https://ai.example.test",
            check_path: "/check",
            request_path: "/run",
            no_training: true,
          },
        },
        { HUM_AI_MANAGED_KEY: "sample-key" },
      ),
      fetch: async () => {
        providerCalls += 1;
        return Response.json({});
      },
    },
  });
  for (const who of ["owner", "reader"] as const) {
    people[who] = await h.person(`Sample ${who}`);
    tokens[who] = (await h.signIn(people[who])).token;
  }
});
beforeEach(() => {
  providerCalls = 0;
});
after(() => h?.close());

async function call(
  who: Who,
  method: string,
  path: string,
  body?: unknown,
  token = tokens[who],
) {
  const res = await h.app.request(`/api/sites/${path}`, {
    method,
    headers: { ...h.bearer(token), "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as unknown };
}

async function newSite(name: string) {
  const site = (await h.createSite(name, [people.owner, people.reader])).id;
  return withActor(h.appPool, h.admin, async (tx) => {
    const asset = async (place: string) => {
      const location = await createRecord(tx, "location", {
        site_id: site,
        name: place,
      });
      const made = await createRecord(tx, "asset", {
        site_id: site,
        location_id: location.id,
        name: `Filler on ${place}`,
      });
      return made.id as string;
    };
    return {
      site,
      line3: await asset("Line 3"),
      line4: await asset("Line 4"),
    };
  });
}

const makeOrders = (site: string, asset: string, count: number, priority = 3) =>
  withActor(h.appPool, h.admin, async (tx) => {
    for (let n = 0; n < count; n += 1)
      await createRecord(tx, "work_order", {
        id: randomUUID(),
        site_id: site,
        asset_id: asset,
        title: "Replace sample seal",
        work_type: "corrective",
        urgency: "normal",
        priority,
        target_from: "2026-12-01T00:00:00Z",
        finish_by: "2026-12-31T00:00:00Z",
      });
  });

const byAsset = () =>
  groupReportChart(newReportChart(randomUUID(), "backlog_count"), "asset");

async function runOf(who: Who, site: string, source: object) {
  const id = randomUUID();
  const started = await call(who, "POST", `${site}/report-runs`, {
    id,
    source,
  });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  for (let tries = 0; tries < 200; tries += 1) {
    const run = parseReportRun(
      (await call(who, "GET", `${site}/report-runs/${id}`)).body,
    );
    if (run.state !== "running") {
      assert.equal(run.state, "ready");
      return id;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the run never finished");
}
const preview = (who: Who, site: string, chart: ReportChart) =>
  runOf(who, site, {
    kind: "definition",
    name: "Sample",
    definition: { charts: [chart] },
  });

const pathOf = (site: string, run: string, chart: string) =>
  `${site}/report-runs/${run}/explanation?chart=${chart}`;

async function explain(
  who: Who,
  site: string,
  run: string,
  chart: string,
  token?: string,
): Promise<ChartInsightAnswer> {
  const res = await call(
    who,
    "GET",
    pathOf(site, run, chart),
    undefined,
    token,
  );
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return parseChartInsightAnswer(res.body);
}
const dismiss = (who: Who, site: string, run: string, chart: string) =>
  call(who, "PUT", `${site}/report-runs/${run}/dismissal`, { chart });

const missing = { status: 404, body: { error: "not_found" } };

const setReaderRoles = (site: string, roles: Role[]) =>
  withActor(h.appPool, h.admin, async (tx) => {
    const { rows } = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
      [site, people.reader],
    );
    await updateRecord(tx, "site_member", rows[0]?.id ?? "", { roles });
  });

it("explains a chart from its own records and filters, asking no provider", async () => {
  const { site, line3, line4 } = await newSite("Example Insight 1");
  await makeOrders(site, line3, 5);
  await makeOrders(site, line4, 2);
  const chart = byAsset();
  const whole = await explain(
    "reader",
    site,
    await preview("reader", site, chart),
    chart.id,
  );
  assert.equal(whole.explanation.total.value, 7);
  assert.partialDeepStrictEqual(whole.insight, {
    ai: true,
    hidden: false,
    observation: { kind: "share", key: line3, value: 5, total: 7 },
  });

  const part = filterReportChart(chart, { asset: line4 });
  const filtered = await explain(
    "reader",
    site,
    await preview("reader", site, part),
    part.id,
  );
  assert.equal(filtered.explanation.total.value, 2);
  assert.deepEqual(filtered.explanation.filters, { asset: line4 });
  assert.equal(filtered.insight.observation, null);
  assert.equal(providerCalls, 0);
});

it("explains a calculated chart, and asks afresh once its formula is edited", async () => {
  const { site, line3, line4 } = await newSite("Example Insight 8");
  await makeOrders(site, line3, 3);
  const chart = byAsset();
  const times = (value: string): ReportChart =>
    parseReportChart({
      ...chart,
      calculation: {
        name: "Sample multiple",
        description: null,
        formula: {
          expression: {
            kind: "multiply",
            left: { kind: "count", where: null },
            right: { kind: "number", value, unit: { kind: "number" } },
          },
          classes: null,
          formats: [],
        },
        comparison: { kind: "none" },
      },
    });
  const first = await preview("reader", site, times("2"));
  const { explanation } = await explain("reader", site, first, chart.id);
  assert.partialDeepStrictEqual(explanation.calculation, {
    name: "Sample multiple",
    outcome: { state: "known", value: "6" },
  });
  assert.equal(explanation.total.value, 3);

  await makeOrders(site, line4, 1);
  const grown = await preview("reader", site, times("2"));
  assert.partialDeepStrictEqual(
    (await explain("reader", site, grown, chart.id)).insight.observation,
    { kind: "share", key: line3, value: 6, total: 8 },
  );
  assert.equal((await dismiss("reader", site, grown, chart.id)).status, 200);
  assert.equal(
    (await explain("reader", site, grown, chart.id)).insight.observation,
    null,
  );
  const edited = await preview("reader", site, times("3"));
  assert.partialDeepStrictEqual(
    (await explain("reader", site, edited, chart.id)).insight.observation,
    { value: 9, total: 12 },
  );
});

it("keeps a dismissal across devices until the figure moves, for that person only", async () => {
  const { site, line3, line4 } = await newSite("Example Insight 2");
  await makeOrders(site, line3, 5);
  await makeOrders(site, line4, 1);
  const chart = byAsset();
  const first = await preview("reader", site, chart);
  assert.ok(
    (await explain("reader", site, first, chart.id)).insight.observation,
  );
  for (let twice = 0; twice < 2; twice += 1)
    assert.deepEqual(await dismiss("reader", site, first, chart.id), {
      status: 200,
      body: { saved: true },
    });

  const other = (await h.signIn(people.reader)).token;
  const again = await explain("reader", site, first, chart.id, other);
  assert.equal(again.insight.observation, null);
  assert.equal(again.explanation.total.value, 6);
  const owners = await preview("owner", site, chart);
  assert.ok(
    (await explain("owner", site, owners, chart.id)).insight.observation,
  );

  await makeOrders(site, line3, 2);
  const nearly = await preview("reader", site, { ...chart, title: "Renamed" });
  assert.equal(
    (await explain("reader", site, nearly, chart.id)).insight.observation,
    null,
  );
  await makeOrders(site, line3, 1);
  const moved = await preview("reader", site, chart);
  assert.partialDeepStrictEqual(
    (await explain("reader", site, moved, chart.id)).insight.observation,
    { value: 8 },
  );

  const { rows } = await h.pool.query(
    `SELECT created_by, after_value ->> 'observation' AS observation
     FROM audit_entry
     WHERE table_name = 'chart_insight_dismissal' AND site_id = $1`,
    [site],
  );
  assert.deepEqual(rows, [
    { created_by: people.reader, observation: "[redacted]" },
  ]);
});

it("keeps the explanation with Insights hidden or AI off", async () => {
  const { site, line3, line4 } = await newSite("Example Insight 3");
  await makeOrders(site, line3, 5);
  await makeOrders(site, line4, 1);
  const chart = byAsset();
  const run = await preview("reader", site, chart);
  const hide = (hidden: boolean) =>
    call("reader", "PUT", `${site}/backlog/insights`, { hidden });

  assert.equal((await hide(true)).status, 200);
  const hidden = await explain("reader", site, run, chart.id);
  assert.deepEqual(hidden.insight, {
    ai: true,
    hidden: true,
    observation: null,
  });
  assert.equal(hidden.explanation.total.value, 6);
  assert.equal((await hide(false)).status, 200);

  await withActor(h.appPool, h.admin, (tx) =>
    createRecord(tx, "site_ai_setting", { site_id: site, mode: "off" }),
  );
  const off = await explain("reader", site, run, chart.id);
  assert.deepEqual(off.insight, {
    ai: false,
    hidden: false,
    observation: null,
  });
  assert.deepEqual(off.explanation, hidden.explanation);
  assert.equal(providerCalls, 0);
});

it("says labour cost is restricted, not missing", async () => {
  const { site } = await newSite("Example Insight 4");
  const chart = newReportChart(randomUUID(), "cost_labour");
  const run = await preview("reader", site, chart);
  const { explanation, insight } = await explain("reader", site, run, chart.id);
  assert.deepEqual(explanation.restricted, [{ kind: "excludes_labour" }]);
  assert.deepEqual(explanation.missing, []);
  assert.equal(explanation.total.value, null);
  assert.equal(insight.observation, null);
  assert.deepEqual(await dismiss("reader", site, run, chart.id), {
    status: 409,
    body: { error: "changed" },
  });
});

it("explains a run's own earlier period for cost, parts and stops", async () => {
  const { site } = await newSite("Example Insight 10");
  const charts = (["cost_total", "parts_issued", "downtime"] as const).map(
    (measure) => ({
      ...newReportChart(randomUUID(), measure),
      dates: { kind: "inherit" },
    }),
  );
  const run = await runOf("reader", site, {
    kind: "definition",
    name: "Sample",
    definition: {
      charts,
      dates: {
        period: { kind: "to_date", unit: "month" },
        comparison: { kind: "full_previous" },
      },
    },
  });
  for (const { id, measure } of charts) {
    const { explanation, insight } = await explain("reader", site, run, id);
    assert.deepEqual(
      explanation.change,
      { state: "missing", reason: "before_history" },
      measure,
    );
    assert.equal(insight.observation, null, measure);
  }
});

it("stops explaining a shared report once the grant or the site is gone", async () => {
  const { site, line3 } = await newSite("Example Insight 5");
  await makeOrders(site, line3, 3);
  const chart = byAsset();
  const report = randomUUID();
  const saved = await call("owner", "PUT", `${site}/reports/${report}`, {
    name: "Shared sample",
    revision: 0,
    definition: { charts: [chart] },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const grant = `${site}/reports/${report}/grants/${people.reader}`;
  const shared = await call("owner", "PUT", grant, { access: "viewer" });
  assert.equal(shared.status, 200);
  const run = await runOf("reader", site, {
    kind: "report",
    report_id: report,
    view_id: null,
  });
  await explain("reader", site, run, chart.id);
  assert.deepEqual(
    await call("owner", "GET", pathOf(site, run, chart.id)),
    missing,
  );

  assert.equal((await call("owner", "DELETE", grant)).status, 200);
  assert.deepEqual(
    await call("reader", "GET", pathOf(site, run, chart.id)),
    missing,
  );
  assert.deepEqual(await dismiss("reader", site, run, chart.id), missing);

  const own = await preview("reader", site, chart);
  await explain("reader", site, own, chart.id);
  await setReaderRoles(site, ["Requester"]);
  for (const path of [
    pathOf(site, own, chart.id),
    `${site}/pm-compliance/explanation?days=30`,
  ])
    assert.deepEqual(await call("reader", "GET", path), missing, path);
});

it("stops explaining a Home pin's chart once its report is revoked", async () => {
  const { site, line3 } = await newSite("Example Insight 8");
  await makeOrders(site, line3, 3);
  const chart = byAsset();
  const report = randomUUID();
  const saved = await call("owner", "PUT", `${site}/reports/${report}`, {
    name: "Pinned sample",
    revision: 0,
    definition: { charts: [chart] },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const grant = `${site}/reports/${report}/grants/${people.reader}`;
  const shared = await call("owner", "PUT", grant, { access: "viewer" });
  assert.equal(shared.status, 200);
  const pin = randomUUID();
  const pinned = await call(
    "reader",
    "PUT",
    `${site}/home-report-pins/${pin}`,
    { report_id: report, chart_id: chart.id },
  );
  assert.equal(pinned.status, 200, JSON.stringify(pinned.body));
  const run = await runOf("reader", site, { kind: "home", widgets: [pin] });
  const { explanation } = await explain("reader", site, run, pin);
  assert.equal(explanation.total.value, 3);

  assert.equal((await call("owner", "DELETE", grant)).status, 200);
  assert.deepEqual(
    await call("reader", "GET", pathOf(site, run, pin)),
    missing,
  );
  assert.deepEqual(await dismiss("reader", site, run, pin), missing);
});

it("restricts labour cost in a finished run once its reader's role no longer sees it", async () => {
  const { site } = await newSite("Example Insight 9");
  await setReaderRoles(site, ["Manager"]);
  const chart = newReportChart(randomUUID(), "cost_labour");
  const run = await preview("reader", site, chart);
  const restricted = async () =>
    (await explain("reader", site, run, chart.id)).explanation.restricted;
  assert.deepEqual(await restricted(), []);
  await setReaderRoles(site, ["Viewer"]);
  assert.deepEqual(await restricted(), [{ kind: "excludes_labour" }]);
});

const byPriority = () =>
  groupReportChart(newReportChart(randomUUID(), "backlog_count"), "priority");
const changed = { status: 409, body: { error: "changed" } };

const explainChosen = (
  site: string,
  run: string,
  chart: string,
  choice: ReportChartChoice,
) =>
  call(
    "reader",
    "GET",
    `${site}/report-runs/${run}/explanation?${chartInsightQuery(chart, choice)}`,
  );
const dismissChosen = (
  site: string,
  run: string,
  chart: string,
  choice: ReportChartChoice,
) =>
  call("reader", "PUT", `${site}/report-runs/${run}/dismissal`, {
    chart,
    choice,
  });
async function chosen(...asked: Parameters<typeof explainChosen>) {
  const res = await explainChosen(...asked);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return parseChartInsightAnswer(res.body);
}

it("explains and dismisses only what a choice in a connected chart leaves", async () => {
  const { site, line3, line4 } = await newSite("Example Insight 11");
  await makeOrders(site, line3, 3, 2);
  await makeOrders(site, line3, 1);
  await makeOrders(site, line4, 6);
  const source = byAsset();
  const target = byPriority();
  const marked = byPriority();
  const charts = [source, target, marked];
  const run = await runOf("reader", site, {
    kind: "definition",
    name: "Sample",
    definition: {
      charts,
      pages: {
        ...startReportPages(charts, randomUUID),
        connections: [
          { from: source.id, to: target.id, effect: "filter" },
          { from: source.id, to: marked.id, effect: "highlight" },
        ],
      },
    },
  });
  const pick = (key: string): ReportChartChoice => ({
    chart: source.id,
    run: null,
    field: "asset",
    key,
  });

  const whole = await explain("reader", site, run, target.id);
  assert.equal(whole.explanation.total.value, 10);
  assert.partialDeepStrictEqual(whole.insight.observation, { key: "3" });
  const part = await chosen(site, run, target.id, pick(line3));
  assert.equal(part.explanation.total.value, 4);
  assert.partialDeepStrictEqual(part.explanation.choice, {
    field: "asset",
    key: line3,
  });
  assert.partialDeepStrictEqual(part.insight.observation, {
    kind: "share",
    key: "2",
    value: 3,
    total: 4,
  });

  assert.deepEqual(await dismissChosen(site, run, target.id, pick(line3)), {
    status: 200,
    body: { saved: true },
  });
  assert.equal(
    (await chosen(site, run, target.id, pick(line3))).insight.observation,
    null,
  );
  assert.ok(
    (await explain("reader", site, run, target.id)).insight.observation,
  );

  for (const [chart, choice] of [
    [target.id, pick(randomUUID())],
    [target.id, { ...pick(line3), chart: marked.id }],
    [target.id, { ...pick(line3), run }],
    [marked.id, pick(line3)],
  ] as const) {
    assert.deepEqual(await explainChosen(site, run, chart, choice), changed);
    assert.deepEqual(await dismissChosen(site, run, chart, choice), changed);
  }
  assert.deepEqual(
    await call("reader", "GET", `${pathOf(site, run, target.id)}&field=asset`),
    { status: 400, body: { error: "bad_request", field: "source" } },
  );

  await withActor(h.appPool, h.admin, (tx) =>
    createRecord(tx, "site_ai_setting", { site_id: site, mode: "off" }),
  );
  const off = await chosen(site, run, target.id, pick(line3));
  assert.deepEqual(off.explanation, part.explanation);
  assert.deepEqual(off.insight, {
    ai: false,
    hidden: false,
    observation: null,
  });
  assert.equal(providerCalls, 0);

  await setReaderRoles(site, ["Requester"]);
  assert.deepEqual(
    await explainChosen(site, run, target.id, pick(line3)),
    missing,
  );
  assert.deepEqual(
    await dismissChosen(site, run, target.id, pick(line3)),
    missing,
  );
});

it("explains a linked choice only while both reports are open to the reader", async () => {
  const { site, line3, line4 } = await newSite("Example Insight 12");
  await makeOrders(site, line3, 3, 2);
  await makeOrders(site, line3, 1);
  await makeOrders(site, line4, 6);
  const target = byPriority();
  const source = byAsset();
  const destination = randomUUID();
  const origin = randomUUID();
  const grant = (report: string) =>
    `${site}/reports/${report}/grants/${people.reader}`;
  const share = async (report: string, definition: object) => {
    const saved = await call("owner", "PUT", `${site}/reports/${report}`, {
      name: `Sample ${report.slice(0, 8)}`,
      revision: 0,
      definition,
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const shared = await call("owner", "PUT", grant(report), {
      access: "viewer",
    });
    assert.equal(shared.status, 200);
  };
  await share(destination, { charts: [target] });
  await share(origin, {
    charts: [source],
    pages: {
      ...startReportPages([source], randomUUID),
      links: [
        {
          from: source.id,
          report: destination,
          pass: { dates: false, filters: [] },
        },
      ],
    },
  });
  const open = (who: Who, report_id: string) =>
    runOf(who, site, { kind: "report", report_id, view_id: null });
  const from = await open("reader", origin);
  const run = await open("reader", destination);
  const choice: ReportChartChoice = {
    chart: source.id,
    run: from,
    field: "asset",
    key: line3,
  };
  const part = await chosen(site, run, target.id, choice);
  assert.equal(part.explanation.total.value, 4);
  assert.partialDeepStrictEqual(part.insight.observation, { key: "2" });

  const others = { ...choice, run: await open("owner", origin) };
  assert.deepEqual(await explainChosen(site, run, target.id, others), changed);

  assert.equal((await call("owner", "DELETE", grant(origin))).status, 200);
  assert.deepEqual(await explainChosen(site, run, target.id, choice), changed);
  assert.deepEqual(await dismissChosen(site, run, target.id, choice), changed);
  assert.equal(
    (await explain("reader", site, run, target.id)).explanation.total.value,
    10,
  );

  assert.equal((await call("owner", "DELETE", grant(destination))).status, 200);
  assert.deepEqual(await explainChosen(site, run, target.id, choice), missing);
  assert.deepEqual(await dismissChosen(site, run, target.id, choice), missing);
});

it("explains the PM page's dates and filters, and refuses ones it can't read", async () => {
  const { site, line3 } = await newSite("Example Insight 6");
  const base = `${site}/pm-compliance/explanation`;
  const res = await call("reader", "GET", `${base}?days=30&asset=${line3}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const { explanation, insight } = parseChartInsightAnswer(res.body);
  assert.deepEqual(explanation.filters, { asset: line3 });
  assert.equal(explanation.total.value, null);
  assert.deepEqual(explanation.notes, [{ kind: "nothing_due" }]);
  assert.deepEqual(explanation.change, {
    state: "missing",
    reason: "before_history",
  });
  assert.equal(insight.observation, null);

  assert.deepEqual(await call("reader", "GET", `${base}?days=31`), {
    status: 400,
    body: { error: "bad_request", field: "days", problem: "not_allowed" },
  });
  const broken = await call(
    "reader",
    "PUT",
    `${site}/pm-compliance/dismissal?days=30`,
    { observation: { kind: "cause" } },
  );
  assert.equal(broken.status, 400);
});

it("dismisses the PM change a person saw, never one that has since moved", async () => {
  const { site } = await newSite("Example Insight 7");
  const read = await call("reader", "GET", `${site}/pm-compliance?days=30`);
  const page = parsePmComplianceAnswer(read.body);
  assert.ok(page.comparison);
  const { comparison } = page;
  let rate = 90;
  let clock = Date.now();
  const insights = createChartInsights({
    pool: h.appPool,
    gateway: { ready: async () => true },
    runs: { chart: async () => null, content: async () => null },
    pmCompliance: {
      summary: async () => ({
        ...page,
        locations: [],
        plans: [],
        periods: [],
        site: { ...page.site, due: 100, rate },
        comparison: {
          ...comparison,
          recorded_from: "2020-01-01",
          previous: { ...comparison.previous, due: 100, on_time: 70 },
        },
      }),
    },
    now: () => clock,
  });
  const query = { days: "30" };
  const seenNow = async (asked = query): Promise<ChartObservation | null> => {
    clock += 1000;
    const res = await insights.explainPm(people.reader, site, asked);
    assert.ok("insight" in res, JSON.stringify(res));
    return res.insight.observation;
  };
  const seen = await seenNow();
  assert.ok(seen?.kind === "change");
  assert.equal(seen.now.value, "90");

  rate = 80;
  assert.deepEqual(await insights.dismissPm(people.reader, site, query, seen), {
    error: "changed",
  });
  rate = 91;
  assert.deepEqual(await insights.dismissPm(people.reader, site, query, seen), {
    saved: true,
  });
  assert.equal(await seenNow(), null);
  assert.ok(await seenNow({ days: "90" }));
  rate = 96;
  assert.ok(await seenNow());
});
