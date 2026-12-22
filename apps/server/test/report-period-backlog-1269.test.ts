import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type BacklogAnswer,
  isReportBacklogChart,
  newReportChart,
  parseReportEvidencePage,
  parseReportExport,
  parseReportRun,
  parseSavedReport,
  previousReportResult,
  projectReportChart,
  type ReportChart,
  type ReportDefinition,
  type ReportResult,
} from "@hum/session";
import {
  type ReportComparison,
  type ReportPeriod,
  type ReportWidgetDates,
  resolveReportDates,
  resolveWidgetDates,
} from "@hum/session/report-period";
import { createBacklogService, type EmptyPeriod } from "../src/backlog.ts";
import { readReportBacklog } from "../src/report-period-backlog.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const NOW = new Date("2026-12-15T15:00:00.000Z");
const CLOCK = { time_zone: "America/Chicago", now: NOW };
const MONTH: ReportPeriod = { kind: "to_date", unit: "month" };
const NOVEMBER_CLOSE = "2026-12-01T05:59:59.999Z";

let h: SyncHarness;
let viewer: string;
let planner: string;
let token: string;

before(async () => {
  h = await startSyncHarness({ now: () => NOW.getTime() });
  viewer = await h.person("Sample Viewer");
  planner = await h.person("Sample Planner");
  token = (await h.signIn(viewer)).token;
});
after(() => h?.close());

const service = () =>
  createBacklogService({ pool: h.appPool, now: () => NOW.getTime() });

function datesFor(comparison: ReportComparison, period = MONTH, clock = CLOCK) {
  const dates = resolveReportDates({ period, comparison }, clock);
  assert.ok(dates.state === "dated");
  return dates;
}

async function newSite(name: string) {
  const { id: site } = await h.createSite(
    name,
    [],
    ["Viewer"],
    CLOCK.time_zone,
  );
  return withActor(h.appPool, h.admin, async (tx) => {
    const member = await createRecord(tx, "site_member", {
      site_id: site,
      person_id: viewer,
      roles: ["Viewer"],
    });
    await createRecord(tx, "site_member", {
      site_id: site,
      person_id: planner,
      roles: ["Planner"],
    });
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: "Line 3",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site,
      location_id: line.id,
      name: "Filler F-1",
    });
    return {
      site,
      member: member.id as string,
      asset: asset.id as string,
    };
  });
}

const makeOrder = (site: string, asset: string, title: string) =>
  withActor(h.appPool, planner, (tx) =>
    createRecord(tx, "work_order", {
      id: randomUUID(),
      site_id: site,
      asset_id: asset,
      title,
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2026-12-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
    }),
  );

async function lastEntry(site: string): Promise<string> {
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT coalesce(max(id), 0)::text AS id FROM audit_entry WHERE site_id = $1",
    [site],
  );
  return rows[0]?.id ?? "0";
}

async function dateRecords(site: string, after: string, at: string) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(
      "UPDATE audit_entry SET created_at = $3 WHERE site_id = $1 AND id > $2",
      [site, after, at],
    );
    await client.query("COMMIT");
  } finally {
    client.release();
  }
}

async function siteRecordedFrom(
  name: string,
  first: string,
  second = "2026-12-05T15:00:00.000Z",
) {
  const made = await newSite(name);
  await makeOrder(made.site, made.asset, "Inspect belt");
  await dateRecords(made.site, "0", first);
  const recorded = await lastEntry(made.site);
  await makeOrder(made.site, made.asset, "Replace seal");
  await dateRecords(made.site, recorded, second);
  return made;
}

const titles = (answer: BacklogAnswer | EmptyPeriod | null) => {
  assert.ok(answer?.state === "available");
  return answer.orders.map((order) => order.title).sort();
};

it("compares Backlog now with the recorded close of 30 November", async () => {
  const { site } = await siteRecordedFrom(
    "Example Bottling 1",
    "2026-11-20T15:00:00.000Z",
  );
  const read = await readReportBacklog(
    service(),
    viewer,
    site,
    datesFor({ kind: "full_previous" }),
  );
  assert.ok(!("error" in read));
  assert.deepEqual(titles(read.current), ["Inspect belt", "Replace seal"]);
  assert.partialDeepStrictEqual(read.current, { as_of: NOW.toISOString() });
  assert.deepEqual(titles(read.previous), ["Inspect belt"]);
  assert.partialDeepStrictEqual(read.previous, { as_of: NOVEMBER_CLOSE });
});

