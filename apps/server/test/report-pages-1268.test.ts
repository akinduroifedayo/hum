import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  newReportChart,
  openLinkedReport,
  parseReportRun,
  parseReportVersions,
  parseSavedReport,
  parseSavedReportDraft,
  parseSavedReportTemplates,
  projectReportChart,
  type ReportDefinition,
  reportFromTemplate,
  reportTemplateOf,
  startReportPages,
} from "@hum/session";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let owner = "";
let site = "";
let token = "";
let reader = "";
let readerToken = "";
let conveyor = "";
let elsewhere = "";

before(async () => {
  h = await startSyncHarness();
  owner = await h.person("Sample Owner");
  reader = await h.person("Sample Reader");
  site = (await h.createSite("Example Bottling 1", [owner, reader])).id;
  const other = (await h.createSite("Example Bottling 2", [owner])).id;
  token = (await h.signIn(owner)).token;
  readerToken = (await h.signIn(reader)).token;
  conveyor = await addAsset(site, "Conveyor 04");
  elsewhere = await addAsset(other, "Conveyor 09");
  await addOrder(conveyor);
  await addOrder(conveyor);
  await addOrder(await addAsset(site, "Filler F-1"));
});
after(() => h?.close());

const addAsset = (at: string, name: string) =>
  withActor(h.appPool, h.admin, async (tx) => {
    const line = await createRecord(tx, "location", {
      site_id: at,
      name: `Line of ${name}`,
    });
    const asset = await createRecord(tx, "asset", {
      site_id: at,
      location_id: line.id,
      name,
    });
    return asset.id;
  });

const addOrder = (asset: string) =>
  withActor(h.appPool, h.admin, (tx) =>
    createRecord(tx, "work_order", {
      id: randomUUID(),
      site_id: site,
      asset_id: asset,
      title: "Sample repair",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2026-12-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
    }),
  );

