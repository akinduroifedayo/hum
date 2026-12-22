import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { nodeLabelFonts } from "@hum/labels/node-fonts";
import {
  newReportChart,
  parseHandoverDraft,
  parseReportExport,
  parseReportRun,
  parseSavedReport,
  parseSavedReportHandover,
  type ReportDefinition,
  type SavedReportHandover,
  startReportPages,
} from "@hum/session";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { AiGateway } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { createReportExports } from "../src/report-exports.ts";
import { createReportHandovers } from "../src/report-handover.ts";
import {
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

const FIGURE = "Backlog: 2 work orders";
const WITHHELD =
  "1 drafted line isn’t shown: Hum couldn’t check its figure against this report";

let h: SyncHarness;
let app: ReturnType<typeof createApp>;
let site = "";
let conveyor = "";
let owner = "";
let reader = "";
const tokens = { owner: "", reader: "" };
type Who = keyof typeof tokens;

const gateway: AiGateway = {
  ready: async () => true,
  send: async () => ({ sent: true, status: 200, body: { figures: ["f1"] } }),
};

before(async () => {
  h = await startSyncHarness();
  owner = await h.person("Sample Owner");
  reader = await h.person("Sample Reader");
  site = (await h.createSite("Example Bottling 1", [owner, reader])).id;
  tokens.owner = (await h.signIn(owner)).token;
  tokens.reader = (await h.signIn(reader)).token;
  const all = services(h.appPool);
  app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...all,
      reportHandovers: createReportHandovers({
        pool: h.appPool,
        runs: all.reportRuns,
        gateway,
      }),
    },
  });
  conveyor = await addOrder("Conveyor 04");
  await addOrder("Filler F-1");
});
after(() => h?.close());

/** Adds a work order on a new asset; answers with the asset. */
const addOrder = (name: string) =>
  withActor(h.appPool, h.admin, async (tx) => {
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: `Line of ${name}`,
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site,
      location_id: line.id,
      name,
    });
    await createRecord(tx, "work_order", {
      id: randomUUID(),
      site_id: site,
      asset_id: asset.id,
      title: "Sample repair",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2026-12-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
    });
    return asset.id;
  });

