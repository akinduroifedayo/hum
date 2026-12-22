import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { nodeLabelFonts } from "@hum/labels/node-fonts";
import {
  newReportChart,
  parseReportRun,
  type ReportDefinition,
  startReportPages,
} from "@hum/session";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createReportExports } from "../src/report-exports.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let north = "";
let south = "";
let owner = "";
let reader = "";
const tokens = { owner: "", reader: "", admin: "" };
type Who = keyof typeof tokens;

before(async () => {
  h = await startSyncHarness();
  owner = await h.person("Sample Owner");
  reader = await h.person("Sample Reader");
  north = (await h.createSite("Example Bottling 1", [owner, reader])).id;
  south = (await h.createSite("Example Bottling 2", [owner])).id;
  tokens.owner = (await h.signIn(owner)).token;
  tokens.reader = (await h.signIn(reader)).token;
  tokens.admin = (await h.signIn(h.admin)).token;
  await addOrder(north, "=1+1");
  await addOrder(north, "Sample repair");
  await addOrder(south, "Elsewhere");
});
after(() => h?.close());

const addOrder = (site: string, title: string) =>
  withActor(h.appPool, h.admin, async (tx) => {
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: `Line of ${title}`,
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site,
      location_id: line.id,
      name: `Filler of ${title}`,
    });
    return createRecord(tx, "work_order", {
      id: randomUUID(),
      site_id: site,
      asset_id: asset.id,
      title,
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2026-12-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
    });
  });

const send = (who: Who, method: string, rest: string, body?: object) =>
  h.app.request(`/api/sites/${rest}`, {
    method,
    headers: { ...h.bearer(tokens[who]), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });

async function ready(who: Who, source: object): Promise<string> {
  const id = randomUUID();
  const started = await send(who, "POST", `${north}/report-runs`, {
    id,
    source,
  });
  assert.equal(started.status, 202, await started.clone().text());
  for (let tries = 0; tries < 200; tries += 1) {
    const res = await send(who, "GET", `${north}/report-runs/${id}`);
    const run = parseReportRun(await res.json());
    if (run.state === "ready") return id;
    assert.equal(run.state, "running");
    await sleep(10);
  }
  throw new Error("the run never finished");
}

const twoCharts = (): ReportDefinition => ({
  charts: [
    newReportChart(randomUUID(), "backlog_count"),
    newReportChart(randomUUID(), "pm_compliance"),
  ],
});
const preview = (definition: ReportDefinition) => ({
  kind: "definition",
  name: "Weekly review",
  definition,
});
const chartIds = ({ charts }: ReportDefinition) => charts.map(({ id }) => id);

const make = (
  who: Who,
  run: string,
  charts: string[],
  over: object = {},
  site = north,
) =>
  send(who, "POST", `${site}/report-runs/${run}/exports`, {
    format: "summary_csv",
    handoff: "download",
    charts,
    ...over,
  });
async function refused(res: Response, status: number, error: string) {
  assert.deepEqual([res.status, await res.json()], [status, { error }]);
}
async function logged(run: string) {
  const { rows } = await h.pool.query<{
    person_id: string;
    format: string;
    handoff: string;
    charts: string[];
    record_count: number;
  }>(
    `SELECT person_id, format, handoff, charts, record_count
     FROM report_export WHERE run_id = $1 ORDER BY created_at`,
    [run],
  );
  return rows;
}

async function sharedReport() {
  const id = randomUUID();
  const definition = twoCharts();
  const saved = await send("owner", "PUT", `${north}/reports/${id}`, {
    name: `Report ${id}`,
    revision: 0,
    definition,
  });
  assert.equal(saved.status, 200);
  const grant = `${north}/reports/${id}/grants/${reader}`;
  const given = await send("owner", "PUT", grant, { access: "viewer" });
  assert.equal(given.status, 200);
  const run = await ready("reader", {
    kind: "report",
    report_id: id,
    view_id: null,
  });
  return { grant, run, charts: chartIds(definition) };
}

it("makes each file from one run at this site and logs it", async () => {
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site", north, { pm_compliance_target: 90 }),
  );
  const definition = twoCharts();
  const run = await ready("owner", preview(definition));
  const [backlog = "", compliance = ""] = chartIds(definition);

  const summary = await make("owner", run, [backlog, compliance]);
  assert.equal(summary.status, 200);
  assert.equal(summary.headers.get("cache-control"), "no-store");
  assert.equal(
    summary.headers.get("content-disposition"),
    'attachment; filename="hum-report-summary.csv"',
  );
  const figures = await summary.text();
  assert.match(figures, /"Backlog work orders".*"2","Work orders"/);
  assert.match(figures, /"At least 90%","No data"/);

  const detail = await make("owner", run, [backlog], { format: "detail_csv" });
  const records = await detail.text();
  assert.match(records, /"'=1\+1"/);
  assert.match(records, /"Sample repair"/);
  assert.doesNotMatch(records, /Elsewhere/);

  assert.deepEqual(await logged(run), [
    {
      person_id: owner,
      format: "summary_csv",
      handoff: "download",
      charts: [backlog, compliance],
      record_count: 2,
    },
    {
      person_id: owner,
      format: "detail_csv",
      handoff: "download",
      charts: [backlog],
      record_count: 2,
    },
  ]);
  const trail = await send("admin", "GET", `${north}/audit`);
  assert.doesNotMatch(await trail.text(), /report_export|Weekly review/);
});

