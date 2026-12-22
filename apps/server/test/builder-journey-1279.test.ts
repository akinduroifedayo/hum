import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  changeReport,
  connectReportCharts,
  filterReportChart,
  groupReportChart,
  homeReportPinCard,
  homeReportPinFilters,
  homeWidgetCard,
  homeWidgetFilters,
  homeWidgetFromReport,
  newReportChart,
  openLinkedReport,
  parseHomeReportPin,
  parseHomeReportPins,
  parseHomeWidget,
  parseReportDraftReply,
  parseReportRun,
  parseSavedReport,
  parseSavedReportDraft,
  parseSavedReportTemplates,
  pmDay,
  pmIsoDay,
  projectReportChart,
  type ReportChart,
  type ReportDefinition,
  type ReportResult,
  redoReport,
  reportFromTemplate,
  reportTemplateOf,
  resolvedReportDefinition,
  selectReportGroup,
  siteToday,
  startReportEdits,
  startReportPages,
  undoReport,
} from "@hum/session";
import type { AiGateway } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { createReportDraftAsks } from "../src/report-draft-asks.ts";
import {
  noCloseOutRequired,
  noonZone,
  readyToSchedule,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

const DAY = 86_400_000;
const START = Date.now();
const ZONE = noonZone(new Date(START));
const on = (n: number) => pmIsoDay(pmDay(siteToday(new Date(START), ZONE)) + n);

let h: SyncHarness;
let app: ReturnType<typeof createApp>;
let clock = START;
let changes: object = {};
let sent: object[] = [];
let whileAnswering = async () => {};
let site = "";
let rateSite = "";
let line3 = "";
let line4 = "";
let filler = "";
let capper = "";
let packer = "";
const people = { author: "", reader: "", planner: "" };
const tokens = { author: "", reader: "", planner: "" };
type Who = keyof typeof tokens;

/** Stands in for the outside provider alone; Hum reads its answer as usual. */
const gateway: AiGateway = {
  ready: async () => true,
  send: async (_site, _feature, input) => {
    sent.push(input);
    await whileAnswering();
    return { sent: true, status: 200, body: { kind: "draft", changes } };
  },
};

before(async () => {
  h = await startSyncHarness({ now: () => clock });
  people.author = await h.person("Sample Author");
  people.reader = await h.person("Sample Reader");
  people.planner = await h.person("Sample Planner");
  const both = [people.author, people.reader];
  site = (await h.createSite("Example Bottling 1", both, ["Viewer"], ZONE)).id;
  rateSite = (await h.createSite("Example Bottling 2", both, ["Viewer"], ZONE))
    .id;
  await noCloseOutRequired(h.appPool, rateSite);
  for (const who of ["author", "reader", "planner"] as const)
    tokens[who] = (await h.signIn(people[who])).token;
  await withActor(h.pool, h.admin, async (tx) => {
    const add = async (table: string, values: Record<string, unknown>) =>
      (await createRecord(tx, table, values)).id;
    await add("site_member", {
      site_id: rateSite,
      person_id: people.planner,
      roles: ["Planner", "Technician"],
    });
    line3 = await add("location", { site_id: site, name: "Line 3" });
    line4 = await add("location", { site_id: site, name: "Line 4" });
    for (const [location_id, priority, hours] of [
      [line3, 2, 2],
      [line3, 3, 3],
      [line3, 3, 1],
      [line4, 2, 4],
    ] as const)
      await add("work_order", {
        id: randomUUID(),
        site_id: site,
        asset_id: await add("asset", {
          site_id: site,
          location_id,
          name: `Conveyor ${hours}`,
        }),
        title: "Sample repair",
        work_type: "corrective",
        urgency: "normal",
        priority,
        target_from: "2026-12-01T00:00:00Z",
        finish_by: "2026-12-31T00:00:00Z",
        labour_hours_override: hours,
      });
    const hall = await add("location", { site_id: rateSite, name: "Line 9" });
    const machine = (name: string) =>
      add("asset", { site_id: rateSite, location_id: hall, name });
    filler = await machine("Filler F-9");
    capper = await machine("Capper C-9");
    packer = await machine("Packer P-9");
  });
  const now = () => clock;
  app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...services(h.appPool, undefined, undefined, now),
      reportDraftAsks: createReportDraftAsks({ pool: h.appPool, gateway, now }),
    },
  });
});
after(() => h?.close());
beforeEach(() => {
  clock = START;
  sent = [];
  whileAnswering = async () => {};
});