async function call(
  method: string,
  rest: string,
  body?: unknown,
  as: string = token,
) {
  const res = await h.app.request(`/api/sites/${site}/${rest}`, {
    method,
    headers: { ...h.bearer(as), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json() };
}
const save = (id: string, definition: ReportDefinition) =>
  call("PUT", `reports/${id}`, { name: `R ${id}`, revision: 0, definition });

function shared(asset: string): ReportDefinition {
  const charts = [
    newReportChart(randomUUID(), "backlog_count"),
    newReportChart(randomUUID(), "backlog_count"),
  ];
  const except = charts.slice(1).map(({ id }) => id);
  return {
    charts,
    pages: {
      ...startReportPages(charts, randomUUID),
      filters: [{ field: "asset", value: asset, except }],
    },
  };
}

async function totals(source: object, as: string = token) {
  const id = randomUUID();
  const started = await call("POST", "report-runs", { id, source }, as);
  assert.equal(started.status, 202, JSON.stringify(started.body));
  for (let tries = 0; tries < 200; tries += 1) {
    const run = parseReportRun(
      (await call("GET", `report-runs/${id}`, undefined, as)).body,
    );
    if (run.state !== "running")
      return run.results?.map((r) => projectReportChart(r).total.value);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the run never finished");
}

it("keeps the arrangement, and runs shared filters with their exceptions", async () => {
  const id = randomUUID();
  const definition = shared(conveyor);
  assert.equal((await save(id, definition)).status, 200);
  const reopened = parseSavedReport((await call("GET", `reports/${id}`)).body);
  assert.deepEqual(reopened.definition, definition);
  assert.deepEqual(
    await totals({ kind: "report", report_id: id, view_id: null }),
    [2, 3],
  );
  assert.deepEqual(
    await totals({ kind: "definition", name: "Preview", definition }),
    [2, 3],
  );
});

it("refuses a shared filter on another site's record", async () => {
  const res = await save(randomUUID(), shared(elsewhere));
  assert.deepEqual([res.status, res.body], [409, { error: "record_not_here" }]);
});

async function draftOf(
  report: string,
  base: number,
  definition: ReportDefinition,
) {
  const id = randomUUID();
  const saved = await call("PUT", `report-drafts/${id}`, {
    report_id: report,
    base,
    revision: 0,
    name: `R ${report}`,
    definition,
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  return id;
}

it("previews, publishes and shares an arranged draft with the same figures", async () => {
  const id = randomUUID();
  const definition = shared(conveyor);
  const [from, to] = definition.charts;
  assert.ok(from && to && definition.pages);
  assert.equal(
    (await save(id, { charts: definition.charts })).status,
    200,
    "a report with no pages yet",
  );
  const arranged: ReportDefinition = {
    ...definition,
    pages: {
      ...definition.pages,
      connections: [{ from: from.id, to: to.id, effect: "highlight" }],
    },
  };
  const draft = await draftOf(id, 1, arranged);
  assert.deepEqual(await totals({ kind: "draft", draft_id: draft }), [2, 3]);
  const published = await call("POST", `report-drafts/${draft}/publish`, {
    revision: 1,
  });
  assert.equal(published.status, 200, JSON.stringify(published.body));

  const grant = `reports/${id}/grants/${reader}`;
  assert.equal((await call("PUT", grant, { access: "viewer" })).status, 200);
  const open = () => call("GET", `reports/${id}`, undefined, readerToken);
  assert.deepEqual(parseSavedReport((await open()).body), {
    id,
    revision: 2,
    name: `R ${id}`,
    definition: arranged,
    access: "viewer",
  });
  assert.deepEqual(
    await totals({ kind: "report", report_id: id, view_id: null }, readerToken),
    [2, 3],
  );
  const rearranged = await call(
    "PUT",
    `report-drafts/${randomUUID()}`,
    {
      report_id: id,
      base: 2,
      revision: 0,
      name: `R ${id}`,
      definition,
    },
    readerToken,
  );
  assert.deepEqual(
    [rearranged.status, rearranged.body],
    [403, { error: "access_refused" }],
  );
  assert.equal((await call("DELETE", grant)).status, 200);
  assert.equal((await open()).status, 404);
});

it("refuses a draft whose shared filter names another site's record", async () => {
  const definition = shared(elsewhere);
  assert.ok(definition.pages);
  const unused: ReportDefinition = {
    ...definition,
    pages: {
      ...definition.pages,
      filters: definition.pages.filters.map((filter) => ({
        ...filter,
        except: definition.charts.map((chart) => chart.id),
      })),
    },
  };
  const refused = [409, { error: "record_not_here" }];
  for (const each of [definition, unused]) {
    const report = randomUUID();
    const draft = await draftOf(report, 0, each);
    const res = await call("POST", `report-drafts/${draft}/publish`, {
      revision: 1,
    });
    assert.deepEqual([res.status, res.body], refused);
    assert.equal((await call("GET", `reports/${report}`)).status, 404);
  }
  const draft = await draftOf(randomUUID(), 0, definition);
  const preview = await call("POST", "report-runs", {
    id: randomUUID(),
    source: { kind: "draft", draft_id: draft },
  });
  assert.deepEqual([preview.status, preview.body], refused);
});

it("previews and restores a past version with its pages and shared filters", async () => {
  const id = randomUUID();
  const definition = shared(conveyor);
  assert.equal((await save(id, definition)).status, 200);
  const plain = await call("PUT", `reports/${id}`, {
    name: `R ${id}`,
    revision: 1,
    definition: { charts: definition.charts },
  });
  assert.equal(plain.status, 200, JSON.stringify(plain.body));
  const live = { kind: "report", report_id: id, view_id: null };
  assert.deepEqual(await totals(live), [3, 3]);
  const past = (revision: number) => ({
    kind: "version",
    report_id: id,
    revision,
  });
  assert.deepEqual(await totals(past(1)), [2, 3]);

  const listed = await call("GET", `reports/${id}/versions`);
  assert.deepEqual(parseReportVersions(listed.body).versions[0]?.changes, {
    renamed_from: null,
    rearranged: false,
    charts: [],
    pages_changed: true,
  });
  const restored = await call("POST", `reports/${id}/versions/1/restore`, {
    draft_id: randomUUID(),
    base: 2,
    revision: 0,
  });
  assert.equal(restored.status, 200, JSON.stringify(restored.body));
  const draft = parseSavedReportDraft(restored.body);
  assert.deepEqual(draft.definition, definition);
  assert.deepEqual(await totals({ kind: "draft", draft_id: draft.id }), [2, 3]);

  await withActor(h.appPool, owner, (tx) =>
    updateRecord(tx, "report", id, {
      definition: JSON.stringify(shared(elsewhere)),
    }),
  );
  const foreign = await call("POST", "report-runs", {
    id: randomUUID(),
    source: past(3),
  });
  assert.deepEqual(
    [foreign.status, foreign.body],
    [409, { error: "record_not_here" }],
  );
});

it("reuses a stored template with its connections on the new report's charts", async () => {
  const definition = shared(conveyor);
  const [from, to] = definition.charts;
  assert.ok(from && to && definition.pages);
  const template = reportTemplateOf(
    {
      ...definition,
      pages: {
        ...definition.pages,
        connections: [{ from: from.id, to: to.id, effect: "filter" }],
      },
    },
    randomUUID,
  );
  const id = randomUUID();
  const kept = await call("PUT", `report-templates/${id}`, {
    name: "Arranged",
    revision: 0,
    definition: template,
  });
  assert.equal(kept.status, 200, JSON.stringify(kept.body));
  const listed = await call("GET", "report-templates");
  const stored = parseSavedReportTemplates(listed.body).find(
    (each) => each.id === id,
  );
  assert.ok(stored);
  assert.deepEqual(stored.definition, template);

  const made = reportFromTemplate(
    stored.definition,
    stored.definition.choose.map((choice) => ({ ...choice, id: conveyor })),
    randomUUID,
  );
  assert.ok("definition" in made);
  const report = randomUUID();
  assert.equal((await save(report, made.definition)).status, 200);
  const opened = parseSavedReport(
    (await call("GET", `reports/${report}`)).body,
  ).definition;
  assert.deepEqual(opened, made.definition);
  assert.deepEqual(opened.pages?.connections, [
    {
      from: opened.charts[0]?.id,
      to: opened.charts[1]?.id,
      effect: "filter",
    },
  ]);
  assert.deepEqual(
    await totals({ kind: "report", report_id: report, view_id: null }),
    [2, 3],
  );
});

it("stops opening a linked report once access is withdrawn", async () => {
  const target = randomUUID();
  assert.equal((await save(target, shared(conveyor))).status, 200);
  const chart = newReportChart(randomUUID(), "backlog_count");
  const source: ReportDefinition = {
    charts: [chart],
    pages: {
      ...startReportPages([chart], randomUUID),
      links: [
        {
          from: chart.id,
          report: target,
          pass: { dates: false, filters: [] },
        },
      ],
    },
  };
  const follow = () =>
    openLinkedReport(
      source,
      { chart: chart.id, field: "asset", key: conveyor },
      async (report) => {
        const res = await call("GET", `reports/${report}`);
        return res.status === 200
          ? parseSavedReport(res.body)
          : { error: "not_found" };
      },
    );
  assert.ok("arrived" in (await follow()));

  const member = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, owner],
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", member.rows[0]?.id ?? "", {
      roles: ["Requester"],
    }),
  );
  assert.deepEqual(await follow(), { error: "not_found" });
});
