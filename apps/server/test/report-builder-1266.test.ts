import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  can,
  newReportChart,
  parseBacklog,
  parseOpenedReportRun,
  parseReportEvidencePage,
  parseReportRun,
  parseSavedReport,
  parseSavedReports,
  parseSavedReportTemplates,
  parseSavedReportViews,
  projectReportChart,
  type ReportChart,
  type ReportDefinition,
  type ReportEvidencePage,
  reportFromTemplate,
  reportTemplateOf,
  roles,
} from "@hum/session";
import { createBacklogService } from "../src/backlog.ts";
import { createNotificationsService } from "../src/notification-inbox.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { createPmComplianceService } from "../src/pm-compliance.ts";
import { createReportRuns } from "../src/report-runs.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let owner = "";
let north = "";
let south = "";
let filler = "";
let southAsset = "";
let mine = "";
let colleague = "";
let admin = "";

before(async () => {
  h = await startSyncHarness();
  owner = await h.person("Sample Owner");
  const other = await h.person("Sample Colleague");
  north = (await h.createSite("Example Bottling 1", [owner, other])).id;
  south = (await h.createSite("Example Bottling 2", [owner])).id;
  mine = (await h.signIn(owner)).token;
  colleague = (await h.signIn(other)).token;
  admin = (await h.signIn(h.admin)).token;
  filler = await addAsset(north, "Filler F-1");
  await addOrder(north, filler);
  await addOrder(north, filler);
  await addOrder(north, await addAsset(north, "Capper C-1"));
  southAsset = await addAsset(south, "Filler S-1");
  await addOrder(south, southAsset);
});
after(() => h?.close());

const addAsset = (site: string, name: string) =>
  withActor(h.appPool, h.admin, async (tx) => {
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: `Line of ${name}`,
    });
    return (
      await createRecord(tx, "asset", {
        site_id: site,
        location_id: line.id,
        name,
      })
    ).id;
  });

const addOrder = (site: string, asset: string) =>
  withActor(h.appPool, h.admin, (tx) =>
    createRecord(tx, "work_order", {
      id: randomUUID(),
      site_id: site,
      asset_id: asset,
      title: "Sample work",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2026-12-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
      labour_hours_override: 2,
    }),
  );

function countOf(asset: string | null): ReportDefinition {
  const chart = newReportChart(randomUUID(), "backlog_count");
  assert.ok(chart.measure === "backlog_count");
  return {
    charts: [{ ...chart, filters: { ...chart.filters, asset } }],
  };
}
const first = (definition: ReportDefinition): ReportChart => {
  const [chart] = definition.charts;
  assert.ok(chart);
  return chart;
};

