import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  groupReportChart,
  isReportBacklogChart,
  newReportChart,
  parseReportEvidencePage,
  parseReportRun,
  parseReportSnapshot,
  previousReportResult,
  projectReportChart,
  type ReportChart,
  type ReportDefinition,
  type ReportGroup,
  type ReportMeasure,
  type ReportResult,
} from "@hum/session";
import { EXPORT_LIFE_MS } from "../src/audit.ts";
import { createBacklogService } from "../src/backlog.ts";
import { createPmComplianceService } from "../src/pm-compliance.ts";
import { createReportRuns } from "../src/report-runs.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/** 09:00 on 15 December at the site, so its matched period ends at 09:00 on 15 November. */
const NOW = Date.parse("2026-12-15T15:00:00.000Z");
const RECORDED = "2026-10-20T15:00:00.000Z";
const WORKER = "Example Access Worker";

let clock = NOW;
let h: SyncHarness;
let site = "";
let readerMember = "";
let seeded: Awaited<ReturnType<typeof seedRecords>>;
const people = { owner: "", reader: "", worker: "" };
const tokens = { owner: "", reader: "" };
type Who = keyof typeof tokens;

function grouped(measure: ReportMeasure, group: ReportGroup): ReportChart {
  const chart = newReportChart(randomUUID(), measure);
  assert.ok(!isReportBacklogChart(chart));
  return groupReportChart({ ...chart, dates: { kind: "inherit" } }, group);
}
const cost = grouped("cost_total", "kind");
const parts = grouped("parts_issued", "part");
const stops = grouped("downtime", "asset");
const definition: ReportDefinition = {
  charts: [cost, parts, stops],
  dates: {
    period: { kind: "to_date", unit: "month" },
    comparison: { kind: "matched_elapsed" },
  },
};

const seedRecords = (organisation_id: string) =>
  withActor(h.pool, h.admin, async (tx) => {
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: "Example Line",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site,
      location_id: line.id,
      name: "Example Filler",
    });
    const order = await createRecord(tx, "work_order", {
      site_id: site,
      asset_id: asset.id,
      title: "Example Seal Change",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2026-11-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
    });
    const stopped = (stopped_at: string, restarted_at: string) =>
      createRecord(tx, "asset_downtime", {
        site_id: site,
        asset_id: asset.id,
        work_order_id: order.id,
        stopped_at,
        restarted_at,
      });
    const stop = await stopped("2026-11-15T13:00:00Z", "2026-11-15T17:00:00Z");
    await stopped("2026-12-05T10:00:00Z", "2026-12-05T13:00:00Z");

    const room = await createRecord(tx, "storeroom", {
      site_id: site,
      name: "Example Stores",
    });
    const shelf = await createRecord(tx, "storeroom_bin", {
      site_id: site,
      storeroom_id: room.id,
      name: "A1",
    });
    const part = await createRecord(tx, "part", {
      site_id: site,
      organisation_id,
      name: "Example Seal Kit",
      stock_unit: "each",
    });
    const bin = await createRecord(tx, "part_bin", {
      site_id: site,
      storeroom_id: room.id,
      bin_id: shelf.id,
      part_id: part.id,
      on_hand: "50.000",
    });
    const issued = async (made_at: string, amount: string) => {
      const id = randomUUID();
      await createRecord(tx, "part_movement", {
        id,
        site_id: site,
        part_id: part.id,
        part_bin_id: bin.id,
        quantity: "1.000",
        unit_cost: amount,
        amount,
        currency: "EUR",
        no_cost: false,
        made_at,
        pending: false,
        cost_centre: "Example Training",
        reason: "Practice set",
      });
      return id;
    };
    const issues = [
      await issued("2026-11-10T15:00:00Z", "2.0000"),
      await issued("2026-11-12T15:00:00Z", "4.0000"),
    ];
    await issued("2026-12-10T15:00:00Z", "32.0000");
    return {
      asset: asset.id,
      order: order.id,
      part: part.id,
      issues,
      stop: stop.id,
      labour: randomUUID(),
    };
  });

/** Rates can't be backdated, so past time and its cost go in with triggers off. */
async function backdate() {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    for (const [id, from, to] of [
      [seeded.labour, "2026-11-12T10:00:00Z", "2026-11-12T12:00:00Z"],
      [randomUUID(), "2026-12-08T10:00:00Z", "2026-12-08T11:00:00Z"],
    ]) {
      await client.query(
        `INSERT INTO work_order_time (id, site_id, work_order_id, person_id,
           kind, started_at, ended_at, created_by)
         VALUES ($1, $2, $3, $4, 'manual', $5, $6, $4::uuid::text)`,
        [id, site, seeded.order, people.worker, from, to],
      );
      await client.query(
        `INSERT INTO work_order_time_cost (site_id, work_order_id, time_id,
           person_id, kind, worked_at, rate, rate_source, category_key,
           multiplier, created_by)
         VALUES ($1, $2, $3, $4, 'recorded', $5, 50, 'site_default', 'normal',
           1, $4::uuid::text)`,
        [site, seeded.order, id, people.worker, from],
      );
    }
    await client.query(
      "UPDATE audit_entry SET created_at = $2 WHERE site_id = $1",
      [site, RECORDED],
    );
    await client.query("COMMIT");
  } finally {
    client.release();
  }
}

