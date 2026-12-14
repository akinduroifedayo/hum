import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { parseReviewRow, type Role } from "@hum/session";
import type { Change, Receipt, SyncedRow } from "@hum/sync";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import {
  noCloseOutRequired,
  PASSWORD,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// Routes through sync (#522; PM rule 1, WO rule 18). Sample: Riverside
// Plant; Dana Reyes and Tom Ito are technicians on the Line 3 round, Sam
// Kim supervises, Priya Nair plans, Kai Brandt of Northside Mechanical is a
// contractor guest.

// biome-ignore lint/suspicious/noExplicitAny: answers of many routes
type Answer = Record<string, any>;

let h: SyncHarness;
let skew = 0;
const humNow = () => Date.now() + skew;
const tokens = new Map<string, string>();
const ids = new Map<string, string>();

const staff: Record<string, [string, Role]> = {
  Admin: ["Ana Admin", "Admin"],
  Planner: ["Priya Nair", "Planner"],
  Supervisor: ["Sam Kim", "Supervisor"],
  Dana: ["Dana Reyes", "Technician"],
  Tom: ["Tom Ito", "Technician"],
};

const as = (who: string) => tokens.get(who) ?? "";
const id = (who: string) => ids.get(who) as string;

async function call(
  token: string,
  method: string,
  path: string,
  body?: unknown,
) {
  const res = await h.app.request(`http://hum.test${path}`, {
    method,
    headers: {
      ...(token ? h.bearer(token) : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as Answer };
}

async function ok(token: string, method: string, path: string, body?: unknown) {
  const res = await call(token, method, path, body);
  assert.ok(res.status < 300, `${method} ${path}: ${JSON.stringify(res.body)}`);
  return res.body;
}

type Sent = Omit<Change, "change_id" | "base" | "made_at"> &
  Partial<Pick<Change, "change_id" | "made_at">>;

const changeOf = (change: Sent): Change =>
  ({
    change_id: randomUUID(),
    base: {},
    made_at: new Date(humNow() - 60_000).toISOString(),
    ...change,
  }) as Change;

async function send(token: string, change: Change): Promise<Receipt> {
  const r = await call(token, "POST", "/api/sync/push", { changes: [change] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.receipts[0] as Receipt;
}

const push = (token: string, change: Sent) => send(token, changeOf(change));

const applied = (receipt: Receipt) =>
  assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));

const lateId = (receipt: Receipt): string => {
  assert.equal(receipt.outcome, "late", JSON.stringify(receipt));
  return receipt.outcome === "late" ? receipt.review_id : "";
};

async function decide(review: string, fields: Record<string, string | number>) {
  const site = await h.pool.query<{ site_id: string }>(
    "SELECT site_id FROM sync_conflict WHERE id = $1",
    [review],
  );
  return push(as("Supervisor"), {
    table: "sync_conflict",
    record_id: review,
    site_id: site.rows[0]?.site_id as string,
    op: "command",
    fields,
  });
}

/** Moves Hum's clock past every Undo time so far and makes the decisions final. */
async function pastUndo() {
  skew += REVIEW_UNDO_GRACE_MS + 1;
  await h.sync.finalizeDue();
}

async function review(reviewId: string) {
  const res = await h.pool.query<{
    status: string;
    resolution: string | null;
    late_reason: string;
  }>(
    "SELECT status, resolution, late_reason FROM sync_conflict WHERE id = $1",
    [reviewId],
  );
  return res.rows[0];
}

const statusOf = async (order: string) =>
  (
    await h.pool.query<{ status: string }>(
      "SELECT status FROM work_order WHERE id = $1",
      [order],
    )
  ).rows[0]?.status;

async function pulled(token: string, site: string): Promise<SyncedRow[]> {
  const rows: SyncedRow[] = [];
  const cursors: Record<string, string> = {};
  for (let more = true; more; ) {
    const page = await h.httpTransport(token).pull({ cursors });
    more = false;
    for (const p of page.pages) {
      cursors[p.site_id] = p.cursor;
      if (p.more) more = true;
      if (p.site_id === site) rows.push(...p.rows);
    }
  }
  return rows;
}

const siteDay = (offset: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(
    new Date(humNow() + offset * 86_400_000),
  );

interface Round {
  site: string;
  line: string;
  route: string;
  order: string;
  pump: string;
  gearbox: string;
  meter: string;
  /** Checkpoint ids, in walking order: the pump, then Gearbox GB-12. */
  stops: [string, string];
  step: string;
}

/** A plant with the Line 3 round: its order open, Dana leading and Tom on it. */
async function round(name: string, startedBy?: string): Promise<Round> {
  const site = (await h.createSite(name, [])).id;
  await noCloseOutRequired(h.pool, site);
  const made = await withActor(h.pool, h.admin, async (tx) => {
    for (const who of Object.keys(staff))
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: id(who),
        roles: [staff[who]?.[1]],
      });
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: "Line 3",
    });
    const pump = await createRecord(tx, "asset", {
      site_id: site,
      location_id: line.id,
      name: "Transfer pump",
    });
    const gearbox = await createRecord(tx, "asset", {
      site_id: site,
      location_id: line.id,
      name: "Gearbox",
    });
    await updateRecord(tx, "asset", gearbox.id, { code: "GB-12" });
    const meter = await createRecord(tx, "meter", {
      site_id: site,
      asset_id: gearbox.id,
      name: "Run hours",
      kind: "counter",
      unit: "h",
    });
    return {
      line: line.id,
      pump: pump.id,
      gearbox: gearbox.id,
      meter: meter.id,
    };
  });
  const route = await ok(as("Planner"), "POST", `/api/sites/${site}/routes`, {
    location_id: made.line,
    title: "Line 3 round",
    interval_days: 10,
    start_on: siteDay(-5),
    lead_days: 7,
    checkpoints: [
      { asset_id: made.pump },
      {
        asset_id: made.gearbox,
        checklist: [
          {
            section: "",
            kind: "pass_fail",
            title: "Breather clear",
            required: false,
            reading_min: null,
            reading_max: null,
            reading_unit: null,
          },
        ],
        readings: [{ meter_id: made.meter, required: false }],
      },
    ],
  });
  const order = route.open_work_order?.id as string;
  assert.ok(order, JSON.stringify(route));
  await ok(as("Planner"), "PATCH", `/api/work-orders/${order}`, {
    lead_id: id("Dana"),
    assignee_ids: [id("Tom")],
  });
  if (startedBy) {
    await ok(as("Planner"), "POST", `/api/work-orders/${order}/plan`, {
      from: "approved",
    });
    await readyToSchedule(h.pool, id("Planner"), order);
    await ok(as("Planner"), "POST", `/api/work-orders/${order}/schedule`, {
      from: "planned",
    });
    await ok(as(startedBy), "POST", `/api/work-orders/${order}/start`, {
      from: "scheduled",
    });
  }
  const view = await ok(
    as("Supervisor"),
    "GET",
    `/api/work-orders/${order}/checklist`,
  );
  return {
    site,
    ...made,
    route: route.pm.id,
    order,
    stops: view.checkpoints.map((c: Answer) => c.id) as [string, string],
    step: view.steps[0].id,
  };
}

const result = (
  r: Round,
  checkpoint: string,
  fields: Answer,
  made_at?: string,
): Sent => ({
  table: "checkpoint_result",
  record_id: randomUUID(),
  site_id: r.site,
  op: "create",
  ...(made_at && { made_at, made_offline: true }),
  fields: { work_order_id: r.order, checkpoint_id: checkpoint, ...fields },
});

const reading = (r: Round, value: number, made_at?: string): Sent => ({
  table: "meter_reading",
  record_id: randomUUID(),
  site_id: r.site,
  op: "create",
  ...(made_at && { made_at, made_offline: true }),
  fields: { meter_id: r.meter, work_order_id: r.order, value, source: "typed" },
});

/** Both stops decided, Complete, then Close. */
async function closed(r: Round) {
  applied(await push(as("Dana"), result(r, r.stops[0], { status: "done" })));
  applied(
    await push(
      as("Dana"),
      result(r, r.stops[1], { status: "skipped", reason: "Guard locked out" }),
    ),
  );
  await ok(as("Dana"), "POST", `/api/work-orders/${r.order}/complete`, {
    from: "in_progress",
  });
  await ok(as("Supervisor"), "POST", `/api/work-orders/${r.order}/close`, {
    from: "complete",
  });
}

async function reviewName(r: Round, reviewId: string) {
  const inbox = await ok(
    as("Supervisor"),
    "GET",
    `/api/sites/${r.site}/conflicts`,
  );
  return inbox.review.find((x: Answer) => x.row.id === reviewId)?.record?.name;
}

async function guest(site: string, name: string) {
  const email = `${name.toLowerCase().replace(/\W+/g, ".")}@northside.example`;
  const invited = await ok(as("Planner"), "POST", `/api/sites/${site}/guests`, {
    name,
    email,
    ends_on: "2099-12-31",
  });
  const used = await ok("", "POST", `/api/links/${invited.link.token}`, {
    password: PASSWORD,
    client: "phone",
    device_id: randomUUID(),
  });
  return { id: invited.guest.id as string, token: used.token as string };
}

before(async () => {
  h = await startSyncHarness({ now: humNow });
  for (const [who, [name]] of Object.entries(staff)) {
    const person = await h.person(name);
    ids.set(who, person);
    tokens.set(who, (await h.signIn(person)).token);
  }
});
after(() => h?.close());

describe("two phones on one route offline (#522)", () => {
  it("syncs both, refuses nothing as a clash, keeps both entries, counts the first to reach Hum, and a replay gives the same row", async () => {
    const r = await round("Riverside Plant", "Dana");
    const earlier = new Date(humNow() - 3_600_000).toISOString();
    const dana = changeOf(result(r, r.stops[0], { status: "done" }));
    const tom = changeOf(
      result(
        r,
        r.stops[0],
        { status: "skipped", reason: "Pump was running" },
        earlier,
      ),
    );
    applied(await send(as("Dana"), dana));
    applied(await send(as("Tom"), tom));
    applied(await push(as("Dana"), reading(r, 410)));
    applied(await push(as("Tom"), reading(r, 412, earlier)));
    for (const who of ["Dana", "Tom"])
      applied(
        await push(as(who), {
          table: "checklist_result",
          record_id: randomUUID(),
          site_id: r.site,
          op: "create",
          fields: { work_order_id: r.order, step_id: r.step, outcome: "pass" },
        }),
      );

    const rows = await h.pool.query(
      "SELECT id, created_by FROM checkpoint_result WHERE work_order_id = $1 ORDER BY sync_seq",
      [r.order],
    );
    assert.deepEqual(
      rows.rows.map((x) => x.created_by),
      [id("Dana"), id("Tom")],
    );
    const clashes = await h.pool.query(
      "SELECT 1 FROM sync_conflict WHERE site_id = $1",
      [r.site],
    );
    assert.equal(clashes.rowCount, 0);
    const readings = await h.pool.query(
      "SELECT source FROM meter_reading WHERE work_order_id = $1",
      [r.order],
    );
    assert.deepEqual(
      readings.rows.map((x) => x.source),
      ["route_checkpoint", "route_checkpoint"],
    );
    const page = await ok(
      as("Supervisor"),
      "GET",
      `/api/sites/${r.site}/routes/${r.route}`,
    );
    const first = page.open_work_order.checkpoints[0].result;
    assert.equal(first.id, dana.record_id);
    assert.equal(first.status, "done");
    assert.equal(page.open_work_order.progress.done, 1);

    const stored = async () =>
      (
        await h.pool.query(
          "SELECT id, status, sync_seq FROM checkpoint_result WHERE work_order_id = $1 ORDER BY sync_seq",
          [r.order],
        )
      ).rows;
    const was = await stored();
    const replay = await send(as("Dana"), dana);
    assert.equal(replay.outcome, "applied", JSON.stringify(replay));
    const resent = await send(as("Dana"), { ...dana, change_id: randomUUID() });
    assert.equal(resent.outcome, "applied", JSON.stringify(resent));
    assert.deepEqual(await stored(), was);
    // Another person's resend of that id is refused, not written over it.
    const stolen = await send(as("Tom"), { ...dana, change_id: randomUUID() });
    assert.equal(stolen.outcome, "refused", JSON.stringify(stolen));
  });
});

describe("a checkpoint entry that reaches Hum late (#522, WO rule 18)", () => {
  it("waits in review on a Closed order named for its checkpoint; accept reopens with late offline entry and files it", async () => {
    const r = await round("Closed Round Plant", "Dana");
    const before = new Date(humNow() - 60_000).toISOString();
    await closed(r);
    const late = lateId(
      await push(as("Tom"), result(r, r.stops[1], { status: "done" }, before)),
    );
    const lateReading = lateId(await push(as("Tom"), reading(r, 512, before)));
    const lateStep = lateId(
      await push(as("Tom"), {
        table: "checklist_result",
        record_id: randomUUID(),
        site_id: r.site,
        op: "create",
        made_at: before,
        made_offline: true,
        fields: { work_order_id: r.order, step_id: r.step, outcome: "fail" },
      }),
    );
    assert.equal((await review(late))?.late_reason, "closed");
    for (const entry of [late, lateReading, lateStep])
      assert.equal(await reviewName(r, entry), "Checkpoint 2 · Gearbox GB-12");
    assert.equal(
      (
        await h.pool.query(
          "SELECT 1 FROM checkpoint_result WHERE work_order_id = $1 AND created_by = $2",
          [r.order, id("Tom")],
        )
      ).rowCount,
      0,
    );

    applied(await decide(late, { kind: "accept", seen: 0 }));
    await pastUndo();
    assert.deepEqual(await review(late), {
      status: "resolved",
      resolution: "accepted",
      late_reason: "closed",
    });
    assert.equal(await statusOf(r.order), "in_progress");
    const reopened = await h.pool.query(
      `SELECT reason_message_key FROM work_order_event
       WHERE work_order_id = $1 AND kind = 'reopened'`,
      [r.order],
    );
    assert.deepEqual(reopened.rows, [
      { reason_message_key: "session.review.LATE_ENTRY_REOPEN_REASON" },
    ]);
    const filed = await h.pool.query(
      "SELECT status, made_offline FROM checkpoint_result WHERE work_order_id = $1 AND created_by = $2",
      [r.order, id("Tom")],
    );
    assert.deepEqual(filed.rows, [{ status: "done", made_offline: true }]);
  });

  it("on a Cancelled order: accept attaches it and the status and cycle outcome stay", async () => {
    const r = await round("Cancelled Round Plant", "Dana");
    const before = new Date(humNow() - 60_000).toISOString();
    await ok(as("Supervisor"), "POST", `/api/work-orders/${r.order}/cancel`, {
      from: "in_progress",
      reason: "Line stopped for the rebuild",
    });
    const outcome = async () =>
      (
        await h.pool.query(
          "SELECT outcome, checkpoints FROM pm_cycle_outcome WHERE pm_id = $1 ORDER BY cycle_index",
          [r.route],
        )
      ).rows;
    const was = await outcome();
    const late = lateId(
      await push(as("Tom"), result(r, r.stops[0], { status: "done" }, before)),
    );
    assert.equal((await review(late))?.late_reason, "cancelled");
    assert.equal(
      await reviewName(r, late),
      "Checkpoint 1 · Transfer pump AST-0001",
    );
    applied(await decide(late, { kind: "accept", seen: 0 }));
    await pastUndo();
    const decided = await review(late);
    assert.equal(decided?.status, "resolved");
    assert.notEqual(decided?.resolution, "rejected");
    assert.equal(await statusOf(r.order), "cancelled");
    assert.deepEqual(await outcome(), was);
    const { late_checkpoint_results: kept } = await ok(
      as("Supervisor"),
      "GET",
      `/api/work-orders/${r.order}/checklist`,
    );
    assert.deepEqual(
      kept.map((x: Answer) => [
        x.review_id,
        x.checkpoint_id,
        x.person_id,
        x.value,
      ]),
      [[late, r.stops[0], id("Tom"), { status: "done" }]],
    );
  });

  it("on reject keeps it out with a reason its author sees", async () => {
    const r = await round("Rejected Round Plant", "Dana");
    const before = new Date(humNow() - 60_000).toISOString();
    await closed(r);
    const late = lateId(
      await push(
        as("Tom"),
        result(
          r,
          r.stops[0],
          { status: "skipped", reason: "No access" },
          before,
        ),
      ),
    );
    applied(
      await decide(late, { kind: "reject", reason: "Dana did this stop" }),
    );
    await pastUndo();
    const own = (await pulled(as("Tom"), r.site)).find(
      (x) => x.table === "sync_conflict" && x.row.id === late,
    );
    const row = parseReviewRow(own?.row);
    assert.equal(row?.status, "resolved");
    assert.equal(row?.detail && row.resolution, "rejected");
    assert.equal(
      row?.detail && row.resolution === "rejected" && row.reject_reason,
      "Dana did this stop",
    );
    assert.equal(await statusOf(r.order), "closed");
  });

  it("counts the checkpoint's asset Retired as the retired case: kept as a note, the order never reopened", async () => {
    const r = await round("Retired Stop Plant", "Dana");
    const before = new Date(humNow() - 60_000).toISOString();
    await closed(r);
    await ok(as("Admin"), "POST", `/api/assets/${r.gearbox}/retire`, {
      reason: "Scrapped after the line rebuild",
      children: "move_up",
      child_ids: [],
    });
    const late = lateId(
      await push(as("Tom"), result(r, r.stops[1], { status: "done" }, before)),
    );
    assert.equal((await review(late))?.late_reason, "retired");
    // The pump's stop is not Retired: its late entry waits as Closed.
    const pumpLate = lateId(
      await push(as("Tom"), result(r, r.stops[0], { status: "done" }, before)),
    );
    assert.equal((await review(pumpLate))?.late_reason, "closed");
    applied(await decide(late, { kind: "accept", seen: 0 }));
    await pastUndo();
    assert.equal((await review(late))?.resolution, "noted");
    assert.equal(await statusOf(r.order), "closed");
  });
});

describe("a guest on a route (#522, Roles rule 8)", () => {
  it("pulls the checkpoints, results, assets, meters and places of routes assigned to them and nothing more, and skips a stop with a reason", async () => {
    const r = await round("Guest Round Plant");
    const kai = await guest(r.site, "Kai Brandt");
    await ok(as("Planner"), "PATCH", `/api/work-orders/${r.order}`, {
      lead_id: id("Dana"),
      assignee_ids: [kai.id],
    });
    applied(await push(as("Dana"), result(r, r.stops[0], { status: "done" })));
    const other = await withActor(h.pool, h.admin, async (tx) => {
      const place = await createRecord(tx, "location", {
        site_id: r.site,
        name: "Boiler room",
      });
      const boiler = await createRecord(tx, "asset", {
        site_id: r.site,
        location_id: place.id,
        name: "Boiler feed pump",
      });
      const meter = await createRecord(tx, "meter", {
        site_id: r.site,
        asset_id: boiler.id,
        name: "Starts",
        kind: "counter",
        unit: "starts",
      });
      return { place: place.id, boiler: boiler.id, meter: meter.id };
    });
    const theirs = await ok(
      as("Planner"),
      "POST",
      `/api/sites/${r.site}/routes`,
      {
        location_id: other.place,
        title: "Boiler room round",
        interval_days: 10,
        start_on: siteDay(-5),
        lead_days: 7,
        checkpoints: [
          {
            asset_id: other.boiler,
            readings: [{ meter_id: other.meter, required: false }],
          },
        ],
      },
    );
    assert.ok(theirs.open_work_order?.id);

    const rows = await pulled(kai.token, r.site);
    const of = (table: string) =>
      rows.filter((x) => x.table === table).map((x) => x.row);
    assert.deepEqual(
      of("work_order_checkpoint")
        .map((x) => x.id)
        .sort(),
      [...r.stops].sort(),
    );
    const results = of("checkpoint_result");
    assert.equal(results.length, 1);
    assert.equal(results[0]?.work_order_id, r.order);
    assert.equal(
      results[0]?.recorded_by_name,
      "",
      "another person's name stays hidden",
    );
    assert.deepEqual(
      of("asset")
        .map((x) => x.id)
        .sort(),
      [r.pump, r.gearbox].sort(),
    );
    assert.deepEqual(
      of("meter").map((x) => x.id),
      [r.meter],
    );
    assert.deepEqual(
      of("location").map((x) => x.id),
      [r.line],
    );
    assert.deepEqual(
      of("work_order").map((x) => x.id),
      [r.order],
    );

    applied(
      await push(
        kai.token,
        result(r, r.stops[1], {
          status: "skipped",
          reason: "Guard locked out",
        }),
      ),
    );
    applied(await push(kai.token, reading(r, 77)));
    const mine = (await pulled(kai.token, r.site)).filter(
      (x) => x.table === "checkpoint_result" && x.row.created_by === kai.id,
    );
    assert.equal(mine.length, 1);
    assert.equal(mine[0]?.row.recorded_by_role, "guest");
    const refused = await push(kai.token, {
      ...result(r, r.stops[0], { status: "done" }),
      fields: {
        work_order_id: theirs.open_work_order.id,
        checkpoint_id: r.stops[0],
        status: "done",
      },
    });
    assert.equal(refused.outcome, "refused", JSON.stringify(refused));
  });
});
