import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import {
  groupReportChart,
  newReportChart,
  parseReportGrants,
  parseReportRun,
  parseSavedReport,
  parseSavedReportDraft,
  parseSavedReportDrafts,
  parseSavedReports,
  parseSavedReportViews,
  type ReportDefinition,
  type ReportRunSource,
} from "@hum/session";
import { createBacklogService } from "../src/backlog.ts";
import { createNotificationsService } from "../src/notification-inbox.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { createPmComplianceService } from "../src/pm-compliance.ts";
import { createReportRuns } from "../src/report-runs.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let north = "";
let south = "";
const people = { owner: "", reader: "", outsider: "" };
const tokens = { owner: "", reader: "", admin: "" };

before(async () => {
  h = await startSyncHarness();
  people.owner = await h.person("Sample Owner");
  people.reader = await h.person("Sample Reader");
  people.outsider = await h.person("Sample Outsider");
  north = (
    await h.createSite("Example Bottling 1", [people.owner, people.reader])
  ).id;
  south = (await h.createSite("Example Bottling 2", [people.outsider])).id;
  tokens.owner = (await h.signIn(people.owner)).token;
  tokens.reader = (await h.signIn(people.reader)).token;
  tokens.admin = (await h.signIn(h.admin)).token;
});
after(() => h?.close());

type Who = keyof typeof tokens;

