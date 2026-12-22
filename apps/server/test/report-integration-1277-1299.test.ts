import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  isReportBacklogChart,
  newReportChart,
  parseHomeLayout,
  parseHomeReportPin,
  parseHomeReportPins,
  parseHomeWidgets,
  parseReportDeletion,
  parseReportExport,
  parseReportRun,
  parseReportSnapshot,
  parseReportVersions,
  parseSavedReport,
  parseSavedReportDraft,
  type ReportBacklogChart,
  type ReportChart,
  type ReportDefinition,
  type ReportDependentChoice,
} from "@hum/session";
import { pinnedReports } from "../src/home-report-pins.ts";
import { createReportTrash } from "../src/report-trash.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let site = "";
let line3 = "";
const people = { owner: "", reader: "" };
const tokens = { owner: "", reader: "" };
type Who = keyof typeof tokens;

before(async () => {
  h = await startSyncHarness();
  people.owner = await h.person("Sample Owner");
  people.reader = await h.person("Sample Reader");
  site = (
    await h.createSite("Example Bottling 1", [people.owner, people.reader])
  ).id;
  tokens.owner = (await h.signIn(people.owner)).token;
  tokens.reader = (await h.signIn(people.reader)).token;
  line3 = await withActor(
    h.pool,
    h.admin,
    async (tx) =>
      (await createRecord(tx, "location", { site_id: site, name: "Line 3" }))
        .id,
  );
});
after(() => h?.close());

