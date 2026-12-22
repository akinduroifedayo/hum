import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  isReportReliabilityChart,
  newReportChart,
  newReportChartOptions,
  parseReportRun,
  parseSavedReport,
  pmDay,
  pmIsoDay,
  projectReportChart,
  type ReportChartOptions,
  type ReportReliabilityChart,
  type ReportReliabilityResult,
  reportChartDetails,
} from "@hum/session";
import { createBacklogService } from "../src/backlog.ts";
import { createPmComplianceService } from "../src/pm-compliance.ts";
import { createReportRuns } from "../src/report-runs.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/** Six hours behind UTC all year, so the site's day starts at 06:00Z. */
const ZONE = "Etc/GMT+6";
const dayAfter = (day: string, n: number) => pmIsoDay(pmDay(day) + n);
const DAY = dayAfter(new Date().toISOString().slice(0, 10), 3);
const NEXT = dayAfter(DAY, 1);
const at = (day: string, time: string) => `${day}T${time}:00.000Z`;
const NOW = Date.parse(at(NEXT, "23:00"));
const HIDDEN = "Example Hidden Cause";

let h: SyncHarness;
let reader = "";
let site = "";
let quiet = "";
let pump = "";
const assets = { booster: "", coolant: "", drive: "" };

before(async () => {
  h = await startSyncHarness();
  reader = await h.person("Sample Reader");
  const here = await h.createSite(
    "Example Stops 1",
    [reader],
    ["Viewer"],
    ZONE,
  );
  site = here.id;
  quiet = (await h.createSite("Example Stops 2", [reader], ["Viewer"], ZONE))
    .id;
  const other = await h.createSite("Example Stops 3", [], ["Viewer"], ZONE);
  await withActor(h.pool, h.admin, async (tx) => {
    const typeOf = async (name: string) => {
      const known = await tx.client.query<{ id: string }>(
        "SELECT id FROM asset_type WHERE organisation_id = $1 AND lower(name) = lower($2)",
        [here.organisation_id, name],
      );
      const made = () =>
        createRecord(tx, "asset_type", {
          organisation_id: here.organisation_id,
          name,
        });
      return known.rows[0]?.id ?? (await made()).id;
    };
    pump = await typeOf("Pump");
    const motor = await typeOf("Motor");

    const shift = (
      name: string,
      start_time: string,
      end_time: string,
      over = {},
    ) =>
      createRecord(tx, "site_shift", {
        site_id: site,
        name,
        start_time,
        end_time,
        rotation_kind: "weekly",
        days_of_week: [1, 2, 3, 4, 5, 6, 7],
        effective_on: "2026-01-01",
        ...over,
      });
    await shift("Day", "06:00", "18:00");
    await shift("Night", "18:00", "06:00");
    await shift("Old", "08:00", "16:00", {
      archived_at: new Date().toISOString(),
    });

    const stopped = async (
      site_id: string,
      name: string,
      asset_type_id: string,
      cause: { key: string; text: string } | null,
      stopped_at: string,
      restarted_at: string,
    ) => {
      const line = await createRecord(tx, "location", {
        site_id,
        name: `Line of ${name}`,
      });
      const asset = await createRecord(tx, "asset", {
        site_id,
        location_id: line.id,
        asset_type_id,
        name,
      });
      const order = await createRecord(tx, "work_order", {
        site_id,
        asset_id: asset.id,
        title: `Repair ${name}`,
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        target_from: at(DAY, "00:00"),
        finish_by: at(NEXT, "23:00"),
      });
      if (cause)
        await createRecord(tx, "work_order_closeout", {
          id: order.id,
          site_id,
          cause: JSON.stringify(cause),
        });
      await createRecord(tx, "asset_downtime", {
        site_id,
        asset_id: asset.id,
        work_order_id: order.id,
        stopped_at,
        restarted_at,
      });
      return asset.id;
    };
    assets.booster = await stopped(
      site,
      "Example Booster",
      pump,
      { key: "jam", text: "Jam" },
      at(DAY, "14:00"),
      at(DAY, "15:00"),
    );
    assets.coolant = await stopped(
      site,
      "Example Coolant",
      pump,
      { key: "other", text: "Loose guard" },
      at(NEXT, "03:00"),
      at(NEXT, "08:00"),
    );
    assets.drive = await stopped(
      site,
      "Example Drive",
      motor,
      null,
      at(NEXT, "14:00"),
      at(NEXT, "18:00"),
    );
    await stopped(
      other.id,
      "Example Far",
      pump,
      { key: "far", text: HIDDEN },
      at(DAY, "14:00"),
      at(DAY, "20:00"),
    );
  });
});
after(() => h?.close());

