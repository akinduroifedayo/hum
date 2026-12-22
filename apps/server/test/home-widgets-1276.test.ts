import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  copyHomeWidgetToReport,
  duplicateHomeWidget,
  filterReportChart,
  groupReportChart,
  type HomeFilters,
  type HomePin,
  type HomeWidget,
  homeReportPinCard,
  homeWidgetCard,
  homeWidgetFromReport,
  monitorPath,
  monitorPinCard,
  monitorPinPath,
  newReportChart,
  openingBacklogView,
  openingPmComplianceView,
  type PmComplianceViewSettings,
  parseHomeFilters,
  parseHomeLayout,
  parseHomePin,
  parseHomePins,
  parseHomeReportPin,
  parseHomeWidget,
  parseHomeWidgets,
  parseMonitorAnswer,
  parseMonitorPinAnswer,
  parsePmComplianceAnswer,
  parseReportEvidencePage,
  parseReportRun,
  parseSavedReportDraft,
  pmComplianceSummaryQuery,
  pmDay,
  pmIsoDay,
  pmPinCard,
  projectReportChart,
  type ReportChart,
  type ReportDefinition,
  type ReportGroup,
  type ReportMeasure,
  type ReportPresentation,
  showReportChartAs,
  siteToday,
} from "@hum/session";
import {
  noonZone,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const DAY = 86_400_000;
const START = Date.now();
const ZONE = noonZone(new Date(START));
/** The site's day `n` days after the PMs were made; they fall due on day 4. */
const on = (n: number) => pmIsoDay(pmDay(siteToday(new Date(START), ZONE)) + n);

let h: SyncHarness;
let clock = START;
let owner = "";
let site = "";
let otherSite = "";
let line3 = "";
let line4 = "";
let otherLine = "";
let phone = "";
let laptop = "";
let colleague = "";
let admin = "";

before(async () => {
  h = await startSyncHarness({ now: () => clock });
  owner = await h.person("Sample Owner");
  const other = await h.person("Sample Colleague");
  const planner = await h.person("Sample Planner");
  site = (
    await h.createSite("Example Bottling 1", [owner, other], ["Viewer"], ZONE)
  ).id;
  otherSite = (await h.createSite("Example Bottling 2", [owner])).id;
  phone = (await h.signIn(owner)).token;
  laptop = (await h.signIn(owner)).token;
  colleague = (await h.signIn(other)).token;
  admin = (await h.signIn(h.admin)).token;
  const planning = (await h.signIn(planner)).token;

  const assets = await withActor(h.pool, h.admin, async (tx) => {
    const add = async (table: string, values: Record<string, unknown>) =>
      (await createRecord(tx, table, { site_id: site, ...values })).id;
    await add("site_member", { person_id: planner, roles: ["Planner"] });
    line3 = await add("location", { name: "Line 3" });
    line4 = await add("location", { name: "Line 4" });
    otherLine = await add("location", { site_id: otherSite, name: "Line 9" });
    const asset = (location_id: string, name: string) =>
      add("asset", { location_id, name });
    const filler = await asset(line3, "Filler F-3");
    const capper = await asset(line3, "Capper C-3");
    const packer = await asset(line4, "Packer P-4");

    const { rows } = await tx.client.query<{ organisation_id: string }>(
      "SELECT organisation_id FROM site WHERE id = $1",
      [site],
    );
    const storeroom_id = await add("storeroom", { name: "Example Stores" });
    const bin_id = await add("storeroom_bin", { storeroom_id, name: "A1" });
    const part_id = await add("part", {
      organisation_id: rows[0]?.organisation_id,
      name: "Example Seal Kit",
      stock_unit: "each",
    });
    const part_bin_id = await add("part_bin", {
      storeroom_id,
      bin_id,
      part_id,
      on_hand: "50.000",
    });
    for (const [location_id, asset_id, amount, daysAgo] of [
      [line3, filler, "12.0000", 20],
      [line3, capper, "8.0000", 1],
      [line4, packer, "5.0000", 1],
    ] as const)
      await add("part_movement", {
        id: randomUUID(),
        part_id,
        part_bin_id,
        location_id,
        asset_id,
        amount,
        quantity: "1.000",
        unit_cost: amount,
        currency: "EUR",
        no_cost: false,
        made_at: new Date(START - daysAgo * DAY).toISOString(),
        pending: false,
        reason: "Bench swap",
      });
    return [filler, capper, packer];
  });
  for (const asset_id of assets) {
    const made = await call(planning, "POST", at("pms"), {
      asset_id,
      title: "Inspect seals",
      interval_days: 10,
      start_on: on(-6),
      lead_days: 4,
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
  }
});
after(() => h?.close());
beforeEach(async () => {
  clock = START;
  for (const { id } of [...(await pins()), ...(await widgets())])
    assert.equal((await call(phone, "DELETE", pinPath(id))).status, 204);
  await setHome({ location: null, asset: null, priority: null });
});

const at = (rest: string, of = site) => `/api/sites/${of}/${rest}`;
const pinPath = (id: string, of = site) => at(`home-pins/${id}`, of);
const widgetPath = (id: string, of = site) => at(`home-widgets/${id}`, of);

async function call(token: string, method: string, to: string, body?: unknown) {
  const res = await h.app.request(to, {
    method,
    headers: { ...h.bearer(token), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  return {
    status: res.status,
    cache: res.headers.get("cache-control"),
    body: res.status === 204 ? null : await res.json(),
  };
}
type Reply = Awaited<ReturnType<typeof call>>;
function ok(res: Reply): unknown {
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.cache, "no-store");
  return res.body;
}
const refusal = ({ status, body }: Reply) => [status, body];
const GONE = [404, { error: "not_found" }];

const pins = async (token = laptop) =>
  parseHomePins(ok(await call(token, "GET", at("home-pins"))));
const widgets = async (token = laptop, of = site) =>
  parseHomeWidgets(ok(await call(token, "GET", at("home-widgets", of))));
const home = async (token = laptop, of = site) =>
  parseHomeFilters(ok(await call(token, "GET", at("home-filters", of))));
const setHome = async (filters: object, token = phone) =>
  parseHomeFilters(
    ok(await call(token, "PATCH", at("home-filters"), { filters })),
  );
const setFilters = (id: string, filters: object, token = phone, of = site) =>
  call(token, "PATCH", `${pinPath(id, of)}/filters`, { filters });
const own = (value: string) => ({ location: { from: "own", value } });

/** Two pins of one view, so only their own filters can tell them apart. */
async function twoPins(): Promise<[string, string]> {
  const view_id = randomUUID();
  const saved = await call(phone, "PUT", at(`pm-compliance-views/${view_id}`), {
    name: `View ${view_id}`,
    revision: 0,
    settings: openingPmComplianceView,
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const ids: [string, string] = [randomUUID(), randomUUID()];
  for (const id of ids)
    assert.equal(
      (
        await call(phone, "PUT", pinPath(id), {
          kind: "pm_compliance",
          view_id,
        })
      ).status,
      200,
    );
  return ids;
}

/** A pin's card over the answer Reports gives for what the pin asks. */
async function pinCard(pin: HomePin | undefined, filters: HomeFilters = {}) {
  assert.ok(pin?.kind === "pm_compliance" && pin.state === "available");
  let asked: PmComplianceViewSettings = pin.settings;
  const note = (view: PmComplianceViewSettings) => {
    asked = view;
    return null;
  };
  assert.equal(pmPinCard(pin, note, filters).state, "unread");
  const query = pmComplianceSummaryQuery(asked.range, asked.filters);
  const res = await call(laptop, "GET", at(`pm-compliance?${query}`));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const answer = parsePmComplianceAnswer(res.body);
  const card = pmPinCard(pin, () => answer, filters);
  assert.ok(card.state === "shown");
  return card;
}

const costOf = (id: string, location: string | null): ReportChart =>
  filterReportChart(newReportChart(id, "cost_total"), { location });
const save = (
  id: string,
  chart: ReportChart,
  {
    revision = 0,
    title = "Cost",
    follows = [] as string[],
    token = phone,
    of = site,
  } = {},
) =>
  call(token, "PUT", widgetPath(id, of), {
    revision,
    chart: { ...chart, id, title },
    home: follows,
  });
const saved = (res: Reply) => parseHomeWidget(ok(res));
async function costWidget(location: string | null, over = {}) {
  const id = randomUUID();
  return saved(await save(id, costOf(id, location), over));
}
const duplicate = (
  widget: HomeWidget,
  id: string,
  { token = phone, of = site } = {},
) => call(token, "PUT", widgetPath(id, of), duplicateHomeWidget(widget, id));

const start = (source: object, token = laptop, of = site) =>
  call(token, "POST", at("report-runs", of), { id: randomUUID(), source });
async function run(source: object) {
  const started = await start(source);
  assert.equal(started.status, 202, JSON.stringify(started.body));
  const { id } = parseReportRun(started.body);
  for (let tries = 0; tries < 200; tries += 1) {
    const now = parseReportRun(
      ok(await call(laptop, "GET", at(`report-runs/${id}`))),
    );
    if (now.state !== "running") {
      assert.equal(now.state, "ready");
      return { ...now, results: now.results ?? [] };
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the run never finished");
}
const runWidgets = (shown: readonly HomeWidget[]) =>
  run({ kind: "home", widgets: shown.map(({ id }) => id) });
const totals = async (shown: readonly HomeWidget[]) =>
  (await runWidgets(shown)).results.map(
    (result) => projectReportChart(result).total.value,
  );

it("keeps Line 3 and Line 4 pins apart over a rolling month", async () => {
  const [first, second] = await twoPins();
  const three = parseHomePin(ok(await setFilters(first, own(line3))));
  ok(await setFilters(second, own(line4)));
  assert.deepEqual((await pins())[0], three);

  clock = START + 6 * DAY;
  const seen = async () =>
    Promise.all((await pins()).map(async (pin) => (await pinCard(pin)).answer));
  const [atThree, atFour] = await seen();
  assert.deepEqual([atThree?.site.due, atFour?.site.due], [2, 1]);

  clock = START + 8 * DAY;
  for (const { range } of await seen())
    assert.deepEqual([range.from, range.to], [on(-21), on(8)]);

  const before = await pins();
  ok(await setFilters(first, { location: null }));
  const after = await pins();
  assert.deepEqual(after[1], before[1]);
  assert.ok(after[0] && !("filters" in after[0]));
  assert.equal((await pinCard(after[0])).answer.site.due, 3);
});

it("filters by Home only the pins told to follow it, and keeps the site's target on the rest", async () => {
  const [follows, whole] = await twoPins();
  ok(await setFilters(follows, { location: { from: "home" } }));
  assert.deepEqual(await setHome({ location: line4 }), { location: line4 });
  clock = START + 6 * DAY;
  const setTarget = (pm_compliance_target: number | null) =>
    withActor(h.appPool, h.admin, (tx) =>
      updateRecord(tx, "site", site, { pm_compliance_target }),
    );
  await setTarget(90);
  try {
    const filters = await home();
    const listed = await pins();
    const part = await pinCard(
      listed.find(({ id }) => id === follows),
      filters,
    );
    assert.equal(part.answer.site.due, 1);
    assert.equal(part.judgement, null);
    assert.equal(part.targetNote, "Targets apply to the whole site");
    const site = await pinCard(
      listed.find(({ id }) => id === whole),
      filters,
    );
    assert.equal(site.answer.site.due, 3);
    assert.deepEqual(site.judgement, { target: 90, state: "below_target" });
  } finally {
    await setTarget(null);
  }
});

it("reads a pin on Monitor with the filters it has on Home", async () => {
  const [three, follows] = await twoPins();
  ok(await setFilters(three, own(line3)));
  ok(await setFilters(follows, { location: { from: "home" } }));
  await setHome({ location: line4 });
  clock = START + 6 * DAY;
  const due = async (id: string) => {
    const body = ok(await call(laptop, "GET", monitorPinPath(site, id)));
    const card = monitorPinCard(parseMonitorPinAnswer(body, { site, id }).data);
    assert.ok(card.state === "shown" && "answer" in card);
    return [card.view.filters.location, card.answer.site.due];
  };
  assert.deepEqual(await due(three), [line3, 2]);
  assert.deepEqual(await due(follows), [line4, 1]);
  await setHome({ location: null });
  assert.deepEqual(await due(three), [line3, 2]);
  assert.deepEqual(await due(follows), [null, 3]);
});

/** A standalone widget's card on Monitor, which must have figures. */
async function monitorCard(id: string) {
  const body = ok(await call(laptop, "GET", monitorPinPath(site, id)));
  const card = monitorPinCard(parseMonitorPinAnswer(body, { site, id }).data);
  assert.ok(card.state === "shown" && "figures" in card);
  return card;
}
const monitorPins = async () => {
  const { filters } = openingBacklogView;
  const body = ok(
    await call(laptop, "GET", monitorPath(site, "pins", filters)),
  );
  return parseMonitorAnswer("pins", body, { site, filters }).data;
};

it("reads standalone widgets on Monitor with Home's figures, in every shape, without keeping runs", async () => {
  const kinds: [ReportMeasure, ReportGroup | null, ReportPresentation][] = [
    ["cost_total", "asset", "bar"],
    ["parts_issued", "part", "table"],
    ["downtime", null, "headline"],
    ["backlog_count", "priority", "bar"],
    ["pm_compliance", null, "table"],
  ];
  const made: HomeWidget[] = [];
  for (const [measure, group, presentation] of kinds) {
    const id = randomUUID();
    const chart = groupReportChart(newReportChart(id, measure), group);
    made.push(
      saved(
        await save(id, showReportChartAs(chart, presentation), {
          title: measure,
        }),
      ),
    );
  }
  const { results } = await runWidgets(made);
  const runs = async () =>
    (await h.pool.query("SELECT id FROM report_run")).rowCount;
  const kept = await runs();
  const cards = await Promise.all(made.map(({ id }) => monitorCard(id)));
  const onHome = made.map((widget) => {
    const card = homeWidgetCard(widget, {}, results);
    assert.ok(card.state === "shown");
    return card;
  });
  assert.deepEqual(
    cards.map(({ name, chart, figures }) => ({ name, chart, figures })),
    onHome.map(({ name, chart, figures }) => ({ name, chart, figures })),
  );
  assert.equal(cards[0]?.figures.total.value, 25);
  assert.equal(cards[1]?.figures.total.value, 3);
  assert.equal(await runs(), kept);
});

it("lists every kind of pin on Monitor in Home's order, and follows Home only where a widget asks", async () => {
  const [first, second] = await twoPins();
  const follows = await costWidget(null, { follows: ["location"] });
  const own = await costWidget(line3);
  assert.deepEqual(
    (await monitorPins()).map(({ id, kind }) => [id, kind]),
    [
      [first, "pm_compliance"],
      [second, "pm_compliance"],
      [follows.id, "widget"],
      [own.id, "widget"],
    ],
  );
  const values = async () => [
    (await monitorCard(follows.id)).figures.total.value,
    (await monitorCard(own.id)).figures.total.value,
  ];
  assert.deepEqual(await values(), [25, 20]);
  await setHome({ location: line4 });
  assert.deepEqual(await values(), [5, 20]);
  clock = START + 15 * DAY;
  assert.deepEqual(await values(), [5, 8]);
});

it("fails an unreadable widget on Monitor alone, leaving the list and other pins working", async () => {
  const [pin] = await twoPins();
  const good = await costWidget(line3);
  const broken = await costWidget(line4);
  const { chart } = broken;
  await withActor(h.appPool, owner, (tx) =>
    updateRecord(tx, "home_pin", broken.id, {
      widget: JSON.stringify({
        chart: { ...chart, measure: "retired" },
        home: [],
      }),
    }),
  );
  try {
    const path = monitorPinPath(site, broken.id);
    const res = await h.app.request(path, { headers: h.bearer(laptop) });
    assert.equal(res.status, 500);
    assert.ok((await monitorPins()).some(({ id }) => id === broken.id));
    assert.equal((await monitorCard(good.id)).figures.total.value, 20);
    ok(await call(laptop, "GET", monitorPinPath(site, pin)));
  } finally {
    const removed = await call(phone, "DELETE", pinPath(broken.id));
    assert.equal(removed.status, 204);
  }
});

it("reads a widget on Monitor only for its owner, while they may read the site", async () => {
  const widget = await costWidget(line3, { title: "Only mine" });
  for (const [token, of] of [
    [colleague, site],
    [admin, site],
    [phone, otherSite],
  ] as const)
    assert.deepEqual(
      refusal(await call(token, "GET", monitorPinPath(of, widget.id))),
      GONE,
    );
  const member = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, owner],
  );
  const setRoles = (roles: string[]) =>
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member.rows[0]?.id ?? "", { roles }),
    );
  await setRoles(["Requester"]);
  try {
    assert.deepEqual(
      refusal(await call(laptop, "GET", monitorPinPath(site, widget.id))),
      GONE,
    );
  } finally {
    await setRoles(["Viewer"]);
  }
  await monitorCard(widget.id);
  assert.equal((await call(phone, "DELETE", pinPath(widget.id))).status, 204);
  assert.deepEqual(
    refusal(await call(laptop, "GET", monitorPinPath(site, widget.id))),
    GONE,
  );
});

it("keeps changes to different Home filters from two devices", async () => {
  await Promise.all([
    setHome({ location: line3 }, phone),
    setHome({ priority: "2" }, laptop),
  ]);
  assert.deepEqual(await home(), { location: line3, priority: "2" });
  assert.deepEqual(await setHome({ location: null }), { priority: "2" });
  assert.deepEqual(await home(phone), { priority: "2" });
});

it("refuses filters it can't use, and another site's records without saying they exist", async () => {
  const [pin] = await twoPins();
  for (const id of [otherLine, randomUUID()])
    for (const res of [
      await call(phone, "PATCH", at("home-filters"), {
        filters: { location: id },
      }),
      await setFilters(pin, own(id)),
      await save(randomUUID(), costOf(randomUUID(), id)),
    ])
      assert.deepEqual(refusal(res), [409, { error: "record_not_here" }]);
  assert.deepEqual(
    refusal(await setFilters(pin, { priority: { from: "home" } })),
    [
      400,
      { error: "bad_request", field: "filters", problem: "not_compatible" },
    ],
  );
  for (const res of [
    await setFilters(pin, { location: { from: "report" } }),
    await call(phone, "PATCH", at("home-filters"), { filters: { line: "3" } }),
    await save(randomUUID(), costOf(randomUUID(), null), {
      follows: ["crew"],
    }),
  ])
    assert.deepEqual(refusal(res), [
      400,
      { error: "bad_request", field: "filters" },
    ]);
  assert.deepEqual(await home(), {});
  assert.deepEqual(await widgets(), []);
});

it("runs Line 3 and Line 4 widgets together, and changes one without the other", async () => {
  const three = await costWidget(line3, { title: "Line 3" });
  const four = await costWidget(line4, { title: "Line 4" });
  const both = await runWidgets([three, four]);
  assert.equal(both.name, "Line 3, Line 4");
  assert.equal(both.report_id, null);
  for (const [widget, value] of [
    [three, 20],
    [four, 5],
  ] as const) {
    const card = homeWidgetCard(widget, {}, both.results);
    assert.ok(card.state === "shown");
    assert.equal(card.figures.total.value, value);
  }

  const bars = groupReportChart(four.chart, "asset");
  const changed = saved(
    await save(four.id, bars, { revision: 1, title: "Line 4 by asset" }),
  );
  assert.deepEqual([changed.revision, changed.chart.group], [2, "asset"]);
  assert.deepEqual(await widgets(), [three, changed]);
  assert.equal(homeWidgetCard(changed, {}, both.results).state, "unread");
  assert.deepEqual(await totals([three, changed]), [20, 5]);

  clock = START + 15 * DAY;
  assert.deepEqual(await totals([three, changed]), [8, 5]);
});

it("runs a widget with Home's filters as they are now, and shows its records", async () => {
  const widget = await costWidget(null, { follows: ["location"] });
  assert.deepEqual(await totals([widget]), [25]);
  await setHome({ location: line4 });
  const { id, results } = await runWidgets([widget]);
  assert.equal(homeWidgetCard(widget, await home(), results).state, "shown");
  assert.equal(homeWidgetCard(widget, {}, results).state, "unread");
  const query = `chart=${widget.id}&from=0&limit=10`;
  const page = parseReportEvidencePage(
    ok(await call(laptop, "GET", at(`report-runs/${id}/evidence?${query}`))),
  );
  assert.ok(page.source === "maintenance_cost");
  assert.deepEqual(
    page.rows.map(({ amount }) => Number(amount)),
    [5],
  );
});

it("copies a widget to a report with the same result, and links neither to the other", async () => {
  const widget = await costWidget(null, { follows: ["location"] });
  const filters = await setHome({ location: line3 });
  const report_id = randomUUID();
  const kept = await call(phone, "PUT", at(`reports/${report_id}`), {
    name: "Line 3 cost",
    revision: 0,
    definition: copyHomeWidgetToReport(widget, filters, null, randomUUID),
  });
  assert.equal(kept.status, 200, JSON.stringify(kept.body));
  const reported = async () =>
    (await run({ kind: "report", report_id, view_id: null })).results.map(
      (result) => projectReportChart(result).total.value,
    );
  assert.deepEqual(await reported(), await totals([widget]));

  await setHome({ location: line4 });
  const next = saved(
    await save(widget.id, costOf(widget.id, line4), { revision: 1 }),
  );
  assert.deepEqual(await totals([next]), [5]);
  assert.deepEqual(await reported(), [20]);
});

it("moves a report's shared period on with the days, copied or linked, and links only what is published", async () => {
  const done = (res: Reply) => {
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  };
  const report_id = randomUUID();
  const chart = {
    ...costOf(randomUUID(), null),
    dates: { kind: "inherit" },
  } as ReportChart;
  const over = (days: number): ReportDefinition => ({
    charts: [chart],
    dates: { period: { kind: "rolling", days }, comparison: { kind: "none" } },
  });
  const content = { name: "Shared dates", definition: over(22) };
  done(
    await call(phone, "PUT", at(`reports/${report_id}`), {
      ...content,
      revision: 0,
    }),
  );

  const id = randomUUID();
  const refused = await save(id, chart);
  assert.deepEqual(refusal(refused), [
    400,
    { error: "bad_request", field: "dates" },
  ]);
  const made = homeWidgetFromReport(content.definition, chart.id, id, "Copy");
  assert.ok(made);
  const copy = saved(await save(id, made.chart, { title: "Copy" }));

  const pin_id = randomUUID();
  const readPin = (body: unknown) => {
    const pin = parseHomeReportPin(body);
    assert.ok(pin.state === "available");
    return pin;
  };
  const pinAt = at(`home-report-pins/${pin_id}`);
  const source = { report_id, chart_id: chart.id };
  const add = async () =>
    readPin(done(await call(phone, "PUT", pinAt, source)));
  const pin = await add();
  const both = async () => {
    const { results } = await run({ kind: "home", widgets: [id, pin_id] });
    return {
      results,
      totals: results.map((each) => projectReportChart(each).total.value),
    };
  };
  assert.deepEqual((await both()).totals, [25, 25]);
  clock = START + 15 * DAY;
  const later = await both();
  assert.deepEqual(later.totals, [13, 13]);

  const draft = randomUUID();
  const { revision } = parseSavedReportDraft(
    done(
      await call(phone, "PUT", at(`report-drafts/${draft}`), {
        ...content,
        definition: over(40),
        report_id,
        base: 1,
        revision: 0,
      }),
    ),
  );
  assert.deepEqual(await add(), pin);
  assert.deepEqual((await both()).totals, [13, 13]);
  done(
    await call(phone, "POST", at(`report-drafts/${draft}/publish`), {
      revision,
    }),
  );
  const published = await add();
  assert.equal(homeReportPinCard(pin, {}, later.results).state, "shown");
  assert.equal(homeReportPinCard(published, {}, later.results).state, "unread");
  assert.deepEqual((await both()).totals, [13, 25]);
  assert.deepEqual(await widgets(), [copy]);
  assert.equal((await call(phone, "DELETE", pinPath(pin_id))).status, 204);
});

it("takes a widget filtered by one of the company's equipment types, and no other", async () => {
  const type = await withActor(h.pool, h.admin, async (tx) => {
    const { rows } = await tx.client.query<{ organisation_id: string }>(
      "SELECT organisation_id FROM site WHERE id = $1",
      [site],
    );
    const values = {
      organisation_id: rows[0]?.organisation_id,
      name: "Example Widget Press",
    };
    return (await createRecord(tx, "asset_type", values)).id as string;
  });
  const stops = (id: string, asset_type: string) =>
    filterReportChart(newReportChart(id, "downtime"), { asset_type });
  const id = randomUUID();
  const widget = saved(await save(id, stops(id, type)));
  assert.partialDeepStrictEqual(widget.chart.filters, { asset_type: type });
  const { results } = await runWidgets([widget]);
  assert.equal(homeWidgetCard(widget, {}, results).state, "shown");
  const other = randomUUID();
  assert.deepEqual(refusal(await save(other, stops(other, randomUUID()))), [
    409,
    { error: "record_not_here" },
  ]);
});

it("answers a repeated save, and refuses one over a newer widget", async () => {
  const id = randomUUID();
  const made = saved(await save(id, costOf(id, line3)));
  assert.equal(made.revision, 1);
  assert.deepEqual(saved(await save(id, costOf(id, line3))), made);
  const next = saved(await save(id, costOf(id, line4), { revision: 1 }));
  assert.equal(next.revision, 2);
  const stale = await save(id, costOf(id, null), {
    revision: 1,
    token: laptop,
  });
  assert.deepEqual(refusal(stale), [409, { error: "changed" }]);
  assert.deepEqual(await widgets(), [next]);

  const unknown = randomUUID();
  const missing = await save(unknown, costOf(unknown, null), { revision: 1 });
  assert.deepEqual(refusal(missing), GONE);
});

it("duplicates a widget, and changes or removes either without the other", async () => {
  const source = await costWidget(line3, { follows: ["location"] });
  const copy = saved(await duplicate(source, randomUUID()));
  assert.notEqual(copy.id, source.id);
  assert.deepEqual(await widgets(), [source, copy]);
  assert.deepEqual(await totals([source, copy]), [25, 25]);
  await setHome({ location: line4 });
  assert.deepEqual(await totals([source, copy]), [5, 5]);

  const own = saved(
    await save(copy.id, costOf(copy.id, line3), { revision: 1 }),
  );
  assert.deepEqual(await widgets(), [source, own]);
  assert.deepEqual(await totals([source, own]), [5, 20]);
  const whole = saved(
    await save(source.id, costOf(source.id, null), { revision: 1 }),
  );
  assert.deepEqual(await widgets(), [whole, own]);
  assert.deepEqual(await totals([whole, own]), [25, 20]);

  assert.equal((await call(phone, "DELETE", pinPath(source.id))).status, 204);
  assert.deepEqual(await widgets(), [own]);
  clock = START + 15 * DAY;
  assert.deepEqual(await totals([own]), [8]);
});

it("makes one copy however often a duplicate is repeated, and never undoes a change to it", async () => {
  const source = await costWidget(line3);
  const id = randomUUID();
  const copy = saved(await duplicate(source, id));
  const changed = saved(
    await save(source.id, costOf(source.id, line4), { revision: 1 }),
  );
  assert.deepEqual(saved(await duplicate(source, id)), copy);
  assert.deepEqual(await widgets(), [changed, copy]);

  const next = saved(await save(id, costOf(id, null), { revision: 1 }));
  assert.deepEqual(refusal(await duplicate(source, id)), [
    409,
    { error: "changed" },
  ]);
  assert.deepEqual(await widgets(), [changed, next]);

  assert.equal((await call(phone, "DELETE", pinPath(id))).status, 204);
  assert.deepEqual(refusal(await duplicate(source, id)), GONE);
  assert.deepEqual(await widgets(), [changed]);
});

it("answers a duplicate repeated before the first one lands with the same copy", async () => {
  const source = await costWidget(line3);
  const id = randomUUID();
  const { chart, home } = duplicateHomeWidget(source, id);
  const { repeated } = await withActor(h.appPool, owner, async (tx) => {
    await createRecord(tx, "home_pin", {
      id,
      site_id: site,
      person_id: owner,
      widget: JSON.stringify({ chart, home }),
    });
    const { rows } = await tx.client.query<{ pid: number }>(
      "SELECT pg_backend_pid() AS pid",
    );
    const repeated = duplicate(source, id);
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
    assert.ok(waiting, "the repeat waits for the first save");
    return { repeated };
  });
  const copy = { id, revision: 1, chart, home };
  assert.deepEqual(saved(await repeated), copy);
  assert.deepEqual(await widgets(), [source, copy]);
});

it("places a widget on Home as a pin, and removes it the same way", async () => {
  const [first, second] = await twoPins();
  const widget = await costWidget(line3);
  assert.deepEqual(
    (await pins()).map(({ id }) => id),
    [first, second],
  );
  const placed = async () => {
    const res = await call(laptop, "GET", at("home-layouts/web"));
    return parseHomeLayout(ok(res)).placements.map(({ pin_id }) => pin_id);
  };
  assert.deepEqual(await placed(), [first, second, widget.id]);
  assert.deepEqual(refusal(await setFilters(widget.id, own(line4))), GONE);

  assert.equal((await call(phone, "DELETE", pinPath(widget.id))).status, 204);
  assert.deepEqual(await widgets(), []);
  assert.deepEqual(await placed(), [first, second]);
  for (const res of [
    await save(widget.id, widget.chart, { revision: 1 }),
    await start({ kind: "home", widgets: [widget.id] }),
  ])
    assert.deepEqual(refusal(res), GONE);
});

it("keeps widgets, pin filters and Home filters private to their person and site", async () => {
  const [pin] = await twoPins();
  const widget = await costWidget(line3, { title: "Only mine" });
  await setHome({ location: line3 });
  for (const [token, of] of [
    [colleague, site],
    [admin, site],
    [phone, otherSite],
  ] as const) {
    assert.deepEqual(await widgets(token, of), []);
    assert.deepEqual(await home(token, of), {});
    for (const res of [
      await save(widget.id, widget.chart, { revision: 1, token, of }),
      await setFilters(pin, { location: { from: "home" } }, token, of),
      await call(token, "DELETE", pinPath(widget.id, of)),
      await start({ kind: "home", widgets: [widget.id] }, token, of),
    ])
      assert.deepEqual(refusal(res), GONE);
  }
  assert.deepEqual(
    refusal(await duplicate(widget, randomUUID(), { of: otherSite })),
    [409, { error: "record_not_here" }],
  );
  assert.deepEqual(await widgets(phone, otherSite), []);
  assert.deepEqual(await widgets(), [widget]);
  const trail = await call(admin, "GET", at("audit"));
  assert.equal(trail.status, 200);
  assert.doesNotMatch(
    JSON.stringify(trail.body),
    /Only mine|home_filter|home_pin/,
  );
});

it("checks the person's roles on every call, and gives everything back with access", async () => {
  const [pin] = await twoPins();
  const widget = await costWidget(line3);
  await setHome({ location: line3 });
  const { id: kept } = await runWidgets([widget]);
  const member = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, owner],
  );
  const setRoles = (roles: string[]) =>
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member.rows[0]?.id ?? "", { roles }),
    );
  await setRoles(["Requester"]);
  try {
    for (const res of [
      await call(phone, "GET", at("home-widgets")),
      await save(widget.id, widget.chart, { revision: 1 }),
      await duplicate(widget, randomUUID()),
      await call(phone, "GET", at("home-filters")),
      await call(phone, "PATCH", at("home-filters"), {
        filters: { location: null },
      }),
      await setFilters(pin, own(line4)),
      await start({ kind: "home", widgets: [widget.id] }),
      await call(phone, "GET", at(`report-runs/${kept}`)),
    ])
      assert.deepEqual(refusal(res), GONE);
  } finally {
    await setRoles(["Viewer"]);
  }
  assert.deepEqual(await widgets(), [widget]);
  assert.deepEqual(await home(), { location: line3 });
});

it("has the database hold a widget and Home filters to their owner and shape", async () => {
  const mine = { site_id: site, person_id: owner };
  const insert = (
    table: string,
    values: Record<string, unknown>,
    actor = owner,
  ) => withActor(h.appPool, actor, (tx) => createRecord(tx, table, values));
  const id = randomUUID();
  const widget = JSON.stringify({ chart: costOf(id, null), home: [] });
  await assert.rejects(
    insert("home_pin", { ...mine, id, widget }, h.admin),
    /home_pin_not_owner/,
  );
  for (const over of [{ id: randomUUID() }, { filters: "{}" }])
    await assert.rejects(
      insert("home_pin", { ...mine, id, widget, ...over }),
      /home_pin_widget_whole/,
    );
  const [pin] = await twoPins();
  await assert.rejects(
    withActor(h.appPool, owner, (tx) =>
      updateRecord(tx, "home_pin", pin, { widget }),
    ),
    /home_pin_one_source/,
  );
  await assert.rejects(
    insert("home_filter", { ...mine, filters: "{}" }, h.admin),
    /home_filter_not_owner/,
  );
  await setHome({ location: line3 });
  await assert.rejects(
    insert("home_filter", { ...mine, filters: "{}" }),
    /home_filter_once/,
  );
});
