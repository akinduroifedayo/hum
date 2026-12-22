import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  backlogViewSettings,
  type HomeDesign,
  type HomeReportPin,
  type HomeSurface,
  homeLayoutQuery,
  homeScreen,
  newReportChart,
  openHomeLayout,
  openingBacklogView,
  parseHomeLayout,
  parseHomeLayoutDraft,
  parseHomeLayoutName,
  parseHomePin,
  parseHomePins,
  parseHomeReportPin,
  parseHomeReportPins,
  parseHomeStart,
  parseHomeWidget,
  parseHomeWidgets,
  parseSavedReport,
  parseSavedReportDraft,
  plainHomeDesign,
  type ReportChart,
  type ReportDefinition,
  type SaveHomeLayout,
} from "@hum/session";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const REPORT_NAME = "Restricted report";
const CHART_TITLE = "Restricted chart";

let h: SyncHarness;
let author = "";
let reader = "";
let site = "";
let line3 = "";
let readerId = "";
let report = "";
let chart: ReportChart;
let saved = "";
let widget = "";
let linked = "";

before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());
beforeEach(async () => {
  const tag = randomUUID().slice(0, 8);
  const authorId = await h.person(`Sample Author ${tag}`);
  readerId = await h.person(`Sample Reader ${tag}`);
  site = (await h.createSite(`Example ${tag}`, [authorId, readerId])).id;
  author = (await h.signIn(authorId)).token;
  reader = (await h.signIn(readerId)).token;
  line3 = await withActor(
    h.pool,
    h.admin,
    async (tx) =>
      (await createRecord(tx, "location", { site_id: site, name: "Line 3" }))
        .id,
  );

  report = randomUUID();
  chart = {
    ...newReportChart(randomUUID(), "cost_total"),
    title: CHART_TITLE,
    dates: { kind: "inherit" },
  } as ReportChart;
  ok(
    await call(author, "PUT", `reports/${report}`, {
      name: REPORT_NAME,
      revision: 0,
      definition: over(22),
    }),
    parseSavedReport,
  );
  await share();

  const view = randomUUID();
  done(
    await call(reader, "PUT", `backlog-views/${view}`, {
      name: "Shift start",
      revision: 0,
      settings: backlogViewSettings(openingBacklogView),
    }),
  );
  [saved, widget, linked] = [randomUUID(), randomUUID(), randomUUID()];
  ok(
    await call(reader, "PUT", `home-pins/${saved}`, {
      kind: "backlog",
      view_id: view,
    }),
    parseHomePin,
  );
  ok(
    await call(reader, "PUT", `home-widgets/${widget}`, {
      revision: 0,
      chart: { ...newReportChart(widget, "backlog_count"), title: "My chart" },
      home: [],
    }),
    parseHomeWidget,
  );
  ok(
    await call(reader, "PUT", `home-report-pins/${linked}`, {
      report_id: report,
      chart_id: chart.id,
    }),
    parseHomeReportPin,
  );
});

