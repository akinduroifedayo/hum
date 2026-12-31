import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createRecord, withActor } from "@hum/db";
import {
  isReportReliabilityChart,
  newReportChart,
  parseAssetsView,
  parseMonitorPinAnswer,
  parseReportEvidencePage,
  parseReportRun,
  parseReportSnapshot,
  type Role,
  STOP_SHAPES_HEADER,
  stopShapes,
} from "@hum/session";
import { projectReliabilityReading } from "@hum/session/report-reliability";
import { parseSitePerformance } from "@hum/session/site-performance";
import { assetDowntimeOf as oldDowntimeOf } from "./stop-clients-93ab97a83/asset-downtime.ts";
import * as old from "./stop-clients-93ab97a83/reads.ts";
import * as oldFigures from "./stop-clients-93ab97a83/report-reliability.ts";
import {
  noCloseOutRequired,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// What a web tab or phone from before #1734 reads once a stop can have no
// work order. Invented data.

// biome-ignore lint/suspicious/noExplicitAny: answers of many routes
type Answer = Record<string, any>;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const NONE = { id: "none", code: "No work order to open" };
const CURRENT = { [STOP_SHAPES_HEADER]: stopShapes.join(",") };
const ago = (minutes: number) =>
  new Date(Date.now() - minutes * MINUTE).toISOString();
const day = (back: number) =>
  new Date(Date.now() - back * DAY).toISOString().slice(0, 10);

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

async function plant() {
  const site = await h.createSite(
    `Dallas Plant ${randomUUID().slice(0, 8)}`,
    [],
    ["Viewer"],
    "UTC",
  );
  await noCloseOutRequired(h.pool, site.id);
  const join = async (role: Role) => {
    const id = await h.person(`${role} ${randomUUID()}`);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: id,
        roles: [role],
        may_record_stops: true,
      }),
    );
    return { id, token: (await h.signIn(id)).token };
  };
  const [planner, reader] = [await join("Planner"), await join("Supervisor")];
  const asset = await withActor(h.pool, h.admin, async (tx) => {
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    return createRecord(tx, "asset", {
      site_id: site.id,
      name: "Case Packer CP-04",
      location_id: line.id,
    });
  });
  const send = async (
    method: string,
    path: string,
    headers: Record<string, string> = CURRENT,
    body?: unknown,
    who = reader,
  ) => {
    const res = await h.app.request(
      `http://hum.test/api/sites/${site.id}/${path}`,
      {
        method,
        headers: {
          ...h.bearer(who.token),
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
    );
    const text = await res.text();
    assert.ok(res.ok, `${method} ${path}: ${res.status} ${text}`);
    return { text, body: JSON.parse(text) as Answer };
  };
  const order = async () => {
    const made = await send(
      "POST",
      "work-orders",
      {},
      {
        asset_id: asset.id,
        location_id: null,
        title: `Clear jam ${randomUUID()}`,
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 1,
        urgency: "normal",
      },
      planner,
    );
    const { rows } = await h.pool.query<{
      id: string;
      code: string;
      title: string;
    }>("SELECT id, code, title FROM work_order WHERE id = $1", [
      made.body.work_order.id,
    ]);
    assert.ok(rows[0]);
    return rows[0];
  };
  /** A stop from `from` to `to` minutes ago; `to` null is still running. */
  const stop = async (
    from: number,
    to: number | null,
    work_order_id: string | null = null,
    start_uncertain = false,
  ) => {
    const made = await send(
      "POST",
      "asset-downtime",
      {},
      {
        id: randomUUID(),
        asset_id: asset.id,
        work_order_id,
        stopped_at: ago(from),
        restarted_at: to === null ? null : ago(to),
        planned: "unknown",
        start_uncertain,
      },
    );
    return made.body.downtime.id as string;
  };
  const link = async (id: string, work_order_id: string) => {
    const res = await h.app.request(
      `http://hum.test/api/asset-downtime/${id}/command`,
      {
        method: "POST",
        headers: {
          ...h.bearer(planner.token),
          "content-type": "application/json",
        },
        body: JSON.stringify({ kind: "downtime_link", work_order_id }),
      },
    );
    assert.equal(res.status, 200, await res.text());
  };
  const chart = (measure: "downtime" | "time_to_repair" = "downtime") => {
    const made = newReportChart(randomUUID(), measure);
    assert.ok(isReportReliabilityChart(made));
    return made;
  };
  const dated = {
    kind: "own",
    dates: {
      period: { kind: "fixed", from: day(1), to: day(0) },
      comparison: { kind: "full_previous" },
    },
  } as const;
  /** The ready run's ID; it is kept on the server and read again by each client. */
  const run = async (source: object) => {
    const id = randomUUID();
    await send("POST", "report-runs", {}, { id, source });
    for (let tries = 0; tries < 500; tries += 1) {
      const { rows } = await h.pool.query<{ state: string }>(
        "SELECT state FROM report_run WHERE id = $1",
        [id],
      );
      if (rows[0]?.state === "ready") return id;
      assert.equal(rows[0]?.state, "running");
      await sleep(10);
    }
    throw new Error("the run never finished");
  };
  const prepared = async () => {
    const charts = [
      { ...chart(), dates: dated },
      { ...chart("time_to_repair"), dates: dated },
    ];
    const id = await run({
      kind: "definition",
      name: "Stops",
      definition: { charts },
    });
    return { id, chart: charts[0]?.id as string };
  };
  return {
    site,
    asset,
    reader,
    send,
    order,
    stop,
    link,
    chart,
    dated,
    run,
    prepared,
  };
}
type Plant = Awaited<ReturnType<typeof plant>>;

/** Undo it, today's only way a person at the site can't open a work order. */
async function hide(order: string) {
  await h.pool.query("ALTER TABLE work_order DISABLE TRIGGER USER");
  await h.pool.query("UPDATE work_order SET undone_at = now() WHERE id = $1", [
    order,
  ]);
  await h.pool.query("ALTER TABLE work_order ENABLE TRIGGER USER");
}

const hours = (reading: Parameters<typeof projectReliabilityReading>[0]) =>
  projectReliabilityReading(reading, { measure: "downtime", group: null }).total
    .value;
const oldHours = (
  reading: Parameters<typeof oldFigures.projectReliabilityReading>[0],
) =>
  oldFigures.projectReliabilityReading(reading, {
    measure: "downtime",
    group: null,
  }).total.value;

/** Every `work_order` anywhere in an answer. */
function ordersIn(value: unknown): unknown[] {
  if (Array.isArray(value)) return value.flatMap(ordersIn);
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, each]) =>
    key === "work_order" ? [each] : ordersIn(each),
  );
}

