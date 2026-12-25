import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import {
  filterReportChart,
  groupReportChart,
  isReportBacklogChart,
  newReportChart,
  newReportChartOptions,
  parseReportEvidencePage,
  parseReportRun,
  parseReportSnapshot,
  parseReportSnapshotReaders,
  parseReportSnapshots,
  parseSavedReport,
  parseSavedReportDraft,
  projectReportChart,
  type ReportBacklogChart,
  type ReportComplianceChart,
  type ReportDefinition,
  type ReportResult,
  reportResultTarget,
} from "@hum/session";
import { createReportSnapshotsService } from "../src/report-snapshots.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let north = "";
let south = "";
let filler = "";
const people = { owner: "", reader: "", other: "" };
const tokens = { owner: "", reader: "", other: "", admin: "" };
type Who = keyof typeof tokens;

before(async () => {
  h = await startSyncHarness();
  people.owner = await h.person("Sample Owner");
  people.reader = await h.person("Sample Reader");
  people.other = await h.person("Sample Colleague");
  const all = Object.values(people);
  north = (await h.createSite("Example Bottling 1", all)).id;
  south = (await h.createSite("Example Bottling 2", all)).id;
  for (const who of ["owner", "reader", "other"] as const)
    tokens[who] = (await h.signIn(people[who])).token;
  tokens.admin = (await h.signIn(h.admin)).token;
  filler = await asAdmin(async (tx) => {
    const line = await createRecord(tx, "location", {
      site_id: north,
      name: "Line 3",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: north,
      location_id: line.id,
      name: "Filler F-1",
    });
    return asset.id;
  });
  await addOrder();
  await addOrder();
});
after(() => h?.close());

const asAdmin = <T>(use: (tx: ActorTx) => Promise<T>) =>
  withActor(h.appPool, h.admin, use);

const addOrder = () =>
  asAdmin((tx) =>
    createRecord(tx, "work_order", {
      id: randomUUID(),
      site_id: north,
      asset_id: filler,
      title: "Sample work",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2026-12-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
      labour_hours_override: 2,
    }),
  );

