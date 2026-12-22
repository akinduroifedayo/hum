import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import {
  createRecord,
  type RecordFields,
  type Site,
  updateRecord,
  withActor,
} from "@hum/db";
import { nodeLabelFonts } from "@hum/labels/node-fonts";
import {
  dayIn,
  filterReportChart,
  groupReportChart,
  newReportChart,
  parseReportEvidencePage,
  parseReportExport,
  parseReportRun,
  parseReportSnapshot,
  parseSavedReportTemplates,
  projectReportChart,
  type ReportChart,
  type ReportDefinition,
  type ReportMeasure,
  type ReportResult,
  type ReportRun,
  type ReportRunSource,
  reportEvidence,
  reportFromTemplate,
  reportTemplateOf,
} from "@hum/session";
import { createLabourService } from "../src/labour.ts";
import { createReportExports } from "../src/report-exports.ts";
import {
  noCloseOutRequired,
  noonZone,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const HOUR = 3_600_000;
const WORKER = "Example Source Worker";
const NOT_FOUND = [404, { error: "not_found" }];
const NOT_HERE = [409, { error: "record_not_here" }];

let h: SyncHarness;
let north = "";
let south = "";
let supervisor = "";
let supervisorMember = "";
let asManager = "";
let asSupervisor = "";
let filler = "";
let orderCode = "";
let northPart = "";
let northRoom = "";
let southPart = "";
let southRoom = "";

async function call(token: string, method: string, to: string, body?: unknown) {
  const res = await h.app.request(`/api/${to}`, {
    method,
    headers: { ...h.bearer(token), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  return { status: res.status, body: await res.json() };
}
const answered = ({ status, body }: Awaited<ReturnType<typeof call>>) => [
  status,
  body,
];

/** A part of the site's own, in one bin of its own storeroom. */
const addStock = (site: Site) =>
  withActor(h.pool, h.admin, async (tx) => {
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
    return { room: room.id, part: part.id, bin: bin.id };
  });

before(async () => {
  h = await startSyncHarness();
  const manager = await h.person("Example Source Manager");
  supervisor = await h.person("Example Source Supervisor");
  const worker = await h.person(WORKER);
  const zone = noonZone();
  const site = await h.createSite(
    "Example Sources 1",
    [manager],
    ["Manager"],
    zone,
  );
  const other = await h.createSite(
    "Example Sources 2",
    [manager],
    ["Manager"],
    zone,
  );
  north = site.id;
  south = other.id;
  await noCloseOutRequired(h.pool, north);
  asManager = (await h.signIn(manager)).token;
  asSupervisor = (await h.signIn(supervisor)).token;

  const clock = Date.now();
  const midnight = Math.floor(clock / HOUR) * HOUR - 12 * HOUR;
  const at = (hour: number) => new Date(midnight + hour * HOUR).toISOString();
  const made = await withActor(h.pool, h.admin, async (tx) => {
    const member = (person_id: string, role: string) =>
      createRecord(tx, "site_member", {
        site_id: north,
        person_id,
        roles: [role],
      });
    await member(worker, "Technician");
    const line = await createRecord(tx, "location", {
      site_id: north,
      name: "Example Line",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: north,
      location_id: line.id,
      name: "Example Filler",
    });
    const order = await createRecord<RecordFields & { code: string }>(
      tx,
      "work_order",
      {
        site_id: north,
        asset_id: asset.id,
        code: "WO-1266",
        title: "Example Seal Change",
        status: "approved",
        work_type: "corrective",
        lead_id: worker,
        urgency: "normal",
        priority: 3,
        target_from: at(8),
        finish_by: at(18),
      },
    );
    for (const [from, to] of [
      [2, 4],
      [6, 7],
    ] as const)
      await createRecord(tx, "asset_downtime", {
        site_id: north,
        asset_id: asset.id,
        work_order_id: order.id,
        stopped_at: at(from),
        restarted_at: at(to),
      });
    return {
      supervisor: (await member(supervisor, "Supervisor")).id,
      line: line.id,
      asset: asset.id,
      order: order.id,
      orderCode: order.code,
    };
  });
  supervisorMember = made.supervisor;
  filler = made.asset;
  orderCode = made.orderCode;

  const rated = await createLabourService({ pool: h.appPool }).setRate(
    h.admin,
    north,
    {
      target: { kind: "site_default" },
      rate: "50.00",
      from: dayIn(zone, new Date(clock)),
    },
  );
  assert.ok("rates" in rated, JSON.stringify(rated));
  const { token } = await h.signIn(worker);
  const timed = await call(token, "POST", `work-orders/${made.order}/time`, {
    kind: "manual",
    started_at: at(2),
    ended_at: at(3),
  });
  assert.equal(timed.status, 201, JSON.stringify(timed.body));

  const stock = await addStock(site);
  northPart = stock.part;
  northRoom = stock.room;
  const there = await addStock(other);
  southPart = there.part;
  southRoom = there.room;
  const move = (
    amount: string,
    hour: number,
    fields: Record<string, unknown>,
  ) =>
    withActor(h.pool, worker, (tx) =>
      createRecord(tx, "part_movement", {
        id: randomUUID(),
        site_id: north,
        part_id: stock.part,
        part_bin_id: stock.bin,
        quantity: "1.000",
        unit_cost: "8.0000",
        amount,
        currency: "EUR",
        no_cost: false,
        made_at: at(hour),
        pending: false,
        ...fields,
      }),
    );
  const onJob = {
    work_order_id: made.order,
    asset_id: made.asset,
    location_id: made.line,
  };
  const issue = await move("16.0000", 3, { ...onJob, quantity: "2.000" });
  await move("4.0000", 5, {
    ...onJob,
    issue_id: issue.id,
    quantity: "0.500",
    receipt_unit_cost: "8.0000",
  });
  await move("8.0000", 8, {
    cost_centre: "Example Training",
    reason: "Practice set",
  });
});
after(() => h?.close());

const chartOf = (
  measure: ReportMeasure,
  group: ReportChart["group"] = null,
  filters: Parameters<typeof filterReportChart>[1] = {},
) =>
  filterReportChart(
    groupReportChart(newReportChart(randomUUID(), measure), group),
    filters,
  );
const preview = (charts: readonly ReportChart[]): ReportRunSource => ({
  kind: "definition",
  name: "Sample preview",
  definition: { charts },
});
const saved = (report_id: string): ReportRunSource => ({
  kind: "report",
  report_id,
  view_id: null,
});

const start = (token: string, id: string, source: object, site = north) =>
  call(token, "POST", `sites/${site}/report-runs`, { id, source });
async function runNow(
  token: string,
  source: ReportRunSource,
  site = north,
): Promise<ReportRun & { results: ReportResult[] }> {
  const id = randomUUID();
  const begun = await start(token, id, source, site);
  assert.equal(begun.status, 202, JSON.stringify(begun.body));
  for (let tries = 0; tries < 200; tries += 1) {
    const res = await call(token, "GET", `sites/${site}/report-runs/${id}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const run = parseReportRun(res.body);
    if (run.state !== "running") {
      const { results } = run;
      assert.ok(results, run.state);
      return { ...run, results };
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the run never finished");
}
const totalsOf = (results: readonly ReportResult[]) =>
  results.map((result) => projectReportChart(result).total.value);

async function evidenceOf(
  token: string,
  run: string,
  chart: string,
): Promise<unknown[]> {
  const seen: unknown[] = [];
  let from: number | null = 0;
  while (from !== null) {
    const res = await call(
      token,
      "GET",
      `sites/${north}/report-runs/${run}/evidence?chart=${chart}&from=${from}&limit=1`,
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const page = parseReportEvidencePage(res.body);
    assert.ok(page.rows.length <= 1);
    seen.push(...page.rows);
    from = page.next;
  }
  return seen;
}

it("runs every measure on the site's own records, with whole totals on a cut page", async () => {
  const expected = [
    [chartOf("downtime", "asset"), 3],
    [chartOf("time_to_repair"), 1.5],
    [chartOf("time_between_stops"), null],
    [chartOf("cost_total", "kind"), 70],
    [chartOf("cost_labour"), 50],
    [chartOf("cost_parts", "asset"), 20],
    [chartOf("cost_services"), 0],
    [chartOf("cost_other"), 0],
    [chartOf("cost_total", null, { asset: filler }), 62],
    [chartOf("parts_issued", "part_storeroom"), 3],
    [chartOf("parts_returned"), 0.5],
    [chartOf("parts_net_used", null, { storeroom: northRoom }), 2.5],
  ] as const;
  const run = await runNow(asManager, preview(expected.map(([c]) => c)));
  assert.deepEqual(
    totalsOf(run.results),
    expected.map(([, value]) => value),
  );

  const cut = await call(
    asManager,
    "GET",
    `sites/${north}/report-runs/${run.id}?limit=1`,
  );
  const sent = parseReportRun(cut.body).results ?? [];
  assert.equal(sent.length, run.results.length);
  for (const [i, whole] of run.results.entries()) {
    const short = sent[i];
    assert.ok(short && reportEvidence(short).length <= 1);
    assert.deepEqual(projectReportChart(short), projectReportChart(whole));
    assert.deepEqual(
      await evidenceOf(asManager, run.id, whole.chart.id),
      reportEvidence(whole),
    );
  }
  const between = run.results[2];
  assert.ok(between);
  assert.ok(
    projectReportChart(between).gaps.some(({ kind }) => kind === "left_out"),
    "a gap from before Hum knew the asset",
  );
});

it("gives a shared report's reader their own access to labour, not its owner's", async () => {
  const id = randomUUID();
  const definition = {
    charts: [chartOf("cost_total"), chartOf("cost_labour")],
  };
  const made = await call(asManager, "PUT", `sites/${north}/reports/${id}`, {
    name: "Example shared cost",
    revision: 0,
    definition,
  });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  assert.deepEqual(
    answered(await start(asSupervisor, randomUUID(), saved(id))),
    NOT_FOUND,
  );
  const granted = await call(
    asManager,
    "PUT",
    `sites/${north}/reports/${id}/grants/${supervisor}`,
    { access: "viewer" },
  );
  assert.equal(granted.status, 200, JSON.stringify(granted.body));

  const theirs = await runNow(asSupervisor, saved(id));
  assert.deepEqual(totalsOf(theirs.results), [20, null]);
  const [total, labour] = theirs.results;
  assert.ok(total && labour);
  assert.deepEqual(projectReportChart(total).gaps, [
    { kind: "excludes_labour" },
  ]);
  assert.deepEqual(reportEvidence(labour), []);
  assert.ok(!JSON.stringify(theirs).includes(WORKER));

  const owned = await runNow(asManager, saved(id));
  assert.deepEqual(totalsOf(owned.results), [70, 50]);
});

async function openLabour(labour_cost_open: boolean) {
  const labour = createLabourService({ pool: h.appPool });
  const setting = await labour.categories(h.admin, north);
  assert.ok("version" in setting, JSON.stringify(setting));
  const kept = await labour.saveSetting(h.admin, north, {
    version: setting.version,
    labour_cost_open,
    categories: setting.categories.map((category) => ({
      key: category.key,
      name: category.name,
      multiplier: category.multiplier,
      retired: category.retired_at !== null,
    })),
  });
  assert.ok("setting" in kept, JSON.stringify(kept));
}

it("takes labour out of a finished run once the site closes it", async () => {
  await openLabour(true);
  const chart = chartOf("cost_total", "kind");
  const source = preview([chart]);
  const run = await runNow(asSupervisor, source);
  assert.deepEqual(totalsOf(run.results), [70]);
  assert.ok(JSON.stringify(run).includes(WORKER));

  await openLabour(false);
  const path = `sites/${north}/report-runs/${run.id}`;
  for (const res of [
    await call(asSupervisor, "GET", path),
    await call(asSupervisor, "GET", `${path}?limit=1`),
    await start(asSupervisor, run.id, source),
    await call(asSupervisor, "POST", `${path}/cancel`),
  ]) {
    assert.ok(res.status === 200 || res.status === 202);
    assert.doesNotMatch(JSON.stringify(res.body), /"labour"|Source Worker/);
    assert.deepEqual(totalsOf(parseReportRun(res.body).results ?? []), [20]);
  }
  const rows = await evidenceOf(asSupervisor, run.id, chart.id);
  assert.equal(rows.length, 3);
  assert.doesNotMatch(JSON.stringify(rows), /"labour"|Source Worker/);
  const labour = await call(
    asSupervisor,
    "GET",
    `${path}/evidence?chart=${chart.id}&group=labour`,
  );
  assert.doesNotMatch(JSON.stringify(labour.body), /Source Worker/);
});

const EXPORT_CHANGED = [409, { error: "changed" }];
const exportOf = (charts: readonly ReportChart[], over: object = {}) => ({
  id: randomUUID(),
  format: "detail_csv" as const,
  handoff: "download" as const,
  charts: charts.map(({ id }) => id),
  ...over,
});
/** Makes one file of a finished run and answers with the export's path. */
async function exported(
  token: string,
  run: string,
  charts: readonly ReportChart[],
  over: object = {},
): Promise<string> {
  const asked = exportOf(charts, over);
  const all = `sites/${north}/report-runs/${run}/exports`;
  const begun = await call(token, "POST", all, asked);
  assert.equal(begun.status, 202, JSON.stringify(begun.body));
  const path = `${all}/${asked.id}`;
  for (let tries = 0; tries < 200; tries += 1) {
    const { state } = parseReportExport((await call(token, "GET", path)).body);
    if (state === "ready") return path;
    assert.equal(state, "preparing");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the export never finished");
}
async function fileText(token: string, path: string): Promise<string> {
  const res = await h.app.request(`/api/${path}/file`, {
    headers: h.bearer(token),
  });
  const text = await res.text();
  assert.equal(res.status, 200, text);
  return text;
}

it("exports each source with its own site's records", async () => {
  const charts = [
    chartOf("downtime"),
    chartOf("cost_total"),
    chartOf("parts_issued", null, { storeroom: northRoom }),
  ];
  const run = await runNow(asManager, preview(charts));
  const records = await fileText(
    asManager,
    await exported(asManager, run.id, charts),
  );
  for (const each of [orderCode, WORKER, "Example Seal Kit", "Example Filler"])
    assert.ok(records.includes(each), each);
  const summary = await fileText(
    asManager,
    await exported(asManager, run.id, charts, { format: "summary_csv" }),
  );
  assert.match(summary, /"3","Hours"/);
  assert.match(summary, /"70","EUR"/);
  assert.match(summary, /"3","each"/);
  assert.match(summary, /"Storeroom: Example Stores"/);
});

it("takes back a file with labour in it once the site closes labour", async () => {
  await openLabour(true);
  const charts = [chartOf("cost_total")];
  const run = await runNow(asSupervisor, preview(charts));
  const path = await exported(asSupervisor, run.id, charts);
  assert.ok((await fileText(asSupervisor, path)).includes(WORKER));

  await openLabour(false);
  for (const [method, to] of [
    ["GET", path],
    ["GET", `${path}/file`],
    ["POST", `${path}/cancel`],
  ] as const)
    assert.deepEqual(
      answered(await call(asSupervisor, method, to)),
      EXPORT_CHANGED,
    );
  const again = await exported(asSupervisor, run.id, charts);
  const shown = parseReportExport(
    (await call(asSupervisor, "GET", again)).body,
  );
  assert.equal(shown.record_count, 3);
  assert.ok(!(await fileText(asSupervisor, again)).includes(WORKER));
});

it("fails a file whose labour is closed while it is made", async () => {
  await openLabour(true);
  const charts = [chartOf("cost_total")];
  const run = await runNow(asSupervisor, preview(charts));
  const exports = createReportExports({
    pool: h.appPool,
    fonts: async () => {
      await openLabour(false);
      return nodeLabelFonts();
    },
  });
  const asked = { ...exportOf(charts), format: "pdf" as const };
  const begun = await exports.start(supervisor, north, run.id, asked);
  assert.ok(!("error" in begun));
  await exports.idle();
  const stored = await h.pool.query<{ state: string; content: unknown }>(
    "SELECT state, content FROM report_export WHERE id = $1",
    [asked.id],
  );
  assert.deepEqual(stored.rows, [{ state: "failed", content: null }]);
  assert.deepEqual(await exports.file(supervisor, north, run.id, asked.id), {
    error: "changed",
  });
});

it("holds a past version's cost preview to its reader's labour access and editing rights now", async () => {
  const id = randomUUID();
  const chart = chartOf("cost_total", "kind");
  for (const [revision, charts] of [
    [chart],
    [groupReportChart(chart, null)],
  ].entries()) {
    const kept = await call(asManager, "PUT", `sites/${north}/reports/${id}`, {
      name: "Example past cost",
      revision,
      definition: { charts },
    });
    assert.equal(kept.status, 200, JSON.stringify(kept.body));
  }
  const share = async (access: "viewer" | "editor") => {
    const to = `sites/${north}/reports/${id}/grants/${supervisor}`;
    const res = await call(asManager, "PUT", to, { access });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  await share("editor");
  await openLabour(true);
  const run = await runNow(asSupervisor, {
    kind: "version",
    report_id: id,
    revision: 1,
  });
  assert.equal(run.results[0]?.chart.group, "kind");
  assert.deepEqual(totalsOf(run.results), [70]);
  const file = `${await exported(asSupervisor, run.id, [chart])}/file`;

  await openLabour(false);
  assert.deepEqual(
    answered(await call(asSupervisor, "GET", file)),
    EXPORT_CHANGED,
  );
  const path = `sites/${north}/report-runs/${run.id}`;
  const evidence = `${path}/evidence?chart=${chart.id}`;
  const seen = await call(asSupervisor, "GET", path);
  assert.deepEqual(totalsOf(parseReportRun(seen.body).results ?? []), [20]);
  for (const res of [seen, await call(asSupervisor, "GET", evidence)]) {
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.doesNotMatch(JSON.stringify(res.body), /"labour"|Source Worker/);
  }

  await share("viewer");
  for (const to of [path, evidence, file])
    assert.deepEqual(answered(await call(asSupervisor, "GET", to)), NOT_FOUND);
  await share("editor");
  assert.deepEqual(answered(await call(asSupervisor, "GET", file)), [
    409,
    { error: "run_not_ready" },
  ]);
  const { state, results } = parseReportRun(
    (await call(asSupervisor, "GET", path)).body,
  );
  assert.deepEqual([state, results], ["expired", null]);
  assert.deepEqual(
    answered(await call(asSupervisor, "GET", evidence)),
    NOT_FOUND,
  );
});

/** A cost report of the manager's that the supervisor may view. */
async function sharedCost(): Promise<string> {
  const id = randomUUID();
  const report = `sites/${north}/reports/${id}`;
  const made = await call(asManager, "PUT", report, {
    name: `Example kept cost ${id}`,
    revision: 0,
    definition: {
      charts: [chartOf("cost_total", "kind"), chartOf("cost_labour")],
    },
  });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const granted = await call(
    asManager,
    "PUT",
    `${report}/grants/${supervisor}`,
    { access: "viewer" },
  );
  assert.equal(granted.status, 200, JSON.stringify(granted.body));
  return id;
}
/** Keeps a finished run and answers with the snapshot's path. */
async function captured(token: string, run_id: string): Promise<string> {
  const path = `sites/${north}/report-snapshots/${randomUUID()}`;
  const made = await call(token, "PUT", path, { name: "Example kept", run_id });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  return path;
}
async function snapshotTotals(token: string, path: string) {
  const res = await call(token, "GET", path);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return totalsOf(parseReportSnapshot(res.body).content?.results ?? []);
}

it("shows a snapshot's labour only to readers who may see labour now", async () => {
  const run = await runNow(asManager, saved(await sharedCost()));
  const path = await captured(asManager, run.id);
  const named = await call(asManager, "PUT", `${path}/readers/${supervisor}`);
  assert.equal(named.status, 200, JSON.stringify(named.body));
  const evidence = `${path}/evidence?chart=${run.results[0]?.chart.id}`;
  for (const open of [true, false]) {
    await openLabour(open);
    assert.deepEqual(await snapshotTotals(asManager, path), [70, 50]);
    assert.deepEqual(
      await snapshotTotals(asSupervisor, path),
      open ? [70, 50] : [20, null],
    );
    for (const to of [
      path,
      `${path}?limit=1`,
      evidence,
      `${evidence}&group=labour`,
    ]) {
      const res = await call(asSupervisor, "GET", to);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(
        /"labour"|Source Worker/.test(JSON.stringify(res.body)),
        open,
        to,
      );
    }
  }
});

it("captures no labour its captor may not see, and opening labour later adds none", async () => {
  const report = await sharedCost();
  await openLabour(true);
  const run = await runNow(asSupervisor, saved(report));
  assert.deepEqual(totalsOf(run.results), [70, 50]);

  await openLabour(false);
  const path = await captured(asSupervisor, run.id);
  const before = await call(asSupervisor, "GET", path);
  await openLabour(true);
  const after = await call(asSupervisor, "GET", path);
  await openLabour(false);
  assert.deepEqual(after, before);
  assert.deepEqual(
    totalsOf(parseReportSnapshot(after.body).content?.results ?? []),
    [20, null],
  );
  assert.ok(!JSON.stringify(after.body).includes(WORKER));
});

it("refuses another site's part or storeroom the way it refuses an unknown one", async () => {
  for (const filters of [
    { part: southPart },
    { storeroom: southRoom },
    { part: randomUUID() },
    { storeroom: randomUUID() },
  ]) {
    const charts = [chartOf("parts_issued", null, filters)];
    assert.deepEqual(
      answered(await start(asManager, randomUUID(), preview(charts))),
      NOT_HERE,
    );
    const kept = await call(
      asManager,
      "PUT",
      `sites/${north}/reports/${randomUUID()}`,
      { name: "Example foreign", revision: 0, definition: { charts } },
    );
    assert.deepEqual(answered(kept), NOT_HERE);
  }
});

it("reuses a parts template at another site only with that site's records", async () => {
  const id = randomUUID();
  const template = reportTemplateOf(
    {
      charts: [
        chartOf("parts_issued", null, {
          part: northPart,
          storeroom: northRoom,
        }),
      ],
    },
    randomUUID,
  );
  const kept = await call(
    asManager,
    "PUT",
    `sites/${north}/report-templates/${id}`,
    { name: "Example part use", revision: 0, definition: template },
  );
  assert.equal(kept.status, 200, JSON.stringify(kept.body));
  const listed = await call(
    asManager,
    "GET",
    `sites/${south}/report-templates`,
  );
  const found = parseSavedReportTemplates(listed.body).find(
    (each) => each.id === id,
  );
  assert.ok(found);
  const filled = (records: Record<string, string>): ReportDefinition => {
    const made = reportFromTemplate(
      found.definition,
      found.definition.choose.map((choice) => ({
        ...choice,
        id: records[choice.field] ?? null,
      })),
      randomUUID,
    );
    assert.ok("definition" in made);
    return made.definition;
  };
  const wrong = filled({ part: northPart, storeroom: southRoom });
  assert.deepEqual(
    answered(
      await start(asManager, randomUUID(), preview(wrong.charts), south),
    ),
    NOT_HERE,
  );
  const right = filled({ part: southPart, storeroom: southRoom });
  const run = await runNow(asManager, preview(right.charts), south);
  assert.deepEqual(totalsOf(run.results), [0]);
});

it("says dates aren't reached instead of showing zero", async () => {
  const day = "2999-01-01";
  const dates = { kind: "fixed", from: day, to: day } as const;
  const charts = (["downtime", "cost_total", "parts_issued"] as const).map(
    (measure) => ({ ...chartOf(measure), dates }),
  );
  const id = randomUUID();
  const source = {
    kind: "definition",
    name: "Example dates ahead",
    definition: { charts },
  };
  assert.equal((await start(asManager, id, source)).status, 202);
  let run: ReportRun;
  do {
    await new Promise((resolve) => setTimeout(resolve, 10));
    const res = await call(
      asManager,
      "GET",
      `sites/${north}/report-runs/${id}`,
    );
    run = parseReportRun(res.body);
  } while (run.state === "running");
  assert.deepEqual(
    run.results?.map(
      (result) => result.source === "unavailable" && result.reason,
    ),
    ["dates_not_reached", "dates_not_reached", "dates_not_reached"],
  );
});

it("shows nothing of any source once the reader loses the site", async () => {
  const charts = [
    chartOf("downtime"),
    chartOf("cost_total"),
    chartOf("parts_issued"),
  ];
  const run = await runNow(asSupervisor, preview(charts));
  assert.deepEqual(totalsOf(run.results), [3, 20, 3]);
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", supervisorMember, { roles: ["Requester"] }),
  );
  const path = `sites/${north}/report-runs/${run.id}`;
  for (const res of [
    await call(asSupervisor, "GET", path),
    ...(await Promise.all(
      charts.map((chart) =>
        call(asSupervisor, "GET", `${path}/evidence?chart=${chart.id}`),
      ),
    )),
    await start(asSupervisor, randomUUID(), preview(charts)),
  ])
    assert.deepEqual(answered(res), NOT_FOUND);
});