function chartOf(
  over: Partial<ReportReliabilityChart> = {},
): ReportReliabilityChart {
  const chart = newReportChart(randomUUID(), "downtime");
  assert.ok(isReportReliabilityChart(chart));
  return { ...chart, dates: { kind: "fixed", from: DAY, to: NEXT }, ...over };
}
const optionsOf = (view: "line" | "heatmap" | "pareto") =>
  newReportChartOptions(chartOf(), view);
const pivot = {
  rows: ["asset"],
  columns: [],
  measures: ["downtime"],
  sort: { measure: "downtime", direction: "desc" },
  limit: { keep: "top", count: 1, measure: "downtime" },
} as const;

const runsNow = () =>
  createReportRuns({
    pool: h.appPool,
    backlog: createBacklogService({ pool: h.appPool }),
    pmCompliance: createPmComplianceService({ pool: h.appPool }),
    now: () => NOW,
  });
const sourceOf = (chart: ReportReliabilityChart) => ({
  kind: "definition" as const,
  name: "Stops",
  definition: { charts: [chart] },
});

/** The run as its reader's device gets it, with only its first row. */
async function resultOf(
  chart: ReportReliabilityChart,
  where = site,
): Promise<ReportReliabilityResult> {
  const runs = runsNow();
  const id = randomUUID();
  const started = await runs.start(reader, where, id, sourceOf(chart));
  assert.ok(!("error" in started), JSON.stringify(started));
  await runs.idle();
  const sent = JSON.stringify(await runs.read(reader, where, id, 1));
  assert.ok(!sent.includes(HIDDEN) && !sent.includes("Example Far"));
  const run = parseReportRun(JSON.parse(sent));
  assert.equal(run.state, "ready");
  const [result] = run.results ?? [];
  assert.ok(result?.source === "asset_stops");
  return result;
}
async function drawingOf(options: ReportChartOptions, where = site) {
  const { drawing } = reportChartDetails(
    await resultOf(chartOf({ options }), where),
  );
  assert.ok(drawing);
  return drawing;
}

it("draws pumps' stops by the site's own days and shifts", async () => {
  const pumps = { asset: null, asset_type: pump };
  const result = await resultOf(
    chartOf({ filters: pumps, options: optionsOf("heatmap") }),
  );
  assert.equal(result.reliability.events.length, 1);
  const { drawing } = reportChartDetails(result);
  assert.ok(drawing?.state === "heatmap");
  assert.deepEqual(
    drawing.shifts.map(({ label }) => label),
    ["Day", "Night"],
  );
  const named = new Map(drawing.shifts.map(({ key, label }) => [key, label]));
  assert.deepEqual(
    drawing.cells
      .filter(({ figure }) => (figure?.shown ?? 0) > 0)
      .map(({ day, shift, figure }) => [day, named.get(shift), figure?.shown]),
    [
      [DAY, "Day", 1],
      [DAY, "Night", 5],
    ],
  );
  assert.equal(drawing.total.shown, 6);

  const line = reportChartDetails(
    await resultOf(chartOf({ filters: pumps, options: optionsOf("line") })),
  ).drawing;
  assert.ok(line?.state === "drawn");
  assert.deepEqual(
    line.series[0]?.marks.map(({ shown }) => shown),
    [4, 2],
  );
});

it("ranks the recorded causes, and says when none was recorded", async () => {
  const drawing = await drawingOf(optionsOf("pareto"));
  assert.ok(drawing.state === "pareto");
  assert.deepEqual(
    drawing.bars.map(({ key, figure }) => [key, figure.shown]),
    [
      ["other", 5],
      [null, 4],
      ["jam", 1],
    ],
  );
  assert.equal(drawing.total.shown, 10);
});

