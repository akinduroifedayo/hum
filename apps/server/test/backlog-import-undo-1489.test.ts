import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { createRecord, withActor } from "@hum/db";
import {
  type ImportReport,
  newReportChart,
  parseBacklog,
  parseBacklogHistory,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
  parseReportRun,
  parseReportSnapshot,
} from "@hum/session";
import { createBacklogService } from "../src/backlog.ts";
import { takingSuggestions } from "./import-answers.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// Every Backlog read after an import's Undo (#1489), through the real routes.

const HEADS = "ID,Title,Asset,Status,Priority,Type";
const FIRST = [HEADS, "K1,Grease hoist,Quench fan,Open,Red,Fix"];
const SECOND = [
  HEADS,
  "U1,Check guard,Quench fan,Open,Red,Fix",
  "U2,Fit seal,Quench fan,Open,Red,Fix",
];

let h: SyncHarness;
let site: string;
let admin: string;
let headers: Record<string, string>;

before(async () => {
  h = await startSyncHarness();
  admin = await h.person("Sample Admin");
  site = (await h.createSite("Example Bottling 1", [admin], ["Admin"])).id;
  headers = {
    ...h.bearer((await h.signIn(admin)).token),
    "content-type": "application/json",
  };
  await withActor(h.pool, h.admin, async (tx) => {
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: "Coil Bay",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site,
      name: "Quench fan",
      location_id: line.id,
    });
    await createRecord(tx, "work_order", {
      id: randomUUID(),
      site_id: site,
      asset_id: asset.id,
      title: "Inspect belt",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2026-12-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
    });
  });
});
after(() => h?.close());

async function call(method: string, path: string, body?: unknown) {
  const res = await h.app.request(`/api/${path}`, {
    method,
    headers,
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as unknown };
}
async function ok(method: string, rest: string, body?: unknown) {
  const res = await call(method, `sites/${site}/${rest}`, body);
  assert.ok(res.status < 300, `${rest} ${JSON.stringify(res.body)}`);
  return res.body;
}

const answers = takingSuggestions((send) =>
  call("POST", `sites/${site}/imports/preview`, send),
);
async function bringIn(name: string, lines: string[]) {
  const mapping = {
    kind: "work_order",
    columns: [null, "name", "asset", "status", "priority", "work_type"],
    identify: 0,
    rules: [
      { column: 3, matches: [{ from: "Open", to: "approved" }] },
      { column: 4, matches: [{ from: "Red", to: "high" }] },
      { column: 5, matches: [{ from: "Fix", to: "corrective" }] },
    ],
  };
  const send = {
    files: [
      {
        file_name: name,
        file: Buffer.from(lines.join("\n")).toString("base64"),
        sources: [
          {
            sheet: null,
            header_row: 1,
            mappings: [mapping],
            people: { confirmed: true, merges: [] },
          },
        ],
      },
    ],
  };
  const seen = await answers.preview(send);
  assert.equal(seen.status, 200, JSON.stringify(seen.body));
  const { digest } = parseImportPreview(seen.body);
  return parseImportReport(
    await ok("POST", "imports", {
      ...answers.sent(send),
      id: randomUUID(),
      digest,
    }),
  );
}
async function undo({ id }: ImportReport) {
  const plan = parseImportUndo(await ok("GET", `imports/${id}/undo`));
  assert.ok(plan.state === "ready", JSON.stringify(plan));
  await ok("POST", `imports/${id}/undo`, { digest: plan.digest });
}

async function instantBetweenWrites() {
  await wait(5);
  const at = new Date().toISOString();
  await wait(5);
  return at;
}

const titles = (answer: unknown) => {
  return parseBacklog(answer)
    .orders.map((order) => order.title)
    .sort();
};
const titlesAt = async (at: string) =>
  titles(await ok("GET", `backlog?at=${encodeURIComponent(at)}`));

async function runOf(report: string) {
  const id = randomUUID();
  await ok("POST", "report-runs", {
    id,
    source: { kind: "report", report_id: report, view_id: null },
  });
  for (let tries = 0; tries < 200; tries += 1) {
    const run = parseReportRun(await ok("GET", `report-runs/${id}`));
    if (run.state !== "running") {
      assert.equal(run.state, "ready");
      return run;
    }
    await wait(10);
  }
  throw new Error("the run never finished");
}
/** The titles among `ALL` that a report's answer names. */
const named = (answer: unknown) => {
  const text = JSON.stringify(answer);
  return ALL.filter((title) => text.includes(title));
};

const LEFT = ["Grease hoist", "Inspect belt"];
const ALL = ["Check guard", "Fit seal", ...LEFT];

it("leaves orders an import's Undo took out of Backlog on Home and in Reports, and keeps earlier dates", async () => {
  await bringIn("kept.csv", FIRST);
  const second = await bringIn("undone.csv", SECOND);
  const report = randomUUID();
  await ok("PUT", `reports/${report}`, {
    name: "Open work",
    revision: 0,
    definition: { charts: [newReportChart(randomUUID(), "backlog_count")] },
  });
  const now = async () => {
    const home = (await ok("GET", "monitor/backlog")) as {
      data: { after: unknown };
    };
    const change = (await ok("GET", "backlog/change")) as { after: unknown };
    return {
      reports: titles(await ok("GET", "backlog")),
      home: titles(home.data.after),
      change: titles(change.after),
      custom: named(await runOf(report)),
    };
  };
  const same = (want: string[]) => ({
    reports: want,
    home: want,
    change: want,
    custom: want,
  });
  assert.deepEqual(await now(), same(ALL));
  const frozen = randomUUID();
  await ok("PUT", `report-snapshots/${frozen}`, {
    name: "Before the undo",
    run_id: (await runOf(report)).id,
  });
  const earlier = await instantBetweenWrites();

  await undo(second);
  const later = await instantBetweenWrites();
  assert.deepEqual(await now(), same(LEFT));

  const { orders } = parseBacklog(await ok("GET", "backlog"));
  for (const { id, title } of orders)
    assert.equal((await call("GET", `work-orders/${id}`)).status, 200, title);

  // What Backlog held before the Undo is history; from the Undo on they're gone.
  assert.deepEqual(await titlesAt(earlier), ALL);
  assert.deepEqual(await titlesAt(later), LEFT);
  const instants = [earlier, later];
  const history = await ok("POST", "backlog/history", { instants });
  parseBacklogHistory(history, instants);
  assert.deepEqual((history as { readings: unknown[] }).readings.map(titles), [
    ALL,
    LEFT,
  ]);
  const closes = createBacklogService({ pool: h.appPool });
  const start = "2020-01-01T00:00:00.000Z";
  for (const [end, want] of [
    [earlier, ALL],
    [later, LEFT],
  ] as const)
    assert.deepEqual(
      titles(await closes.readClose(admin, site, { start, end })),
      want,
    );
  const kept = parseReportSnapshot(
    await ok("GET", `report-snapshots/${frozen}`),
  );
  assert.deepEqual(named(kept), ALL);

  // Brought in again, they're open work once more.
  await bringIn("again.csv", SECOND);
  assert.deepEqual(await now(), same(ALL));
});