const send = async (
  who: Who,
  method: string,
  rest: string,
  body: object = {},
): Promise<Response> =>
  app.request(`/api/sites/${site}/${rest}`, {
    method,
    headers: { ...h.bearer(tokens[who]), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
  });
async function ok(res: Response, status = 200): Promise<unknown> {
  assert.equal(res.status, status, await res.clone().text());
  return res.json();
}
async function refused(res: Response, status: number, error: string) {
  assert.deepEqual([res.status, await res.json()], [status, { error }]);
}

const CHART = randomUUID();
const AUTHORED = "The report says 41 jobs are late.";
/** A titled Backlog chart under a written block, filtered to an asset or not. */
function definition(asset: string | null = null): ReportDefinition {
  const chart = newReportChart(CHART, "backlog_count");
  assert.ok(chart.measure === "backlog_count");
  const charts = [
    {
      ...chart,
      title: "Down to 5 jobs",
      filters: { ...chart.filters, asset },
    },
  ];
  const pages = startReportPages(charts, randomUUID);
  const size = { columns: 12, rows: 1 };
  const written = { kind: "text" as const, id: randomUUID(), text: AUTHORED };
  return {
    charts,
    pages: {
      ...pages,
      tabs: pages.tabs.map((tab) => ({
        ...tab,
        groups: tab.groups.map((group) => ({
          ...group,
          blocks: [{ ...written, size }, ...group.blocks],
        })),
      })),
    },
  };
}

async function saveReport(id: string, revision = 0, asset?: string) {
  const saved = await send("owner", "PUT", `reports/${id}`, {
    name: `Report ${id}`,
    revision,
    definition: definition(asset),
  });
  return parseSavedReport(await ok(saved));
}

async function ready(who: Who, report_id: string): Promise<string> {
  const id = randomUUID();
  const source = { kind: "report", report_id, view_id: null };
  await ok(await send(who, "POST", "report-runs", { id, source }), 202);
  for (let tries = 0; tries < 200; tries += 1) {
    const res = await send(who, "GET", `report-runs/${id}`);
    const run = parseReportRun(await res.json());
    if (run.state === "ready") return id;
    assert.equal(run.state, "running");
    await sleep(10);
  }
  throw new Error("the run never finished");
}

const save = (who: Who, id: string, body: object) =>
  send(who, "PUT", `report-handovers/${id}`, {
    run: null,
    revision: 0,
    commentary: null,
    decisions: [],
    ...body,
  });

interface Drafted {
  report: string;
  run: string;
  handover: SavedReportHandover;
}
/** A handover with one drafted line, from a run of its report. */
async function drafted(
  who: Who,
  report: string,
  commentary: string | null = null,
): Promise<Drafted> {
  const run = await ready(who, report);
  const id = randomUUID();
  await ok(await save(who, id, { report_id: report, commentary }));
  const res = await send(who, "POST", `report-handovers/${id}/summary`, {
    run,
  });
  const { handover } = parseHandoverDraft(await ok(res));
  assert.ok(handover);
  assert.equal(handover.summary.length, 1);
  return { report, run, handover };
}
async function onNewReport(commentary: string | null = null) {
  const report = randomUUID();
  await saveReport(report);
  return drafted("owner", report, commentary);
}

const decide = (
  { report, run, handover }: Drafted,
  decision: "confirmed" | "edited" | "rejected",
  note: string | null = null,
) =>
  save("owner", handover.id, {
    report_id: report,
    run,
    revision: handover.revision,
    commentary: handover.commentary,
    decisions: [{ line: handover.summary[0]?.id, decision, note }],
  });

const asking = (handover: string) => ({
  id: randomUUID(),
  format: "pdf" as const,
  handoff: "preview" as const,
  handover,
});
const ask = (who: Who, run: string, handover: string) =>
  send(who, "POST", `report-runs/${run}/exports`, asking(handover));

/** Makes one PDF and answers with its path. */
async function made(
  who: Who,
  { run, handover }: Pick<Drafted, "run" | "handover">,
): Promise<string> {
  const started = await ok(await ask(who, run, handover.id), 202);
  const { id } = parseReportExport(started);
  const path = `report-runs/${run}/exports/${id}`;
  for (let tries = 0; tries < 200; tries += 1) {
    const going = parseReportExport(await ok(await send(who, "GET", path)));
    if (going.state === "ready") return path;
    assert.equal(going.state, "preparing");
    await sleep(10);
  }
  throw new Error("the export never finished");
}
const fileAt = (who: Who, path: string) => send(who, "GET", `${path}/file`);

async function textOf(res: Response): Promise<string> {
  assert.equal(res.status, 200, await res.clone().text());
  const pdf = await getDocument({
    data: new Uint8Array(await res.arrayBuffer()),
    verbosity: 0,
  }).promise;
  const { items } = await (await pdf.getPage(1)).getTextContent();
  await pdf.loadingTask.destroy();
  return items
    .map((item) => ("str" in item ? item.str : ""))
    .join(" ")
    .replace(/\s+/g, " ");
}

/** Each part is in the text, in this order. */
function inOrder(text: string, parts: string[]) {
  let from = 0;
  for (const part of parts) {
    const at = text.indexOf(part, from);
    assert.ok(at >= 0, `${part} after ${from} in ${text}`);
    from = at + part.length;
  }
}

it("previews the checked line, and each person's words apart under their label", async () => {
  const draft = await onNewReport("Two people short.\nBacklog: 7 work orders");
  const undecided = await textOf(
    await fileAt("owner", await made("owner", draft)),
  );
  assert.ok(undecided.includes("Not reviewed by a person yet"), undecided);
  assert.ok(!undecided.includes("Confirmed by"), undecided);

  await ok(await decide(draft, "edited", "Nearer to 30 by now."));
  const path = await made("owner", draft);
  const res = await fileAt("owner", path);
  assert.equal(res.headers.get("content-type"), "application/pdf");
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(
    res.headers.get("content-disposition"),
    'inline; filename="hum-report.pdf"',
  );
  const text = await textOf(res);
  inOrder(text, [
    "Example Foods Ltd",
    "Report handover",
    "Example Bottling 1",
    "Handover by Sample Owner",
    "Drafted by Hum",
    FIGURE,
    "Whole site · Data as of",
    "Note added by Sample Owner",
    "Chart title, not checked against the report",
    "Down to 5 jobs",
    "Note, not checked against the report · Sample Owner",
    "Nearer to 30 by now.",
    "Commentary, not checked against the report · Sample Owner",
    "Two people short.",
    "Backlog: 7 work orders",
  ]);
  assert.ok(!text.includes(AUTHORED), text);
});

it("logs a handover's export and keeps its content and digest out of the trail", async () => {
  const draft = await onNewReport("Private remark");
  const path = await made("owner", draft);
  await textOf(await fileAt("owner", path));
  const id = path.split("/").at(-1);
  const { rows } = await h.pool.query(
    `SELECT person_id, handover_id, charts, record_count,
       retrieved_at IS NOT NULL AS retrieved
     FROM report_export WHERE id = $1`,
    [id],
  );
  assert.deepEqual(rows, [
    {
      person_id: owner,
      handover_id: draft.handover.id,
      charts: [CHART],
      record_count: 2,
      retrieved: true,
    },
  ]);
  const trail = await h.pool.query(
    `SELECT DISTINCT after_value ->> 'content' AS content,
       after_value ->> 'handover_digest' AS digest
     FROM audit_entry WHERE table_name = 'report_export' AND record_id = $1`,
    [id],
  );
  assert.deepEqual(trail.rows, [
    { content: "[redacted]", digest: "[redacted]" },
  ]);
});

it("leaves out a line the report no longer supports, and says so without its value", async () => {
  const draft = await onNewReport("Written by hand.");
  await saveReport(draft.report, 1, conveyor);
  const text = await textOf(await fileAt("owner", await made("owner", draft)));
  inOrder(text, [WITHHELD, "Written by hand."]);
  assert.doesNotMatch(text, /Backlog: |2 work orders|Down to 5/);
});

it("hands over no file once a line, a decision, the words or the filter changed", async () => {
  const changes: ((draft: Drafted) => Promise<unknown>)[] = [
    (draft) => saveReport(draft.report, 1, conveyor),
    async (draft) => ok(await decide(draft, "confirmed")),
    async (draft) => ok(await decide(draft, "rejected")),
    async ({ report, handover }) =>
      ok(
        await save("owner", handover.id, {
          report_id: report,
          revision: handover.revision,
          commentary: "Three short after all.",
        }),
      ),
  ];
  for (const change of changes) {
    const draft = await onNewReport("Two short.");
    const path = await made("owner", draft);
    assert.equal((await fileAt("owner", path)).status, 200);
    await change(draft);
    await refused(await fileAt("owner", path), 409, "changed");
    const again = await made("owner", draft);
    assert.equal((await fileAt("owner", again)).status, 200);
  }
});

it("closes a discarded handover's files and starts no more", async () => {
  const draft = await onNewReport("Gone soon");
  const path = await made("owner", draft);
  const gone = await send(
    "owner",
    "DELETE",
    `report-handovers/${draft.handover.id}`,
  );
  assert.equal(gone.status, 204);
  await refused(await fileAt("owner", path), 404, "not_found");
  await refused(await send("owner", "GET", path), 404, "not_found");
  await refused(
    await ask("owner", draft.run, draft.handover.id),
    404,
    "not_found",
  );
});

it("fails a PDF whose handover changed while it was drawn", async () => {
  const draft = await onNewReport("Two short.");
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
  });
  const asked = asking(draft.handover.id);
  const started = await exports.start(owner, site, draft.run, asked);
  assert.ok(!("error" in started));
  await drawing;
  await ok(await decide(draft, "rejected"));
  release();
  await exports.idle();
  const ended = await exports.read(owner, site, draft.run, asked.id);
  assert.ok(!("error" in ended));
  assert.equal(ended.state, "failed");
});