it("answers which pump stopped longest from a sorted pivot", async () => {
  const table = async (over: Partial<ReportReliabilityChart>) => {
    const details = reportChartDetails(
      await resultOf(chartOf({ pivot, ...over })),
    );
    assert.ok(details.pivot?.state === "ready");
    assert.equal(details.pivot.omitted?.groups, 1);
    return details.pivot.rows.map(({ path, cells }) => [
      path[0] ?? "all",
      cells[0]?.[0]?.value,
    ]);
  };
  const filters = { asset: null, asset_type: pump };
  assert.deepEqual(await table({ filters }), [
    ["all", 6],
    [assets.coolant, 5],
  ]);
  const limit = { ...pivot.limit, keep: "bottom" } as const;
  assert.deepEqual(await table({ filters, pivot: { ...pivot, limit } }), [
    ["all", 6],
    [assets.booster, 1],
  ]);
});

it("judges a live pivot by the site's stored target, but not one asset type", async () => {
  const setTarget = (downtime_target_hours: number | null) =>
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site", site, { downtime_target_hours }),
    );
  await setTarget(35);
  try {
    const whole = await resultOf(chartOf({ pivot }));
    assert.deepEqual(projectReportChart(whole).target, {
      state: "on_target",
      direction: "at_most",
      entered: 35,
      applied: 10,
      days: 2,
    });
    assert.partialDeepStrictEqual(whole.comparison, {
      previous: { value: 0 },
      change: 10,
      missing_history: false,
    });
    const table = reportChartDetails(whole).pivot;
    assert.ok(table?.state === "ready");
    assert.equal(table.rows[0]?.cells[0]?.[0]?.value, 10);

    const filters = { asset: null, asset_type: pump };
    const pumps = await resultOf(chartOf({ pivot, filters }));
    assert.deepEqual(projectReportChart(pumps).target, {
      state: "whole_site_only",
    });
  } finally {
    await setTarget(null);
  }
});

it("shows zero for a quiet site, and nothing for days before its records", async () => {
  const line = await drawingOf(optionsOf("line"), quiet);
  assert.ok(line.state === "drawn");
  assert.deepEqual(
    line.series[0]?.marks.map(({ shown }) => shown),
    [0, 0],
  );

  const early = dayAfter(DAY, -30);
  const result = await resultOf(
    chartOf({
      dates: { kind: "fixed", from: early, to: early },
      options: optionsOf("pareto"),
    }),
    quiet,
  );
  const { drawing } = reportChartDetails(result);
  assert.ok(drawing?.state === "pareto");
  assert.equal(drawing.total.shown, null);
});

it("keeps downtime charts through the API and refuses ones it can't draw", async () => {
  const { token } = await h.signIn(reader);
  const save = async (chart: object) => {
    const id = randomUUID();
    const res = await h.app.request(`/api/sites/${site}/reports/${id}`, {
      method: "PUT",
      headers: { ...h.bearer(token), "content-type": "application/json" },
      body: JSON.stringify({
        name: `Report ${id}`,
        revision: 0,
        definition: { charts: [chart] },
      }),
    });
    return { status: res.status, body: await res.json() };
  };
  for (const view of ["line", "heatmap", "pareto"] as const) {
    const chart = chartOf({ options: optionsOf(view), pivot });
    const kept = await save(chart);
    assert.equal(kept.status, 200, JSON.stringify(kept.body));
    assert.deepEqual(parseSavedReport(kept.body).definition.charts, [chart]);
  }
  for (const [over, field] of [
    [
      { group: "asset", presentation: "bar", options: optionsOf("heatmap") },
      "options",
    ],
    [{ measure: "time_to_repair", options: optionsOf("line") }, "options"],
    [{ measure: "time_to_repair", pivot }, "pivot"],
    [{ pivot: { ...pivot, rows: ["salary"] } }, "pivot"],
  ] as const) {
    const refused = await save({ ...chartOf(), ...over });
    assert.deepEqual(
      [refused.status, refused.body],
      [400, { error: "bad_request", field }],
    );
  }
});

it("gives an outsider no run, and hides a run once site access ends", async () => {
  const outsider = await h.person("Sample Outsider");
  const runs = runsNow();
  const chart = chartOf({ options: optionsOf("heatmap"), pivot });
  assert.deepEqual(
    await runs.start(outsider, site, randomUUID(), sourceOf(chart)),
    { error: "not_found" },
  );

  const id = randomUUID();
  const started = await runs.start(reader, site, id, sourceOf(chart));
  assert.ok(!("error" in started), JSON.stringify(started));
  await runs.idle();
  const member = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, reader],
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", member.rows[0]?.id ?? "", {
      roles: ["Requester"],
    }),
  );
  assert.deepEqual(await runs.read(reader, site, id), { error: "not_found" });
});