async function call(who: Who, method: string, rest: string, body?: unknown) {
  const res = await h.app.request(`/api/sites/${north}/${rest}`, {
    method,
    headers: { ...h.bearer(tokens[who]), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const oneChart = (): ReportDefinition => ({
  charts: [newReportChart(randomUUID(), "backlog_count")],
});
const byPriority = ({ charts }: ReportDefinition): ReportDefinition => ({
  charts: charts.map((chart) => groupReportChart(chart, "priority")),
});

async function newReport() {
  const id = randomUUID();
  const name = `Report ${id}`;
  const definition = oneChart();
  const made = await call("owner", "PUT", `reports/${id}`, {
    name,
    revision: 0,
    definition,
  });
  assert.equal(made.status, 200);
  assert.equal(parseSavedReport(made.body).access, "owner");
  return { id, name, definition };
}
type Report = Awaited<ReturnType<typeof newReport>>;

const grantTo = (person: string, id: string, access: string, who: Who) =>
  call(who, "PUT", `reports/${id}/grants/${person}`, { access });
async function share(id: string, access: "viewer" | "editor") {
  const res = await grantTo(people.reader, id, access, "owner");
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return parseReportGrants(res.body);
}
async function revoke(id: string) {
  const res = await call(
    "owner",
    "DELETE",
    `reports/${id}/grants/${people.reader}`,
  );
  assert.equal(res.status, 200);
  assert.deepEqual(parseReportGrants(res.body), []);
}

const saveDraft = (
  who: Who,
  report: Report,
  over: object = {},
  id: string = randomUUID(),
) =>
  call(who, "PUT", `report-drafts/${id}`, {
    report_id: report.id,
    base: 1,
    revision: 0,
    name: report.name,
    definition: byPriority(report.definition),
    ...over,
  });
async function drafted(who: Who, report: Report, over: object = {}) {
  const res = await saveDraft(who, report, over);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return parseSavedReportDraft(res.body);
}
const discard = (who: Who, id: string, revision = 1) =>
  call(who, "DELETE", `report-drafts/${id}?revision=${revision}`);
const publish = (who: Who, id: string, revision = 1) =>
  call(who, "POST", `report-drafts/${id}/publish`, { revision });
const open = (who: Who, id: string) => call(who, "GET", `reports/${id}`);
async function draftsOf(who: Who, report: string) {
  const res = await call(who, "GET", "report-drafts");
  return parseSavedReportDrafts(res.body).filter((d) => d.report_id === report);
}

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
const groupShown = (run: Awaited<ReturnType<typeof finishedRun>>) =>
  run.results?.[0]?.chart.group;

const answers = (
  res: { status: number; body: unknown },
  status: number,
  error: string,
) => assert.deepEqual([res.status, res.body], [status, { error }]);

it("recovers an autosaved draft that only its author sees", async () => {
  const report = await newReport();
  await share(report.id, "viewer");
  const draft = await drafted("owner", report);
  const next = await saveDraft(
    "owner",
    report,
    { name: "Renamed", revision: 1 },
    draft.id,
  );
  assert.equal(parseSavedReportDraft(next.body).revision, 2);

  assert.deepEqual(await draftsOf("owner", report.id), [
    parseSavedReportDraft(next.body),
  ]);
  for (const who of ["reader", "admin"] as const) {
    assert.deepEqual(await draftsOf(who, report.id), []);
    answers(await publish(who, draft.id, 2), 404, "not_found");
    answers(await discard(who, draft.id, 2), 404, "not_found");
  }
  const audited = await h.pool.query<{ name: string; definition: string }>(
    `SELECT after_value ->> 'name' AS name,
       after_value ->> 'definition' AS definition
     FROM audit_entry WHERE table_name = 'report_draft' AND record_id = $1`,
    [draft.id],
  );
  assert.ok(audited.rows.length > 0);
  for (const row of audited.rows)
    assert.deepEqual(row, { name: "[redacted]", definition: "[redacted]" });
});

it("repeats an autosave safely and never overwrites a newer one", async () => {
  const report = await newReport();
  const draft = await drafted("owner", report);
  const repeat = await saveDraft("owner", report, {}, draft.id);
  assert.equal(parseSavedReportDraft(repeat.body).revision, 1);
  answers(
    await saveDraft("owner", report, { name: "Late" }, draft.id),
    409,
    "changed",
  );
  answers(await saveDraft("owner", report), 409, "changed");
  const ahead = await saveDraft("owner", await newReport(), { base: 2 });
  answers(ahead, 409, "changed");

  assert.equal((await discard("owner", draft.id)).status, 204);
  assert.equal((await discard("owner", draft.id)).status, 204);
  assert.deepEqual(await draftsOf("owner", report.id), []);
  answers(
    await saveDraft("owner", report, { revision: 1 }, draft.id),
    404,
    "not_found",
  );
});

it("never discards a draft revision the person hasn't seen", async () => {
  const report = await newReport();
  const draft = await drafted("owner", report);
  const over = { name: "Saved elsewhere", revision: 1 };
  const elsewhere = await saveDraft("owner", report, over, draft.id);
  const newer = parseSavedReportDraft(elsewhere.body);
  answers(await discard("owner", draft.id, 1), 409, "changed");
  answers(await discard("owner", draft.id, 3), 409, "changed");
  assert.deepEqual(await draftsOf("owner", report.id), [newer]);

  for (const query of ["", "?revision=", "?revision=0", "?revision=two"]) {
    const res = await call(
      "owner",
      "DELETE",
      `report-drafts/${draft.id}${query}`,
    );
    assert.deepEqual(
      [res.status, res.body],
      [400, { error: "bad_request", field: "revision" }],
    );
  }
  assert.deepEqual(await draftsOf("owner", report.id), [newer]);
  assert.equal((await discard("owner", draft.id, 2)).status, 204);
  assert.deepEqual(await draftsOf("owner", report.id), []);
});

it("lets one of a save and a discard of the same revision win", async () => {
  const report = await newReport();
  const draft = await drafted("owner", report);
  const [saved, gone] = await Promise.all([
    saveDraft("owner", report, { name: "Racing", revision: 1 }, draft.id),
    discard("owner", draft.id, 1),
  ]);
  const left = await draftsOf("owner", report.id);
  if (saved.status === 200) {
    answers(gone, 409, "changed");
    assert.deepEqual(left, [parseSavedReportDraft(saved.body)]);
  } else {
    answers(saved, 404, "not_found");
    assert.equal(gone.status, 204);
    assert.deepEqual(left, []);
  }
});

it("shows viewers the prior version until it is published", async () => {
  const report = await newReport();
  await share(report.id, "viewer");
  const source = { kind: "report", report_id: report.id, view_id: null };
  const draft = await drafted("owner", report, { name: "By priority" });

  const prior = parseSavedReport((await open("reader", report.id)).body);
  assert.deepEqual(prior, { ...report, revision: 1, access: "viewer" });
  assert.equal(groupShown(await finishedRun("reader", source)), null);
  const preview = await finishedRun("owner", {
    kind: "draft",
    draft_id: draft.id,
  });
  assert.equal(groupShown(preview), "priority");
  assert.equal(preview.report_id, report.id);

  const published = await publish("owner", draft.id);
  assert.equal(published.status, 200);
  const now = parseSavedReport((await open("reader", report.id)).body);
  assert.deepEqual(now, {
    id: report.id,
    revision: 2,
    name: "By priority",
    definition: byPriority(report.definition),
    access: "viewer",
  });
  assert.equal(now.definition.charts[0]?.id, report.definition.charts[0]?.id);
  assert.equal(groupShown(await finishedRun("reader", source)), "priority");

  assert.deepEqual((await publish("owner", draft.id)).body, published.body);
  assert.deepEqual(await draftsOf("owner", report.id), []);
  answers(
    await saveDraft("owner", report, { revision: 1 }, draft.id),
    404,
    "not_found",
  );
});

it("changes a shared report only by publishing a draft", async () => {
  const report = await newReport();
  const direct = (revision: number, name: string) =>
    call("owner", "PUT", `reports/${report.id}`, {
      name,
      revision,
      definition: report.definition,
    });
  assert.equal((await direct(1, `Private ${report.id}`)).status, 200);
  await share(report.id, "viewer");
  answers(await direct(2, `Shared ${report.id}`), 409, "publish_draft");
  await revoke(report.id);
  assert.equal((await direct(2, `Again ${report.id}`)).status, 200);
});

it("recovers a report that was never saved, and publishes it to its author alone", async () => {
  const report = {
    id: randomUUID(),
    name: `New ${randomUUID()}`,
    definition: oneChart(),
  };
  const draft = await drafted("reader", report, { base: 0 });
  assert.equal((await draftsOf("reader", report.id)).length, 1);
  answers(await open("reader", report.id), 404, "not_found");
  const preview = await finishedRun("reader", {
    kind: "draft",
    draft_id: draft.id,
  });
  assert.equal(preview.report_id, null);

  const made = await publish("reader", draft.id);
  assert.partialDeepStrictEqual(parseSavedReport(made.body), {
    id: report.id,
    revision: 1,
    access: "owner",
  });
  answers(await open("owner", report.id), 404, "not_found");
  answers(await open("admin", report.id), 404, "not_found");
});

it("lets an editor publish content, but not rename or share", async () => {
  const report = await newReport();
  await share(report.id, "editor");
  const named = await drafted("reader", report, { name: "Taken over" });
  answers(await publish("reader", named.id), 403, "access_refused");
  const kept = await saveDraft("reader", report, { revision: 1 }, named.id);
  const { revision } = parseSavedReportDraft(kept.body);
  const published = await publish("reader", named.id, revision);
  assert.partialDeepStrictEqual(parseSavedReport(published.body), {
    revision: 2,
    access: "editor",
  });
  assert.equal(
    parseSavedReport((await open("owner", report.id)).body).revision,
    2,
  );

  answers(
    await grantTo(h.admin, report.id, "viewer", "reader"),
    403,
    "access_refused",
  );
  answers(
    await call("reader", "GET", `reports/${report.id}/grants`),
    403,
    "access_refused",
  );
  answers(
    await call("admin", "GET", `reports/${report.id}/grants`),
    404,
    "not_found",
  );
});

it("keeps one author's draft when another publishes first", async () => {
  const report = await newReport();
  await share(report.id, "editor");
  const mine = await drafted("owner", report, { name: `Mine ${report.id}` });
  const theirs = await drafted("reader", report);
  assert.equal((await publish("reader", theirs.id)).status, 200);
  answers(await publish("owner", mine.id), 409, "changed");
  assert.deepEqual(await draftsOf("owner", report.id), [mine]);

  const over = { name: mine.name, base: 2, revision: 1 };
  assert.equal((await saveDraft("owner", report, over, mine.id)).status, 200);
  const settled = await publish("owner", mine.id, 2);
  assert.equal(parseSavedReport(settled.body).revision, 3);
});

it("refuses a publish of an older revision once a newer one is live", async () => {
  const report = await newReport();
  const draft = await drafted("owner", report, { name: `First ${report.id}` });
  const newer = await saveDraft(
    "owner",
    report,
    { name: `Second ${report.id}`, revision: 1 },
    draft.id,
  );
  assert.equal(newer.status, 200);
  const live = await publish("owner", draft.id, 2);
  assert.equal(live.status, 200);

  answers(await publish("owner", draft.id, 1), 409, "changed");
  answers(await publish("owner", draft.id, 3), 409, "changed");
  assert.deepEqual((await publish("owner", draft.id, 2)).body, live.body);
  assert.deepEqual((await open("owner", report.id)).body, live.body);
});

it("confirms a repeated publish only while its content is live", async () => {
  const report = await newReport();
  await share(report.id, "editor");
  const mine = await drafted("owner", report);
  assert.equal((await publish("owner", mine.id)).status, 200);
  const theirs = await drafted("reader", report, {
    base: 2,
    definition: report.definition,
  });
  assert.equal((await publish("reader", theirs.id)).status, 200);

  answers(await publish("owner", mine.id), 409, "changed");
  assert.equal((await publish("reader", theirs.id)).status, 200);
  assert.deepEqual(
    parseSavedReport((await open("owner", report.id)).body).definition,
    report.definition,
  );
});

it("publishes once when two editors publish together", async () => {
  const report = await newReport();
  await share(report.id, "editor");
  const mine = await drafted("owner", report);
  const theirs = await drafted("reader", report);
  const both = await Promise.all([
    publish("owner", mine.id),
    publish("reader", theirs.id),
  ]);
  assert.deepEqual(both.map((res) => res.status).sort(), [200, 409]);
  assert.equal(
    parseSavedReport((await open("owner", report.id)).body).revision,
    2,
  );
});

it("refuses to publish another site's records, and keeps the draft", async () => {
  const report = await newReport();
  const [chart] = report.definition.charts;
  assert.ok(chart?.measure === "backlog_count");
  const foreign = {
    charts: [{ ...chart, filters: { ...chart.filters, asset: randomUUID() } }],
  };
  const draft = await drafted("owner", report, { definition: foreign });
  answers(await publish("owner", draft.id), 409, "record_not_here");
  const run = randomUUID();
  answers(
    await call("owner", "POST", "report-runs", {
      id: run,
      source: { kind: "draft", draft_id: draft.id },
    }),
    409,
    "record_not_here",
  );
  answers(await call("owner", "GET", `report-runs/${run}`), 404, "not_found");
  assert.deepEqual(await draftsOf("owner", report.id), [draft]);
});

it("grants only a named person who can read the site", async () => {
  const report = await newReport();
  assert.deepEqual(
    parseReportGrants(
      (await call("owner", "GET", `reports/${report.id}/grants`)).body,
    ),
    [],
  );
  for (const person of [people.outsider, people.owner, randomUUID()])
    answers(
      await grantTo(person, report.id, "viewer", "owner"),
      409,
      "person_not_here",
    );
  const reader = { person_id: people.reader, name: "Sample Reader" };
  assert.deepEqual(await share(report.id, "viewer"), [
    { ...reader, access: "viewer" },
  ]);
  assert.deepEqual(await share(report.id, "editor"), [
    { ...reader, access: "editor" },
  ]);
  const listed = await call("reader", "GET", "reports");
  assert.equal(
    parseSavedReports(listed.body).find((r) => r.id === report.id)?.access,
    "editor",
  );
  answers(await open("admin", report.id), 404, "not_found");
});

it("cuts off a revoked person at once: reads, writes, runs and past results", async () => {
  const report = await newReport();
  await share(report.id, "editor");
  const source = { kind: "report", report_id: report.id, view_id: null };
  const done = await finishedRun("reader", source);
  const draft = await drafted("reader", report);
  const preview = await finishedRun("reader", {
    kind: "draft",
    draft_id: draft.id,
  });
  const [chart] = report.definition.charts;
  assert.ok(chart);
  const { id, measure, filters, dates, sort, columns } = chart;
  const view = randomUUID();
  const saveView = () =>
    call("reader", "PUT", `reports/${report.id}/views/${view}`, {
      name: "My view",
      revision: 0,
      definition: {
        charts: [{ id, measure, filters, dates, sort, columns }],
      },
    });
  assert.equal((await saveView()).status, 200);
  const evidence = (run: string) =>
    call("reader", "GET", `report-runs/${run}/evidence?chart=${id}`);
  for (const run of [done, preview])
    assert.equal((await evidence(run.id)).status, 200);

  await revoke(report.id);
  const listed = await call("reader", "GET", "reports");
  assert.ok(!parseSavedReports(listed.body).some((r) => r.id === report.id));
  assert.deepEqual(await draftsOf("reader", report.id), []);
  for (const res of [
    await open("reader", report.id),
    await call("reader", "GET", `reports/${report.id}/views`),
    await saveView(),
    await saveDraft("reader", report, {}, draft.id),
    await publish("reader", draft.id),
    await discard("reader", draft.id),
    await call("reader", "GET", `report-runs/${done.id}`),
    await call("reader", "GET", `report-runs/${preview.id}`),
    await evidence(done.id),
    await evidence(preview.id),
    await call("reader", "POST", `report-runs/${done.id}/cancel`),
    await call("reader", "POST", "report-runs", { id: done.id, source }),
    await call("reader", "POST", "report-runs", { id: randomUUID(), source }),
    await call("reader", "POST", "report-runs", {
      id: randomUUID(),
      source: { kind: "draft", draft_id: draft.id },
    }),
  ])
    answers(res, 404, "not_found");
  assert.equal(
    parseSavedReport((await open("owner", report.id)).body).revision,
    1,
  );

  await share(report.id, "viewer");
  const views = await call("reader", "GET", `reports/${report.id}/views`);
  assert.deepEqual(
    parseSavedReportViews(views.body).map((v) => v.id),
    [view],
  );
  assert.deepEqual(await draftsOf("reader", report.id), []);
  answers(await publish("reader", draft.id), 403, "access_refused");
});

it("stops a run whose reader is revoked, and hides its notice", async () => {
  const report = await newReport();
  const { definition } = report;
  const two = { charts: [...definition.charts, ...oneChart().charts] };
  const draft = await drafted("owner", report, { definition: two });
  assert.equal((await publish("owner", draft.id)).status, 200);
  await share(report.id, "viewer");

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
    backgroundAbove: -1,
    step: async () => {
      reached();
      await gate;
    },
  });
  const source = {
    kind: "report" as const,
    report_id: report.id,
    view_id: null,
  };
  const id = randomUUID();
  const started = await runs.start(people.reader, north, id, source);
  assert.ok(!("error" in started));
  await atStep;
  await revoke(report.id);
  assert.deepEqual(await runs.read(people.reader, north, id), {
    error: "not_found",
  });
  release();
  await runs.idle();

  const notices = async () => {
    await dispatchEvents(h.appPool);
    const page = await createNotificationsService({ pool: h.appPool }).list(
      people.reader,
      "all",
      null,
    );
    assert.ok("notifications" in page);
    return page.notifications.filter((n) => n.record_id === id);
  };
  assert.deepEqual(await notices(), []);
  await share(report.id, "viewer");
  const after = await runs.read(people.reader, north, id);
  assert.ok(!("error" in after));
  assert.deepEqual([after.state, after.results], ["failed", null]);
});

it("ends a reader's runs for good when their grant is lost and restored before a sweep", async () => {
  const report = await newReport();
  const other = await newReport();
  await share(report.id, "editor");
  await share(other.id, "viewer");
  const sourceOf = ({ id }: Report) => ({
    kind: "report" as const,
    report_id: id,
    view_id: null,
  });
  const draft = await drafted("reader", report);
  const live = await finishedRun("reader", sourceOf(report));
  const preview = await finishedRun("reader", {
    kind: "draft",
    draft_id: draft.id,
  });
  const ended = [live, preview];
  const kept = [
    ["reader", await finishedRun("reader", sourceOf(other))],
    ["owner", await finishedRun("owner", sourceOf(report))],
  ] as const;
  const evidence = (who: Who, run: (typeof ended)[number]) =>
    call(
      who,
      "GET",
      `report-runs/${run.id}/evidence?chart=${run.results?.[0]?.chart.id}&from=0&limit=1`,
    );

  let work = () => {};
  const runs = createReportRuns({
    pool: h.appPool,
    backlog: createBacklogService({ pool: h.appPool }),
    pmCompliance: createPmComplianceService({ pool: h.appPool }),
    schedule: (job) => {
      work = job;
    },
  });
  const pending = randomUUID();
  const started = await runs.start(
    people.reader,
    north,
    pending,
    sourceOf(report),
  );
  assert.ok(!("error" in started));

  await share(report.id, "viewer");
  assert.equal((await evidence("reader", live)).status, 200);
  answers(await evidence("reader", preview), 404, "not_found");

  await revoke(report.id);
  await share(report.id, "editor");
  for (const run of ended) {
    answers(await evidence("reader", run), 404, "not_found");
    const res = await call("reader", "GET", `report-runs/${run.id}`);
    const now = parseReportRun(res.body);
    assert.deepEqual([now.state, now.results], ["expired", null]);
  }
  work();
  await runs.idle();
  await runs.sweep();
  const stopped = await runs.read(people.reader, north, pending);
  assert.ok(!("error" in stopped));
  assert.deepEqual([stopped.state, stopped.results], ["failed", null]);

  for (const [who, run] of kept)
    assert.equal((await evidence(who, run)).status, 200);
  await finishedRun("reader", sourceOf(report));
});

it("starts no run on a grant that is being taken away", async () => {
  const report = await newReport();
  await share(report.id, "editor");
  const runs = createReportRuns({
    pool: h.appPool,
    backlog: createBacklogService({ pool: h.appPool }),
    pmCompliance: createPmComplianceService({ pool: h.appPool }),
  });
  let taken = () => {};
  let commit = () => {};
  const changed = new Promise<void>((resolve) => {
    taken = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    commit = resolve;
  });
  const change = withActor(h.appPool, people.owner, async (tx) => {
    await tx.client.query("SELECT 1 FROM report WHERE id = $1 FOR UPDATE", [
      report.id,
    ]);
    const { rows } = await tx.client.query<{ id: string }>(
      "SELECT id FROM report_grant WHERE report_id = $1 AND deleted_at IS NULL",
      [report.id],
    );
    await removeRecord(tx, "report_grant", rows[0]?.id ?? "");
    taken();
    await gate;
  });
  await changed;
  const start = (source: ReportRunSource) =>
    runs.start(people.reader, north, randomUUID(), source);
  const starting = Promise.all([
    start({ kind: "report", report_id: report.id, view_id: null }),
    start({ kind: "version", report_id: report.id, revision: 1 }),
  ]);
  await sleep(200);
  commit();
  await change;
  const refused = { error: "not_found" };
  assert.deepEqual(await starting, [refused, refused]);
  await runs.idle();
});

it("rechecks a reader's site access as well as their grant", async () => {
  const report = await newReport();
  await share(report.id, "editor");
  const draft = await drafted("reader", report);
  const member = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [north, people.reader],
  );
  const setRoles = (roles: string[]) =>
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member.rows[0]?.id ?? "", { roles }),
    );
  await setRoles(["Requester"]);
  for (const res of [
    await open("reader", report.id),
    await call("reader", "GET", "report-drafts"),
    await publish("reader", draft.id),
  ])
    answers(res, 404, "not_found");
  await setRoles(["Viewer"]);
  assert.equal((await publish("reader", draft.id)).status, 200);
});

