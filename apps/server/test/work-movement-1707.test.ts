import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  createRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  moveFrom,
  type Role,
  type WorkOrderMoveKind,
  type WorkOrderStatus,
} from "@hum/session";
import type { WorkMovement } from "@hum/session/work-movement";
import {
  type ValidWorkOrder,
  writeImportedWorkOrders,
} from "../src/import-work-order-store.ts";
import { undoImportedWorkOrders } from "../src/import-work-order-undo.ts";
import type {
  WorkMovementAnswer,
  WorkMovementJobs,
} from "../src/work-movement.ts";
import {
  callHeaders,
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// Work done through the real routes and a real phone store, then put on the
// day it stands for. The site is in Chicago, six hours behind UTC in December.
const NOW = "2026-12-15T15:00:00.000Z";
const HISTORY = "2026-10-01T15:00:00Z";
const BEFORE = "2026-12-08T15:00:00Z";
const THURSDAY = "2026-12-10T15:00:00Z";
const FRIDAY = "2026-12-11T20:00:00.000Z";
const MONDAY = "2026-12-14T15:00:00Z";
const DAYS = "from=2026-12-10&to=2026-12-14";
const FRIDAY_ONLY = "from=2026-12-11&to=2026-12-11";
const MONDAY_ONLY = "from=2026-12-14&to=2026-12-14";
const WEEK = "2026-12-14";
const REASON = { reason: "Belt still slips" };

let h: SyncHarness;
let planner: string;
let technician: string;
let outsider: string;
let requester: string;
let site: string;
let line: string;
let press: string;
let filler: string;
let tokens: Map<string, string>;
let members: Map<string, string>;
let files = 0;

before(async () => {
  h = await startSyncHarness({ now: () => Date.parse(NOW) });
  planner = await h.person("Priya Planner");
  technician = await h.person("Dana Technician");
  outsider = await h.person("Olive Outsider");
  requester = await h.person("Remy Requester");
  tokens = new Map();
  for (const person of [planner, technician, outsider, requester, h.admin])
    tokens.set(person, (await h.signIn(person)).token);
});
after(() => h?.close());

/** Runs `step`, then puts every event and change it made at `at`. */
async function on<T>(at: string, step: () => Promise<T>): Promise<T> {
  const last = async (table: string, column: string) =>
    (
      await h.pool.query<{ last: string }>(
        `SELECT coalesce(max(${column}), 0)::text AS last FROM ${table}`,
      )
    ).rows[0]?.last;
  const events = await last("work_order_event", "sync_seq");
  const entries = await last("audit_entry", "id");
  const result = await step();
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(
      `UPDATE work_order_event SET created_at = $2, made_at = least(made_at, $2)
       WHERE sync_seq > $1`,
      [events, at],
    );
    await client.query("UPDATE audit_entry SET created_at = $2 WHERE id > $1", [
      entries,
      at,
    ]);
    await client.query("COMMIT");
  } finally {
    client.release();
  }
  return result;
}

beforeEach(async () => {
  await on(HISTORY, async () => {
    site = (await h.createSite("Example Bottling 1", [], [], "America/Chicago"))
      .id;
    await noCloseOutRequired(h.pool, site);
    members = new Map();
    await withActor(h.pool, h.admin, async (tx) => {
      const roles: [string, Role[]][] = [
        [planner, ["Planner", "Supervisor"]],
        [technician, ["Technician"]],
        [requester, ["Requester"]],
      ];
      for (const [person_id, held] of roles) {
        const member = await createRecord(tx, "site_member", {
          site_id: site,
          person_id,
          roles: held,
        });
        members.set(person_id, member.id);
      }
      const place = async (name: string, parent_id?: string) =>
        (
          await createRecord(tx, "location", {
            site_id: site,
            name,
            ...(parent_id && { parent_id }),
          })
        ).id as string;
      line = await place("Line 3");
      const asset = async (name: string, location_id: string) =>
        (await createRecord(tx, "asset", { site_id: site, name, location_id }))
          .id as string;
      press = await asset("Press PR-1", await place("Press bay", line));
      filler = await asset("Filler F-1", await place("Filling hall"));
    });
  });
});