it("keeps a handover's PDF to its author and to runs of its own report", async () => {
  const report = randomUUID();
  await saveReport(report);
  const grant = `reports/${report}/grants/${reader}`;
  const share = async () =>
    ok(await send("owner", "PUT", grant, { access: "viewer" }));
  await share();
  const mine = await drafted("owner", report);
  const theirs = await drafted("reader", report, "From the shared report");

  await refused(
    await ask("reader", theirs.run, mine.handover.id),
    404,
    "not_found",
  );
  await refused(
    await ask("owner", mine.run, theirs.handover.id),
    404,
    "not_found",
  );
  const twin = await onNewReport();
  await refused(
    await ask("owner", twin.run, mine.handover.id),
    404,
    "not_found",
  );
  await assert.rejects(
    withActor(h.appPool, owner, (tx) =>
      createRecord(tx, "report_export", {
        site_id: site,
        person_id: owner,
        run_id: mine.run,
        format: "pdf",
        handoff: "preview",
        charts: [],
        record_count: 0,
        handover_id: theirs.handover.id,
        handover_digest: "sample",
      }),
    ),
    /report_handover_not_open/,
  );

  const path = await made("reader", theirs);
  await refused(await fileAt("owner", path), 404, "not_found");
  assert.equal((await fileAt("reader", path)).status, 200);
  await ok(await send("owner", "DELETE", grant));
  await refused(await fileAt("reader", path), 404, "not_found");
  await share();
  await refused(await fileAt("reader", path), 409, "run_not_ready");
});

