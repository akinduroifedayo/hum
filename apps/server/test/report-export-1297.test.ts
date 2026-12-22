import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { nodeLabelFonts } from "@hum/labels/node-fonts";
import {
  newReportChart,
  parseReportExport,
  parseReportExportEntries,
  parseReportRun,
  type ReportDefinition,
  startReportPages,
} from "@hum/session";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createNotificationsService } from "../src/notification-inbox.ts";
import { dispatchEvents } from "../src/notifications.ts";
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

const send = async (
  who: Who,
  method: string,
  rest: string,
  body?: object,
): Promise<Response> =>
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
const asking = (charts: string[], over: object = {}) => ({
  id: randomUUID(),
  format: "summary_csv" as const,
  handoff: "download" as const,
  charts,
  ...over,
});

const ask = (
  who: Who,
  run: string,
  charts: string[],
  over: object = {},
  site = north,
) =>
  send(who, "POST", `${site}/report-runs/${run}/exports`, asking(charts, over));

/** Makes one file and answers with its path. */
async function made(
  who: Who,
  run: string,
  charts: string[],
  over: object = {},
): Promise<string> {
  const started = await ask(who, run, charts, over);
  assert.equal(started.status, 202, await started.clone().text());
  const { id } = parseReportExport(await started.json());
  const path = `${north}/report-runs/${run}/exports/${id}`;
  for (let tries = 0; tries < 200; tries += 1) {
    const going = await send(who, "GET", path);
    const { state } = parseReportExport(await going.json());
    if (state === "ready") return path;
    assert.equal(state, "preparing");
    await sleep(10);
  }
  throw new Error("the export never finished");
}
const fileAt = (who: Who, path: string) => send(who, "GET", `${path}/file`);
const fileOf = async (...asked: Parameters<typeof made>) =>
  fileAt(asked[0], await made(...asked));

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
    retrieved: boolean;
  }>(
    `SELECT person_id, format, handoff, charts, record_count,
       retrieved_at IS NOT NULL AS retrieved
     FROM report_export WHERE run_id = $1 ORDER BY created_at`,
    [run],
  );
  return rows;
}

async function sharedReport(access: "viewer" | "editor" = "viewer") {
  const id = randomUUID();
  const name = `Report ${id}`;
  const definition = twoCharts();
  const saved = await send("owner", "PUT", `${north}/reports/${id}`, {
    name,
    revision: 0,
    definition,
  });
  assert.equal(saved.status, 200);
  const grant = `${north}/reports/${id}/grants/${reader}`;
  const given = await send("owner", "PUT", grant, { access });
  assert.equal(given.status, 200);
  const source = { kind: "report", report_id: id, view_id: null };
  return { id, name, definition, grant, source, charts: chartIds(definition) };
}