it("keeps records from November's last microseconds and leaves out December's first", async () => {
  const december = "2026-12-01T06:00:00.000Z";
  const { site } = await siteRecordedFrom(
    "Example Bottling 6",
    "2026-12-01T05:59:59.999500Z",
    december,
  );
  const read = await readReportBacklog(
    service(),
    viewer,
    site,
    datesFor({ kind: "full_previous" }),
  );
  assert.ok(!("error" in read));
  assert.deepEqual(titles(read.previous), ["Inspect belt"]);

  const inclusive = await service().read(viewer, site, december);
  assert.ok(!("error" in inclusive));
  assert.equal(inclusive.as_of, december);
  assert.deepEqual(titles(inclusive), ["Inspect belt", "Replace seal"]);
});

it("says November is missing when records begin as December does", async () => {
  const december = "2026-12-01T06:00:00.000Z";
  const { site } = await siteRecordedFrom("Example Bottling 7", december);
  const read = await readReportBacklog(
    service(),
    viewer,
    site,
    datesFor({ kind: "full_previous" }),
  );
  assert.ok(!("error" in read));
  assert.partialDeepStrictEqual(read.previous, {
    state: "unavailable",
    reason: "before_history",
    recorded_from: december,
  });
});

it("reads nothing from October when no time has elapsed in the month", async () => {
  const { site } = await siteRecordedFrom(
    "Example Bottling 8",
    "2026-10-20T15:00:00.000Z",
  );
  const read = await readReportBacklog(
    service(),
    viewer,
    site,
    datesFor({ kind: "matched_elapsed" }, MONTH, {
      ...CLOCK,
      now: new Date("2026-12-01T06:00:00.000Z"),
    }),
  );
  assert.ok(!("error" in read));
  assert.equal(titles(read.current).length, 2);
  assert.deepEqual(read.previous, { state: "empty_period" });
});

it("checks access before answering for a day the site skipped", async () => {
  const { site } = await siteRecordedFrom(
    "Example Bottling 9",
    "2011-12-01T00:00:00.000Z",
  );
  const skipped = datesFor(
    { kind: "none" },
    { kind: "fixed", from: "2011-12-30", to: "2011-12-30" },
    { ...CLOCK, time_zone: "Pacific/Apia" },
  );
  assert.deepEqual(await readReportBacklog(service(), viewer, site, skipped), {
    current: { state: "empty_period" },
    previous: null,
  });
  const outsider = await h.person("Sample Outsider");
  assert.deepEqual(
    await readReportBacklog(service(), outsider, site, skipped),
    { error: "not_found" },
  );
});

it("discloses that 30 November is missing, and keeps the current figure", async () => {
  const from = "2026-12-03T15:00:00.000Z";
  const { site } = await siteRecordedFrom("Example Bottling 2", from);
  const read = await readReportBacklog(
    service(),
    viewer,
    site,
    datesFor({ kind: "full_previous" }),
  );
  assert.ok(!("error" in read));
  assert.equal(titles(read.current).length, 2);
  assert.partialDeepStrictEqual(read.previous, {
    state: "unavailable",
    reason: "before_history",
    as_of: NOVEMBER_CLOSE,
    recorded_from: from,
  });
  assert.ok(read.previous && !("orders" in read.previous));
});

it("reads November's own close when November is the period", async () => {
  const { site } = await siteRecordedFrom(
    "Example Bottling 3",
    "2026-11-20T15:00:00.000Z",
  );
  const read = await readReportBacklog(
    service(),
    viewer,
    site,
    datesFor(
      { kind: "none" },
      { kind: "fixed", from: "2026-11-01", to: "2026-11-30" },
    ),
  );
  assert.ok(!("error" in read));
  assert.deepEqual(titles(read.current), ["Inspect belt"]);
  assert.partialDeepStrictEqual(read.current, { as_of: NOVEMBER_CLOSE });
  assert.equal(read.previous, null);
});

it("reads a live widget as of now, with no comparison", async () => {
  const { site } = await siteRecordedFrom(
    "Example Bottling 4",
    "2026-11-20T15:00:00.000Z",
  );
  const dates = resolveWidgetDates(
    { kind: "live" },
    { period: MONTH, comparison: { kind: "full_previous" } },
    CLOCK,
  );
  assert.ok(dates.state === "live");
  const read = await readReportBacklog(service(), viewer, site, dates);
  assert.ok(!("error" in read));
  assert.equal(titles(read.current).length, 2);
  assert.equal(read.previous, null);
});

