import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  newReportChart,
  parseHandoverDraft,
  parseReportExport,
  parseReportRun,
} from "@hum/session";
import type { AiGateway } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { createReportHandovers } from "../src/report-handover.ts";
import {
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

let h: SyncHarness;
let app: ReturnType<typeof createApp>;
let site = "";
let reader = "";
const tokens = { owner: "", reader: "" };
type Who = keyof typeof tokens;

const gateway: AiGateway = {
  ready: async () => true,
  send: async () => ({ sent: true, status: 200, body: { figures: ["f1"] } }),
};

before(async () => {
  h = await startSyncHarness();
  const owner = await h.person("Sample Owner");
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
  await withActor(h.appPool, h.admin, async (tx) => {
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: "Line 1",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site,
      location_id: line.id,
      name: "Example Filler",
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
  });
});
after(() => h?.close());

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

async function finished<T extends { state: string }>(
  read: () => Promise<T>,
): Promise<T> {
  for (let tries = 0; tries < 200; tries += 1) {
    const found = await read();
    if (found.state === "ready") return found;
    assert.ok(["running", "preparing"].includes(found.state), found.state);
    await sleep(10);
  }
  throw new Error("it never finished");
}

async function exported(run: string, contents: object) {
  const all = `report-runs/${run}/exports`;
  const asked = { id: randomUUID(), handoff: "download", ...contents };
  await ok(await send("reader", "POST", all, asked), 202);
  const path = `${all}/${asked.id}`;
  const made = await finished(async () =>
    parseReportExport(await ok(await send("reader", "GET", path))),
  );
  return {
    made,
    status: () => send("reader", "GET", path),
    replay: () => send("reader", "POST", all, asked),
    cancel: () => send("reader", "POST", `${path}/cancel`),
    file: () => send("reader", "GET", `${path}/file`),
    audited: async () => {
      const { rows } = await h.pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM audit_entry
         WHERE table_name = 'report_export' AND record_id = $1`,
        [asked.id],
      );
      return rows[0]?.n ?? 0;
    },
  };
}
type Exported = Awaited<ReturnType<typeof exported>>;

/** The reader's handover PDF from a Home run of a report shared with them. */
async function handoverPdf() {
  const report = randomUUID();
  const chart = newReportChart(randomUUID(), "backlog_count");
  await ok(
    await send("owner", "PUT", `reports/${report}`, {
      name: `Report ${report}`,
      revision: 0,
      definition: { charts: [chart] },
    }),
  );
  const grant = `reports/${report}/grants/${reader}`;
  await ok(await send("owner", "PUT", grant, { access: "viewer" }));
  const pin = randomUUID();
  await ok(
    await send("reader", "PUT", `home-report-pins/${pin}`, {
      report_id: report,
      chart_id: chart.id,
    }),
  );
  const run = randomUUID();
  const source = { kind: "home", widgets: [pin] };
  await ok(
    await send("reader", "POST", "report-runs", { id: run, source }),
    202,
  );
  await finished(async () =>
    parseReportRun(await ok(await send("reader", "GET", `report-runs/${run}`))),
  );

  const id = randomUUID();
  const write = async (revision: number, commentary: string) =>
    ok(
      await send("reader", "PUT", `report-handovers/${id}`, {
        report_id: null,
        run: null,
        revision,
        commentary,
        decisions: [],
      }),
    );
  await write(0, "Two short.");
  const { handover } = parseHandoverDraft(
    await ok(
      await send("reader", "POST", `report-handovers/${id}/summary`, { run }),
    ),
  );
  assert.ok(handover);
  assert.equal(handover.summary.length, 1);
  const { revision } = handover;
  return {
    run,
    pin,
    pdf: await exported(run, { format: "pdf", handover: id }),
    rewrite: () => write(revision, "Three short after all."),
    unpin: async () => {
      const gone = await send("reader", "DELETE", `home-pins/${pin}`);
      assert.equal(gone.status, 204);
    },
    revoke: async () => ok(await send("owner", "DELETE", grant)),
    expire: () =>
      withActor(h.appPool, "system:reports", async (tx) => {
        await tx.client.query("SELECT set_config('hum.source', 'hum', true)");
        await updateRecord(tx, "report_run", run, {
          expires_at: new Date(Date.now() - 1000),
        });
      }),
  };
}
type HandoverPdf = Awaited<ReturnType<typeof handoverPdf>>;

/** Status and replay say `ready` and log nothing; only the download is logged. */
async function handsOver({ made, status, replay, file, audited }: Exported) {
  const before = await audited();
  assert.deepEqual(await ok(await status()), made);
  assert.deepEqual(await ok(await replay(), 202), made);
  assert.equal(await audited(), before);
  assert.equal((await file()).status, 200);
  assert.equal(await audited(), before + 1);
}

const refusals: [
  when: string,
  change: (from: HandoverPdf) => Promise<unknown>,
  status: number,
  error: string,
][] = [
  ["its handover changed", ({ rewrite }) => rewrite(), 409, "changed"],
  ["the pin it cites was removed", ({ unpin }) => unpin(), 409, "changed"],
  ["the pinned report was revoked", ({ revoke }) => revoke(), 404, "not_found"],
];
for (const [when, change, status, error] of refusals)
  it(`answers status, replay and cancel as the download does once ${when}`, async () => {
    const from = await handoverPdf();
    const { pdf } = from;
    await handsOver(pdf);
    await change(from);
    const before = await pdf.audited();
    for (const ask of [pdf.status, pdf.replay, pdf.cancel, pdf.file]) {
      const res = await ask();
      assert.deepEqual([res.status, await res.json()], [status, { error }]);
    }
    assert.equal(await pdf.audited(), before);
  });

it("shows a file as expired once its evidence is, before any sweep", async () => {
  const { pdf, expire } = await handoverPdf();
  await handsOver(pdf);
  await expire();
  const before = await pdf.audited();
  const expired = { ...pdf.made, state: "expired" };
  assert.deepEqual(await ok(await pdf.status()), expired);
  assert.deepEqual(await ok(await pdf.replay(), 202), expired);
  assert.deepEqual(await ok(await pdf.cancel()), expired);
  assert.deepEqual(await ok(await pdf.file(), 409), { error: "run_not_ready" });
  assert.equal(await pdf.audited(), before);
});

it("keeps a chart file ready after its pin is removed, as it still downloads", async () => {
  const { run, pin, unpin } = await handoverPdf();
  const csv = await exported(run, { format: "summary_csv", charts: [pin] });
  await unpin();
  await handsOver(csv);
});