/** An older answer names only these work orders, or says in words there is none to open. */
function namesOnly(
  text: string,
  shown: readonly { id: string; code: string }[],
  hidden: readonly { id: string; code: string; title: string }[] = [],
) {
  for (const sent of ordersIn(JSON.parse(text)))
    assert.ok(
      [NONE, ...shown.map(({ id, code }) => ({ id, code }))].some(
        (each) => JSON.stringify(each) === JSON.stringify(sent),
      ),
      JSON.stringify(sent),
    );
  for (const { id, code, title } of hidden)
    for (const secret of [id, code, title])
      assert.ok(!text.includes(secret), `${secret} shows`);
  assert.ok(!text.includes("start_uncertain"));
}

/** Both clients read every answer of one kept run; returns the old one's records. */
async function bothRead(
  p: Plant,
  { id, chart }: { id: string; chart: string },
  shown: Parameters<typeof namesOnly>[1],
  hidden: Parameters<typeof namesOnly>[2] = [],
) {
  const at = `report-runs/${id}`;
  const now = parseReportRun((await p.send("GET", at)).body);
  const result = now.results?.[0];
  assert.ok(result?.source === "asset_stops");
  const run = await p.send("GET", at, {});
  const opened = await p.send("GET", `${at}/opened`, {});
  const cancelled = await p.send("POST", `${at}/cancel`, {}, {});
  for (const [text, body] of [
    [run.text, run.body],
    [opened.text, opened.body.run],
    [cancelled.text, cancelled.body],
  ] as const) {
    const [reading, before] = old.readRun(body);
    assert.ok(reading && before);
    assert.equal(oldHours(reading), hours(result.reliability));
    assert.equal(reading.events.length, result.reliability.events.length);
    namesOnly(text, shown, hidden);
  }
  const evidence = `${at}/evidence?chart=${chart}`;
  const before = await p.send("GET", `${evidence}&period=previous`, {});
  old.readPage(before.body);
  namesOnly(before.text, shown, hidden);
  const page = await p.send("GET", evidence, {});
  namesOnly(page.text, shown, hidden);
  const events = old.readPage(page.body);
  const current = parseReportEvidencePage((await p.send("GET", evidence)).body);
  assert.ok(current.source === "asset_stops");
  // The same records with the same times, and each stop where it was.
  assert.deepEqual(
    events.map(({ from, to, stops }) => [from, to, stops.map((s) => s.id)]),
    current.rows.map(({ from, to, stops }) => [
      from,
      to,
      stops.map((s) => s.id),
    ]),
  );
  return { events, current: current.rows };
}


