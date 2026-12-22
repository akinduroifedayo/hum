import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  newReportChart,
  openLinkedReport,
  parseReportRun,
  parseSavedReport,
  projectReportChart,
  type ReportDefinition,
  startReportPages,
} from "@hum/session";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let owner = "";
let site = "";
let token = "";
let conveyor = "";
let elsewhere = "";

before(async () => {
  h = await startSyncHarness();
  owner = await h.person("Sample Owner");
  site = (await h.createSite("Example Bottling 1", [owner])).id;
  const other = (await h.createSite("Example Bottling 2", [owner])).id;
  token = (await h.signIn(owner)).token;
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

async function call(method: string, rest: string, body?: unknown) {
  const res = await h.app.request(`/api/sites/${site}/${rest}`, {
    method,
    headers: { ...h.bearer(token), "content-type": "application/json" },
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

async function totals(source: object) {
  const id = randomUUID();
  const started = await call("POST", "report-runs", { id, source });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  for (let tries = 0; tries < 200; tries += 1) {
    const run = parseReportRun((await call("GET", `report-runs/${id}`)).body);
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