const at = (rest: string, of = site) => `sites/${of}/${rest}`;
async function call(who: Who, method: string, to: string, body?: unknown) {
  const res = await app.request(`/api/${to}`, {
    method,
    headers: { ...h.bearer(tokens[who]), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
type Reply = Awaited<ReturnType<typeof call>>;
function ok({ status, body }: Reply, wanted = 200) {
  assert.equal(status, wanted, JSON.stringify(body));
  return body;
}
function gone({ status, body }: Reply) {
  assert.deepEqual([status, body], [404, { error: "not_found" }]);
}

interface Report {
  id: string;
  name: string;
  definition: ReportDefinition;
}
const saveDraft = async (
  { id: report_id, name, definition }: Report,
  base: number,
  of = site,
) =>
  parseSavedReportDraft(
    ok(
      await call("author", "PUT", at(`report-drafts/${randomUUID()}`, of), {
        report_id,
        base,
        revision: 0,
        name,
        definition,
      }),
    ),
  );
const publish = async (
  { id, revision }: { id: string; revision: number },
  of = site,
) =>
  ok(
    await call("author", "POST", at(`report-drafts/${id}/publish`, of), {
      revision,
    }),
  );
const grant = async (method: "PUT" | "DELETE", report: string, of = site) =>
  ok(
    await call(
      "author",
      method,
      at(`reports/${report}/grants/${people.reader}`, of),
      { access: "viewer" },
    ),
  );
const open = async (who: Who, id: string, of = site) =>
  parseSavedReport(ok(await call(who, "GET", at(`reports/${id}`, of))));

async function addPin(who: Who, report_id: string, chart: string, of = site) {
  const path = at(`home-report-pins/${randomUUID()}`, of);
  const pin = parseHomeReportPin(
    ok(await call(who, "PUT", path, { report_id, chart_id: chart })),
  );
  assert.ok(pin.state === "available");
  return pin;
}
async function pinNow(who: Who, id: string) {
  const listed = ok(await call(who, "GET", at("home-report-pins")));
  const pin = parseHomeReportPins(listed).find((each) => each.id === id);
  assert.ok(pin);
  return pin;
}

const start = (who: Who, source: object, of = site) =>
  call(who, "POST", at("report-runs", of), { id: randomUUID(), source });
async function run(who: Who, source: object, of = site) {
  const { id } = parseReportRun(ok(await start(who, source, of), 202));
  for (let tries = 0; tries < 200; tries += 1) {
    const now = parseReportRun(
      ok(await call(who, "GET", at(`report-runs/${id}`, of))),
    );
    if (now.state !== "running") {
      assert.equal(now.state, "ready");
      return { id, results: now.results ?? [] };
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the run never finished");
}

function figures(result: ReportResult | undefined) {
  assert.ok(result);
  const { total, groups } = projectReportChart(result);
  return [total.value, groups.map(({ key, value }) => [key, value])];
}
const LINE_3_COUNT = [
  3,
  [
    ["2", 1],
    ["3", 2],
  ],
];
const LINE_3_HOURS = [
  6,
  [
    ["2", 2],
    ["3", 4],
  ],
];
const SITE_COUNT = [
  4,
  [
    ["2", 2],
    ["3", 2],
  ],
];

it("takes a template to a Line 3 report, and keeps linked and copied charts true to their source and access", async () => {
  const model = filterReportChart(
    groupReportChart(newReportChart(randomUUID(), "backlog_count"), "priority"),
    { location: line4 },
  );
  const template_id = randomUUID();
  ok(
    await call("author", "PUT", at(`report-templates/${template_id}`), {
      name: "Line backlog",
      revision: 0,
      definition: reportTemplateOf({ charts: [model] }, randomUUID),
    }),
  );
  const template = parseSavedReportTemplates(
    ok(await call("author", "GET", at("report-templates"))),
  ).find(({ id }) => id === template_id)?.definition;
  assert.ok(template);
  assert.deepEqual(
    template.choose.map(({ field }) => field),
    ["location"],
  );
  assert.ok("missing" in reportFromTemplate(template, [], randomUUID));
  const made = reportFromTemplate(
    template,
    template.choose.map((choice) => ({ ...choice, id: line3 })),
    randomUUID,
  );
  assert.ok("definition" in made);
  const [chart] = made.definition.charts;
  assert.ok(chart);

  const report = {
    id: randomUUID(),
    name: "Line 3 backlog",
    definition: made.definition,
  };
  const first = await saveDraft(report, 0);
  const preview = await run("author", { kind: "draft", draft_id: first.id });
  assert.deepEqual(figures(preview.results[0]), LINE_3_COUNT);
  gone(await call("author", "GET", at(`reports/${report.id}`)));
  await publish(first);
  gone(await call("reader", "GET", at(`reports/${report.id}`)));
  await grant("PUT", report.id);

  const opened = await open("reader", report.id);
  assert.deepEqual(opened.definition, made.definition);
  const pin = await addPin("reader", report.id, chart.id);
  const copy_id = randomUUID();
  const copied = homeWidgetFromReport(
    opened.definition,
    chart.id,
    copy_id,
    "My Line 3",
  );
  assert.ok(copied);
  const copy = parseHomeWidget(
    ok(
      await call("reader", "PUT", at(`home-widgets/${copy_id}`), {
        ...copied,
        revision: 0,
      }),
    ),
  );
  const located = ({ field }: { field: string }) => field === "location";
  assert.deepEqual(homeReportPinFilters(pin, {}).find(located), {
    field: "location",
    from: "source",
    value: line3,
  });
  assert.deepEqual(homeWidgetFilters(copy, {}).find(located), {
    field: "location",
    from: "own",
    value: line3,
  });

  const seen = async () => {
    const home = { kind: "home", widgets: [pin.id, copy.id] };
    const { id, results } = await run("reader", home);
    const cards = [
      homeReportPinCard(await pinNow("reader", pin.id), {}, results),
      homeWidgetCard(copy, {}, results),
    ].map((card) => {
      assert.ok(card.state === "shown");
      return figures(card.result);
    });
    return { id, cards };
  };
  assert.deepEqual((await seen()).cards, [LINE_3_COUNT, LINE_3_COUNT]);

  const { revision } = await open("author", report.id);
  const wider = filterReportChart(chart, { location: null });
  const next = await saveDraft(
    { ...report, definition: { charts: [wider] } },
    revision,
  );
  assert.deepEqual((await seen()).cards, [LINE_3_COUNT, LINE_3_COUNT]);
  await publish(next);
  const last = await seen();
  assert.deepEqual(last.cards, [SITE_COUNT, LINE_3_COUNT]);

  await grant("DELETE", report.id);
  assert.deepEqual(await pinNow("reader", pin.id), {
    id: pin.id,
    report_id: report.id,
    chart_id: chart.id,
    state: "unavailable",
  });
  gone(await call("reader", "GET", at(`report-runs/${last.id}`)));
  gone(await start("reader", { kind: "home", widgets: [pin.id] }));
  const alone = await run("reader", { kind: "home", widgets: [copy.id] });
  assert.deepEqual(figures(alone.results[0]), LINE_3_COUNT);

  const member = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, people.reader],
  );
  const setRoles = (roles: string[]) =>
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member.rows[0]?.id ?? "", { roles }),
    );
  await setRoles(["Requester"]);
  try {
    gone(await call("reader", "GET", at("home-widgets")));
    gone(await start("reader", { kind: "home", widgets: [copy.id] }));
    gone(await call("reader", "GET", at(`report-runs/${alone.id}`)));
  } finally {
    await setRoles(["Viewer"]);
  }
});

const askFor = (
  request: string,
  chart: ReportChart | null = null,
  earlier: string[] = [],
) =>
  call("author", "POST", at("report-drafts/ask"), {
    request,
    earlier,
    chart,
    picked: { measure: null, asset_type: null },
  });
async function drafted(...asked: Parameters<typeof askFor>) {
  const reply = parseReportDraftReply(ok(await askFor(...asked)));
  assert.ok(reply.kind === "draft", JSON.stringify(reply));
  return reply;
}
const LINE_3_REQUEST = "Show Line 3 backlog by priority";
const COUNT_BY_PRIORITY = { measure: "backlog_count", group: "priority" };

it("drafts a Line 3 chart from a blank report, refines, undoes and redoes it, then publishes and pins it", async () => {
  changes = COUNT_BY_PRIORITY;
  const { chart: counted, assumptions } = await drafted(LINE_3_REQUEST);
  assert.partialDeepStrictEqual(counted, {
    ...COUNT_BY_PRIORITY,
    filters: { location: line3 },
  });
  assert.deepEqual(
    assumptions.filter(({ kind }) => kind === "location"),
    [{ kind: "location", name: "Line 3" }],
  );
  changes = { measure: "backlog_hours" };
  const { chart: hours } = await drafted("Use backlog hours", counted, [
    LINE_3_REQUEST,
  ]);
  assert.partialDeepStrictEqual(hours, {
    id: counted.id,
    measure: "backlog_hours",
    group: "priority",
    filters: { location: line3 },
  });
  assert.equal(sent.length, 2);
  for (const hidden of [line3, line4, "Line 4"])
    assert.ok(!JSON.stringify(sent).includes(hidden), hidden);

  const name = "Line 3 hours";
  const content = (...charts: ReportChart[]) => ({
    name,
    definition: { charts },
  });
  const edits = changeReport(
    changeReport(startReportEdits(content()), content(counted)),
    content(hours),
  );
  const undone = undoReport(edits);
  assert.deepEqual(undoReport(undone).present.definition.charts, []);
  const preview = async (definition: ReportDefinition) => {
    const source = { kind: "definition", name, definition };
    const { results } = await run("author", source);
    return figures(results[0]);
  };
  const original = resolvedReportDefinition(undone.present.definition);
  assert.ok(original);
  assert.deepEqual(await preview(original), LINE_3_COUNT);
  const { present } = redoReport(undone);
  const definition = resolvedReportDefinition(present.definition);
  assert.ok(definition);
  assert.deepEqual(await preview(definition), LINE_3_HOURS);

  const report = { id: randomUUID(), ...present, definition };
  await publish(await saveDraft(report, 0));
  const pin = await addPin("author", report.id, counted.id);
  const { results } = await run("author", { kind: "home", widgets: [pin.id] });
  const card = homeReportPinCard(pin, {}, results);
  assert.ok(card.state === "shown");
  assert.deepEqual(figures(card.result), LINE_3_HOURS);
});

it("never answers for the whole site when the location asked for is missing, unclear or the provider's", async () => {
  const place = (name: string, parent_id: string) =>
    withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "location", { site_id: site, name, parent_id }),
    );
  const dock3 = await place("Example Dock", line3);
  await place("Example Dock", line4);
  const bay = await place("Bay 5", line4);
  const notHere = [409, { error: "record_not_here" }];
  const unclear = [200, { kind: "none", reason: "unavailable" }];
  const answered = async (...asked: Parameters<typeof askFor>) => {
    const { status, body } = await askFor(...asked);
    return [status, body];
  };

  changes = COUNT_BY_PRIORITY;
  // Line 9 is at the author's other site; Line 7 is nowhere.
  for (const line of ["Line 7", "Line 9"])
    assert.deepEqual(
      await answered(`Show ${line} backlog by priority`),
      notHere,
      line,
    );
  for (const words of [
    "Show Example Dock backlog by priority",
    "Show Line 3 and Line 4 backlog by priority",
    "Show backlog by priority except Line 3",
    "Show backlog by priority in location Missing Dock",
    "Show backlog by priority for Room Blue",
    "Show backlog by priority for Line CC",
    "Show backlog by priority in Warehouse East",
    "Show backlog in Line 4 or Bay 5",
    "Show backlog in Line 3, excluding its child locations",
  ])
    assert.deepEqual(await answered(words), unclear, words);
  const onLine3 = filterReportChart(
    newReportChart(randomUUID(), "backlog_count"),
    { location: line3 },
  );
  for (const words of [
    "Show all locations instead",
    "Remove location filter",
    "Use backlog hours without any location filter",
  ])
    assert.deepEqual(await answered(words, onLine3), unclear, words);
  assert.equal(sent.length, 0);

  const inside = await drafted("Show Line 3 Example Dock backlog by priority");
  assert.partialDeepStrictEqual(inside.chart.filters, { location: dock3.id });

  changes = { ...COUNT_BY_PRIORITY, location: line4 };
  assert.deepEqual(await answered(LINE_3_REQUEST), unclear);

  changes = COUNT_BY_PRIORITY;
  whileAnswering = async () => {
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "location", bay.id, { name: "Bay 6" }),
    );
  };
  assert.deepEqual(
    await answered("Show Bay 5 backlog by priority"),
    notHere,
    "renamed while the AI was answering",
  );
});