async function call(
  who: Who,
  method: string,
  rest: string,
  body?: unknown,
  site = north,
) {
  const res = await h.app.request(`/api/sites/${site}/${rest}`, {
    method,
    headers: { ...h.bearer(tokens[who]), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  return { status: res.status, body: await res.json() };
}
const answers = (
  res: { status: number; body: unknown },
  status: number,
  error: string,
) => assert.deepEqual([res.status, res.body], [status, { error }]);

const setTarget = async (target_percent: number) =>
  assert.equal(
    (await call("admin", "PUT", "pm-compliance-target", { target_percent }))
      .status,
    200,
  );

function definitionOf(asset: string | null): ReportDefinition {
  const chart = newReportChart(randomUUID(), "backlog_count");
  assert.ok(chart.measure === "backlog_count");
  return {
    charts: [
      { ...chart, filters: { ...chart.filters, asset } },
      newReportChart(randomUUID(), "pm_compliance"),
    ],
  };
}

async function newReport(definition = definitionOf(filler)) {
  const id = randomUUID();
  const body = { name: `Report ${id}`, revision: 0, definition };
  const made = await call("owner", "PUT", `reports/${id}`, body);
  assert.equal(made.status, 200, JSON.stringify(made.body));
  return { ...parseSavedReport(made.body), definition };
}
const share = async (
  report: string,
  person = people.reader,
  access: "viewer" | "editor" = "viewer",
) =>
  assert.equal(
    (
      await call("owner", "PUT", `reports/${report}/grants/${person}`, {
        access,
      })
    ).status,
    200,
  );
const unshare = async (report: string, person = people.reader) =>
  assert.equal(
    (await call("owner", "DELETE", `reports/${report}/grants/${person}`))
      .status,
    200,
  );

const ofReport = (report_id: string) => ({
  kind: "report",
  report_id,
  view_id: null,
});
async function finishedRun(who: Who, source: object) {
  const id = randomUUID();
  const started = await call(who, "POST", "report-runs", { id, source });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  for (let tries = 0; tries < 200; tries += 1) {
    const res = await call(who, "GET", `report-runs/${id}`);
    const run = parseReportRun(res.body);
    if (run.state !== "running") {
      assert.equal(run.state, "ready");
      return run;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the run never finished");
}

const capture = (
  who: Who,
  run_id: string,
  id: string = randomUUID(),
  name = "Before the shutdown",
) => call(who, "PUT", `report-snapshots/${id}`, { name, run_id });
async function captured(report: string, who: Who = "owner") {
  const run = await finishedRun(who, ofReport(report));
  const made = await capture(who, run.id);
  assert.equal(made.status, 200, JSON.stringify(made.body));
  return { run, snapshot: parseReportSnapshot(made.body) };
}
const open = (who: Who, id: string, site = north) =>
  call(who, "GET", `report-snapshots/${id}`, undefined, site);
const listed = async (who: Who, report: string) => {
  const res = await call(who, "GET", `reports/${report}/snapshots`);
  return parseReportSnapshots(res.body).map(({ id }) => id);
};
const name = (snapshot: string, person: string, who: Who = "owner") =>
  call(who, "PUT", `report-snapshots/${snapshot}/readers/${person}`);
const unname = (snapshot: string, person: string) =>
  call("owner", "DELETE", `report-snapshots/${snapshot}/readers/${person}`);

const seen = (results: ReportResult[] | null | undefined) =>
  results?.map((result) => ({
    filters: result.chart.filters,
    value: projectReportChart(result).total.value,
    formula: projectReportChart(result).calculation,
    target: reportResultTarget(result),
  }));

it("freezes values, filters, formulas and targets while the live report moves on", async () => {
  await setTarget(90);
  const report = await newReport();
  const { run, snapshot } = await captured(report.id);
  assert.deepEqual(snapshot.content, {
    definition: report.definition,
    results: run.results,
  });
  assert.equal(snapshot.prepared_at, run.finished_at);
  const [count, compliance] = seen(snapshot.content?.results) ?? [];
  assert.equal(count?.value, 2);
  assert.deepEqual(count?.filters, report.definition.charts[0]?.filters);
  assert.ok(count?.formula);
  assert.deepEqual(compliance?.target, { percent: 90, state: "no_data" });

  await addOrder();
  await setTarget(50);
  await asAdmin((tx) =>
    updateRecord(tx, "asset", filler, { name: "Filler renamed" }),
  );
  const changed = await call("owner", "PUT", `reports/${report.id}`, {
    name: "Live and changed",
    revision: 1,
    definition: {
      charts: report.definition.charts.map((chart) => ({
        ...chart,
        title: "Changed",
      })),
    },
  });
  assert.equal(changed.status, 200);

  const live = await finishedRun("owner", ofReport(report.id));
  const [liveCount, liveCompliance] = seen(live.results) ?? [];
  assert.equal(liveCount?.value, 3);
  assert.equal(liveCompliance?.target?.percent, 50);
  assert.match(JSON.stringify(live.results), /Filler renamed/);

  const again = parseReportSnapshot((await open("owner", snapshot.id)).body);
  assert.deepEqual(again, snapshot);
  assert.match(JSON.stringify(again), /Filler F-1/);
});

const sumOf = (field: string) => ({
  kind: "sum" as const,
  of: { kind: "field" as const, field },
  where: null,
});

it("freezes a chart's options, pivot, formula and comparison", async () => {
  const count = newReportChart(randomUUID(), "backlog_count");
  const rate = newReportChart(randomUUID(), "pm_compliance");
  assert.ok(isReportBacklogChart(count) && rate.measure === "pm_compliance");
  const pivoted: ReportBacklogChart = {
    ...count,
    pivot: {
      rows: ["asset"],
      columns: [],
      measures: ["backlog_count"],
      sort: null,
      limit: null,
    },
  };
  const compared: ReportComplianceChart = {
    ...rate,
    dates: { kind: "days", days: 7 },
    options: newReportChartOptions(rate, "gauge"),
    calculation: {
      name: "On-time rate",
      description: null,
      formula: {
        expression: {
          kind: "percentage",
          left: sumOf("on_time"),
          right: sumOf("due"),
        },
        classes: null,
        formats: [],
      },
      comparison: { kind: "matched_elapsed" },
    },
  };
  const report = await newReport({ charts: [pivoted, compared] });
  const { run, snapshot } = await captured(report.id);
  assert.deepEqual(snapshot.content, {
    definition: report.definition,
    results: run.results,
  });
  const kept = snapshot.content?.results[1];
  assert.ok(kept?.source === "pm_compliance" && kept.comparison);

  const changed = await call("owner", "PUT", `reports/${report.id}`, {
    name: "Without its details",
    revision: 1,
    definition: { charts: [count, rate] },
  });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  const again = await open("owner", snapshot.id);
  assert.deepEqual(parseReportSnapshot(again.body), snapshot);

  const cut = await call(
    "owner",
    "GET",
    `report-snapshots/${snapshot.id}?limit=1`,
  );
  const cutRun = await call("owner", "GET", `report-runs/${run.id}?limit=1`);
  const { content } = parseReportSnapshot(cut.body);
  const first = content?.results[0];
  assert.ok(first?.source === "backlog" && first.page?.details);
  assert.deepEqual(content?.results, parseReportRun(cutRun.body).results);
});

it("sends its evidence in bounded pages with whole figures", async () => {
  const report = await newReport();
  const { run, snapshot } = await captured(report.id);
  const whole = run.results?.[0];
  assert.ok(whole?.source === "backlog");
  const every = whole.backlog.orders.map((order) => order.id);
  assert.ok(every.length > 1);
  const at = `report-snapshots/${snapshot.id}`;
  const cut = await call("owner", "GET", `${at}?limit=1`);
  const first = parseReportSnapshot(cut.body).content?.results[0];
  assert.ok(first?.source === "backlog");
  assert.equal(first.backlog.orders.length, 1);
  assert.equal(projectReportChart(first).total.value, every.length);

  const rows: string[] = [];
  let from: number | null = 0;
  while (from !== null) {
    const res = await call(
      "owner",
      "GET",
      `${at}/evidence?chart=${whole.chart.id}&from=${from}&limit=1`,
    );
    const page = parseReportEvidencePage(res.body);
    assert.ok(page.source === "backlog");
    rows.push(...page.rows.map((order) => order.id));
    from = page.next;
  }
  assert.deepEqual(rows, every);
  const nowhere = `${at}/evidence?chart=${randomUUID()}`;
  answers(await call("owner", "GET", nowhere), 404, "not_found");
  assert.equal((await call("owner", "GET", `${at}?limit=0`)).status, 400);
});

it("opens to nobody but its captor and the readers they name", async () => {
  const report = await newReport();
  await share(report.id);
  await share(report.id, people.other);
  const { snapshot } = await captured(report.id);
  for (const who of ["reader", "other", "admin"] as const)
    answers(await open(who, snapshot.id), 404, "not_found");
  assert.deepEqual(await listed("reader", report.id), []);

  const readers = [{ person_id: people.reader, name: "Sample Reader" }];
  for (let twice = 0; twice < 2; twice += 1) {
    const res = await name(snapshot.id, people.reader);
    assert.deepEqual(parseReportSnapshotReaders(res.body), readers);
  }
  const shown = parseReportSnapshot((await open("reader", snapshot.id)).body);
  assert.deepEqual(shown, { ...snapshot, mine: false });
  assert.deepEqual(await listed("reader", report.id), [snapshot.id]);
  answers(await open("other", snapshot.id), 404, "not_found");
  answers(await open("reader", snapshot.id, south), 404, "not_found");
  answers(
    await name(snapshot.id, people.other, "reader"),
    403,
    "access_refused",
  );
  answers(
    await call("reader", "GET", `report-snapshots/${snapshot.id}/readers`),
    403,
    "access_refused",
  );

  const none = await unname(snapshot.id, people.reader);
  assert.deepEqual(parseReportSnapshotReaders(none.body), []);
  answers(await open("reader", snapshot.id), 404, "not_found");
});

it("keeps a reader's own capture from the report's owner", async () => {
  const report = await newReport();
  await share(report.id);
  const { snapshot } = await captured(report.id, "reader");
  answers(await open("owner", snapshot.id), 404, "not_found");
  assert.deepEqual(await listed("owner", report.id), []);
  await unshare(report.id);
  answers(await open("reader", snapshot.id), 404, "not_found");
});

it("names only people who can open the report now", async () => {
  const report = await newReport();
  const { snapshot } = await captured(report.id);
  for (const person of [people.reader, people.owner, h.admin, randomUUID()])
    answers(await name(snapshot.id, person), 409, "person_not_here");
});

it("withholds everything once a reader loses the report or the site", async () => {
  const report = await newReport();
  await share(report.id);
  const { snapshot } = await captured(report.id);
  assert.equal((await name(snapshot.id, people.reader)).status, 200);
  const chart = report.definition.charts[0]?.id;
  const cutOff = async () => {
    for (const rest of [
      `report-snapshots/${snapshot.id}`,
      `report-snapshots/${snapshot.id}/evidence?chart=${chart}`,
      `report-snapshots/${snapshot.id}/readers`,
      `reports/${report.id}/snapshots`,
    ])
      answers(await call("reader", "GET", rest), 404, "not_found");
  };

  assert.equal((await open("reader", snapshot.id)).status, 200);
  await unshare(report.id);
  await cutOff();
  await share(report.id);
  assert.equal((await open("reader", snapshot.id)).status, 200);

  const member = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [north, people.reader],
  );
  const setRoles = (roles: string[]) =>
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member.rows[0]?.id ?? "", { roles }),
    );
  await setRoles(["Requester"]);
  await cutOff();
  await setRoles(["Viewer"]);
});

it("withholds content it can't show safely, without naming a value", async () => {
  const report = await newReport();
  const { run } = await captured(report.id);
  const [chart] = report.definition.charts;
  const id = randomUUID();
  await withActor(h.appPool, people.owner, (tx) =>
    createRecord(tx, "report_snapshot", {
      id,
      site_id: north,
      person_id: people.owner,
      report_id: report.id,
      run_id: run.id,
      name: "Older measure",
      prepared_at: new Date(),
      definition: JSON.stringify({
        charts: [{ ...chart, measure: "labour_cost" }],
      }),
      results: JSON.stringify([{ source: "labour_cost", secret: "$4321" }]),
    }),
  );
  const res = await open("owner", id);
  assert.equal(res.status, 200);
  assert.equal(parseReportSnapshot(res.body).content, null);
  assert.doesNotMatch(JSON.stringify(res.body), /\$4321|labour_cost/);
  answers(
    await call(
      "owner",
      "GET",
      `report-snapshots/${id}/evidence?chart=${chart?.id}`,
    ),
    404,
    "not_found",
  );
});

it("captures only the person's own finished run of a saved report", async () => {
  const report = await newReport();
  await share(report.id);
  const run = await finishedRun("owner", ofReport(report.id));
  answers(await capture("reader", run.id), 404, "not_found");
  answers(await capture("owner", randomUUID()), 404, "not_found");
  const unsaved = await finishedRun("owner", {
    kind: "definition",
    name: "Preview",
    definition: report.definition,
  });
  answers(await capture("owner", unsaved.id), 409, "nothing_to_capture");

  const id = randomUUID();
  const made = await capture("owner", run.id, id);
  const later = createReportSnapshotsService({
    pool: h.appPool,
    now: () => Date.now() + 365 * 24 * 60 * 60 * 1000,
  });
  const asked = { name: "Before the shutdown", run_id: run.id };
  assert.deepEqual(
    await later.capture(people.owner, north, id, asked),
    parseReportSnapshot(made.body),
  );
  assert.deepEqual(
    await later.capture(people.owner, north, randomUUID(), asked),
    { error: "nothing_to_capture" },
  );
  answers(await capture("owner", run.id, id, "Another name"), 409, "changed");
  const theirs = await finishedRun("reader", ofReport(report.id));
  answers(await capture("reader", theirs.id, id), 404, "not_found");
});

it("captures what was published, never an editor's draft preview", async () => {
  const report = await newReport();
  await share(report.id, people.other, "editor");
  await share(report.id);
  const saved = await call("other", "PUT", `report-drafts/${randomUUID()}`, {
    report_id: report.id,
    base: 1,
    revision: 0,
    name: report.name,
    definition: {
      charts: report.definition.charts.map((chart) => ({
        ...chart,
        title: "Unpublished idea",
      })),
    },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const draft = parseSavedReportDraft(saved.body);
  const preview = await finishedRun("other", {
    kind: "draft",
    draft_id: draft.id,
  });
  assert.equal(preview.report_id, report.id);
  assert.match(JSON.stringify(preview.results), /Unpublished idea/);

  const refused = async () => {
    const id = randomUUID();
    const res = await capture("other", preview.id, id);
    answers(res, 409, "nothing_to_capture");
    answers(await name(id, people.reader, "other"), 404, "not_found");
    answers(await open("reader", id), 404, "not_found");
  };
  await refused();
  await assert.rejects(
    withActor(h.appPool, people.other, (tx) =>
      createRecord(tx, "report_snapshot", {
        id: randomUUID(),
        site_id: north,
        person_id: people.other,
        report_id: report.id,
        run_id: preview.id,
        name: "Around the service",
        prepared_at: new Date(),
        definition: "{}",
        results: "[]",
      }),
    ),
    /report_snapshot_unpublished/,
  );
  assert.deepEqual(await listed("other", report.id), []);

  const { snapshot } = await captured(report.id, "other");
  assert.equal((await name(snapshot.id, people.reader, "other")).status, 200);
  const shown = await open("reader", snapshot.id);
  assert.equal(shown.status, 200);
  assert.doesNotMatch(JSON.stringify(shown.body), /Unpublished idea/);

  const published = await call(
    "other",
    "POST",
    `report-drafts/${draft.id}/publish`,
    { revision: draft.revision },
  );
  assert.equal(published.status, 200, JSON.stringify(published.body));
  await refused();
  const next = await captured(report.id, "other");
  assert.match(JSON.stringify(next.snapshot.content), /Unpublished idea/);

  const past = await finishedRun("other", {
    kind: "version",
    report_id: report.id,
    revision: 1,
  });
  answers(await capture("other", past.id), 409, "nothing_to_capture");
});

it("captures a published report through the person's own view", async () => {
  const report = await newReport();
  await share(report.id);
  const view = randomUUID();
  const [chart] = report.definition.charts;
  assert.ok(chart?.measure === "backlog_count");
  const { id, measure, filters, dates, sort, columns } = chart;
  const saved = await call(
    "reader",
    "PUT",
    `reports/${report.id}/views/${view}`,
    {
      name: "Whole site",
      revision: 0,
      definition: {
        charts: [
          {
            id,
            measure,
            filters: { ...filters, asset: null },
            dates,
            sort,
            columns,
          },
        ],
      },
    },
  );
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const run = await finishedRun("reader", {
    ...ofReport(report.id),
    view_id: view,
  });
  const made = await capture("reader", run.id);
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const { content } = parseReportSnapshot(made.body);
  assert.deepEqual(content?.results, run.results);
});

it("sends the site's target with whole-site PM charts only", async () => {
  await setTarget(87);
  const pm = () => newReportChart(randomUUID(), "pm_compliance");
  const report = await newReport({
    charts: [
      pm(),
      groupReportChart(pm(), "asset"),
      filterReportChart(pm(), { asset: filler }),
      filterReportChart(pm(), { crew: "none" }),
    ],
  });
  await share(report.id);
  const { run, snapshot } = await captured(report.id);
  assert.equal((await name(snapshot.id, people.reader)).status, 200);

  const sentence = "Target: at least 87%.";
  const targets = (results: ReportResult[] | null | undefined) =>
    results?.map((result) => {
      assert.ok(result.source === "pm_compliance");
      const { target, definition } = result.compliance;
      return [target, definition.target];
    });
  const expected = [
    [87, sentence],
    [87, sentence],
    [undefined, null],
    [undefined, null],
  ];
  const live = await call("owner", "GET", `report-runs/${run.id}`);
  assert.deepEqual(targets(parseReportRun(live.body).results), expected);
  const kept = await open("reader", snapshot.id);
  const { content } = parseReportSnapshot(kept.body);
  assert.deepEqual(targets(content?.results), expected);
  for (const { body } of [live, kept])
    assert.equal(JSON.stringify(body).split(sentence).length - 1, 2);
  assert.deepEqual(
    content?.results.map((result) => reportResultTarget(result)?.percent),
    [87, 87, undefined, undefined],
  );
});

it("makes one snapshot when a capture is sent twice at once", async () => {
  const report = await newReport();
  const run = await finishedRun("owner", ofReport(report.id));
  const id = randomUUID();
  const both = await Promise.all([
    capture("owner", run.id, id),
    capture("owner", run.id, id),
  ]);
  assert.deepEqual(
    both.map(({ status }) => status),
    [200, 200],
  );
  assert.deepEqual(both[0].body, both[1].body);
  assert.deepEqual(await listed("owner", report.id), [id]);
});

it("has the database keep a snapshot unchanged and its readers its captor's", async () => {
  const report = await newReport();
  await share(report.id);
  const { run, snapshot } = await captured(report.id);
  for (const sql of [
    "UPDATE report_snapshot SET results = '[]' WHERE id = $1",
    "DELETE FROM report_snapshot WHERE id = $1",
  ])
    await assert.rejects(
      withActor(h.pool, people.owner, (tx) =>
        tx.client.query(sql, [snapshot.id]),
      ),
      /report_snapshot is add-only/,
    );
  await assert.rejects(
    withActor(h.appPool, people.reader, (tx) =>
      createRecord(tx, "report_snapshot", {
        id: randomUUID(),
        site_id: north,
        person_id: people.owner,
        report_id: report.id,
        run_id: run.id,
        name: "Not theirs",
        prepared_at: new Date(),
        definition: "{}",
        results: "[]",
      }),
    ),
    /report_not_owner/,
  );
  const reader = (person_id: string, site_id = north) => ({
    site_id,
    snapshot_id: snapshot.id,
    person_id,
  });
  const add = (actor: string, row: object) =>
    withActor(h.appPool, actor, (tx) =>
      createRecord(tx, "report_snapshot_reader", { ...row }),
    );
  await assert.rejects(
    add(people.reader, reader(people.reader)),
    /report_not_owner/,
  );
  await assert.rejects(
    add(people.owner, reader(people.owner)),
    /report_owner_granted/,
  );
  await assert.rejects(
    add(people.owner, reader(people.reader, south)),
    /report_snapshot_reader_snapshot/,
  );
  await add(people.owner, reader(people.reader));
  assert.equal((await open("reader", snapshot.id)).status, 200);
});
