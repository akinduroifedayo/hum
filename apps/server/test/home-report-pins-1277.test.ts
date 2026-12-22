import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import {
  groupReportChart,
  type HomeReportPin,
  homeReportPinCard,
  monitorPinCard,
  newReportChart,
  parseHomeLayout,
  parseHomePins,
  parseHomeReportPin,
  parseHomeReportPins,
  parseMonitorPinAnswer,
  parseReportRun,
  parseSavedReport,
  parseSavedReportDraft,
  type ReportChart,
  type ReportDefinition,
  type Role,
} from "@hum/session";
import { createBacklogService } from "../src/backlog.ts";
import { createMonitorService } from "../src/monitor.ts";
import { createNotificationsService } from "../src/notification-inbox.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { createPmComplianceService } from "../src/pm-compliance.ts";
import { createReportRuns } from "../src/report-runs.ts";
import {
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

let h: SyncHarness;
let site = "";
let otherSite = "";
let line3 = "";
let line4 = "";
let otherLine = "";
const people = { owner: "", reader: "" };
const tokens = { owner: "", reader: "", admin: "" };
type Who = keyof typeof tokens;

before(async () => {
  h = await startSyncHarness();
  people.owner = await h.person("Sample Owner");
  people.reader = await h.person("Sample Reader");
  const both = [people.owner, people.reader];
  site = (await h.createSite("Example Bottling 1", both)).id;
  otherSite = (await h.createSite("Example Bottling 2", both)).id;
  tokens.owner = (await h.signIn(people.owner)).token;
  tokens.reader = (await h.signIn(people.reader)).token;
  tokens.admin = (await h.signIn(h.admin)).token;
  await withActor(h.pool, h.admin, async (tx) => {
    const line = async (site_id: string, name: string) =>
      (await createRecord(tx, "location", { site_id, name })).id;
    line3 = await line(site, "Line 3");
    line4 = await line(site, "Line 4");
    otherLine = await line(otherSite, "Line 9");
  });
});
after(() => h?.close());
beforeEach(async () => {
  for (const { id } of await pins())
    assert.equal(
      (await call("reader", "DELETE", `home-pins/${id}`)).status,
      204,
    );
});

async function call(
  who: Who,
  method: string,
  rest: string,
  body?: unknown,
  of = site,
) {
  const res = await h.app.request(`/api/sites/${of}/${rest}`, {
    method,
    headers: { ...h.bearer(tokens[who]), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
type Reply = Awaited<ReturnType<typeof call>>;
function ok({ status, body }: Reply): unknown {
  assert.equal(status, 200, JSON.stringify(body));
  return body;
}
const refusal = ({ status, body }: Reply) => [status, body];
const GONE = [404, { error: "not_found" }];

const chartOf = (over: Partial<ReportChart> = {}) =>
  ({
    ...newReportChart(randomUUID(), "backlog_count"),
    ...over,
  }) as ReportChart;
async function newReport(
  chart = chartOf(),
  of = site,
  dates?: ReportDefinition["dates"],
) {
  const id = randomUUID();
  const report = { id, name: `Report ${id}`, chart };
  const definition = { charts: [chart], ...(dates && { dates }) };
  const saved = await call(
    "owner",
    "PUT",
    `reports/${id}`,
    { name: report.name, revision: 0, definition },
    of,
  );
  ok(saved);
  return report;
}
type Report = Awaited<ReturnType<typeof newReport>>;

const grantPath = ({ id }: Report) => `reports/${id}/grants/${people.reader}`;
const share = async (report: Report) =>
  ok(await call("owner", "PUT", grantPath(report), { access: "viewer" }));
const revoke = async (report: Report) =>
  ok(await call("owner", "DELETE", grantPath(report)));

async function draft(
  report: Report,
  charts: ReportChart[],
  name: string,
  dates?: ReportDefinition["dates"],
) {
  const { revision } = parseSavedReport(
    ok(await call("owner", "GET", `reports/${report.id}`)),
  );
  return parseSavedReportDraft(
    ok(
      await call("owner", "PUT", `report-drafts/${randomUUID()}`, {
        report_id: report.id,
        base: revision,
        revision: 0,
        name,
        definition: { charts, ...(dates && { dates }) },
      }),
    ),
  );
}
async function publish(
  report: Report,
  charts: ReportChart[],
  name = report.name,
  dates?: ReportDefinition["dates"],
) {
  const { id, revision } = await draft(report, charts, name, dates);
  ok(await call("owner", "POST", `report-drafts/${id}/publish`, { revision }));
}

const pinPath = (id: string) => `home-report-pins/${id}`;
const pins = async (who: Who = "reader", of = site) =>
  parseHomeReportPins(
    ok(await call(who, "GET", "home-report-pins", undefined, of)),
  );
const add = (
  { id: report_id, chart }: Report,
  { id = randomUUID() as string, who = "reader" as Who, of = site } = {},
) => call(who, "PUT", pinPath(id), { report_id, chart_id: chart.id }, of);
async function pinned(report: Report) {
  const pin = parseHomeReportPin(ok(await add(report)));
  assert.ok(pin.state === "available");
  return pin;
}
const setFilters = (
  id: string,
  filters: object,
  who: Who = "reader",
  of = site,
) => call(who, "PATCH", `${pinPath(id)}/filters`, { filters }, of);
const own = (value: string) => ({ location: { from: "own", value } });
const gone = ({ id, report_id, chart_id }: HomeReportPin) => ({
  id,
  report_id,
  chart_id,
  state: "unavailable",
});

const start = (widgets: string[], id: string = randomUUID()) =>
  call("reader", "POST", "report-runs", {
    id,
    source: { kind: "home", widgets },
  });
const runNow = (id: string) => call("reader", "GET", `report-runs/${id}`);
async function run(widgets: string[]) {
  const started = await start(widgets);
  assert.equal(started.status, 202, JSON.stringify(started.body));
  const { id } = parseReportRun(started.body);
  for (let tries = 0; tries < 200; tries += 1) {
    const now = parseReportRun(ok(await runNow(id)));
    if (now.state !== "running") {
      assert.equal(now.state, "ready");
      return now;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the run never finished");
}

it("shows a reader only what is published, title and chart", async () => {
  const report = await newReport(chartOf({ title: "Old title" }));
  await share(report);
  const pin = await pinned(report);
  assert.deepEqual(
    [pin.report_name, pin.chart.title],
    [report.name, "Old title"],
  );

  const edited = {
    ...groupReportChart(report.chart, "priority"),
    title: "New title",
  };
  const name = `Renamed ${report.id}`;
  const { id, revision } = await draft(report, [edited], name);
  assert.deepEqual(await pins(), [pin]);
  const prior = await run([pin.id]);

  ok(await call("owner", "POST", `report-drafts/${id}/publish`, { revision }));
  const [now] = await pins();
  assert.ok(now?.state === "available");
  assert.deepEqual([now.report_name, now.chart], [name, edited]);
  assert.equal(homeReportPinCard(pin, {}, prior.results).state, "shown");
  assert.equal(homeReportPinCard(now, {}, prior.results).state, "unread");
});

it("keeps a person's overrides through publications, and out of the report", async () => {
  const report = await newReport();
  await share(report);
  const pin = await pinned(report);
  const theirs = parseHomeReportPin(ok(await add(report, { who: "owner" })));
  const changed = parseHomeReportPin(ok(await setFilters(pin.id, own(line3))));
  const filters = own(line3);

  const seen = async () => {
    const [now] = await pins();
    assert.ok(now?.state === "available");
    assert.deepEqual(now.filters, filters);
    return now;
  };
  assert.deepEqual(await seen(), changed);
  await publish(report, [groupReportChart(report.chart, "priority")]);
  assert.equal((await seen()).chart.group, "priority");
  const { results } = await run([pin.id]);
  assert.partialDeepStrictEqual(results?.[0]?.chart, {
    id: pin.id,
    group: "priority",
    filters: { location: line3 },
  });

  await publish(report, [newReportChart(report.chart.id, "parts_issued")]);
  assert.equal((await seen()).chart.measure, "parts_issued");
  await publish(report, [report.chart]);
  assert.deepEqual(await seen(), changed);

  assert.deepEqual(await pins("owner"), [theirs]);
  assert.deepEqual(
    parseSavedReport(ok(await call("owner", "GET", `reports/${report.id}`)))
      .definition.charts,
    [report.chart],
  );
  const removed = await call("owner", "DELETE", `home-pins/${theirs.id}`);
  assert.equal(removed.status, 204);
});

const onMonitor = (id: string) => call("reader", "GET", `monitor/pins/${id}`);
const monitored = async (id: string) =>
  parseMonitorPinAnswer(ok(await onMonitor(id)), { site, id }).data;

it("shows a published pin on Monitor as published, with the person's own filters", async () => {
  const report = await newReport(chartOf({ title: "Old title" }));
  await share(report);
  const [pin, plain] = [await pinned(report), await pinned(report)];
  ok(await setFilters(pin.id, own(line3)));
  const shown = async (id: string) => {
    const card = monitorPinCard(await monitored(id));
    assert.ok(card.state === "shown" && "figures" in card);
    const { filters } = card.chart;
    return [
      card.name,
      card.chart.group,
      "location" in filters && filters.location,
      card.figures.total.value,
    ];
  };
  assert.deepEqual(await shown(pin.id), ["Old title", null, line3, 0]);
  assert.deepEqual(await shown(plain.id), ["Old title", null, null, 0]);

  const edited = {
    ...groupReportChart(report.chart, "priority"),
    title: "New title",
  };
  const { id, revision } = await draft(report, [edited], report.name);
  assert.deepEqual(await shown(pin.id), ["Old title", null, line3, 0]);
  ok(await call("owner", "POST", `report-drafts/${id}/publish`, { revision }));
  assert.deepEqual(await shown(pin.id), ["New title", "priority", line3, 0]);
});

it("clears a revoked pin on Monitor, title and figures, and leaves the others", async () => {
  const title = "Withdrawn title";
  const report = await newReport(chartOf({ title }));
  const other = await newReport();
  await share(report);
  await share(other);
  const pin = await pinned(report);
  const kept = await pinned(other);
  assert.equal(monitorPinCard(await monitored(pin.id)).state, "shown");

  await revoke(report);
  const res = await onMonitor(pin.id);
  assert.doesNotMatch(JSON.stringify(res.body), new RegExp(title));
  assert.deepEqual(await monitored(pin.id), {
    report_pin: gone(pin),
    home: {},
    result: null,
  });
  assert.equal(monitorPinCard(await monitored(kept.id)).state, "shown");

  await share(report);
  assert.equal(monitorPinCard(await monitored(pin.id)).state, "shown");
});

/** Reads the pin on Monitor, with `meanwhile` after its figures are read and before they go out. */
async function readWhile(
  id: string,
  meanwhile: () => Promise<unknown>,
  fails = false,
) {
  const { backlog, homePins, pmCompliance, reportRuns } = services(h.appPool);
  const monitor = createMonitorService({
    pool: h.appPool,
    backlog,
    homePins,
    pmCompliance,
    reportRuns: {
      async standaloneChart(...asked) {
        const result = await reportRuns.standaloneChart(...asked);
        assert.ok(result);
        await meanwhile();
        return fails ? null : result;
      },
    },
  });
  const answer = await monitor.pin(people.reader, site, id);
  if ("error" in answer) return answer;
  const body: unknown = JSON.parse(JSON.stringify(answer));
  const { data } = parseMonitorPinAnswer(body, { site, id });
  assert.ok("result" in data);
  return [monitorPinCard(data).state, data.result] as const;
}

async function setRoles(roles: Role[]) {
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, people.reader],
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", rows[0]?.id ?? "", { roles }),
  );
}

it("withholds Monitor figures when access or the publication changes while they are read", async () => {
  const report = await newReport();
  await share(report);
  const { id } = await pinned(report);

  assert.deepEqual(await readWhile(id, async () => {}, true), {
    error: "read_failed",
  });
  const bars = groupReportChart(report.chart, "priority");
  assert.deepEqual(await readWhile(id, () => publish(report, [bars])), [
    "unread",
    null,
  ]);
  assert.deepEqual(await readWhile(id, () => revoke(report)), [
    "unavailable",
    null,
  ]);
  await share(report);
  const remove = () => call("reader", "DELETE", `home-pins/${id}`);
  assert.deepEqual(await readWhile(id, remove), { error: "not_found" });
});

it("withholds labour cost, then the whole pin, from a reader whose role changes while Monitor reads", async () => {
  const report = await newReport(newReportChart(randomUUID(), "cost_labour"));
  await share(report);
  const { id } = await pinned(report);
  const labourLeftOut = async (meanwhile: () => Promise<unknown>) => {
    const read = await readWhile(id, meanwhile);
    assert.ok(!("error" in read));
    const [state, result] = read;
    assert.equal(state, "shown");
    assert.ok(result?.source === "maintenance_cost");
    return result.cost.excludes_labour;
  };
  await setRoles(["Manager"]);
  try {
    assert.equal(await labourLeftOut(async () => {}), false);
    assert.equal(await labourLeftOut(() => setRoles(["Viewer"])), true);
    assert.deepEqual(await readWhile(id, () => setRoles(["Requester"])), {
      error: "not_found",
    });
  } finally {
    await setRoles(["Viewer"]);
  }
});

it("reads a pin on its report's shared dates, and withholds figures read on earlier ones", async () => {
  const shared = (unit: "month" | "week") =>
    ({
      period: { kind: "to_date", unit },
      comparison: { kind: "none" },
    }) as const;
  const report = await newReport(chartOf(), site, shared("month"));
  await share(report);
  const { id } = await pinned(report);
  const readsOn = async (unit: "month" | "week") => {
    const read = await readWhile(id, async () => {});
    assert.ok(!("error" in read));
    const [state, result] = read;
    assert.equal(state, "shown");
    assert.ok(result?.source === "backlog");
    assert.deepEqual(result.chart.dates, { kind: "own", dates: shared(unit) });
    assert.equal(result.period?.dates.state, "dated");
  };

  await readsOn("month");
  const republish = () =>
    publish(report, [report.chart], report.name, shared("week"));
  assert.deepEqual(await readWhile(id, republish), ["unread", null]);
  await readsOn("week");
});

it("runs two pins of one chart apart, with their own filters", async () => {
  const report = await newReport();
  await share(report);
  const [three, four] = [await pinned(report), await pinned(report)];
  ok(await setFilters(three.id, own(line3)));
  ok(await setFilters(four.id, own(line4)));
  const { results, report_id } = await run([three.id, four.id]);
  assert.equal(report_id, null);
  const shown = (await pins()).map((pin) => {
    const card = homeReportPinCard(pin, {}, results);
    assert.ok(card.state === "shown");
    return card.result.chart;
  });
  assert.deepEqual(
    shown.map(({ id, filters }) => [
      id,
      "location" in filters && filters.location,
    ]),
    [
      [three.id, line3],
      [four.id, line4],
    ],
  );
});

it("drops title, data and past results with access, and gives back only the overrides", async () => {
  const title = "Hidden title";
  const report = await newReport(chartOf({ title }));
  await share(report);
  const pin = await pinned(report);
  const kept = parseHomeReportPin(ok(await setFilters(pin.id, own(line3))));
  const done = await run([pin.id]);

  await revoke(report);
  const listed = await call("reader", "GET", "home-report-pins");
  assert.deepEqual(ok(listed), { pins: [gone(pin)] });
  const repeat = await add(report, { id: pin.id });
  assert.deepEqual(ok(repeat), gone(pin));
  for (const res of [
    await add(report),
    await setFilters(pin.id, { location: null }),
    await start([pin.id]),
    await start([pin.id], done.id),
    await runNow(done.id),
    await call(
      "reader",
      "GET",
      `report-runs/${done.id}/evidence?chart=${pin.id}`,
    ),
    await call("reader", "POST", `report-runs/${done.id}/cancel`),
  ])
    assert.deepEqual(refusal(res), GONE);

  await publish(report, [
    { ...report.chart, title: "Later title" } as ReportChart,
  ]);
  assert.deepEqual(await pins(), [gone(pin)]);

  await share(report);
  const [back] = await pins();
  assert.ok(back?.state === "available" && kept.state === "available");
  assert.deepEqual(back.filters, kept.filters);
  assert.equal(back.chart.title, "Later title");
  const ended = parseReportRun(ok(await runNow(done.id)));
  assert.deepEqual([ended.state, ended.results], ["expired", null]);
});

it("hides a report taken down and a chart published without, and lets either pin go", async () => {
  const report = await newReport();
  const removed = await newReport();
  await share(report);
  await share(removed);
  const first = await pinned(report);
  const second = await pinned(removed);
  const done = await run([second.id]);

  await publish(report, [chartOf()]);
  await withActor(h.appPool, people.owner, (tx) =>
    removeRecord(tx, "report", removed.id),
  );
  assert.deepEqual(await pins(), [gone(first), gone(second)]);
  assert.deepEqual(refusal(await runNow(done.id)), GONE);
  const stored = await h.pool.query(
    "SELECT state, content FROM report_run WHERE id = $1",
    [done.id],
  );
  assert.deepEqual(stored.rows, [{ state: "expired", content: null }]);

  const layout = await call("reader", "GET", "home-layouts/web");
  assert.deepEqual(
    parseHomeLayout(ok(layout)).placements.map(({ pin_id }) => pin_id),
    [first.id, second.id],
  );
  for (const { id } of [first, second])
    assert.equal(
      (await call("reader", "DELETE", `home-pins/${id}`)).status,
      204,
    );
  assert.deepEqual(await pins(), []);
});

it("stops a run whose report is revoked, and hides its notice", async () => {
  const report = await newReport(chartOf({ title: "Notice title" }));
  await share(report);
  const pin = await pinned(report);
  const runs = createReportRuns({
    pool: h.appPool,
    backlog: createBacklogService({ pool: h.appPool }),
    pmCompliance: createPmComplianceService({ pool: h.appPool }),
    backgroundAbove: -1,
  });
  const titles = async (id: string) => {
    await dispatchEvents(h.appPool);
    const page = await createNotificationsService({ pool: h.appPool }).list(
      people.reader,
      "all",
      null,
    );
    assert.ok("notifications" in page);
    return page.notifications
      .filter((n) => n.record_id === id)
      .map((n) => n.title);
  };
  const id = randomUUID();
  const source = { kind: "home" as const, widgets: [pin.id] };
  await runs.start(people.reader, site, id, source);
  await runs.idle();
  assert.deepEqual(await titles(id), ["Notice title"]);

  let work = () => {};
  const held = createReportRuns({
    pool: h.appPool,
    backlog: createBacklogService({ pool: h.appPool }),
    pmCompliance: createPmComplianceService({ pool: h.appPool }),
    schedule: (job) => {
      work = job;
    },
  });
  const pending = randomUUID();
  const started = await held.start(people.reader, site, pending, source);
  assert.ok(!("error" in started));
  await revoke(report);
  work();
  await held.idle();
  assert.deepEqual(await titles(id), []);
  assert.deepEqual(await held.read(people.reader, site, pending), {
    error: "not_found",
  });
  await share(report);
  const after = await held.read(people.reader, site, pending);
  assert.ok(!("error" in after));
  assert.deepEqual([after.state, after.results], ["failed", null]);
});

it("pins only a chart open to the person, and repeats an add safely", async () => {
  const report = await newReport();
  const elsewhere = await newReport(chartOf(), otherSite);
  for (const res of [
    await add(report),
    await add(elsewhere, { who: "owner" }),
    await add({ ...report, id: randomUUID() }, { who: "owner" }),
    await add({ ...report, chart: chartOf() }, { who: "owner" }),
  ])
    assert.deepEqual(refusal(res), GONE);

  await share(report);
  const pin = await pinned(report);
  assert.deepEqual(ok(await add(report, { id: pin.id })), pin);
  const other = await newReport();
  await share(other);
  assert.deepEqual(refusal(await add(other, { id: pin.id })), [
    409,
    { error: "changed" },
  ]);
  assert.deepEqual(await pins(), [pin]);

  const bad = await call("reader", "PUT", pinPath(randomUUID()), {
    report_id: report.id,
    chart_id: report.chart.id,
    name: "Mine",
  });
  assert.deepEqual(refusal(bad), [
    400,
    { error: "bad_request", field: "source" },
  ]);
});

it("refuses filters the chart can't take, and another site's records", async () => {
  const report = await newReport();
  await share(report);
  const pin = await pinned(report);
  for (const id of [otherLine, randomUUID()])
    assert.deepEqual(refusal(await setFilters(pin.id, own(id))), [
      409,
      { error: "record_not_here" },
    ]);
  assert.deepEqual(
    refusal(await setFilters(pin.id, { crew: { from: "home" } })),
    [
      400,
      { error: "bad_request", field: "filters", problem: "not_compatible" },
    ],
  );
  assert.deepEqual(
    refusal(await setFilters(pin.id, { location: { from: "report" } })),
    [400, { error: "bad_request", field: "filters" }],
  );
  assert.deepEqual(await pins(), [pin]);
});

it("keeps a pin private to its person, site and kind", async () => {
  const report = await newReport();
  await share(report);
  const pin = await pinned(report);
  for (const [who, of] of [
    ["owner", site],
    ["admin", site],
    ["reader", otherSite],
  ] as const) {
    assert.deepEqual(await pins(who, of), []);
    for (const res of [
      await add(report, { id: pin.id, who, of }),
      await setFilters(pin.id, own(line3), who, of),
      await call(who, "DELETE", `home-pins/${pin.id}`, {}, of),
    ])
      assert.deepEqual(refusal(res), GONE);
  }
  const saved = await call("reader", "GET", "home-pins");
  assert.deepEqual(parseHomePins(ok(saved)), []);
  const asSaved = await call("reader", "PATCH", `home-pins/${pin.id}/filters`, {
    filters: own(line3),
  });
  assert.deepEqual(refusal(asSaved), GONE);
  assert.deepEqual(await pins(), [pin]);
});

it("checks the person's site access on every call", async () => {
  const report = await newReport();
  await share(report);
  const pin = await pinned(report);
  await setRoles(["Requester"]);
  try {
    for (const res of [
      await call("reader", "GET", "home-report-pins"),
      await add(report),
      await setFilters(pin.id, own(line3)),
      await start([pin.id]),
    ])
      assert.deepEqual(refusal(res), GONE);
  } finally {
    await setRoles(["Viewer"]);
  }
  assert.deepEqual(await pins(), [pin]);
});

it("has the database hold a pin to its owner, its source and an open report", async () => {
  const report = await newReport();
  const other = await newReport();
  const insert = (over: object = {}, actor = people.reader) =>
    withActor(h.appPool, actor, (tx) =>
      createRecord(tx, "home_pin", {
        site_id: site,
        person_id: people.reader,
        report_id: report.id,
        report_chart_id: report.chart.id,
        ...over,
      }),
    );
  await assert.rejects(insert(), /home_pin_report_not_open/);
  await share(report);
  await assert.rejects(insert({}, h.admin), /home_pin_not_owner/);
  await assert.rejects(
    insert({ report_chart_id: null }),
    /home_pin_report_whole/,
  );
  await assert.rejects(insert({ site_id: otherSite }), /home_pin_report_at/);
  const { id } = await insert();
  const change = (pin: string, fields: object) =>
    withActor(h.appPool, people.reader, (tx) =>
      updateRecord(tx, "home_pin", pin, { ...fields }),
    );
  await assert.rejects(
    change(id, { report_chart_id: randomUUID() }),
    /home_pin_kept/,
  );

  const { id: moving } = await insert();
  const to = ({ id: report_id, chart }: Report) =>
    change(moving, { report_id, report_chart_id: chart.id });
  await assert.rejects(to(other), /home_pin_report_not_open/);
  await share(other);
  await to(other);
  await revoke(other);
  await assert.rejects(to(report), /home_pin_report_not_open/);

  const copy = (fields: object = {}, actor = people.reader) =>
    withActor(h.appPool, actor, (tx) =>
      updateRecord(tx, "home_pin", id, {
        report_id: null,
        report_chart_id: null,
        widget: JSON.stringify({
          chart: { ...report.chart, id, title: "Mine" },
          home: [],
        }),
        ...fields,
      }),
    );
  await assert.rejects(copy({ widget: null }), /home_pin_kept/);
  await assert.rejects(copy({}, people.owner), /home_pin_not_owner/);
  await revoke(report);
  await assert.rejects(copy(), /home_pin_report_not_open/);
  await share(report);
  await copy();
  await assert.rejects(
    copy({
      report_id: report.id,
      report_chart_id: report.chart.id,
      widget: null,
    }),
    /home_pin_kept/,
  );
  const removed = await call("reader", "DELETE", `home-pins/${id}`);
  assert.equal(removed.status, 204);
});
