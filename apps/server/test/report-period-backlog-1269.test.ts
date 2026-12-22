import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type BacklogAnswer,
  type ReportComparison,
  type ReportPeriod,
  resolveReportDates,
  resolveWidgetDates,
} from "@hum/session";
import { createBacklogService } from "../src/backlog.ts";
import { readReportBacklog } from "../src/report-period-backlog.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const NOW = new Date("2026-12-15T15:00:00.000Z");
const CLOCK = { time_zone: "America/Chicago", now: NOW };
const MONTH: ReportPeriod = { kind: "to_date", unit: "month" };
const NOVEMBER_CLOSE = "2026-12-01T05:59:59.999Z";

let h: SyncHarness;
let viewer: string;
let planner: string;

before(async () => {
  h = await startSyncHarness();
  viewer = await h.person("Sample Viewer");
  planner = await h.person("Sample Planner");
});
after(() => h?.close());

const service = () =>
  createBacklogService({ pool: h.appPool, now: () => NOW.getTime() });

function datesFor(comparison: ReportComparison, period = MONTH) {
  const dates = resolveReportDates({ period, comparison }, CLOCK);
  assert.ok(dates.state === "dated");
  return dates;
}

async function newSite(name: string) {
  const { id: site } = await h.createSite(name, [], ["Viewer"]);
  return withActor(h.appPool, h.admin, async (tx) => {
    const member = await createRecord(tx, "site_member", {
      site_id: site,
      person_id: viewer,
      roles: ["Viewer"],
    });
    await createRecord(tx, "site_member", {
      site_id: site,
      person_id: planner,
      roles: ["Planner"],
    });
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: "Line 3",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site,
      location_id: line.id,
      name: "Filler F-1",
    });
    return {
      site,
      member: member.id as string,
      asset: asset.id as string,
    };
  });
}

const makeOrder = (site: string, asset: string, title: string) =>
  withActor(h.appPool, planner, (tx) =>
    createRecord(tx, "work_order", {
      id: randomUUID(),
      site_id: site,
      asset_id: asset,
      title,
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2026-12-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
    }),
  );

async function lastEntry(site: string): Promise<string> {
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT coalesce(max(id), 0)::text AS id FROM audit_entry WHERE site_id = $1",
    [site],
  );
  return rows[0]?.id ?? "0";
}

async function dateRecords(site: string, after: string, at: string) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(
      "UPDATE audit_entry SET created_at = $3 WHERE site_id = $1 AND id > $2",
      [site, after, at],
    );
    await client.query("COMMIT");
  } finally {
    client.release();
  }
}

async function siteRecordedFrom(name: string, first: string) {
  const made = await newSite(name);
  await makeOrder(made.site, made.asset, "Inspect belt");
  await dateRecords(made.site, "0", first);
  const recorded = await lastEntry(made.site);
  await makeOrder(made.site, made.asset, "Replace seal");
  await dateRecords(made.site, recorded, "2026-12-05T15:00:00.000Z");
  return made;
}

const titles = (answer: BacklogAnswer | null) => {
  assert.ok(answer?.state === "available");
  return answer.orders.map((order) => order.title).sort();
};

it("compares Backlog now with the recorded close of 30 November", async () => {
  const { site } = await siteRecordedFrom(
    "Example Bottling 1",
    "2026-11-20T15:00:00.000Z",
  );
  const read = await readReportBacklog(
    service(),
    viewer,
    site,
    datesFor({ kind: "full_previous" }),
  );
  assert.ok(!("error" in read));
  assert.deepEqual(titles(read.current), ["Inspect belt", "Replace seal"]);
  assert.equal(read.current.as_of, NOW.toISOString());
  assert.deepEqual(titles(read.previous), ["Inspect belt"]);
  assert.equal(read.previous?.as_of, NOVEMBER_CLOSE);
});

it("discloses that 30 November is missing, and keeps the current figure", async () => {
  const from = "2026-12-03T15:00:00.000Z";
  const { site } = await siteRecordedFrom("Example Bottling 2", from);
  const read = await readReportBacklog(
    service(),
    viewer,
    site,
    datesFor({ kind: "full_previous" }),
  );
  assert.ok(!("error" in read));
  assert.equal(titles(read.current).length, 2);
  assert.partialDeepStrictEqual(read.previous, {
    state: "unavailable",
    reason: "before_history",
    as_of: NOVEMBER_CLOSE,
    recorded_from: from,
  });
  assert.ok(read.previous && !("orders" in read.previous));
});

it("reads November's own close when November is the period", async () => {
  const { site } = await siteRecordedFrom(
    "Example Bottling 3",
    "2026-11-20T15:00:00.000Z",
  );
  const read = await readReportBacklog(
    service(),
    viewer,
    site,
    datesFor(
      { kind: "none" },
      { kind: "fixed", from: "2026-11-01", to: "2026-11-30" },
    ),
  );
  assert.ok(!("error" in read));
  assert.deepEqual(titles(read.current), ["Inspect belt"]);
  assert.equal(read.current.as_of, NOVEMBER_CLOSE);
  assert.equal(read.previous, null);
});

it("reads a live widget as of now, with no comparison", async () => {
  const { site } = await siteRecordedFrom(
    "Example Bottling 4",
    "2026-11-20T15:00:00.000Z",
  );
  const dates = resolveWidgetDates(
    { kind: "live" },
    { period: MONTH, comparison: { kind: "full_previous" } },
    CLOCK,
  );
  assert.ok(dates.state === "live");
  const read = await readReportBacklog(service(), viewer, site, dates);
  assert.ok(!("error" in read));
  assert.equal(titles(read.current).length, 2);
  assert.equal(read.previous, null);
});

it("withholds both figures when access ends between the two reads", async () => {
  const { site, member } = await siteRecordedFrom(
    "Example Bottling 5",
    "2026-11-20T15:00:00.000Z",
  );
  const backlog = service();
  const read = await readReportBacklog(
    {
      read: async (...asked) => {
        const answer = await backlog.read(...asked);
        await withActor(h.appPool, h.admin, (tx) =>
          updateRecord(tx, "site_member", member, { roles: ["Requester"] }),
        );
        return answer;
      },
    },
    viewer,
    site,
    datesFor({ kind: "full_previous" }),
  );
  assert.deepEqual(read, { error: "not_found" });
});