it("checks the author's site role again when the file is fetched", async () => {
  const draft = await onNewReport("Two short.");
  const path = await made("owner", draft);
  const member = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, owner],
  );
  const setRoles = (roles: string[]) =>
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member.rows[0]?.id ?? "", { roles }),
    );
  await setRoles(["Requester"]);
  await refused(await fileAt("owner", path), 404, "not_found");
  await setRoles(["Viewer"]);
  await refused(await fileAt("owner", path), 409, "run_not_ready");
});

it("exports commentary written without a summary", async () => {
  const report = randomUUID();
  await saveReport(report);
  const run = await ready("owner", report);
  const id = randomUUID();
  const saved = await save("owner", id, {
    report_id: report,
    commentary: "Written by hand, 4 short.",
  });
  const handover = parseSavedReportHandover(await ok(saved));
  const text = await textOf(
    await fileAt("owner", await made("owner", { run, handover })),
  );
  inOrder(text, [
    "Commentary, not checked against the report · Sample Owner",
    "Written by hand, 4 short.",
  ]);
  assert.doesNotMatch(text, /Drafted by Hum|isn’t shown/);
});

it("takes a run of the author's draft after the report is deleted and restored", async () => {
  const report = randomUUID();
  const { revision } = await saveReport(report);
  const draft_id = randomUUID();
  await ok(
    await send("owner", "PUT", `report-drafts/${draft_id}`, {
      report_id: report,
      base: revision,
      revision: 0,
      name: `Report ${report}`,
      definition: definition(conveyor),
    }),
  );
  await ok(
    await send("owner", "POST", `reports/${report}/trash`, {
      revision,
      choices: [],
    }),
  );
  await ok(await send("owner", "POST", `report-trash/${report}/restore`));

  const run = randomUUID();
  const source = { kind: "draft", draft_id };
  await ok(
    await send("owner", "POST", "report-runs", { id: run, source }),
    202,
  );
  for (let tries = 0; tries < 200; tries += 1) {
    const res = await send("owner", "GET", `report-runs/${run}`);
    if (parseReportRun(await res.json()).state !== "running") break;
    await sleep(10);
  }
  const id = randomUUID();
  await ok(await save("owner", id, { report_id: report }));
  const drawn = await send("owner", "POST", `report-handovers/${id}/summary`, {
    run,
  });
  const { handover } = parseHandoverDraft(await ok(drawn));
  assert.ok(handover);
  const text = await textOf(
    await fileAt("owner", await made("owner", { run, handover })),
  );
  inOrder(text, [
    "Backlog (filtered): 1 work order",
    "Filtered · Asset:",
    "Conveyor 04",
  ]);
});