it("previews a PDF with the company, title, commentary and chosen figures", async () => {
  const { charts } = twoCharts();
  const pages = startReportPages(charts, randomUUID);
  const [tab] = pages.tabs;
  const [group] = tab?.groups ?? [];
  assert.ok(tab && group);
  const text = "Two jobs wait for parts.";
  const size = { columns: 12, rows: 1 };
  const written = { kind: "text" as const, id: randomUUID(), text, size };
  const definition: ReportDefinition = {
    charts,
    pages: {
      ...pages,
      tabs: [
        { ...tab, groups: [{ ...group, blocks: [written, ...group.blocks] }] },
      ],
    },
  };
  const run = await ready("owner", preview(definition));
  const res = await make("owner", run, chartIds(definition).slice(0, 1), {
    format: "pdf",
    handoff: "preview",
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "application/pdf");
  assert.equal(
    res.headers.get("content-disposition"),
    'inline; filename="hum-report.pdf"',
  );
  const pdf = await getDocument({
    data: new Uint8Array(await res.arrayBuffer()),
    verbosity: 0,
  }).promise;
  const { items } = await (await pdf.getPage(1)).getTextContent();
  const shown = items
    .map((item) => ("str" in item ? item.str : ""))
    .join(" ")
    .replace(/\s+/g, " ");
  await pdf.loadingTask.destroy();
  for (const each of [
    "Example Foods Ltd",
    "Weekly review",
    "Example Bottling 1",
    text,
    "Backlog work orders",
    "2 work orders",
  ])
    assert.ok(shown.includes(each), `${each} in ${shown}`);
  assert.doesNotMatch(shown, /PM compliance/);
});

it("refuses anyone else, another site and a chart the run doesn't have", async () => {
  const definition = twoCharts();
  const run = await ready("owner", preview(definition));
  const charts = chartIds(definition);
  await refused(await make("reader", run, charts), 404, "not_found");
  await refused(await make("admin", run, charts), 404, "not_found");
  await refused(await make("owner", run, charts, {}, south), 404, "not_found");
  await refused(
    await make("owner", run, [...charts, randomUUID()]),
    404,
    "not_found",
  );
  const bad = await make("owner", run, []);
  assert.deepEqual(
    [bad.status, await bad.json()],
    [400, { error: "bad_request", field: "charts" }],
  );
  assert.deepEqual(await logged(run), []);
});

it("checks access again for each file, and a grant given back doesn't revive the run", async () => {
  const { grant, run, charts } = await sharedReport();
  assert.equal((await make("reader", run, charts)).status, 200);
  assert.equal((await send("owner", "DELETE", grant)).status, 200);
  await refused(await make("reader", run, charts), 404, "not_found");
  await send("owner", "PUT", grant, { access: "viewer" });
  await refused(await make("reader", run, charts), 409, "run_not_ready");
  assert.equal((await logged(run)).length, 1);
});

it("lets a revocation wait for a file being made, then refuses the next", async () => {
  const { grant, run, charts } = await sharedReport();
  let rendering = () => {};
  let finish = () => {};
  const started = new Promise<void>((resolve) => {
    rendering = resolve;
  });
  const held = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const slow = createReportExports({
    pool: h.appPool,
    fonts: async () => {
      rendering();
      await held;
      return nodeLabelFonts();
    },
  });
  const making = slow.make(reader, north, run, {
    format: "pdf",
    handoff: "download",
    charts,
  });
  await started;
  let revoked = false;
  const revoking = send("owner", "DELETE", grant).then((res) => {
    revoked = true;
    return res;
  });
  await sleep(100);
  assert.equal(revoked, false);
  finish();
  assert.ok(!("error" in (await making)));
  assert.equal((await revoking).status, 200);
  await refused(await make("reader", run, charts), 404, "not_found");
});

it("refuses a run that expired or lost its site role", async () => {
  const definition = twoCharts();
  const run = await ready("owner", preview(definition));
  const charts = chartIds(definition);
  const later = createReportExports({
    pool: h.appPool,
    fonts: nodeLabelFonts,
    now: () => Date.now() + 8 * 24 * 60 * 60 * 1000,
  });
  const request = {
    format: "summary_csv",
    handoff: "download",
    charts,
  } as const;
  assert.deepEqual(await later.make(owner, north, run, request), {
    error: "run_not_ready",
  });

  const member = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [north, owner],
  );
  const setRoles = (roles: string[]) =>
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member.rows[0]?.id ?? "", { roles }),
    );
  await setRoles(["Requester"]);
  await refused(await make("owner", run, charts), 404, "not_found");
  await setRoles(["Viewer"]);
  await refused(await make("owner", run, charts), 409, "run_not_ready");
  assert.deepEqual(await logged(run), []);
});

it("keeps the log to its own person and never changes it", async () => {
  const definition = twoCharts();
  const run = await ready("owner", preview(definition));
  assert.equal((await make("owner", run, chartIds(definition))).status, 200);
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM report_export WHERE run_id = $1",
    [run],
  );
  await assert.rejects(
    withActor(h.appPool, owner, (tx) =>
      updateRecord(tx, "report_export", rows[0]?.id ?? "", { format: "pdf" }),
    ),
    /report_export_fixed/,
  );
  await assert.rejects(
    withActor(h.appPool, reader, (tx) =>
      createRecord(tx, "report_export", {
        site_id: north,
        person_id: reader,
        run_id: run,
        format: "pdf",
        handoff: "download",
        charts: chartIds(definition),
        record_count: 0,
      }),
    ),
    /report_not_owner/,
  );
});