before(async () => {
  h = await startSyncHarness({ now: () => clock });
  people.owner = await h.person("Example Access Owner");
  people.reader = await h.person("Example Access Reader");
  people.worker = await h.person(WORKER);
  const made = await h.createSite(
    "Example Access 1",
    [people.owner],
    ["Manager"],
    "America/Chicago",
  );
  site = made.id;
  readerMember = await withActor(h.pool, h.admin, async (tx) => {
    const member = await createRecord(tx, "site_member", {
      site_id: site,
      person_id: people.reader,
      roles: ["Manager"],
    });
    return member.id;
  });
  seeded = await seedRecords(made.organisation_id);
  await backdate();
  for (const who of ["owner", "reader"] as const)
    tokens[who] = (await h.signIn(people[who])).token;
});
after(() => h?.close());

async function call(who: Who, method: string, to: string, body?: unknown) {
  const res = await h.app.request(`/api/sites/${site}/${to}`, {
    method,
    headers: { ...h.bearer(tokens[who]), "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json() };
}
async function done(who: Who, method: string, to: string, body?: unknown) {
  const res = await call(who, method, to, body);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
}

const become = (role: string) =>
  withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", readerMember, { roles: [role] }),
  );

/** The owner's finished run of a new report the reader may open. */
async function sharedRun() {
  const report = randomUUID();
  await done("owner", "PUT", `reports/${report}`, {
    name: `Report ${report}`,
    revision: 0,
    definition,
  });
  const grant = `reports/${report}/grants/${people.reader}`;
  await done("owner", "PUT", grant, { access: "viewer" });
  const run = randomUUID();
  const started = await call("owner", "POST", "report-runs", {
    id: run,
    source: { kind: "report", report_id: report, view_id: null },
  });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  for (let tries = 0; tries < 500; tries += 1) {
    const read = await done("owner", "GET", `report-runs/${run}`);
    const { state } = parseReportRun(read);
    if (state !== "running") {
      assert.equal(state, "ready");
      return { run, grant };
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the run never finished");
}

const earlierGroups = () => [
  { chart: cost, group: "labour", ids: [seeded.labour] },
  { chart: cost, group: "parts", ids: seeded.issues },
  { chart: parts, group: seeded.part, ids: seeded.issues },
  { chart: stops, group: seeded.asset, ids: [seeded.stop] },
];

function idsOn(body: unknown): string[] {
  const page = parseReportEvidencePage(body);
  assert.equal(page.next, null);
  switch (page.source) {
    case "asset_stops":
      return page.rows.flatMap((event) => event.stops.map(({ id }) => id));
    case "maintenance_cost":
      return page.rows.map(({ id }) => id);
    case "part_usage":
      return page.rows.map(({ id }) => id);
    default:
      return assert.fail(page.source);
  }
}
async function earlierIds(
  who: Who,
  kept: string,
  chart: ReportChart,
  group?: string,
) {
  const asked = group === undefined ? "" : `&group=${group}`;
  const to = `${kept}/evidence?chart=${chart.id}&period=previous${asked}`;
  return idsOn(await done(who, "GET", to)).sort();
}
async function readsEveryGroup(who: Who, kept: string) {
  for (const { chart, group, ids } of earlierGroups())
    assert.deepEqual(
      await earlierIds(who, kept, chart, group),
      [...ids].sort(),
      `${chart.measure} by ${group}`,
    );
}

/** No chart, period or group behind `kept` says more than that it isn't there. */
async function readsNoEvidence(who: Who, kept: string) {
  for (const { chart, group } of earlierGroups())
    for (const period of ["", "&period=previous"])
      for (const key of ["", `&group=${group}`]) {
        const to = `${kept}/evidence?chart=${chart.id}${period}${key}`;
        const res = await call(who, "GET", to);
        assert.deepEqual(
          [res.status, res.body],
          [404, { error: "not_found" }],
          to,
        );
      }
}

function figuresOf(result: ReportResult | null | undefined) {
  assert.ok(result);
  const { total, groups } = projectReportChart(result);
  return {
    total: [total.value, total.records, total.counted],
    groups: Object.fromEntries(
      groups.map(({ key, value, records }) => [key, [value, records]]),
    ),
  };
}

it("keeps a snapshot's grouped earlier records to what its reader may see now", async () => {
  const { run, grant } = await sharedRun();
  const id = randomUUID();
  const kept = `report-snapshots/${id}`;
  await done("owner", "PUT", kept, { name: "Before the change", run_id: run });
  await done("owner", "PUT", `${kept}/readers/${people.reader}`);

  const shown = async () => {
    const reads = [];
    for (const query of ["", "?limit=1"]) {
      const body = await done("reader", "GET", `${kept}${query}`);
      const results = parseReportSnapshot(body).content?.results;
      assert.equal(results?.length, 3);
      const figures = results.map((result) => ({
        now: figuresOf(result),
        before: figuresOf(previousReportResult(result)),
      }));
      reads.push({ text: JSON.stringify(body), figures });
    }
    const [whole, cut] = reads;
    assert.ok(whole && cut);
    assert.deepEqual(cut.figures, whole.figures);
    return { texts: [whole.text, cut.text], figures: whole.figures };
  };
  const labour = new RegExp(
    `"labour"|"time"|"monthly_target"|${WORKER}|${seeded.labour}`,
  );

  const open = await shown();
  assert.deepEqual(open.figures, [
    {
      now: { total: [82, 2, 2], groups: { labour: [50, 1], parts: [32, 1] } },
      before: {
        total: [106, 3, 3],
        groups: { labour: [100, 1], parts: [6, 2] },
      },
    },
    {
      now: { total: [1, 1, 1], groups: { [seeded.part]: [1, 1] } },
      before: { total: [2, 2, 2], groups: { [seeded.part]: [2, 2] } },
    },
    {
      now: { total: [3, 1, 1], groups: { [seeded.asset]: [3, 1] } },
      before: { total: [2, 1, 1], groups: { [seeded.asset]: [2, 1] } },
    },
  ]);
  for (const text of open.texts) assert.match(text, labour);
  await readsEveryGroup("reader", kept);

  await become("Supervisor");
  const closed = await shown();
  assert.deepEqual(closed.figures, [
    {
      now: { total: [32, 1, 1], groups: { parts: [32, 1] } },
      before: { total: [6, 2, 2], groups: { parts: [6, 2] } },
    },
    ...open.figures.slice(1),
  ]);
  for (const text of closed.texts) assert.doesNotMatch(text, labour);
  for (const { chart, group, ids } of earlierGroups())
    assert.deepEqual(
      await earlierIds("reader", kept, chart, group),
      group === "labour" ? [] : [...ids].sort(),
      `${chart.measure} by ${group}`,
    );
  assert.deepEqual(
    await earlierIds("reader", kept, cost),
    [...seeded.issues].sort(),
  );
  await readsEveryGroup("owner", kept);

  const readsNothing = async () => {
    for (const query of ["", "?limit=1"]) {
      const res = await call("reader", "GET", `${kept}${query}`);
      assert.deepEqual([res.status, res.body], [404, { error: "not_found" }]);
    }
    await readsNoEvidence("reader", kept);
  };
  await become("Manager");
  await done("owner", "DELETE", grant);
  await readsNothing();
  await done("owner", "PUT", grant, { access: "viewer" });
  await readsEveryGroup("reader", kept);
  await become("Requester");
  try {
    await readsNothing();
  } finally {
    await become("Manager");
  }
});

it("gives none of a run's grouped earlier records once it expires", async () => {
  const { run } = await sharedRun();
  const kept = `report-runs/${run}`;
  const expired = async () => {
    for (const query of ["", "?limit=1"]) {
      const body = await done("owner", "GET", `${kept}${query}`);
      const { state, results } = parseReportRun(body);
      assert.deepEqual([state, results], ["expired", null]);
      const text = JSON.stringify(body);
      for (const { ids } of earlierGroups())
        for (const id of ids) assert.ok(!text.includes(id));
      assert.ok(!text.includes(WORKER));
    }
    await readsNoEvidence("owner", kept);
  };
  const stored = async () => {
    const { rows } = await h.pool.query<{ state: string; empty: boolean }>(
      "SELECT state, content IS NULL AS empty FROM report_run WHERE id = $1",
      [run],
    );
    return rows;
  };
  const now = () => clock;
  const pool = h.appPool;
  const runs = createReportRuns({
    pool,
    backlog: createBacklogService({ pool, now }),
    pmCompliance: createPmComplianceService({ pool, now }),
    now,
  });

  try {
    clock = NOW + EXPORT_LIFE_MS - 1;
    await readsEveryGroup("owner", kept);
    await readsNoEvidence("reader", kept);

    clock = NOW + EXPORT_LIFE_MS;
    assert.deepEqual(await stored(), [{ state: "ready", empty: false }]);
    await expired();
    const snapshot = `report-snapshots/${randomUUID()}`;
    const asked = { name: "Too late", run_id: run };
    const late = await call("owner", "PUT", snapshot, asked);
    assert.deepEqual(
      [late.status, late.body],
      [409, { error: "nothing_to_capture" }],
    );

    await runs.sweep();
    assert.deepEqual(await stored(), [{ state: "expired", empty: true }]);
    clock = NOW;
    await expired();
  } finally {
    clock = NOW;
  }
});