async function call(who: Who, method: string, rest: string, body?: unknown) {
  const res = await h.app.request(`/api/sites/${site}/${rest}`, {
    method,
    headers: { ...h.bearer(tokens[who]), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
type Answer = Awaited<ReturnType<typeof call>>;
function ok(res: Answer, status = 200) {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
}
const missing = (res: Answer) =>
  assert.deepEqual([res.status, res.body], [404, { error: "not_found" }]);

const plain = (): ReportDefinition => ({
  charts: [newReportChart(randomUUID(), "backlog_count")],
});
async function make(definition = plain()) {
  const id = randomUUID();
  return parseSavedReport(
    ok(
      await call("owner", "PUT", `reports/${id}`, {
        name: `Report ${id}`,
        revision: 0,
        definition,
      }),
    ),
  );
}
type Report = Awaited<ReturnType<typeof make>>;
const share = async ({ id }: Report) =>
  ok(
    await call("owner", "PUT", `reports/${id}/grants/${people.reader}`, {
      access: "viewer",
    }),
  );

async function pin(who: Who, { id, definition }: Report) {
  const path = `home-report-pins/${randomUUID()}`;
  return parseHomeReportPin(
    ok(
      await call(who, "PUT", path, {
        report_id: id,
        chart_id: definition.charts[0]?.id,
      }),
    ),
  );
}
const onLine3 = async (who: Who, id: string) =>
  parseHomeReportPin(
    ok(
      await call(who, "PATCH", `home-report-pins/${id}/filters`, {
        filters: { location: { from: "own", value: line3 } },
      }),
    ),
  );
const pinsOf = async (who: Who, { id }: Report) =>
  parseHomeReportPins(ok(await call(who, "GET", "home-report-pins"))).filter(
    ({ report_id }) => report_id === id,
  );

const trash = (
  { id }: Report,
  choices: readonly ReportDependentChoice[],
  revision = 1,
) => call("owner", "POST", `reports/${id}/trash`, { revision, choices });
const restore = ({ id }: Report) =>
  call("owner", "POST", `report-trash/${id}/restore`);
const dependents = async ({ id }: Report) =>
  parseReportDeletion(
    ok(await call("owner", "GET", `reports/${id}/dependents`)),
  ).dependents;

async function untilReady(read: () => Promise<{ state: string }>) {
  for (let tries = 0; tries < 200; tries += 1) {
    const { state } = await read();
    if (state === "ready") return;
    assert.ok(state === "running" || state === "preparing", state);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("it never finished");
}
async function run(who: Who, source: object) {
  const id = randomUUID();
  const path = `report-runs/${id}`;
  ok(await call(who, "POST", "report-runs", { id, source }), 202);
  const read = async () => parseReportRun(ok(await call(who, "GET", path)));
  await untilReady(read);
  return { id, path, results: (await read()).results };
}

it("offers the owner their own pins as they delete, and never tells of another's", async () => {
  const report = await make();
  await share(report);
  const [first, second] = [
    await pin("owner", report),
    await pin("owner", report),
  ];
  const theirs = await pin("reader", report);
  assert.deepEqual(
    (await dependents(report)).map(({ kind, id, actions }) => ({
      kind,
      id,
      actions,
    })),
    [first, second].map(({ id }) => ({
      kind: "pin",
      id,
      actions: ["leave", "copy", "remove"],
    })),
  );

  const leave = (id: string) => ({ kind: "pin", id, action: "leave" }) as const;
  for (const choices of [
    [],
    [leave(first.id)],
    [leave(first.id), leave(second.id), leave(theirs.id)],
  ]) {
    const res = await trash(report, choices);
    assert.deepEqual([res.status, res.body], [409, { error: "changed" }]);
  }
  assert.equal((await pinsOf("owner", report)).length, 2);
});

it("removes only the pin chosen, and gives the rest back with their overrides", async () => {
  const report = await make();
  await share(report);
  const removed = await pin("owner", report);
  const left = await onLine3("owner", (await pin("owner", report)).id);
  const theirs = await onLine3("reader", (await pin("reader", report)).id);

  ok(
    await trash(report, [
      { kind: "pin", id: removed.id, action: "remove" },
      { kind: "pin", id: left.id, action: "leave" },
    ]),
  );
  for (const [who, kept] of [
    ["owner", left],
    ["reader", theirs],
  ] as const)
    assert.deepEqual(await pinsOf(who, report), [
      {
        id: kept.id,
        report_id: report.id,
        chart_id: kept.chart_id,
        state: "unavailable",
      },
    ]);

  ok(await restore(report));
  assert.deepEqual(await pinsOf("owner", report), [left]);
  assert.deepEqual(await pinsOf("reader", report), [theirs]);
});

const copyOf = (id: string, name = "Kept on Home") =>
  ({ kind: "pin", id, action: "copy", name }) as const;
const widgetsOf = async (who: Who) =>
  parseHomeWidgets(ok(await call(who, "GET", "home-widgets")));
const homeOf = async (who: Who) =>
  parseHomeLayout(ok(await call(who, "GET", "home-layouts/web")));

it("copies a pin into a widget in its place that deleting and restoring never touch", async () => {
  const dates = {
    period: { kind: "rolling", days: 7 },
    comparison: { kind: "none" },
  } as const;
  const report = await make({ ...plain(), dates });
  await share(report);
  const left = await pin("owner", report);
  const { id } = await onLine3("owner", (await pin("owner", report)).id);
  const follows = { filters: { priority: { from: "home" } } };
  ok(await call("owner", "PATCH", `home-report-pins/${id}/filters`, follows));
  const theirs = await onLine3("reader", (await pin("reader", report)).id);
  const before = await homeOf("owner");
  const placements = [
    { pin_id: id, size: "large" },
    ...before.placements.filter(({ pin_id }) => pin_id !== id),
  ];
  const { revision } = before;
  ok(await call("owner", "PUT", "home-layouts/web", { revision, placements }));
  const placed = await homeOf("owner");

  const choices = [
    copyOf(id),
    { kind: "pin", id: left.id, action: "leave" } as const,
  ];
  const gone = ok(await trash(report, choices));
  const copied = async () =>
    (await widgetsOf("owner")).find((widget) => widget.id === id);
  const widget = await copied();
  assert.ok(widget);
  assert.equal(widget.chart.title, "Kept on Home");
  assert.deepEqual(widget.chart.dates, { kind: "own", dates });
  assert.partialDeepStrictEqual(widget.chart.filters, { location: line3 });
  assert.deepEqual(widget.home, ["priority"]);
  assert.deepEqual(await homeOf("owner"), placed);
  const { results } = await run("owner", { kind: "home", widgets: [id] });
  assert.equal(results?.[0]?.chart.id, id);

  assert.deepEqual(ok(await trash(report, choices)), gone);
  assert.deepEqual(await copied(), widget);
  assert.deepEqual(
    (await pinsOf("reader", report)).map((each) => [each.id, each.state]),
    [[theirs.id, "unavailable"]],
  );
  assert.ok(!(await widgetsOf("reader")).some((each) => each.id === theirs.id));

  missing(await call("reader", "POST", `report-trash/${report.id}/restore`));
  const back = parseSavedReport(ok(await restore(report)));
  assert.deepEqual(await pinsOf("owner", report), [left]);
  assert.deepEqual(await pinsOf("reader", report), [theirs]);
  ok(
    await call("owner", "PUT", `reports/${report.id}`, {
      name: report.name,
      revision: back.revision,
      definition: plain(),
    }),
  );
  assert.deepEqual(await copied(), widget);
});

it("copies nothing for a choice that is refused or out of date", async () => {
  const report = await make();
  await share(report);
  const mine = await pin("owner", report);
  const second = await pin("owner", report);
  const theirs = await pin("reader", report);
  const leave = { kind: "pin", id: second.id, action: "leave" } as const;
  const both = [copyOf(mine.id), leave];
  const refused = (res: Answer, status: number, error: string) =>
    assert.deepEqual([res.status, res.body], [status, { error }]);

  refused(
    await call("reader", "POST", `reports/${report.id}/trash`, {
      revision: 1,
      choices: [copyOf(theirs.id)],
    }),
    403,
    "access_refused",
  );
  refused(await trash(report, [...both, copyOf(theirs.id)]), 409, "changed");
  refused(await trash(report, both, 2), 409, "changed");
  const other = await make();
  refused(
    await trash(report, [
      { kind: "pin", id: mine.id, action: "replace", report: other.id },
      leave,
    ]),
    403,
    "access_refused",
  );

  const undone = createReportTrash({
    pool: h.appPool,
    sources: [
      pinnedReports,
      {
        kind: "schedule",
        find: async () => [
          { id: other.id, name: "Sample schedule", actions: ["remove"] },
        ],
        settle: async () => ({ error: "changed" }),
      },
    ],
  });
  assert.deepEqual(
    await undone.trash(people.owner, site, report.id, {
      revision: 1,
      choices: [...both, { kind: "schedule", id: other.id, action: "remove" }],
    }),
    { error: "changed" },
  );
  assert.deepEqual(await pinsOf("owner", report), [mine, second]);
  assert.deepEqual(await pinsOf("reader", report), [theirs]);

  const removed = await call("owner", "DELETE", `home-pins/${mine.id}`);
  assert.equal(removed.status, 204);
  refused(await trash(report, both), 409, "changed");
  assert.deepEqual(await pinsOf("owner", report), [second]);
  const made = [...(await widgetsOf("owner")), ...(await widgetsOf("reader"))];
  const pins = [mine.id, second.id, theirs.id];
  assert.ok(!made.some(({ id }) => pins.includes(id)));
});

it("still offers a pin whose chart is no longer published", async () => {
  const report = await make();
  const pinned = await pin("owner", report);
  ok(
    await call("owner", "PUT", `reports/${report.id}`, {
      name: report.name,
      revision: 1,
      definition: plain(),
    }),
  );
  assert.deepEqual(await dependents(report), [
    {
      kind: "pin",
      id: pinned.id,
      name: report.name,
      actions: ["leave", "remove"],
    },
  ]);
  const refused = await trash(report, [copyOf(pinned.id)], 2);
  assert.deepEqual(
    [refused.status, refused.body],
    [403, { error: "access_refused" }],
  );
  const remove = { kind: "pin", id: pinned.id, action: "remove" } as const;
  ok(await trash(report, [remove], 2));
  ok(await restore(report));
  assert.deepEqual(await pinsOf("owner", report), []);
});

it("ends a Home run and its export once a pinned report closes to the reader", async () => {
  for (const close of [
    (report: Report) => trash(report, []),
    ({ id }: Report) =>
      call("owner", "PUT", `reports/${id}/blocks/${people.reader}`),
  ]) {
    const [closing, open] = [await make(), await make()];
    await share(closing);
    await share(open);
    const pins = [await pin("reader", closing), await pin("reader", open)];
    const widgets = pins.map(({ id }) => id);
    const made = await run("reader", { kind: "home", widgets });
    const file = randomUUID();
    const exported = `${made.path}/exports/${file}`;
    ok(
      await call("reader", "POST", `${made.path}/exports`, {
        id: file,
        format: "summary_csv",
        handoff: "download",
        charts: widgets,
      }),
      202,
    );
    await untilReady(async () =>
      parseReportExport(ok(await call("reader", "GET", exported))),
    );

    ok(await close(closing));
    for (const link of [made.path, exported, `${exported}/file`])
      missing(await call("reader", "GET", link));
    const { rows } = await h.pool.query(
      "SELECT state, content FROM report_run WHERE id = $1",
      [made.id],
    );
    assert.deepEqual(rows, [{ state: "expired", content: null }]);
    missing(
      await call("reader", "POST", "report-runs", {
        id: randomUUID(),
        source: { kind: "home", widgets },
      }),
    );
    await run("reader", { kind: "home", widgets: widgets.slice(1) });
  }
});

function backlogOn(dates: ReportBacklogChart["dates"]): ReportBacklogChart {
  const chart = newReportChart(randomUUID(), "backlog_count");
  assert.ok(isReportBacklogChart(chart));
  return { ...chart, dates };
}

it("reads the earlier close's records from a snapshot as from its run", async () => {
  const dated = backlogOn({
    kind: "own",
    dates: {
      period: { kind: "rolling", days: 7 },
      comparison: { kind: "custom", from: "2099-01-01", to: "2099-01-07" },
    },
  });
  const live = backlogOn({ kind: "live" });
  const report = await make({ charts: [dated, live] });
  const made = await run("owner", {
    kind: "report",
    report_id: report.id,
    view_id: null,
  });
  const snapshot = `report-snapshots/${randomUUID()}`;
  const kept = parseReportSnapshot(
    ok(
      await call("owner", "PUT", snapshot, {
        name: "Before the shutdown",
        run_id: made.id,
      }),
    ),
  );
  assert.deepEqual(kept.content?.results, made.results);

  for (const from of [made.path, snapshot]) {
    const rows = (chart: ReportChart, period = "") =>
      call("owner", "GET", `${from}/evidence?chart=${chart.id}${period}`);
    assert.equal(ok(await rows(dated)).source, "backlog");
    assert.equal(
      ok(await rows(dated, "&period=previous")).source,
      "unavailable",
    );
    missing(await rows(live, "&period=previous"));
    const bad = await rows(dated, "&period=next");
    assert.deepEqual([bad.status, bad.body.field], [400, "period"]);
  }
});

it("keeps the shared period through publishing, history and a restored version", async () => {
  const chart = {
    ...newReportChart(randomUUID(), "pm_compliance"),
    dates: { kind: "inherit" },
  } as ReportChart;
  const over = (days: number): ReportDefinition => ({
    charts: [chart],
    dates: {
      period: { kind: "rolling", days },
      comparison: { kind: "none" },
    },
  });
  const report = await make(over(7));
  const draft = randomUUID();
  ok(
    await call("owner", "PUT", `report-drafts/${draft}`, {
      report_id: report.id,
      base: 1,
      revision: 0,
      name: report.name,
      definition: over(30),
    }),
  );
  const published = parseSavedReport(
    ok(
      await call("owner", "POST", `report-drafts/${draft}/publish`, {
        revision: 1,
      }),
    ),
  );
  assert.deepEqual(published.definition, over(30));

  const versions = `reports/${report.id}/versions`;
  const [latest] = parseReportVersions(
    ok(await call("owner", "GET", versions)),
  ).versions;
  assert.equal(latest?.changes?.dates_changed, true);
  const restored = parseSavedReportDraft(
    ok(
      await call("owner", "POST", `${versions}/1/restore`, {
        draft_id: randomUUID(),
        base: published.revision,
        revision: 0,
      }),
    ),
  );
  assert.deepEqual(restored.definition, over(7));
});