/** Due on day 4 and missed; due on day 7, one done that day and one missed. */
async function makePms() {
  for (const [asset_id, due] of [
    [filler, 4],
    [capper, 7],
    [packer, 7],
  ] as const) {
    clock = START;
    const { pm } = ok(
      await call("planner", "POST", at("pms", rateSite), {
        asset_id,
        title: "Inspect seals",
        interval_days: 10,
        start_on: on(due - 10),
        lead_days: 7,
      }),
      201,
    );
    if (asset_id !== capper) continue;
    const detail = ok(
      await call("planner", "GET", at(`pms/${pm.id}`, rateSite)),
    );
    const order: string = detail.open_work_order.id;
    const move = async (kind: string, from: string) =>
      ok(
        await call("planner", "POST", `work-orders/${order}/${kind}`, { from }),
      );
    await move("plan", "approved");
    await readyToSchedule(h.appPool, people.planner, order);
    await move("schedule", "planned");
    await move("start", "scheduled");
    clock = START + due * DAY;
    await move("complete", "in_progress");
  }
}

it("compares a published on-time rate, and carries its moving dates and selection to a linked report", async () => {
  await makePms();
  clock = START + 11 * DAY;
  const total = (field: string) => ({
    kind: "sum" as const,
    of: { kind: "field" as const, field },
    where: null,
  });
  const byAsset = () => {
    const chart = groupReportChart(
      newReportChart(randomUUID(), "pm_compliance"),
      "asset",
    );
    assert.ok(chart.measure === "pm_compliance");
    return chart;
  };
  const detail: Report = {
    id: randomUUID(),
    name: "PM detail",
    definition: { charts: [byAsset()] },
  };
  const rate: ReportChart = {
    ...byAsset(),
    dates: { kind: "inherit" },
    calculation: {
      name: "On-time rate",
      description: null,
      formula: {
        expression: {
          kind: "percentage",
          left: total("on_time"),
          right: total("due"),
        },
        classes: null,
        formats: [],
      },
      comparison: { kind: "matched_elapsed" },
    },
  };
  const overview: Report = {
    id: randomUUID(),
    name: "PM overview",
    definition: {
      charts: [rate],
      dates: {
        period: { kind: "rolling", days: 5 },
        comparison: { kind: "matched_elapsed" },
      },
      pages: {
        ...startReportPages([rate], randomUUID),
        links: [
          {
            from: rate.id,
            report: detail.id,
            pass: { dates: true, filters: [] },
          },
        ],
      },
    },
  };
  for (const report of [detail, overview]) {
    await publish(await saveDraft(report, 0, rateSite), rateSite);
    await grant("PUT", report.id, rateSite);
  }

  const pin = await addPin("reader", overview.id, rate.id, rateSite);
  const pinned = await run(
    "reader",
    { kind: "home", widgets: [pin.id] },
    rateSite,
  );
  const source = { kind: "report", report_id: overview.id, view_id: null };
  const read = await run("reader", source, rateSite);
  for (const [result] of [pinned.results, read.results]) {
    assert.ok(result?.source === "pm_compliance");
    assert.partialDeepStrictEqual(result.comparison, {
      state: "dated",
      current: {
        dates: { from: on(7), to: on(11) },
        figure: { state: "known", value: "50" },
      },
      previous: {
        dates: { from: on(2), to: on(6) },
        figure: { state: "known", value: "0" },
      },
      change: { value: "50", unit: { kind: "percent" } },
    });
  }

  const [shown] = read.results;
  assert.ok(shown);
  const selection = selectReportGroup(shown, capper);
  assert.ok(selection);
  const { definition } = await open("reader", overview.id, rateSite);
  const follow = () =>
    openLinkedReport(definition, selection, async (id) => {
      const res = await call("reader", "GET", at(`reports/${id}`, rateSite));
      if (res.status === 200) return parseSavedReport(res.body);
      gone(res);
      return { error: "not_found" };
    });
  const opened = await follow();
  assert.ok("arrived" in opened);
  const arrive = async () => {
    const { results } = await run(
      "reader",
      {
        kind: "definition",
        name: "PM detail",
        definition: opened.definition,
      },
      rateSite,
    );
    const [result] = results;
    assert.ok(result?.source === "pm_compliance");
    return result;
  };
  const arrived = await arrive();
  assert.partialDeepStrictEqual(arrived.compliance.range, {
    from: on(7),
    to: on(11),
  });
  assert.partialDeepStrictEqual(projectReportChart(arrived), {
    scope: "site",
    total: { value: 50 },
  });
  const [selected] = connectReportCharts(
    { connections: [] },
    [arrived],
    opened.arrived,
  );
  assert.partialDeepStrictEqual(selected?.shown, {
    scope: "subset",
    total: { value: 100 },
  });

  clock += DAY;
  assert.partialDeepStrictEqual((await arrive()).compliance.range, {
    from: on(8),
    to: on(12),
  });
  await grant("DELETE", detail.id, rateSite);
  assert.deepEqual(await follow(), { error: "not_found" });
});