it("has the database hold sharing to the owner and editing to editors", async () => {
  const report = await newReport();
  const grant = {
    site_id: north,
    report_id: report.id,
    person_id: people.reader,
    access: "editor",
  };
  const add = (actor: string, over: object = {}) =>
    withActor(h.appPool, actor, (tx) =>
      createRecord(tx, "report_grant", { ...grant, ...over }),
    );
  const change = (actor: string, fields: Record<string, unknown>) =>
    withActor(h.appPool, actor, (tx) =>
      updateRecord(tx, "report", report.id, fields),
    );
  const definition = JSON.stringify(byPriority(report.definition));

  await assert.rejects(add(people.reader), /report_not_owner/);
  await assert.rejects(
    add(people.owner, { person_id: people.owner }),
    /report_owner_granted/,
  );
  await assert.rejects(
    add(people.owner, { site_id: south }),
    /report_grant_report/,
  );
  await assert.rejects(
    change(people.reader, { definition }),
    /report_not_owner/,
  );
  await add(people.owner);
  await change(people.reader, { definition });
  await assert.rejects(
    change(people.reader, { name: "Taken over" }),
    /report_not_owner/,
  );
  await revoke(report.id);
  await assert.rejects(
    change(people.reader, { definition: JSON.stringify(report.definition) }),
    /report_not_owner/,
  );
});