it("withholds both figures when access ends between the two reads", async () => {
  const { site, member } = await siteRecordedFrom(
    "Example Bottling 5",
    "2026-11-20T15:00:00.000Z",
  );
  const backlog = service();
  const read = await readReportBacklog(
    {
      readClose: backlog.readClose,
      read: async (...asked) => {
        const answer = await backlog.read(...asked);
        await withActor(h.appPool, h.admin, (tx) =>
          updateRecord(tx, "site_member", member, { roles: ["Requester"] }),
        );
        return answer;
      },
    },
    viewer,
    site,
    datesFor({ kind: "full_previous" }),
  );
  assert.deepEqual(read, { error: "not_found" });
});

const NOVEMBER: ReportPeriod = {
  kind: "fixed",
  from: "2026-11-01",
  to: "2026-11-30",
};

function chartOn(dates: ReportWidgetDates | null): ReportChart {
  const chart = newReportChart(randomUUID(), "backlog_count");
  assert.ok(isReportBacklogChart(chart));
  return { ...chart, dates };
}

async function call(method: string, to: string, body?: unknown, as = token) {
  const res = await h.app.request(`/api/sites/${to}`, {
    method,
    headers: { ...h.bearer(as), "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json() };
}

async function runOf(site: string, definition: ReportDefinition) {
  const report = randomUUID();
  const saved = await call("PUT", `${site}/reports/${report}`, {
    name: `Report ${report}`,
    revision: 0,
    definition,
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual(parseSavedReport(saved.body).definition, definition);
  const id = randomUUID();
  const started = await call("POST", `${site}/report-runs`, {
    id,
    source: { kind: "report", report_id: report, view_id: null },
  });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  for (let tries = 0; tries < 500; tries += 1) {
    const run = parseReportRun(
      (await call("GET", `${site}/report-runs/${id}`)).body,
    );
    if (run.state !== "running") {
      assert.equal(run.state, "ready");
      return { id, results: run.results ?? [] };
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the run never finished");
}

const shownIn = (result: ReportResult | null | undefined) => {
  assert.ok(result?.source === "backlog");
  return titles(result.backlog);
};
const spanIn = (result: ReportResult | undefined) => {
  assert.ok(result?.source === "backlog" || result?.source === "unavailable");
  const dates = result.period?.dates;
  assert.ok(dates?.state === "dated");
  return [dates.current, dates.previous].map(
    (each) => each && [each.from, each.to],
  );
};

it("runs a saved dashboard's inherited, own and live Backlog on their own dates", async () => {
  const { site, member } = await siteRecordedFrom(
    "Example Bottling 10",
    "2026-11-20T15:00:00.000Z",
  );
  const charts = [
    chartOn(null),
    chartOn({ kind: "inherit" }),
    chartOn({
      kind: "own",
      dates: { period: NOVEMBER, comparison: { kind: "none" } },
    }),
    chartOn({ kind: "live" }),
  ];
  const { id, results } = await runOf(site, {
    charts,
    dates: { period: MONTH, comparison: { kind: "full_previous" } },
  });
  const [byDefault, inherited, own, live] = results;
  for (const result of [byDefault, inherited]) {
    assert.ok(result);
    assert.deepEqual(shownIn(result), ["Inspect belt", "Replace seal"]);
    assert.deepEqual(spanIn(result), [
      ["2026-12-01", "2026-12-15"],
      ["2026-11-01", "2026-11-30"],
    ]);
    const previous = previousReportResult(result);
    assert.deepEqual(shownIn(previous), ["Inspect belt"]);
    assert.partialDeepStrictEqual(previous, {
      backlog: { as_of: NOVEMBER_CLOSE },
    });
  }
  assert.deepEqual(shownIn(own), ["Inspect belt"]);
  assert.deepEqual(spanIn(own), [["2026-11-01", "2026-11-30"], null]);
  assert.partialDeepStrictEqual(own, { backlog: { as_of: NOVEMBER_CLOSE } });
  assert.deepEqual(shownIn(live), ["Inspect belt", "Replace seal"]);
  assert.ok(live && !("period" in live));

  const evidence = (chart: ReportChart | undefined, rest = "", as = token) =>
    call(
      "GET",
      `${site}/report-runs/${id}/evidence?chart=${chart?.id}${rest}`,
      undefined,
      as,
    );
  const rows = async (rest: string) => {
    const page = parseReportEvidencePage(
      (await evidence(charts[0], rest)).body,
    );
    assert.ok(page.source === "backlog");
    return page.rows.map(({ title }) => title).sort();
  };
  assert.deepEqual(await rows(""), ["Inspect belt", "Replace seal"]);
  assert.deepEqual(await rows("&period=previous"), ["Inspect belt"]);
  assert.equal((await evidence(charts[3], "&period=previous")).status, 404);
  assert.deepEqual((await evidence(charts[0], "&period=next")).body, {
    error: "bad_request",
    field: "period",
  });
  const other = (await h.signIn(planner)).token;
  assert.equal(
    (await evidence(charts[0], "&period=previous", other)).status,
    404,
  );
  await withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "site_member", member, { roles: ["Requester"] }),
  );
  assert.equal((await evidence(charts[0], "&period=previous")).status, 404);
});

it("runs 1–15 December against 1–15 November without later records", async () => {
  const { site } = await siteRecordedFrom(
    "Example Bottling 11",
    "2026-11-10T15:00:00.000Z",
    "2026-11-20T15:00:00.000Z",
  );
  const { results } = await runOf(site, {
    charts: [chartOn(null)],
    dates: {
      period: { kind: "fixed", from: "2026-12-01", to: "2026-12-15" },
      comparison: { kind: "matched_elapsed" },
    },
  });
  const [result] = results;
  assert.ok(result);
  assert.deepEqual(spanIn(result), [
    ["2026-12-01", "2026-12-15"],
    ["2026-11-01", "2026-11-15"],
  ]);
  assert.deepEqual(shownIn(result), ["Inspect belt", "Replace seal"]);
  assert.deepEqual(shownIn(previousReportResult(result)), ["Inspect belt"]);
});

it("runs rolling days against the same number of days before them", async () => {
  const { site } = await siteRecordedFrom(
    "Example Bottling 12",
    "2026-11-20T15:00:00.000Z",
    "2026-12-10T15:00:00.000Z",
  );
  const { results } = await runOf(site, {
    charts: [chartOn(null)],
    dates: {
      period: { kind: "rolling", days: 7 },
      comparison: { kind: "matched_elapsed" },
    },
  });
  const [result] = results;
  assert.ok(result);
  assert.deepEqual(spanIn(result), [
    ["2026-12-09", "2026-12-15"],
    ["2026-12-02", "2026-12-08"],
  ]);
  assert.deepEqual(shownIn(result), ["Inspect belt", "Replace seal"]);
  assert.deepEqual(shownIn(previousReportResult(result)), ["Inspect belt"]);
});

it("runs missing history and dates ahead as unavailable, never as zero", async () => {
  const from = "2026-12-03T15:00:00.000Z";
  const { site } = await siteRecordedFrom("Example Bottling 13", from);
  const january = { from: "2027-01-01", to: "2027-01-31" };
  const { results } = await runOf(site, {
    charts: [
      chartOn(null),
      chartOn({
        kind: "own",
        dates: { period: NOVEMBER, comparison: { kind: "none" } },
      }),
      chartOn({
        kind: "own",
        dates: {
          period: { kind: "fixed", ...january },
          comparison: { kind: "matched_elapsed" },
        },
      }),
      chartOn({
        kind: "own",
        dates: { period: MONTH, comparison: { kind: "custom", ...january } },
      }),
    ],
    dates: { period: MONTH, comparison: { kind: "full_previous" } },
  });
  const [compared, november, ahead, comparedAhead] = results;
  assert.ok(compared && november && ahead && comparedAhead);
  const missing = {
    source: "unavailable",
    reason: "before_history",
    as_of: NOVEMBER_CLOSE,
    recorded_from: from,
  };
  assert.equal(shownIn(compared).length, 2);
  assert.partialDeepStrictEqual(previousReportResult(compared), missing);
  assert.partialDeepStrictEqual(november, missing);
  assert.equal(projectReportChart(november).total.value, null);
  assert.partialDeepStrictEqual(ahead, {
    source: "unavailable",
    reason: "dates_not_reached",
    period: { dates: { state: "not_started", from: january.from } },
  });
  assert.equal(shownIn(comparedAhead).length, 2);
  assert.partialDeepStrictEqual(previousReportResult(comparedAhead), {
    source: "unavailable",
    reason: "dates_not_reached",
  });
});

async function exportOf(
  site: string,
  run: string,
  format: "summary_csv" | "detail_csv" | "pdf",
  charts: string[],
): Promise<string> {
  const all = `${site}/report-runs/${run}/exports`;
  const id = randomUUID();
  const asked = { id, format, handoff: "download", charts };
  const started = await call("POST", all, asked);
  assert.equal(started.status, 202, JSON.stringify(started.body));
  for (let tries = 0; tries < 500; tries += 1) {
    const { state } = parseReportExport(
      (await call("GET", `${all}/${id}`)).body,
    );
    if (state !== "preparing") {
      assert.equal(state, "ready");
      const res = await h.app.request(`/api/sites/${all}/${id}/file`, {
        headers: h.bearer(token),
      });
      assert.equal(res.status, 200);
      return res.text();
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the export never finished");
}

it("exports a saved report's earlier close only while its records are this site's", async () => {
  const { site } = await siteRecordedFrom(
    "Example Bottling 15",
    "2026-11-20T15:00:00.000Z",
  );
  const chart = chartOn(null);
  const { id } = await runOf(site, {
    charts: [chart],
    dates: { period: MONTH, comparison: { kind: "full_previous" } },
  });
  const summary = await exportOf(site, id, "summary_csv", [chart.id]);
  assert.match(summary, /"2","Work orders".*This period · 2026-12-01/);
  assert.match(
    summary,
    /"1","Work orders".*Previous period · 2026-11-01 to 2026-11-30/,
  );
  const detail = await exportOf(site, id, "detail_csv", [chart.id]);
  assert.equal(detail.match(/"Inspect belt"/g)?.length, 2);
  assert.equal(detail.match(/"Replace seal"/g)?.length, 1);
  assert.match(await exportOf(site, id, "pdf", [chart.id]), /^%PDF-/);
  const { rows } = await h.pool.query<{ record_count: number }>(
    "SELECT record_count FROM report_export WHERE run_id = $1",
    [id],
  );
  assert.deepEqual(
    rows.map(({ record_count }) => record_count),
    [3, 3, 3],
  );

  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(
      `UPDATE report_run SET content = jsonb_set(content::jsonb,
         '{0,period,previous,backlog,orders,0,id}', to_jsonb($2::text))
       WHERE id = $1`,
      [id, randomUUID()],
    );
    await client.query("COMMIT");
  } finally {
    client.release();
  }
  const refused = await call("POST", `${site}/report-runs/${id}/exports`, {
    id: randomUUID(),
    format: "detail_csv",
    handoff: "download",
    charts: [chart.id],
  });
  assert.deepEqual([refused.status, refused.body], [409, { error: "changed" }]);
});

it("compares a PM chart with the dashboard's earlier dates", async () => {
  const { site } = await siteRecordedFrom(
    "Example Bottling 16",
    "2026-10-20T15:00:00.000Z",
  );
  const chart = newReportChart(randomUUID(), "pm_compliance");
  assert.ok(chart.measure === "pm_compliance");
  const january = { from: "2027-01-01", to: "2027-01-31" };
  const ahead: ReportChart = {
    ...chart,
    id: randomUUID(),
    dates: {
      kind: "own",
      dates: { period: MONTH, comparison: { kind: "custom", ...january } },
    },
  };
  const { id, results } = await runOf(site, {
    charts: [{ ...chart, dates: { kind: "inherit" } }, ahead],
    dates: { period: MONTH, comparison: { kind: "full_previous" } },
  });
  const [compared, comparedAhead] = results;
  assert.ok(compared && comparedAhead);
  const previous = previousReportResult(compared);
  assert.partialDeepStrictEqual(previous, {
    source: "pm_compliance",
    compliance: { range: { from: "2026-11-01", to: "2026-11-30" } },
  });
  assert.ok(previous);
  assert.equal(projectReportChart(previous).total.value, null);
  assert.partialDeepStrictEqual(previousReportResult(comparedAhead), {
    source: "unavailable",
    reason: "dates_not_reached",
  });
  const page = parseReportEvidencePage(
    (
      await call(
        "GET",
        `${site}/report-runs/${id}/evidence?chart=${chart.id}&period=previous`,
      )
    ).body,
  );
  assert.deepEqual(page, { source: "pm_compliance", rows: [], next: null });
});

it("runs a dated measure on the dashboard's days, and refuses broken dates", async () => {
  const { site } = await siteRecordedFrom(
    "Example Bottling 14",
    "2026-11-20T15:00:00.000Z",
  );
  const pm = newReportChart(randomUUID(), "pm_compliance");
  assert.ok(pm.measure === "pm_compliance");
  const inherited = { ...pm, dates: { kind: "inherit" as const } };
  const { results } = await runOf(site, {
    charts: [inherited],
    dates: { period: MONTH, comparison: { kind: "none" } },
  });
  assert.partialDeepStrictEqual(results[0], {
    source: "pm_compliance",
    compliance: { range: { from: "2026-12-01", to: "2026-12-15" } },
  });

  for (const definition of [
    { charts: [inherited] },
    { charts: [pm], dates: { period: MONTH } },
    { charts: [{ ...chartOn(null), dates: { kind: "days", days: 30 } }] },
  ]) {
    const refused = await call("POST", `${site}/report-runs`, {
      id: randomUUID(),
      source: { kind: "definition", name: "Broken dates", definition },
    });
    assert.deepEqual(
      [refused.status, refused.body],
      [400, { error: "bad_request", field: "dates" }],
    );
  }
});