const make = (title: string, over: Record<string, unknown> = {}) =>
  withActor(h.appPool, planner, async (tx) => {
    const { id } = await createRecord(tx, "work_order", {
      id: randomUUID(),
      site_id: site,
      asset_id: press,
      title,
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2026-12-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
      ...over,
    });
    return id as string;
  });

async function call(
  person: string,
  method: string,
  path: string,
  body?: unknown,
) {
  const res = await h.app.request(`http://hum.test/api${path}`, {
    method,
    headers: callHeaders(h.bearer(tokens.get(person) ?? person)),
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as unknown };
}

async function ok<T>(...asked: Parameters<typeof call>): Promise<T> {
  const { status, body } = await call(...asked);
  assert.ok(status < 300, `${asked[2]}: ${status} ${JSON.stringify(body)}`);
  return body as T;
}

const move = (
  id: string,
  kind: WorkOrderMoveKind,
  from: WorkOrderStatus,
  why: object = {},
) => ok(planner, "POST", `/work-orders/${id}/${kind}`, { from, ...why });

const complete = (id: string) => move(id, "complete", "in_progress");
const close = (id: string) => move(id, "close", "complete");
const cancel = (id: string, from: WorkOrderStatus) =>
  move(id, "cancel", from, REASON);

async function start(id: string) {
  await move(id, "plan", "approved");
  await readyToSchedule(h.pool, planner, id);
  await move(id, "schedule", "planned");
  await move(id, "start", "scheduled");
}
async function finish(id: string) {
  await start(id);
  await complete(id);
}

const read = (query: string, person = planner) =>
  ok<WorkMovementAnswer>(
    person,
    "GET",
    `/sites/${site}/work-movement?${query}`,
  );
const jobsOf = (query: string, person = planner) =>
  ok<WorkMovementJobs>(
    person,
    "GET",
    `/sites/${site}/work-movement/jobs?${query}`,
  );

type Sum = [
  opening: number,
  added: number,
  returned: number,
  finished: number,
  cancelled: number,
  closing: number,
];

/** The period's figures, once they add up and its list of work orders gives the same ones. */
async function reconciled(query: string): Promise<Sum> {
  const { current } = await read(query);
  assert.ok(current?.state === "known", JSON.stringify(current));
  const { opening, closing, returned, finished, cancelled } = current;
  assert.equal(
    opening + current.new + returned - finished - cancelled,
    closing,
    "opening + new + returned - finished - cancelled = closing",
  );
  const { jobs } = await jobsOf(query);
  const made = jobs.flatMap(({ moves }) => moves.map(({ kind }) => kind));
  const count = (kind: string) => made.filter((each) => each === kind).length;
  assert.deepEqual(
    [
      jobs.filter((job) => job.unfinished_at_start).length,
      count("new"),
      count("returned"),
      count("finished"),
      count("cancelled"),
      jobs.filter((job) => job.unfinished_at_end).length,
    ],
    [opening, current.new, returned, finished, cancelled, closing],
  );
  assert.equal(
    jobs.filter(({ moves }) => moves.length > 0).length,
    current.jobs.moved,
  );
  return [opening, current.new, returned, finished, cancelled, closing];
}

const known = (movement: WorkMovement | null) => {
  assert.ok(movement?.state === "known", JSON.stringify(movement));
  return movement;
};

describe("work for selected dates (#1707)", () => {
  it("one unfinished, two added, two finished and one reopened leaves two, then one once one is cancelled", async () => {
    const old = await on(BEFORE, () => make("Replace belt"));
    const [first, second] = await on(THURSDAY, async () => [
      await make("Fit guard"),
      await make("Grease chain"),
    ]);
    await on(FRIDAY, async () => {
      for (const id of [first, second]) {
        await finish(id);
        await close(id);
      }
    });
    await on(MONDAY, () => move(first, "reopen", "closed", REASON));
    assert.deepEqual(await reconciled(DAYS), [1, 2, 1, 2, 0, 2]);
    await on(MONDAY, () => cancel(old, "approved"));
    assert.deepEqual(await reconciled(DAYS), [1, 2, 1, 2, 1, 1]);
    // Each day's closing is the next one's opening.
    assert.deepEqual(
      await reconciled("from=2026-12-10&to=2026-12-10"),
      [1, 2, 0, 0, 0, 3],
    );
    assert.deepEqual(await reconciled(FRIDAY_ONLY), [3, 0, 0, 2, 0, 1]);
    assert.deepEqual(await reconciled(MONDAY_ONLY), [1, 0, 1, 0, 1, 1]);
    const { now, previous } = await read(DAYS);
    assert.equal(now.unfinished, 1);
    assert.equal(known(previous).closing, 1);
  });

  it("a finish made offline on Friday stays on Friday, however late it syncs and is signed off", async () => {
    const id = await on(BEFORE, async () => {
      const made = await make("Replace belt");
      await start(made);
      return made;
    });
    const phone = await h.device(technician, `offline-${randomUUID()}`);
    await phone.engine.syncUntilDrained();
    phone.store.command("work_order", id, {
      ...moveFrom("in_progress", "complete"),
    });
    const change = {
      ...phone.store.outbox()[0]?.change,
      made_at: FRIDAY,
      made_offline: true,
    };
    const push = () =>
      ok<{ receipts: { outcome: string }[] }>(
        technician,
        "POST",
        "/sync/push",
        { changes: [change] },
      );
    await on(MONDAY, async () => {
      assert.equal((await push()).receipts[0]?.outcome, "applied");
      // The phone never heard back, so it sends the same change again.
      assert.equal((await push()).receipts[0]?.outcome, "applied");
    });
    assert.deepEqual(await reconciled(FRIDAY_ONLY), [1, 0, 0, 1, 0, 0]);
    assert.equal((await read(FRIDAY_ONLY)).now.awaiting_sign_off, 1);
    await on(MONDAY, () => close(id));
    assert.deepEqual(await reconciled(FRIDAY_ONLY), [1, 0, 0, 1, 0, 0]);
    assert.deepEqual(await reconciled(MONDAY_ONLY), [0, 0, 0, 0, 0, 0]);
    assert.equal((await read(MONDAY_ONLY)).now.awaiting_sign_off, 0);
    assert.deepEqual(
      (await jobsOf(FRIDAY_ONLY)).jobs.map(({ moves }) => moves),
      [[{ kind: "finished", at: FRIDAY }]],
    );
  });

  it("a reopened work order that is finished again counts a second finish", async () => {
    const id = await on(BEFORE, async () => {
      const made = await make("Replace belt");
      await finish(made);
      await close(made);
      return made;
    });
    await on(FRIDAY, () => move(id, "reopen", "closed", REASON));
    await on(MONDAY, () => complete(id));
    assert.deepEqual(await reconciled(DAYS), [0, 0, 1, 1, 0, 0]);
    assert.deepEqual(await reconciled(FRIDAY_ONLY), [0, 0, 1, 0, 0, 1]);
    assert.deepEqual(
      await reconciled("from=2026-12-01&to=2026-12-14"),
      [0, 1, 1, 2, 0, 0],
    );
  });

  it("finished, moved back from Complete and finished again is one work order, two finishes and one return", async () => {
    const id = await on(BEFORE, async () => {
      const made = await make("Replace belt");
      await start(made);
      return made;
    });
    await on(THURSDAY, () => complete(id));
    await on(FRIDAY, () => move(id, "back", "complete", REASON));
    await on(MONDAY, () => complete(id));
    assert.deepEqual(await reconciled(DAYS), [1, 0, 1, 2, 0, 0]);
    assert.deepEqual(known((await read(DAYS)).current).jobs, {
      moved: 1,
      finished: 1,
      unplaced: 0,
    });
    assert.equal((await read(DAYS)).now.unfinished, 0);
  });

  it("Scheduled back to Planned returns nothing, and neither does a hold", async () => {
    const [back, held] = await on(BEFORE, async () => {
      const ids = [await make("Fit guard"), await make("Grease chain")];
      for (const id of ids) {
        await move(id, "plan", "approved");
        await readyToSchedule(h.pool, planner, id);
        await move(id, "schedule", "planned");
      }
      return ids as [string, string];
    });
    await on(FRIDAY, async () => {
      await move(back, "back", "scheduled", REASON);
      await move(held, "start", "scheduled");
      await ok(planner, "POST", `/work-orders/${held}/hold`, {
        from: "in_progress",
        reason_key: "parts",
      });
    });
    assert.deepEqual(await reconciled(DAYS), [2, 0, 0, 0, 0, 2]);
    const { now } = await read(DAYS);
    assert.deepEqual([now.unfinished, now.on_hold, now.backlog], [2, 1, 1]);
    await on(MONDAY, () => cancel(held, "on_hold"));
    assert.deepEqual(await reconciled(DAYS), [2, 0, 0, 0, 1, 1]);
  });

  it("finished work can't be cancelled, so a refused try changes no figure", async () => {
    const id = await on(BEFORE, async () => {
      const made = await make("Replace belt");
      await start(made);
      return made;
    });
    await on(FRIDAY, () => complete(id));
    const refused = await call(planner, "POST", `/work-orders/${id}/cancel`, {
      from: "complete",
      ...REASON,
    });
    assert.ok(refused.status >= 400);
    assert.deepEqual(await reconciled(DAYS), [1, 0, 0, 1, 0, 0]);
  });

  it("a request counts once it becomes a work order", async () => {
    const [waiting, taken] = await on(BEFORE, () =>
      withActor(h.appPool, planner, async (tx) => {
        const ask = (description: string) =>
          createRecord(tx, "request", {
            id: randomUUID(),
            site_id: site,
            asset_id: press,
            location_id: line,
            description,
            token_hash: randomUUID().replaceAll("-", "").repeat(2),
            device_hash: "b".repeat(64),
            ip_hash: "b".repeat(64),
          });
        return [(await ask("Oil on floor")).id, (await ask("Loud hum")).id];
      }),
    );
    assert.ok(waiting);
    assert.deepEqual(await reconciled(DAYS), [0, 0, 0, 0, 0, 0]);
    await on(FRIDAY, () =>
      ok(planner, "POST", `/requests/${taken}/decision`, {
        kind: "approve",
        work_order_id: randomUUID(),
        title: "Find the hum",
        work_type: "corrective",
        urgency: "normal",
      }),
    );
    assert.deepEqual(await reconciled(DAYS), [0, 1, 0, 0, 0, 1]);
  });

  it("a site day ends at the site's midnight, on the days the clocks change too", async () => {
    // Clocks went back on 1 November 2026: that day has 25 hours.
    await on("2026-11-01T04:59:59Z", () => make("Late on 31 October"));
    await on("2026-11-01T05:00:00Z", () => make("First on 1 November"));
    await on("2026-11-02T05:59:59Z", () => make("Last on 1 November"));
    await on("2026-11-02T06:00:00Z", () => make("First on 2 November"));
    assert.deepEqual(
      await reconciled("from=2026-11-01&to=2026-11-01"),
      [1, 2, 0, 0, 0, 3],
    );
    assert.deepEqual(
      await reconciled("from=2026-11-02&to=2026-11-02"),
      [3, 1, 0, 0, 0, 4],
    );
  });

  it("says the opening isn't known when the dates start before the site's records, and still says what is unfinished now", async () => {
    await on(THURSDAY, () => make("Fit guard"));
    const { current, now } = await read("from=2026-09-01&to=2026-12-15");
    assert.ok(current?.state === "incomplete");
    assert.deepEqual(
      [current.why, current.opening, current.closing, current.new],
      ["before_history", null, 1, 1],
    );
    assert.equal(current.recorded_from, new Date(HISTORY).toISOString());
    assert.deepEqual([now.as_of, now.unfinished], [NOW, 1]);
    const early = await read("from=2026-09-01&to=2026-09-10");
    assert.deepEqual(
      [early.current?.opening, early.current?.closing],
      [null, null],
    );
  });

  it("imported work moves on the days its file says, and leaves with the import's Undo", async () => {
    const bring = (...orders: Partial<ValidWorkOrder["order"]>[]) =>
      withActor(h.appPool, h.admin, async (tx) => {
        const id = randomUUID();
        const role = { role: "Admin", company: true };
        await setAuditContext(tx, {
          role,
          source: {
            kind: "import",
            id,
            name: "orders.csv",
            by: { personId: tx.actor, role },
          },
        });
        await createRecord(tx, "import_batch", {
          id,
          site_id: site,
          number: ++files,
          kind: "asset",
          file_name: "orders.csv",
          headers: "[]",
          columns: "[]",
          digest: "0".repeat(64),
        });
        const batch = { id, site_id: site };
        const rows = orders.map(
          (order, at): ValidWorkOrder => ({
            result: "valid",
            source_id: null,
            rows: [at + 2],
            origins: [{ source: "orders.csv", row: at + 2 }],
            people: [],
            order: {
              imported: true,
              site_id: site,
              asset_id: press,
              location_id: line,
              title: "Fan rattles",
              description: null,
              estimated_hours: null,
              work_type: "breakdown",
              urgency: "normal",
              priority: 3,
              status: "closed",
              assignee_ids: [],
              history: [],
              ...order,
            },
          }),
        );
        await writeImportedWorkOrders(tx, batch, rows);
        return batch;
      });
    const batch = await on(MONDAY, () =>
      bring(
        { created_on: "2026-12-10", completed_on: "2026-12-11" },
        { created_on: "2026-12-08", closed_on: "2026-12-11" },
        { status: "approved", created_on: "2026-12-10" },
      ),
    );
    assert.deepEqual(await reconciled(DAYS), [1, 2, 0, 2, 0, 1]);
    assert.deepEqual(await reconciled(MONDAY_ONLY), [1, 0, 0, 0, 0, 1]);
    const undated = await on(MONDAY, () => bring({}));
    const { current } = await read(DAYS);
    assert.ok(current?.state === "incomplete");
    assert.deepEqual(
      [current.why, current.opening, current.closing, current.jobs.unplaced],
      ["unknown_dates", null, 1, 1],
    );
    for (const each of [undated, batch])
      await on(MONDAY, () =>
        withActor(h.appPool, h.admin, (tx) => undoImportedWorkOrders(tx, each)),
      );
    assert.deepEqual(await reconciled(DAYS), [0, 0, 0, 0, 0, 0]);
  });

  it("the filters keep only their own work orders, and the figures still add up", async () => {
    const mine = await on(BEFORE, () =>
      make("Replace belt", { lead_id: technician, priority: 1 }),
    );
    await on(THURSDAY, () => make("Fit nozzle", { asset_id: filler }));
    await on(FRIDAY, () => finish(mine));
    assert.deepEqual(await reconciled(DAYS), [1, 1, 0, 1, 0, 1]);
    for (const filter of [
      `asset=${press}`,
      `location=${line}`,
      "priority=1",
      `assignee=${technician}`,
    ]) {
      assert.deepEqual(
        await reconciled(`${DAYS}&${filter}`),
        [1, 0, 0, 1, 0, 0],
        filter,
      );
      const { scope, now } = await read(`${DAYS}&${filter}`);
      assert.deepEqual([scope, now.unfinished], ["subset", 0]);
    }
    assert.deepEqual(
      await reconciled(`${DAYS}&asset=${filler}`),
      [0, 1, 0, 0, 0, 1],
    );
    assert.deepEqual(
      await reconciled(`${DAYS}&asset=${randomUUID()}`),
      [0, 0, 0, 0, 0, 0],
    );
  });

  it("answers for a day, a week, a month and the last so many days, and refuses dates it can't read", async () => {
    await on(FRIDAY, () => make("Fit guard"));
    for (const [query, sum] of [
      ["", [0, 1, 0, 0, 0, 1]],
      ["days=1", [1, 0, 0, 0, 0, 1]],
      ["days=7", [0, 1, 0, 0, 0, 1]],
      ["unit=week", [1, 0, 0, 0, 0, 1]],
      ["unit=month", [0, 1, 0, 0, 0, 1]],
    ] as const)
      assert.deepEqual(await reconciled(query), sum, query);
    assert.equal((await read("days=7&compare=none")).previous, null);
    const ahead = await read("from=2027-01-01&to=2027-01-31");
    assert.deepEqual(
      [ahead.dates.state, ahead.current, ahead.now.unfinished],
      ["not_started", null, 1],
    );
    for (const [query, field] of [
      ["days=0", "days"],
      ["unit=decade", "unit"],
      ["from=2026-12-10", "from"],
      ["from=2026-12-14&to=2026-12-10", "from"],
      ["days=7&unit=week", "period"],
      ["compare=last_year", "compare"],
      ["asset=PR-1", "asset"],
      ["priority=9", "priority"],
    ])
      assert.deepEqual(
        await call(planner, "GET", `/sites/${site}/work-movement?${query}`),
        {
          status: 400,
          body: { error: "bad_request", field, problem: "not_allowed" },
        },
        query,
      );
  });

  it("only people who read the site's records get an answer, and it stops when their access does", async () => {
    await on(THURSDAY, () => make("Fit guard"));
    const paths = ["", "/jobs"].map(
      (rest) => `/sites/${site}/work-movement${rest}?${DAYS}`,
    );
    for (const path of paths) {
      for (const person of [outsider, requester])
        assert.deepEqual(await call(person, "GET", path), {
          status: 404,
          body: { error: "not_found" },
        });
      assert.equal((await call(technician, "GET", path)).status, 200);
      assert.equal((await call("not-a-token", "GET", path)).status, 401);
    }
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", members.get(technician) ?? "", {
        roles: ["Requester"],
      }),
    );
    for (const path of paths)
      assert.equal((await call(technician, "GET", path)).status, 404);
  });

  it("keeps the locked week's plan as it was, whatever is chosen, and agrees with Schedule compliance", async () => {
    const [planned, other] = await on(BEFORE, async () => {
      const ids = [
        await make("Fit guard"),
        await make("Grease chain", { asset_id: filler }),
      ] as const;
      for (const id of ids) {
        await move(id, "plan", "approved");
        await readyToSchedule(h.pool, planner, id);
        await withActor(h.pool, planner, (tx) =>
          updateRecord(tx, "work_order", id, { scheduled_day: "2026-12-15" }),
        );
        await move(id, "schedule", "planned");
      }
      return ids;
    });
    assert.equal((await read(DAYS)).now.locked_plan, null);
    const week = `/sites/${site}/weeks/${WEEK}`;
    await on(MONDAY, () => ok(planner, "POST", `${week}/lock`, {}));
    const baseline = async () =>
      await ok<{
        baseline: unknown;
        report: { baselineCount: number; completedCount: number };
      }>(planner, "GET", week);
    const locked = await baseline();
    await on(MONDAY, async () => {
      await move(planned, "start", "scheduled");
      await complete(planned);
      await cancel(other, "scheduled");
    });
    for (const query of [DAYS, FRIDAY_ONLY])
      assert.deepEqual((await read(query)).now.locked_plan, {
        week_start: WEEK,
        planned: 2,
        finished: 1,
      });
    assert.deepEqual((await read(`${DAYS}&asset=${filler}`)).now.locked_plan, {
      week_start: WEEK,
      planned: 1,
      finished: 0,
    });
    const later = await baseline();
    assert.deepEqual(later.baseline, locked.baseline);
    assert.deepEqual(
      [later.report.baselineCount, later.report.completedCount],
      [2, 1],
    );
    assert.deepEqual(await reconciled(DAYS), [2, 0, 0, 1, 1, 0]);
  });

  it("current and overdue work are apart from the dates, and Backlog's own answer agrees", async () => {
    await on(BEFORE, async () => {
      await make("Fit guard", { finish_by: "2026-12-14T00:00:00Z" });
      await start(await make("Grease chain"));
    });
    const old = await read("from=2026-11-01&to=2026-11-10");
    assert.deepEqual(known(old.current).closing, 0);
    assert.deepEqual(old.now, {
      as_of: NOW,
      unfinished: 2,
      overdue: 1,
      on_hold: 0,
      awaiting_sign_off: 0,
      backlog: 1,
      locked_plan: null,
    });
    const backlog = await ok<{ orders: unknown[] }>(
      planner,
      "GET",
      `/sites/${site}/backlog`,
    );
    assert.equal(backlog.orders.length, old.now.backlog);
  });

  it("an agent's key reads the same figures, with statuses under their API names", async () => {
    await on(THURSDAY, () => make("Fit guard"));
    const { key } = await ok<{ key: { key: string } }>(
      h.admin,
      "POST",
      "/agents",
      {
        kind: "agent",
        name: `Reader ${randomUUID()}`,
        acts_for_id: null,
        sites: [{ site_id: site, roles: ["Viewer"] }],
        company_role: null,
      },
    );
    const [asked, person] = [
      await read(DAYS, key.key),
      await read(DAYS, planner),
    ];
    assert.deepEqual([asked.current, asked.now], [person.current, person.now]);
    const statuses = async (who: string) =>
      (await jobsOf(DAYS, who)).jobs.map(({ status }) => status as string);
    assert.deepEqual(await statuses(key.key), ["to_plan"]);
    assert.deepEqual(await statuses(planner), ["approved"]);
  });
});