const FORMS = {
  "days: 7": { kind: "days", days: 7 },
  "own rolling 7": { kind: "own", dates: { period: { kind: "rolling", days: 7 }, comparison: { kind: "full_previous" } } },
  "fixed": { kind: "fixed", from: day(6), to: day(0) },
} as const;
describe("chosen dates on the merged code", () => {
  for (const [name, dates] of Object.entries(FORMS))
    it(name, async () => {
      const p = await plant();
      const order = await p.order();
      await p.stop(120, 100, order.id);
      const alone = await p.stop(60, 40);
      await p.stop(20 * 1440, 20 * 1440 - 30); // outside the chosen dates
      const chart = { ...p.chart(), dates };
      const id = await p.run({ kind: "definition", name: "Stops", definition: { charts: [chart, { ...p.chart("time_to_repair"), dates }] } });
      const at = `report-runs/${id}`;
      const run = parseReportRun((await p.send("GET", at)).body);
      const result = run.results?.[0];
      assert.ok(result?.source === "asset_stops");
      const evidence = `${at}/evidence?chart=${chart.id}`;
      const page = parseReportEvidencePage((await p.send("GET", evidence)).body);
      assert.ok(page.source === "asset_stops");
      const oldRun = await p.send("GET", at, {});
      const oldPage = await p.send("GET", evidence, {});
      const [oldReading] = old.readRun(oldRun.body);
      assert.ok(oldReading);
      const events = old.readPage(oldPage.body);
      for (const { text } of [oldRun, oldPage]) namesOnly(text, [order]);
      const res = await h.app.request(`http://hum.test/api/assets/${p.asset.id}/downtime`, { headers: h.bearer(p.reader.token) });
      const list = await res.text();
      console.log(name, JSON.stringify({ now: hours(result.reliability), before: oldHours(oldReading), minutes: page.rows.map((r) => Math.round((Date.parse(r.to) - Date.parse(r.from)) / MINUTE)), orders: page.rows.map((r) => r.stops.map((s) => s.work_order?.code ?? null)), oldOrders: events.map(old.ordersOf), opens: [res.status, list.includes(alone)] }));
      assert.deepEqual(page.rows.flatMap((r) => r.stops.map((s) => [s.id === alone, s.work_order?.id ?? null])), [[true, null], [false, order.id]]);
      assert.deepEqual(events.map(old.ordersOf), [[NONE], [{ id: order.id, code: order.code }]]);
      assert.equal(oldHours(oldReading), hours(result.reliability));
      assert.ok(res.status === 200 && list.includes(alone));
    });
});