async function call(token: string, method: string, to: string, body?: unknown) {
  const res = await h.app.request(to, {
    method,
    headers: { ...h.bearer(token), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  return { status: res.status, body: await res.json() };
}
const at = (site: string, rest: string) => `/api/sites/${site}/${rest}`;
const save = (
  id: string,
  definition: object,
  over: object = {},
  token = mine,
  site = north,
) =>
  call(token, "PUT", at(site, `reports/${id}`), {
    name: `Report ${id}`,
    revision: 0,
    definition,
    ...over,
  });

async function finished(token: string, site: string, id: string) {
  for (let tries = 0; tries < 200; tries += 1) {
    const res = await call(token, "GET", at(site, `report-runs/${id}`));
    assert.equal(res.status, 200);
    const run = parseReportRun(res.body);
    if (run.state !== "running") return run;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the run never finished");
}
async function runNow(source: object, site = north) {
  const id = randomUUID();
  const res = await call(mine, "POST", at(site, "report-runs"), { id, source });
  assert.equal(res.status, 202, JSON.stringify(res.body));
  const run = await finished(mine, site, id);
  assert.equal(run.state, "ready");
  return run.results?.map((result) => projectReportChart(result).total.value);
}

it("saves, reopens and runs a report on today's records with stable identities", async () => {
  const id = randomUUID();
  const definition = countOf(filler);
  const made = await save(id, definition);
  assert.equal(made.status, 200);
  assert.deepEqual(parseSavedReport(made.body), {
    id,
    revision: 1,
    name: `Report ${id}`,
    definition,
    access: "owner",
  });
  assert.equal(parseSavedReport((await save(id, definition)).body).revision, 1);

  const source = { kind: "report", report_id: id, view_id: null };
  assert.deepEqual(await runNow(source), [2]);
  await addOrder(north, filler);
  assert.deepEqual(await runNow(source), [3]);

  const renamed = await save(id, definition, { name: "Filler", revision: 1 });
  assert.equal(parseSavedReport(renamed.body).revision, 2);
  assert.equal(
    first(parseSavedReport(renamed.body).definition).id,
    first(definition).id,
  );
  const stale = await save(id, definition, { name: "Old", revision: 1 });
  assert.deepEqual([stale.status, stale.body], [409, { error: "changed" }]);
  const twin = await save(randomUUID(), definition, { name: "FILLER" });
  assert.deepEqual([twin.status, twin.body], [409, { error: "name_taken" }]);
});

it("keeps a report, its views and its runs to their owner and site", async () => {
  const id = randomUUID();
  await save(id, countOf(null), { name: "Only mine" });
  const run = randomUUID();
  await call(mine, "POST", at(north, "report-runs"), {
    id: run,
    source: { kind: "report", report_id: id, view_id: null },
  });
  await finished(mine, north, run);

  for (const [token, site] of [
    [colleague, north],
    [admin, north],
    [mine, south],
  ] as const) {
    const listed = await call(token, "GET", at(site, "reports"));
    assert.ok(!parseSavedReports(listed.body).some((r) => r.id === id));
    for (const res of [
      await call(token, "GET", at(site, `reports/${id}`)),
      await save(id, countOf(null), { revision: 1 }, token, site),
      await call(token, "GET", at(site, `reports/${id}/views`)),
      await call(
        token,
        "PUT",
        at(site, `reports/${id}/views/${randomUUID()}`),
        {
          name: "Mine now",
          revision: 0,
          definition: { charts: [] },
        },
      ),
      await call(token, "POST", at(site, "report-runs"), {
        id: randomUUID(),
        source: { kind: "report", report_id: id, view_id: null },
      }),
      await call(token, "GET", at(site, `report-runs/${run}`)),
      await call(token, "POST", at(site, `report-runs/${run}/cancel`)),
    ])
      assert.deepEqual([res.status, res.body], [404, { error: "not_found" }]);
  }
  const trail = await call(admin, "GET", at(north, "audit"));
  assert.doesNotMatch(JSON.stringify(trail.body), /Only mine|report_run/);
  const audited = await h.pool.query<{ content: string }>(
    `SELECT after_value ->> 'content' AS content FROM audit_entry
     WHERE table_name = 'report_run' AND record_id = $1
     ORDER BY id DESC LIMIT 1`,
    [run],
  );
  assert.equal(audited.rows[0]?.content, "[redacted]");
});

it("refuses another site's records without saying they exist", async () => {
  const foreign = await save(randomUUID(), countOf(southAsset));
  const unknown = await save(randomUUID(), countOf(randomUUID()));
  assert.equal(foreign.status, 409);
  assert.deepEqual(foreign.body, { error: "record_not_here" });
  assert.deepEqual(unknown, foreign);
  for (const asset of [southAsset, randomUUID()]) {
    const id = randomUUID();
    const preview = await call(mine, "POST", at(north, "report-runs"), {
      id,
      source: {
        kind: "definition",
        name: "Preview",
        definition: countOf(asset),
      },
    });
    assert.deepEqual(preview, foreign);
    const none = await call(mine, "GET", at(north, `report-runs/${id}`));
    assert.equal(none.status, 404);
  }
  const broken = await save(randomUUID(), {
    charts: [{ ...first(countOf(null)), measure: "SELECT 1" }],
  });
  assert.deepEqual(
    [broken.status, broken.body],
    [400, { error: "bad_request", field: "measure" }],
  );
});

it("refuses to run a stored report or view whose record isn't the site's", async () => {
  const good = countOf(null);
  const { id: chart, measure, filters, dates, sort, columns } = first(good);
  const stored = { site_id: north, person_id: owner };
  const { report, kept, view } = await withActor(
    h.appPool,
    owner,
    async (tx) => {
      const bad = await createRecord(tx, "report", {
        ...stored,
        name: "Stored with a foreign record",
        definition: JSON.stringify(countOf(southAsset)),
      });
      const fine = await createRecord(tx, "report", {
        ...stored,
        name: "Stored and fine",
        definition: JSON.stringify(good),
      });
      const seen = await createRecord(tx, "report_view", {
        ...stored,
        report_id: fine.id,
        name: "View of a foreign record",
        definition: JSON.stringify({
          charts: [
            {
              id: chart,
              measure,
              filters: { ...filters, asset: southAsset },
              dates,
              sort,
              columns,
            },
          ],
        }),
      });
      return { report: bad.id, kept: fine.id, view: seen.id };
    },
  );
  for (const source of [
    { kind: "report", report_id: report, view_id: null },
    { kind: "report", report_id: kept, view_id: view },
  ]) {
    const refused = await call(mine, "POST", at(north, "report-runs"), {
      id: randomUUID(),
      source,
    });
    assert.deepEqual(
      [refused.status, refused.body],
      [409, { error: "record_not_here" }],
    );
  }
});

it("sends a large chart in bounded pages with whole figures", async () => {
  const definition = countOf(filler);
  const chart = first(definition).id;
  const id = randomUUID();
  await call(mine, "POST", at(north, "report-runs"), {
    id,
    source: { kind: "definition", name: "Paged", definition },
  });
  const whole = (await finished(mine, north, id)).results?.[0];
  assert.ok(whole?.source === "backlog" && !whole.page);
  const every = whole.backlog.orders.map((order) => order.id);
  assert.ok(every.length > 1);

  const run = at(north, `report-runs/${id}`);
  const limited = await call(mine, "GET", `${run}?limit=1`);
  const short = parseReportRun(limited.body).results?.[0];
  assert.ok(short?.source === "backlog");
  assert.equal(short.backlog.orders.length, 1);
  assert.equal(short.page?.next, 1);
  assert.equal(projectReportChart(short).total.value, every.length);

  const seen: string[] = [];
  let from: number | null = 0;
  while (from !== null) {
    const res = await call(
      mine,
      "GET",
      `${run}/evidence?chart=${chart}&from=${from}&limit=1`,
    );
    assert.equal(res.status, 200);
    const page: ReportEvidencePage = parseReportEvidencePage(res.body);
    assert.ok(page.source === "backlog" && page.rows.length === 1);
    seen.push(...page.rows.map((order) => order.id));
    from = page.next;
  }
  assert.deepEqual(seen, every);

  for (const [to, field] of [
    [`${run}?limit=0`, "limit"],
    [`${run}?limit=101`, "limit"],
    [`${run}/evidence?chart=${chart}&limit=101`, "limit"],
    [`${run}/evidence?chart=${chart}&from=-1`, "from"],
    [`${run}/evidence`, "chart"],
  ] as const) {
    const res = await call(mine, "GET", to);
    assert.deepEqual(
      [res.status, res.body],
      [400, { error: "bad_request", field }],
    );
  }
  const evidence = `report-runs/${id}/evidence?chart=${chart}`;
  for (const res of [
    await call(mine, "GET", `${run}/evidence?chart=${randomUUID()}`),
    await call(colleague, "GET", at(north, evidence)),
    await call(mine, "GET", at(south, evidence)),
  ])
    assert.deepEqual([res.status, res.body], [404, { error: "not_found" }]);
});

it("runs on the same Backlog and site limits as the Backlog page", async () => {
  const setLimit = (backlog_count_limit: number | null) =>
    withActor(h.appPool, h.admin, (tx) =>
      updateRecord(tx, "site", north, { backlog_count_limit }),
    );
  await setLimit(1);
  try {
    const shown = await call(mine, "GET", at(north, "backlog"));
    const page = parseBacklog(shown.body);
    const id = randomUUID();
    const started = await call(mine, "POST", at(north, "report-runs"), {
      id,
      source: { kind: "definition", name: "Limits", definition: countOf(null) },
    });
    assert.equal(started.status, 202);
    const [result] = (await finished(mine, north, id)).results ?? [];
    assert.ok(result?.source === "backlog");
    assert.deepEqual(result.backlog.limits, { count: 1, hours: null });
    assert.deepEqual(result.backlog.limits, page.limits);
    const ids = (orders: readonly { id: string }[]) =>
      orders.map((order) => order.id).sort();
    assert.deepEqual(ids(result.backlog.orders), ids(page.orders));
  } finally {
    await setLimit(null);
  }
});

it("reuses a template at another site with only that site's records", async () => {
  const template = reportTemplateOf(countOf(filler), randomUUID);
  const id = randomUUID();
  const keep = (definition: object, site = north) =>
    call(mine, "PUT", at(site, `report-templates/${id}`), {
      name: "Backlog of one asset",
      revision: 0,
      definition,
    });
  assert.equal(
    (await keep({ ...countOf(filler), choose: [] })).status,
    400,
    "a template with a record in it",
  );
  assert.equal((await keep(template)).status, 200);

  const listed = await call(mine, "GET", at(south, "report-templates"));
  const found = parseSavedReportTemplates(listed.body).find((t) => t.id === id);
  assert.ok(found);
  assert.ok(!JSON.stringify(listed.body).includes(filler));
  const others = await call(colleague, "GET", at(north, "report-templates"));
  assert.deepEqual(others.body, { templates: [] });

  const fill = (asset: string) => {
    const made = reportFromTemplate(
      found.definition,
      found.definition.choose.map((choice) => ({ ...choice, id: asset })),
      randomUUID,
    );
    assert.ok("definition" in made);
    return made.definition;
  };
  const wrong = await save(randomUUID(), fill(filler), {}, mine, south);
  assert.deepEqual(wrong.body, { error: "record_not_here" });
  const local = randomUUID();
  assert.equal(
    (await save(local, fill(southAsset), {}, mine, south)).status,
    200,
  );
  assert.deepEqual(
    await runNow({ kind: "report", report_id: local, view_id: null }, south),
    [1],
  );
});

it("saves a named view beside the original, and says when it is out of date", async () => {
  const id = randomUUID();
  const definition = countOf(null);
  await save(id, definition);
  const chart = first(definition);
  const view = randomUUID();
  const keep = (asset: string, viewId = view) =>
    call(mine, "PUT", at(north, `reports/${id}/views/${viewId}`), {
      name: `View ${viewId}`,
      revision: 0,
      definition: {
        charts: [
          {
            id: chart.id,
            measure: chart.measure,
            filters: { ...chart.filters, asset },
            dates: null,
            sort: { field: "status", direction: "desc" },
            columns: ["status"],
          },
        ],
      },
    });
  assert.equal((await keep(southAsset, randomUUID())).status, 409);
  assert.equal((await keep(filler)).status, 200);
  const views = await call(mine, "GET", at(north, `reports/${id}/views`));
  assert.deepEqual(
    parseSavedReportViews(views.body).map((v) => v.id),
    [view],
  );
  const kept = await call(mine, "GET", at(north, `reports/${id}`));
  assert.deepEqual(parseSavedReport(kept.body).definition, definition);

  const source = { kind: "report", report_id: id, view_id: view };
  const [all] = (await runNow({ ...source, view_id: null })) ?? [];
  const [narrow] = (await runNow(source)) ?? [];
  assert.ok(typeof all === "number" && typeof narrow === "number");
  assert.ok(narrow < all);

  await save(id, countOf(null), { revision: 1 });
  const outdated = await call(mine, "POST", at(north, "report-runs"), {
    id: randomUUID(),
    source,
  });
  assert.deepEqual(
    [outdated.status, outdated.body],
    [409, { error: "view_outdated" }],
  );
});

function heldRuns(over: Partial<Parameters<typeof createReportRuns>[0]> = {}) {
  let reached = () => {};
  let release = () => {};
  const atStep = new Promise<void>((resolve) => {
    reached = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const runs = createReportRuns({
    pool: h.appPool,
    backlog: createBacklogService({ pool: h.appPool }),
    pmCompliance: createPmComplianceService({ pool: h.appPool }),
    backgroundAbove: 0,
    step: async (done) => {
      if (done !== 1) return;
      reached();
      await gate;
    },
    ...over,
  });
  return { runs, atStep, release: () => release() };
}
const twoCharts = () => ({
  kind: "definition" as const,
  name: "Large sample",
  definition: {
    charts: [...countOf(null).charts, ...countOf(null).charts],
  },
});
const inbox = async () => {
  await dispatchEvents(h.appPool);
  const page = await createNotificationsService({ pool: h.appPool }).list(
    owner,
    "all",
    null,
  );
  assert.ok("notifications" in page);
  return page.notifications.filter((n) => n.record_table === "report_run");
};

it("shows progress, then tells only its owner when a large run is ready", async () => {
  const { runs, atStep, release } = heldRuns();
  const id = randomUUID();
  const started = await runs.start(owner, north, id, twoCharts());
  assert.ok(!("error" in started));
  assert.equal(started.state, "running");
  await atStep;
  const midway = await runs.read(owner, north, id);
  assert.ok(!("error" in midway));
  assert.deepEqual(midway.progress, { done: 1, total: 2 });
  assert.equal(midway.results, null);
  assert.deepEqual(await runs.start(owner, north, randomUUID(), twoCharts()), {
    error: "run_active",
  });
  const repeat = await runs.start(owner, north, id, twoCharts());
  assert.ok(!("error" in repeat) && repeat.id === id);
  release();
  await runs.idle();

  const told = (await inbox()).filter((n) => n.record_id === id);
  assert.deepEqual(
    told.map((n) => [n.kind, n.title]),
    [["report_ready", "Large sample"]],
  );
  const everyone = await h.pool.query<{ person_id: string }>(
    "SELECT person_id FROM notification WHERE record_id = $1",
    [id],
  );
  assert.deepEqual(everyone.rows, [{ person_id: owner }]);
});

it("cancels one run for good, tells nobody and leaves others alone", async () => {
  const { runs, atStep, release } = heldRuns();
  const other = heldRuns();
  const id = randomUUID();
  const theirs = randomUUID();
  await runs.start(owner, north, id, twoCharts());
  await other.runs.start(h.admin, north, theirs, twoCharts());
  await atStep;
  const cancelled = await runs.cancel(owner, north, id);
  assert.ok(!("error" in cancelled));
  assert.equal(cancelled.state, "cancelled");
  release();
  other.release();
  await Promise.all([runs.idle(), other.runs.idle()]);

  const after = await runs.read(owner, north, id);
  assert.ok(!("error" in after));
  assert.deepEqual([after.state, after.results], ["cancelled", null]);
  assert.deepEqual(
    (await inbox()).filter((n) => n.record_id === id),
    [],
  );
  const untouched = await other.runs.read(h.admin, north, theirs);
  assert.ok(!("error" in untouched));
  assert.equal(untouched.state, "ready");
});

it("reads nothing for a run cancelled before its worker starts", async () => {
  let work = () => {};
  let reads = 0;
  const backlog = createBacklogService({ pool: h.appPool });
  const { runs } = heldRuns({
    step: undefined,
    schedule: (job) => {
      work = job;
    },
    backlog: {
      readClose: backlog.readClose,
      read: (...asked) => {
        reads += 1;
        return backlog.read(...asked);
      },
    },
  });
  const id = randomUUID();
  await runs.start(owner, north, id, twoCharts());
  await runs.cancel(owner, north, id);
  work();
  await runs.idle();
  assert.equal(reads, 0);
  const after = await runs.read(owner, north, id);
  assert.ok(!("error" in after));
  assert.deepEqual([after.state, after.results], ["cancelled", null]);

  const kept = randomUUID();
  await runs.start(owner, north, kept, twoCharts());
  work();
  await runs.idle();
  assert.equal(reads, 1);
});

it("says a chart's dates aren't reached, and fails on any other refusal", async () => {
  const chart = newReportChart(randomUUID(), "pm_compliance");
  assert.ok(chart.measure === "pm_compliance");
  const day = "2999-01-01";
  const dates = { kind: "fixed", from: day, to: day } as const;
  const source = {
    kind: "definition" as const,
    name: "Dates ahead",
    definition: { charts: [{ ...chart, dates }] },
  };
  const ahead = heldRuns({ step: undefined });
  const early = randomUUID();
  await ahead.runs.start(owner, north, early, source);
  await ahead.runs.idle();
  const run = await ahead.runs.read(owner, north, early);
  assert.ok(!("error" in run));
  const [result] = run.results ?? [];
  assert.ok(result?.source === "unavailable");
  assert.equal(result.reason, "dates_not_reached");

  const other = heldRuns({
    step: undefined,
    pmCompliance: {
      cycles: async () => ({
        error: "bad_request",
        field: "days",
        problem: "not_allowed",
      }),
    },
  });
  const refused = randomUUID();
  await other.runs.start(owner, north, refused, source);
  await other.runs.idle();
  const failed = await other.runs.read(owner, north, refused);
  assert.ok(!("error" in failed));
  assert.deepEqual([failed.state, failed.results], ["failed", null]);
});

it("keeps small runs quiet, and fails a broken or abandoned one", async () => {
  const quiet = heldRuns({ backgroundAbove: 1000, step: undefined });
  const small = randomUUID();
  await quiet.runs.start(owner, north, small, twoCharts());
  await quiet.runs.idle();

  const broken = heldRuns({
    step: async () => {
      throw new Error("sample failure");
    },
  });
  const failed = randomUUID();
  await broken.runs.start(owner, north, failed, twoCharts());
  await broken.runs.idle();
  const read = await broken.runs.read(owner, north, failed);
  assert.ok(!("error" in read));
  assert.deepEqual([read.state, read.results], ["failed", null]);

  const rows = await inbox();
  assert.ok(!rows.some((n) => n.record_id === small));
  assert.equal(rows.find((n) => n.record_id === failed)?.kind, "report_failed");

  const { runs, atStep, release } = heldRuns({ staleAfterMs: -60_000 });
  const lost = randomUUID();
  await runs.start(owner, north, lost, twoCharts());
  await atStep;
  await runs.sweep();
  release();
  await runs.idle();
  const swept = await runs.read(owner, north, lost);
  assert.ok(!("error" in swept));
  assert.deepEqual([swept.state, swept.results], ["failed", null]);
});

it("drops a result once it expires", async () => {
  let now = Date.now();
  const { runs } = heldRuns({ step: undefined, lifeMs: 1000, now: () => now });
  const id = randomUUID();
  await runs.start(owner, north, id, twoCharts());
  await runs.idle();
  now += 2000;
  const gone = await runs.read(owner, north, id);
  assert.ok(!("error" in gone));
  assert.deepEqual([gone.state, gone.results], ["expired", null]);
  await runs.sweep();
  const stored = await h.pool.query<{ state: string; content: unknown }>(
    "SELECT state, content FROM report_run WHERE id = $1",
    [id],
  );
  assert.deepEqual(stored.rows, [{ state: "expired", content: null }]);
});

it("opens a failed run with its settings, and prepares it again for its person only", async () => {
  const broken = heldRuns({
    step: async () => {
      throw new Error("sample failure");
    },
  });
  const failed = randomUUID();
  const asked = twoCharts();
  await broken.runs.start(owner, north, failed, asked);
  await broken.runs.idle();

  const path = at(north, `report-runs/${failed}/opened`);
  const res = await call(mine, "GET", path);
  assert.equal(res.status, 200);
  const opened = parseOpenedReportRun(res.body);
  assert.deepEqual([opened.run.id, opened.run.state], [failed, "failed"]);
  assert.deepEqual(
    opened.definition.charts.map(({ id }) => id),
    asked.definition.charts.map(({ id }) => id),
  );

  const source = { kind: "run", run_id: failed };
  for (const [token, site] of [
    [colleague, north],
    [admin, north],
    [mine, south],
  ] as const)
    for (const refused of [
      await call(token, "GET", at(site, `report-runs/${failed}/opened`)),
      await call(token, "POST", at(site, "report-runs"), {
        id: randomUUID(),
        source,
      }),
    ])
      assert.deepEqual(
        [refused.status, refused.body],
        [404, { error: "not_found" }],
      );

  assert.equal((await runNow(source))?.length, 2);
});

it("prepares an expired run again with today's records", async () => {
  let now = Date.now();
  const { runs } = heldRuns({ step: undefined, lifeMs: 1000, now: () => now });
  const old = randomUUID();
  await runs.start(owner, north, old, twoCharts());
  await runs.idle();
  now += 2000;
  const opened = await runs.opened(owner, north, old);
  assert.ok(!("error" in opened));
  assert.deepEqual([opened.run.state, opened.run.results], ["expired", null]);
  assert.equal(opened.definition.charts.length, 2);

  const again = randomUUID();
  await runs.start(owner, north, again, { kind: "run", run_id: old });
  await runs.idle();
  const read = await runs.read(owner, north, again);
  assert.ok(!("error" in read));
  assert.deepEqual([read.state, read.name], ["ready", "Large sample"]);
});

async function memberId() {
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [north, owner],
  );
  assert.ok(rows[0]);
  return rows[0].id;
}
async function setRoles(held: string[]) {
  const id = await memberId();
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", id, { roles: held }),
  );
}
const setPerson = (fields: Record<string, unknown>) =>
  withActor(h.pool, h.admin, (tx) => updateRecord(tx, "person", owner, fields));

it("ends runs for good when a site role is lost and restored before a sweep", async () => {
  const definition = countOf(filler);
  const chart = first(definition).id;
  const done = randomUUID();
  await call(mine, "POST", at(north, "report-runs"), {
    id: done,
    source: { kind: "definition", name: "Before the loss", definition },
  });
  assert.equal((await finished(mine, north, done)).state, "ready");
  const page = (from: number) =>
    call(
      mine,
      "GET",
      at(
        north,
        `report-runs/${done}/evidence?chart=${chart}&from=${from}&limit=1`,
      ),
    );
  const { runs, atStep, release } = heldRuns();
  const going = randomUUID();
  await runs.start(owner, north, going, twoCharts());
  await atStep;
  const stateOf = async (id: string) => {
    const run = await runs.read(owner, north, id);
    assert.ok(!("error" in run));
    return [run.state, run.results === null];
  };

  await setRoles(["Technician"]);
  await setRoles(["Viewer"]);
  for (const from of [0, 1]) assert.equal((await page(from)).status, 200);
  assert.deepEqual(await stateOf(done), ["ready", false]);
  assert.deepEqual(await stateOf(going), ["running", true]);

  await setRoles(["Requester"]);
  await setRoles(["Viewer"]);
  for (const from of [0, 1]) {
    const res = await page(from);
    assert.deepEqual([res.status, res.body], [404, { error: "not_found" }]);
  }
  assert.deepEqual(await stateOf(done), ["expired", true]);
  assert.deepEqual(await stateOf(going), ["failed", true]);
  release();
  await runs.idle();
  await runs.sweep();
  assert.deepEqual(await stateOf(done), ["expired", true]);
  assert.deepEqual(await stateOf(going), ["failed", true]);
  const [total] =
    (await runNow({ kind: "definition", name: "After", definition })) ?? [];
  assert.ok(typeof total === "number" && total > 1);
});

it("ends runs when access ends, but not while another role still reads the site", async () => {
  const { runs } = heldRuns({ step: undefined });
  const id = randomUUID();
  await runs.start(owner, north, id, twoCharts());
  await runs.idle();
  const state = async () => {
    const run = await runs.read(owner, north, id);
    assert.ok(!("error" in run));
    return run.state;
  };
  await setPerson({ company_role: "Manager" });
  await setRoles(["Requester"]);
  assert.equal(await state(), "ready");
  const member = await memberId();
  await withActor(h.pool, h.admin, async (tx) => {
    await updateRecord(tx, "person", owner, { company_role: null });
    await updateRecord(tx, "site_member", member, { roles: ["Viewer"] });
  });
  assert.equal(await state(), "ready");

  await setPerson({ access_ended_at: new Date(), access_ended_by: h.admin });
  await setPerson({ access_ended_at: null, access_ended_by: null });
  assert.equal(await state(), "expired");
});

it("starts no run on access that is being taken away", async () => {
  const { runs } = heldRuns({ step: undefined });
  const member = await memberId();
  let taken = () => {};
  let commit = () => {};
  const changed = new Promise<void>((resolve) => {
    taken = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    commit = resolve;
  });
  const change = withActor(h.pool, h.admin, async (tx) => {
    await tx.client.query(
      "SELECT 1 FROM person WHERE id = $1 FOR NO KEY UPDATE",
      [owner],
    );
    await updateRecord(tx, "site_member", member, { roles: ["Requester"] });
    taken();
    await gate;
  });
  await changed;
  const starting = runs.start(owner, north, randomUUID(), twoCharts());
  const early = await Promise.race([
    starting.then(() => "answered"),
    sleep(200, "waiting"),
  ]);
  commit();
  await change;
  const answer = await starting;
  await setRoles(["Viewer"]);
  await runs.idle();
  assert.equal(early, "waiting");
  assert.deepEqual(answer, { error: "not_found" });
});

it("has the database agree with the role table on who reads a site", async () => {
  const reads = async () => {
    const { rows } = await h.pool.query<{ reads: boolean }>(
      "SELECT hum_reads_site($1, $2) AS reads",
      [north, owner],
    );
    return rows[0]?.reads;
  };
  await setRoles([]);
  assert.equal(await reads(), false);
  for (const role of roles) {
    const expected = can(role, "readSiteRecords");
    await setRoles([role]);
    assert.equal(await reads(), expected, `${role} at the site`);
    await setRoles([]);
    await setPerson({ company_role: role });
    assert.equal(await reads(), expected, `${role} at the company`);
    await setPerson({ company_role: null });
  }
  await setRoles(["Viewer"]);
});

it("checks access on every call, while a run is going and in the inbox", async () => {
  const report = randomUUID();
  await save(report, countOf(null), { name: "Before the change" });
  const { runs, atStep, release } = heldRuns();
  const id = randomUUID();
  const done = randomUUID();
  const ready = heldRuns({ step: undefined });
  await ready.runs.start(owner, north, done, twoCharts());
  await ready.runs.idle();
  assert.ok((await inbox()).some((n) => n.record_id === done));
  await runs.start(owner, north, id, twoCharts());
  await atStep;

  await setRoles(["Requester"]);
  release();
  await runs.idle();
  for (const res of [
    await call(mine, "GET", at(north, "reports")),
    await call(mine, "GET", at(north, `reports/${report}`)),
    await call(mine, "GET", at(north, "report-templates")),
    await save(report, countOf(null), { revision: 1 }),
    await call(mine, "GET", at(north, `report-runs/${done}`)),
    await call(mine, "POST", at(north, `report-runs/${done}/cancel`)),
  ])
    assert.deepEqual([res.status, res.body], [404, { error: "not_found" }]);
  assert.deepEqual(await runs.read(owner, north, id), { error: "not_found" });
  assert.deepEqual(await inbox(), []);

  await ready.runs.sweep();
  await setRoles(["Viewer"]);
  const cleared = await ready.runs.read(owner, north, done);
  assert.ok(!("error" in cleared));
  assert.deepEqual([cleared.state, cleared.results], ["expired", null]);
  const back = await runs.read(owner, north, id);
  assert.ok(!("error" in back));
  assert.deepEqual([back.state, back.results], ["failed", null]);
});

it("has the database hold a report to its owner and site", async () => {
  const row = {
    site_id: north,
    person_id: owner,
    name: "Direct",
    definition: JSON.stringify(countOf(null)),
  };
  await assert.rejects(
    withActor(h.appPool, h.admin, (tx) => createRecord(tx, "report", row)),
    /report_not_owner/,
  );
  const made = await withActor(h.appPool, owner, (tx) =>
    createRecord(tx, "report", row),
  );
  await assert.rejects(
    withActor(h.appPool, owner, (tx) =>
      updateRecord(tx, "report", made.id, { site_id: south }),
    ),
    /report_scope_kept/,
  );
  await assert.rejects(
    withActor(h.appPool, owner, (tx) =>
      createRecord(tx, "report_view", {
        ...row,
        site_id: south,
        report_id: made.id,
      }),
    ),
    /report_view_report/,
  );
});