/** A service whose PDFs wait at the first step of drawing until released. */
function heldExports(
  over: Partial<Parameters<typeof createReportExports>[0]> = {},
) {
  let reached = () => {};
  let release = () => {};
  const drawing = new Promise<void>((resolve) => {
    reached = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const exports = createReportExports({
    pool: h.appPool,
    fonts: async () => {
      reached();
      await gate;
      return nodeLabelFonts();
    },
    ...over,
  });
  return { exports, drawing, release: () => release() };
}
const pdfOf = (charts: string[]) => ({
  ...asking(charts),
  format: "pdf" as const,
});

const notices = async (run: string) => {
  await dispatchEvents(h.appPool);
  const page = await createNotificationsService({ pool: h.appPool }).list(
    owner,
    "all",
    null,
  );
  assert.ok("notifications" in page);
  return page.notifications
    .filter((n) => n.record_id === run)
    .map((n) => [n.kind, n.title]);
};

it("makes each file from one run at this site and logs it", async () => {
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site", north, { pm_compliance_target: 90 }),
  );
  const definition = twoCharts();
  const run = await ready("owner", preview(definition));
  const [backlog = "", compliance = ""] = chartIds(definition);
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site", north, { backlog_count_limit: 1 }),
  );

  const summary = await fileOf("owner", run, [backlog, compliance]);
  assert.equal(summary.status, 200);
  assert.equal(summary.headers.get("cache-control"), "no-store");
  assert.equal(
    summary.headers.get("content-disposition"),
    'attachment; filename="hum-report-summary.csv"',
  );
  const figures = await summary.text();
  assert.match(figures, /"Backlog work orders".*"2","Work orders"/);
  assert.match(figures, /"At most 1","Over target"/);
  assert.match(figures, /"At least 90%","No data"/);

  const path = await made("owner", run, [backlog], { format: "detail_csv" });
  const base = {
    person_id: owner,
    handoff: "download",
    record_count: 2,
  };
  const first = {
    ...base,
    format: "summary_csv",
    charts: [backlog, compliance],
    retrieved: true,
  };
  const second = { ...base, format: "detail_csv", charts: [backlog] };
  assert.deepEqual(await logged(run), [first, { ...second, retrieved: false }]);
  const records = await (await fileAt("owner", path)).text();
  assert.match(records, /"'=1\+1"/);
  assert.match(records, /"Sample repair"/);
  assert.doesNotMatch(records, /Elsewhere/);
  assert.deepEqual(await logged(run), [first, { ...second, retrieved: true }]);

  const trail = await send("admin", "GET", `${north}/audit`);
  assert.doesNotMatch(await trail.text(), /report_export|Weekly review/);
  const audited = await h.pool.query<{ content: string }>(
    `SELECT DISTINCT after_value ->> 'content' AS content FROM audit_entry
     WHERE table_name = 'report_export'`,
  );
  assert.deepEqual(audited.rows, [{ content: "[redacted]" }]);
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
  const res = await fileOf("owner", run, chartIds(definition).slice(0, 1), {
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
  await refused(await ask("reader", run, charts), 404, "not_found");
  await refused(await ask("admin", run, charts), 404, "not_found");
  await refused(await ask("owner", run, charts, {}, south), 404, "not_found");
  await refused(
    await ask("owner", run, [...charts, randomUUID()]),
    404,
    "not_found",
  );
  const bad = await ask("owner", run, []);
  assert.deepEqual(
    [bad.status, await bad.json()],
    [400, { error: "bad_request", field: "charts" }],
  );
  assert.deepEqual(await logged(run), []);

  const path = await made("owner", run, charts);
  for (const who of ["reader", "admin"] as const) {
    await refused(await send(who, "GET", path), 404, "not_found");
    await refused(await send(who, "POST", `${path}/cancel`), 404, "not_found");
    await refused(await fileAt(who, path), 404, "not_found");
  }
});

it("keeps a draft's files from an editor who became a viewer", async () => {
  const title = "Unpublished title";
  const report = await sharedReport("editor");
  const { charts } = report;
  const draft = randomUUID();
  const saved = await send("reader", "PUT", `${north}/report-drafts/${draft}`, {
    report_id: report.id,
    base: 1,
    revision: 0,
    name: title,
    definition: report.definition,
  });
  assert.equal(saved.status, 200);
  const run = await ready("reader", { kind: "draft", draft_id: draft });
  const paths: string[] = [];
  for (const format of ["summary_csv", "detail_csv", "pdf"]) {
    const path = await made("reader", run, charts, { format });
    assert.equal((await fileAt("reader", path)).status, 200);
    paths.push(path);
  }
  const [summary = ""] = paths;
  assert.ok((await (await fileAt("reader", summary)).text()).includes(title));

  const change = (access: string) =>
    send("owner", "PUT", report.grant, { access });
  assert.equal((await change("viewer")).status, 200);
  for (const path of paths) {
    await refused(await fileAt("reader", path), 404, "not_found");
    await refused(await send("reader", "GET", path), 404, "not_found");
  }
  for (const format of ["summary_csv", "detail_csv", "pdf"])
    await refused(
      await ask("reader", run, charts, { format }),
      404,
      "not_found",
    );

  const published = await ready("reader", report.source);
  const file = await (await fileOf("reader", published, charts)).text();
  assert.ok(file.includes(report.name));
  assert.ok(!file.includes(title));
});

it("lets an author export the draft of a report they never saved", async () => {
  const definition = twoCharts();
  const draft = randomUUID();
  const saved = await send("owner", "PUT", `${north}/report-drafts/${draft}`, {
    report_id: randomUUID(),
    base: 0,
    revision: 0,
    name: "Not saved yet",
    definition,
  });
  assert.equal(saved.status, 200);
  const run = await ready("owner", { kind: "draft", draft_id: draft });
  const file = await fileOf("owner", run, chartIds(definition));
  assert.equal(file.status, 200);
});

it("checks access again at each retrieval, and clears the files of a run that ends", async () => {
  const { grant, source, charts } = await sharedReport();
  const run = await ready("reader", source);
  const path = await made("reader", run, charts);
  assert.equal((await fileAt("reader", path)).status, 200);
  assert.equal((await send("owner", "DELETE", grant)).status, 200);
  await refused(await fileAt("reader", path), 404, "not_found");
  await refused(await ask("reader", run, charts), 404, "not_found");

  await send("owner", "PUT", grant, { access: "viewer" });
  await refused(await fileAt("reader", path), 409, "run_not_ready");
  await refused(await ask("reader", run, charts), 409, "run_not_ready");
  const stored = await h.pool.query<{ state: string; content: unknown }>(
    "SELECT state, content FROM report_export WHERE run_id = $1",
    [run],
  );
  assert.deepEqual(stored.rows, [{ state: "expired", content: null }]);
});

const listed = async (who: Who, run: string) => {
  const res = await send(who, "GET", `${north}/report-runs/${run}/exports`);
  assert.equal(res.status, 200);
  return parseReportExportEntries(await res.json());
};
const idIn = (path: string) => path.split("/").at(-1) ?? "";

it("lists a run's files for its person from any browser, without cancelled ones", async () => {
  const definition = twoCharts();
  const run = await ready("owner", preview(definition));
  const charts = chartIds(definition);
  assert.deepEqual(await listed("owner", run), []);
  const summary = idIn(await made("owner", run, charts));
  const { exports, drawing, release } = heldExports();
  const dropped = pdfOf(charts);
  await exports.start(owner, north, run, dropped);
  await drawing;
  await exports.cancel(owner, north, run, dropped.id);
  release();
  await exports.idle();
  const detail = idIn(
    await made("owner", run, charts.slice(0, 1), { format: "detail_csv" }),
  );

  const entry = { handoff: "download", handover: null };
  assert.deepEqual(await listed("owner", run), [
    {
      id: detail,
      format: "detail_csv",
      ...entry,
      left_out: charts.slice(1),
    },
    { id: summary, format: "summary_csv", ...entry, left_out: [] },
  ]);
  const at = `report-runs/${run}/exports`;
  await refused(
    await send("reader", "GET", `${north}/${at}`),
    404,
    "not_found",
  );
  await refused(await send("admin", "GET", `${north}/${at}`), 404, "not_found");
  await refused(await send("owner", "GET", `${south}/${at}`), 404, "not_found");
});

it("lists no files once the report is lost, and says they expired if it returns", async () => {
  const { grant, source, charts } = await sharedReport();
  const run = await ready("reader", source);
  const path = await made("reader", run, charts);
  const at = `${north}/report-runs/${run}/exports`;
  assert.equal((await send("owner", "DELETE", grant)).status, 200);
  await refused(await send("reader", "GET", at), 404, "not_found");

  await send("owner", "PUT", grant, { access: "viewer" });
  assert.deepEqual(
    (await listed("reader", run)).map(({ id }) => id),
    [idIn(path)],
  );
  const old = parseReportExport(
    await (await send("reader", "GET", path)).json(),
  );
  assert.equal(old.state, "expired");
});

it("keeps a repeated run tied to the report it came from", async () => {
  const { id, grant, source, charts } = await sharedReport();
  const first = await ready("reader", source);
  const again = await ready("reader", { kind: "run", run_id: first });
  const kept = await h.pool.query<{ report_id: string; published: boolean }>(
    "SELECT report_id, published FROM report_run WHERE id = $1",
    [again],
  );
  assert.deepEqual(kept.rows, [{ report_id: id, published: false }]);
  const path = await made("reader", again, charts);

  assert.equal((await send("owner", "DELETE", grant)).status, 200);
  await refused(await fileAt("reader", path), 404, "not_found");
  for (const run_id of [first, again]) {
    const repeated = await send("reader", "POST", `${north}/report-runs`, {
      id: randomUUID(),
      source: { kind: "run", run_id },
    });
    await refused(repeated, 404, "not_found");
  }
});

it("keeps a repeated draft run from an editor who became a viewer", async () => {
  const report = await sharedReport("editor");
  const draft = randomUUID();
  await send("reader", "PUT", `${north}/report-drafts/${draft}`, {
    report_id: report.id,
    base: 1,
    revision: 0,
    name: "Unpublished repeat",
    definition: report.definition,
  });
  const first = await ready("reader", { kind: "draft", draft_id: draft });
  const again = await ready("reader", { kind: "run", run_id: first });
  await send("owner", "PUT", report.grant, { access: "viewer" });
  await refused(
    await send("reader", "GET", `${north}/report-runs/${again}/opened`),
    404,
    "not_found",
  );
});

it("drops a file whose reader lost the report while it was made", async () => {
  const { grant, source, charts } = await sharedReport();
  const run = await ready("reader", source);
  const { exports, drawing, release } = heldExports();
  const asked = pdfOf(charts);
  assert.ok(!("error" in (await exports.start(reader, north, run, asked))));
  await drawing;
  assert.equal((await send("owner", "DELETE", grant)).status, 200);
  release();
  await exports.idle();
  assert.deepEqual(await exports.read(reader, north, run, asked.id), {
    error: "not_found",
  });
  await send("owner", "PUT", grant, { access: "viewer" });
  const after = await exports.read(reader, north, run, asked.id);
  assert.ok(!("error" in after));
  assert.equal(after.state, "failed");
});

it("cancels an export for good, tells nobody, and lets another start", async () => {
  const definition = twoCharts();
  const run = await ready("owner", preview(definition));
  const charts = chartIds(definition);
  const { exports, drawing, release } = heldExports({ backgroundAbove: 0 });
  const asked = pdfOf(charts);
  const started = await exports.start(owner, north, run, asked);
  assert.ok(!("error" in started));
  assert.equal(started.state, "preparing");
  await drawing;
  assert.deepEqual(await exports.start(owner, north, run, asked), started);
  assert.deepEqual(await exports.start(owner, north, run, pdfOf(charts)), {
    error: "export_active",
  });
  assert.deepEqual(await exports.file(owner, north, run, asked.id), {
    error: "export_not_ready",
  });

  const cancelled = await exports.cancel(owner, north, run, asked.id);
  assert.ok(!("error" in cancelled));
  assert.equal(cancelled.state, "cancelled");
  release();
  await exports.idle();
  assert.deepEqual(await exports.read(owner, north, run, asked.id), cancelled);
  assert.deepEqual(await exports.file(owner, north, run, asked.id), {
    error: "export_not_ready",
  });
  assert.deepEqual(await notices(run), []);

  const path = await made("owner", run, charts);
  const late = await send("owner", "POST", `${path}/cancel`);
  assert.equal(parseReportExport(await late.json()).state, "ready");
  assert.equal((await fileAt("owner", path)).status, 200);
});

it("tells only its person when a large file is ready or couldn't be made", async () => {
  const definition = twoCharts();
  const charts = chartIds(definition);
  const small = await ready("owner", preview(definition));
  await made("owner", small, charts);
  assert.deepEqual(await notices(small), []);

  const large = await ready("owner", preview(definition));
  const { exports, release } = heldExports({ backgroundAbove: 0 });
  release();
  await exports.start(owner, north, large, pdfOf(charts));
  await exports.idle();
  assert.deepEqual(await notices(large), [
    ["report_export_ready", "Weekly review"],
  ]);
  const told = await h.pool.query<{ person_id: string }>(
    "SELECT person_id FROM notification WHERE record_id = $1",
    [large],
  );
  assert.deepEqual(told.rows, [{ person_id: owner }]);

  const failing = await ready("owner", preview(definition));
  const broken = heldExports({
    backgroundAbove: 0,
    fonts: async () => {
      throw new Error("sample failure");
    },
  });
  const asked = pdfOf(charts);
  await broken.exports.start(owner, north, failing, asked);
  await broken.exports.idle();
  const after = await broken.exports.read(owner, north, failing, asked.id);
  assert.ok(!("error" in after));
  assert.equal(after.state, "failed");
  assert.deepEqual(await notices(failing), [
    ["report_export_failed", "Weekly review"],
  ]);
});

it("fails an export no process finished", async () => {
  const definition = twoCharts();
  const run = await ready("owner", preview(definition));
  const charts = chartIds(definition);
  const { exports } = heldExports({
    staleAfterMs: -60_000,
    schedule: () => {},
  });
  const lost = asking(charts);
  assert.ok(!("error" in (await exports.start(owner, north, run, lost))));
  await exports.sweep();
  const swept = await exports.read(owner, north, run, lost.id);
  assert.ok(!("error" in swept));
  assert.equal(swept.state, "failed");
  assert.equal((await fileOf("owner", run, charts)).status, 200);
});

it("refuses a run that expired or lost its site role", async () => {
  const definition = twoCharts();
  const run = await ready("owner", preview(definition));
  const charts = chartIds(definition);
  const path = await made("owner", run, charts);
  const id = path.split("/").at(-1) ?? "";
  const { exports: later } = heldExports({
    now: () => Date.now() + 8 * 24 * 60 * 60 * 1000,
  });
  const notReady = { error: "run_not_ready" };
  assert.deepEqual(
    await later.start(owner, north, run, asking(charts)),
    notReady,
  );
  assert.deepEqual(await later.file(owner, north, run, id), notReady);
  const old = await later.read(owner, north, run, id);
  assert.ok(!("error" in old));
  assert.equal(old.state, "expired");

  const member = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [north, owner],
  );
  const setRoles = (roles: string[]) =>
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member.rows[0]?.id ?? "", { roles }),
    );
  await setRoles(["Requester"]);
  await refused(await fileAt("owner", path), 404, "not_found");
  await refused(await ask("owner", run, charts), 404, "not_found");
  await setRoles(["Viewer"]);
  await refused(await fileAt("owner", path), 409, "run_not_ready");
  await refused(await ask("owner", run, charts), 409, "run_not_ready");
});

it("keeps an export to its own person, and what was asked for never changes", async () => {
  const definition = twoCharts();
  const run = await ready("owner", preview(definition));
  const path = await made("owner", run, chartIds(definition));
  const id = path.split("/").at(-1) ?? "";
  const change = (person: string, changes: object) =>
    withActor(h.appPool, person, (tx) =>
      updateRecord(tx, "report_export", id, { ...changes }),
    );
  await assert.rejects(change(owner, { format: "pdf" }), /report_export_fixed/);
  await assert.rejects(
    change(owner, { content: Buffer.from("changed") }),
    /report_export_fixed/,
  );
  await assert.rejects(
    change(reader, { retrieved_at: new Date() }),
    /report_not_owner/,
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