async function call(
  token: string,
  method: string,
  path: string,
  body?: unknown,
) {
  const res = await h.app.request(`/api/sites/${site}/${path}`, {
    method,
    headers: { ...h.bearer(token), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  return {
    status: res.status,
    body: res.status === 204 ? null : await res.json(),
  };
}
type Answer = Awaited<ReturnType<typeof call>>;
const done = (res: Answer) =>
  assert.equal(res.status, 200, JSON.stringify(res.body));
const ok = <T>(res: Answer, parse: (body: unknown) => T): T => {
  done(res);
  return parse(res.body);
};
const NOT_FOUND = { status: 404, body: { error: "not_found" } };
const CHANGED = { status: 409, body: { error: "home_layout_changed" } };

const over = (days: number): ReportDefinition => ({
  charts: [chart],
  dates: { period: { kind: "rolling", days }, comparison: { kind: "none" } },
});
const grant = () => `reports/${report}/grants/${readerId}`;
const share = async () =>
  done(await call(author, "PUT", grant(), { access: "viewer" }));
const revoke = async () => done(await call(author, "DELETE", grant()));

async function named(name: string) {
  const id = randomUUID();
  const path = `home-layout-names/${id}`;
  ok(
    await call(reader, "PUT", path, { name, revision: 0 }),
    parseHomeLayoutName,
  );
  return id;
}
const at = (surface: HomeSurface, layout: string | null) =>
  `home-layouts/${surface}${homeLayoutQuery(layout)}`;
const draftAt = (surface: HomeSurface, layout: string | null) =>
  `home-layouts/${surface}/draft${homeLayoutQuery(layout)}`;
const read = async (surface: HomeSurface, layout: string | null) =>
  ok(await call(reader, "GET", at(surface, layout)), parseHomeLayout);
const save = async (
  surface: HomeSurface,
  layout: string | null,
  input: SaveHomeLayout,
) => ok(await call(reader, "PUT", at(surface, layout), input), parseHomeLayout);

const placements = (): SaveHomeLayout["placements"] => [
  { pin_id: linked, size: "large" },
  { pin_id: widget, size: "small" },
  { pin_id: saved, size: "medium" },
];
const design = (): HomeDesign => ({
  ...plainHomeDesign,
  widgets: [
    { pin_id: linked, title: null, color: "teal", section_id: null },
    { pin_id: widget, title: "Mine", color: "rose", section_id: null },
  ],
});

const everyPin = async () => [
  ...ok(await call(reader, "GET", "home-pins"), parseHomePins),
  ...ok(await call(reader, "GET", "home-widgets"), parseHomeWidgets),
  ...ok(await call(reader, "GET", "home-report-pins"), parseHomeReportPins),
];
async function linkedPin(): Promise<HomeReportPin> {
  const res = await call(reader, "GET", "home-report-pins");
  const [pin] = ok(res, parseHomeReportPins);
  assert.ok(pin);
  return pin;
}
const run = (widgets: string[]) =>
  call(reader, "POST", "report-runs", {
    id: randomUUID(),
    source: { kind: "home", widgets },
  });

it("places saved views, widgets and linked charts together, apart on each layout and device", async () => {
  const nights = await named("Nights");
  const web = await save("web", nights, {
    revision: 0,
    placements: placements(),
    design: design(),
  });
  const phone = await save("phone", nights, {
    revision: 0,
    placements: placements().slice(1),
  });
  assert.deepEqual(phone.to_add, [
    { pin_id: linked, size: "large", title: null, color: "teal" },
  ]);
  assert.deepEqual(await read("web", nights), web);
  assert.deepEqual((await read("web", null)).design, plainHomeDesign);

  const pins = await everyPin();
  const shown = homeScreen(pins, web, openHomeLayout(nights));
  assert.deepEqual(
    shown?.groups[0]?.widgets.map(({ pin, title }) => [pin.id, title]),
    [
      [linked, null],
      [widget, "Mine"],
      [saved, null],
    ],
  );
});

it("keeps a revoked chart's place in a draft without its name, and gives the chart back with access", async () => {
  const nights = await named("Nights");
  const own = { location: { from: "own", value: line3 } };
  ok(
    await call(reader, "PATCH", `home-report-pins/${linked}/filters`, {
      filters: own,
    }),
    parseHomeReportPin,
  );
  const input = { revision: 0, placements: placements(), design: design() };
  const path = draftAt("web", nights);
  const drafted = ok(
    await call(reader, "PUT", path, input),
    parseHomeLayoutDraft,
  );

  await revoke();
  const resumed = await call(reader, "GET", path);
  assert.deepEqual(ok(resumed, parseHomeLayoutDraft), drafted);
  const listed = await call(reader, "GET", "home-report-pins");
  assert.deepEqual(ok(listed, parseHomeReportPins), [
    {
      id: linked,
      report_id: report,
      chart_id: chart.id,
      state: "unavailable",
    },
  ]);
  for (const { body } of [resumed, listed])
    assert.doesNotMatch(
      JSON.stringify(body),
      new RegExp(`${REPORT_NAME}|${CHART_TITLE}`),
    );
  assert.deepEqual(await run([widget, linked]), NOT_FOUND);

  assert.deepEqual(
    await call(reader, "PUT", at("web", nights), input),
    CHANGED,
  );
  const kept = await save("web", nights, {
    ...input,
    revision: drafted.revision,
  });
  assert.deepEqual(
    [kept.placements, kept.design, kept.has_draft],
    [placements(), design(), false],
  );

  await share();
  const back = await linkedPin();
  assert.ok(back.state === "available");
  assert.deepEqual([back.chart.title, back.filters], [CHART_TITLE, own]);
  assert.deepEqual(await read("web", nights), kept);
});

it("lets a revoked chart be taken off Home, out of an open draft too", async () => {
  const input = { revision: 0, placements: placements(), design: design() };
  const path = draftAt("web", null);
  const drafted = ok(
    await call(reader, "PUT", path, input),
    parseHomeLayoutDraft,
  );
  await revoke();
  const removed = await call(reader, "DELETE", `home-pins/${linked}`);
  assert.equal(removed.status, 204);
  const resumed = ok(await call(reader, "GET", path), parseHomeLayoutDraft);
  assert.deepEqual(resumed.placements, placements().slice(1));
  assert.deepEqual(
    resumed.design.widgets.map(({ pin_id }) => pin_id),
    [widget],
  );
  assert.deepEqual(
    await call(reader, "PUT", path, { ...input, revision: drafted.revision }),
    { status: 409, body: { error: "home_pins_changed" } },
  );
});

it("follows the report's published period in every layout, and never a draft's", async () => {
  const nights = await named("Nights");
  const input = { revision: 0, placements: placements() };
  const layouts = [
    await save("web", null, input),
    await save("web", nights, input),
  ];
  const days = async () => {
    const pin = await linkedPin();
    assert.ok(pin.state === "available" && pin.chart.dates?.kind === "own");
    return pin.chart.dates.dates.period;
  };
  assert.deepEqual(await days(), { kind: "rolling", days: 22 });

  const draft = randomUUID();
  const { revision } = ok(
    await call(author, "PUT", `report-drafts/${draft}`, {
      report_id: report,
      base: 1,
      revision: 0,
      name: REPORT_NAME,
      definition: over(40),
    }),
    parseSavedReportDraft,
  );
  assert.deepEqual(await days(), { kind: "rolling", days: 22 });
  ok(
    await call(author, "POST", `report-drafts/${draft}/publish`, { revision }),
    parseSavedReport,
  );
  assert.deepEqual(await days(), { kind: "rolling", days: 40 });
  assert.deepEqual(
    [await read("web", null), await read("web", nights)],
    layouts,
  );
});

it("keeps a draft from everyone else, and from its person while they can't read the site", async () => {
  const nights = await named("Nights");
  const input = { revision: 0, placements: placements(), design: design() };
  const path = draftAt("web", nights);
  const drafted = await call(reader, "PUT", path, input);
  assert.equal(drafted.status, 200);
  assert.deepEqual(await call(author, "GET", path), NOT_FOUND);

  const member = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, readerId],
  );
  const setRoles = (roles: string[]) =>
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member.rows[0]?.id ?? "", { roles }),
    );
  await setRoles(["Requester"]);
  for (const res of [
    await call(reader, "GET", path),
    await call(reader, "PUT", path, { ...input, revision: 1 }),
    await call(reader, "PUT", at("web", nights), { ...input, revision: 1 }),
  ])
    assert.deepEqual(res, NOT_FOUND);
  await setRoles(["Viewer"]);
  assert.deepEqual(await call(reader, "GET", path), drafted);
});

it("counts a linked chart as a Home of the person's own, revoked or not", async () => {
  for (const id of [saved, widget])
    assert.equal((await call(reader, "DELETE", `home-pins/${id}`)).status, 204);
  await revoke();
  const started = ok(await call(reader, "GET", "home-start"), parseHomeStart);
  assert.deepEqual([started.has_own, started.start], [true, { kind: "own" }]);
});
