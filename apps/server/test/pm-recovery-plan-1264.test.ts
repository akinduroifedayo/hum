import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  addDays,
  type PmRecoveryChange,
  type PmRecoveryReview,
  parsePmRecoveryAnswer,
  parsePmRecoveryRefusal,
  parsePmRecoveryReview,
  parseWorkOrderDetail,
  type Role,
  readPmRow,
  readPmRowOpenOrder,
  siteCrewOf,
  siteShiftOf,
  type WorkOrder,
  weekBaselineOf,
  weekScheduleChangeOf,
  weekStartOf,
} from "@hum/session";
import {
  noCloseOutRequired,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// Recovery by hand (#1264): the Planner reviews, then confirms all or none,
// and late work placed after its window still counts as late. No AI service
// is set up here.

const ZONE = "Pacific/Kiritimati";
const HOUR = 3_600_000;
const date = (n: number) => new Date(Date.UTC(2025, 9, 1 + n, 12) - 14 * HOUR);
const on = (n: number) => addDays("2025-10-01", n);
/** Wednesday 15 October 2025: every PM below closed its window on the 12th. */
const TODAY = 14;
const WEEK = weekStartOf(on(TODAY));

let h: SyncHarness;
let site: string;
let line: string;
let clock = date(0);
let day: string;
let night: string;
let crewA: string;
let crewB: string;
let orders: string[];

type Who = Role | "Outsider";
const MEMBERS: Role[] = [
  "Admin",
  "Manager",
  "Supervisor",
  "Planner",
  "Team lead",
  "Technician",
  "Viewer",
  "Requester",
];
const EVERYONE: Who[] = [...MEMBERS, "Outsider"];
const people = new Map<Who, { id: string; token: string }>();
const person = (who: Who) => people.get(who)?.id ?? "";

function required<T>(value: T | null | undefined, what: string): T {
  assert.ok(value, `the answer holds ${what}`);
  return value;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function objectOf(body: unknown): Record<string, unknown> {
  assert.ok(isObject(body), `not an object: ${JSON.stringify(body)}`);
  return body;
}

const refusalOf = (body: unknown) =>
  required(parsePmRecoveryRefusal(body), "a refusal");
const freshReviewOf = (body: unknown) =>
  required(refusalOf(body).review, "a fresh review");

async function call(
  who: Who,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: unknown }> {
  const res = await h.app.request(path, {
    method,
    headers: {
      ...h.bearer(people.get(who)?.token ?? ""),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json() };
}

async function ok(who: Who, method: string, path: string, body?: unknown) {
  const res = await call(who, method, path, body);
  assert.ok(
    res.status === 200 || res.status === 201,
    `${method} ${path} ${res.status} ${JSON.stringify(res.body)}`,
  );
  return res.body;
}

const recovery = (at = site) => `/api/sites/${at}/pm-compliance/recovery`;
const read = async (id: string): Promise<WorkOrder> =>
  required(
    parseWorkOrderDetail(await ok("Viewer", "GET", `/api/work-orders/${id}`)),
    "a work order",
  ).work_order;
const review = async (
  ids: string[],
  change: PmRecoveryChange,
): Promise<PmRecoveryReview> =>
  parsePmRecoveryReview(
    await ok("Planner", "POST", `${recovery()}/review`, {
      work_order_ids: ids,
      change,
    }),
  );
const confirm = (
  seen: PmRecoveryReview,
  change: PmRecoveryChange,
  reason: string | null = null,
) =>
  call("Planner", "POST", `${recovery()}/confirm`, {
    orders: seen.rows.map((row) => ({
      work_order_id: row.work_order.id,
      version: row.work_order.version,
    })),
    change,
    reason,
  });
const save = async (
  ids: string[],
  change: PmRecoveryChange,
  reason: string | null = null,
) => {
  const res = await confirm(await review(ids, change), change, reason);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};
const place = (n: number, shift = day): PmRecoveryChange => ({
  kind: "edit",
  place: { day: on(n), shift_id: shift, start_time: null },
});
const problems = (seen: PmRecoveryReview) =>
  seen.rows.map((row) => row.problem);
const week = (start = WEEK) => `/api/sites/${site}/weeks/${start}`;
const lock = (start = WEEK) => ok("Planner", "POST", `${week(start)}/lock`, {});

async function addSite(name: string) {
  const id = (await h.createSite(name, [], ["Viewer"], ZONE)).id;
  await noCloseOutRequired(h.appPool, id);
  const at = await withActor(h.appPool, h.admin, async (tx) => {
    for (const role of MEMBERS)
      await createRecord(tx, "site_member", {
        site_id: id,
        person_id: person(role),
        roles: [role],
      });
    return (await createRecord(tx, "location", { site_id: id, name: "Line 3" }))
      .id;
  });
  return { id, line: at };
}

/** A PM due on day 11 whose work order is open, Approved and late today. */
async function lateOrder(title: string, at = { site, line }): Promise<string> {
  const asset = await withActor(h.appPool, h.admin, (tx) =>
    createRecord(tx, "asset", {
      site_id: at.site,
      location_id: at.line,
      name: `${title} machine`,
    }),
  );
  const now = clock;
  clock = date(8);
  const saved = objectOf(
    await ok("Planner", "POST", `/api/sites/${at.site}/pms`, {
      asset_id: asset.id,
      title,
      interval_days: 11,
      start_on: on(0),
      lead_days: 4,
    }),
  );
  const pm = required(readPmRow(saved.pm), "a PM");
  const detail = objectOf(
    await ok("Viewer", "GET", `/api/sites/${at.site}/pms/${pm.id}`),
  );
  clock = now;
  return required(
    readPmRowOpenOrder(detail.open_work_order),
    "the PM's open work order",
  ).id;
}

const everything = async () =>
  (
    await h.pool.query(
      `SELECT id, version, status, lead_id, crew_id, scheduled_day::text,
         scheduled_shift_id, scheduled_start_time
       FROM work_order WHERE site_id = $1 ORDER BY id`,
      [site],
    )
  ).rows;

before(async () => {
  h = await startSyncHarness({ now: () => clock.getTime() });
  for (const who of EVERYONE) {
    const id = await h.person(`Sample ${who}`);
    people.set(who, { id, token: (await h.signIn(id)).token });
  }
});
after(() => h?.close());

let made = 0;
beforeEach(async () => {
  made += 1;
  clock = date(TODAY);
  ({ id: site, line } = await addSite(`Example Recovery Plan ${made}`));
  const shift = async (name: string, start: string, end: string) =>
    required(
      siteShiftOf(
        await ok("Planner", "POST", `/api/sites/${site}/shifts`, {
          name,
          start_time: start,
          end_time: end,
          rotation_kind: "weekly",
          days_of_week: [1, 2, 3, 4, 5],
          effective_on: "2025-09-01",
        }),
      ),
      "a shift",
    ).id;
  day = await shift("Day shift", "06:00", "14:00");
  night = await shift("Night shift", "22:00", "06:00");
  const crew = async (name: string, shift_id: string) =>
    required(
      siteCrewOf(
        await ok("Planner", "POST", `/api/sites/${site}/crews`, {
          name,
          shift_id,
          member_ids: [person("Technician")],
        }),
      ),
      "a crew",
    ).id;
  crewA = await crew("Crew A", day);
  crewB = await crew("Crew B", night);
  orders = [await lateOrder("Inspect seals"), await lateOrder("Check torque")];
});

describe("who may recover PM work by hand", () => {
  it("lets only a Planner review or confirm, and hides the site from anyone who can't read it", async () => {
    const change: PmRecoveryChange = {
      kind: "edit",
      lead_id: person("Technician"),
    };
    const seen = await review(orders, change);
    const before = await everything();
    const bodies = {
      review: { work_order_ids: orders, change },
      confirm: {
        orders: seen.rows.map((row) => ({
          work_order_id: row.work_order.id,
          version: row.work_order.version,
        })),
        change,
        reason: null,
      },
    };
    for (const step of ["review", "confirm"] as const) {
      for (const who of [
        "Admin",
        "Manager",
        "Supervisor",
        "Team lead",
        "Technician",
        "Viewer",
      ] as const)
        assert.deepEqual(
          await call(who, "POST", `${recovery()}/${step}`, bodies[step]),
          { status: 403, body: { error: "role_refused" } },
          `${who} ${step}`,
        );
      for (const who of ["Requester", "Outsider"] as const)
        assert.deepEqual(
          await call(who, "POST", `${recovery()}/${step}`, bodies[step]),
          { status: 404, body: { error: "not_found" } },
          `${who} ${step}`,
        );
    }
    assert.deepEqual(await everything(), before);
  });

  it("rechecks the role at confirm, after the review was read", async () => {
    const change: PmRecoveryChange = { kind: "plan" };
    const seen = await review(orders, change);
    await withActor(h.appPool, h.admin, (tx) =>
      tx.client.query(
        `UPDATE site_member SET roles = ARRAY['Viewer']
         WHERE site_id = $1 AND person_id = $2`,
        [site, person("Planner")],
      ),
    );
    assert.equal((await confirm(seen, change)).status, 403);
    assert.equal((await read(orders[0] ?? "")).status, "approved");
  });

  it("never names or changes another site's work", async () => {
    const elsewhere = await addSite(`Example Recovery Elsewhere ${made}`);
    const other = await lateOrder("Other site's check", {
      site: elsewhere.id,
      line: elsewhere.line,
    });
    const change: PmRecoveryChange = { kind: "plan" };
    const seen = await review([other], change);
    assert.deepEqual(
      [seen.rows[0]?.work_order.number, seen.rows[0]?.work_order.title],
      [null, null],
    );
    assert.deepEqual(problems(seen), ["Not found at this site"]);
    const res = await confirm(seen, change);
    assert.equal(res.status, 409);
    assert.equal((await read(other)).status, "approved");
  });

  it("refuses a malformed request", async () => {
    const [id = ""] = orders;
    const badReviews = [
      { work_order_ids: [], change: { kind: "plan" } },
      { work_order_ids: [id, id], change: { kind: "plan" } },
      { work_order_ids: [id], change: { kind: "edit" } },
      { work_order_ids: [id], change: { kind: "edit", lead_id: "someone" } },
      {
        work_order_ids: [id],
        change: {
          kind: "edit",
          place: { day: "2025-02-30", shift_id: day, start_time: null },
        },
      },
    ];
    for (const body of badReviews)
      assert.equal(
        (await call("Planner", "POST", `${recovery()}/review`, body)).status,
        400,
        JSON.stringify(body),
      );
    assert.equal(
      (
        await call("Planner", "POST", `${recovery()}/confirm`, {
          orders: [{ work_order_id: id }],
          change: { kind: "plan" },
          reason: null,
        })
      ).status,
      400,
    );
  });
});

describe("reviewing, then confirming", () => {
  it("writes nothing on review, and shows what each work order would become", async () => {
    await save(orders, { kind: "plan" });
    const before = await everything();
    const change: PmRecoveryChange = {
      kind: "edit",
      lead_id: person("Technician"),
      crew_id: crewA,
      place: { day: on(TODAY), shift_id: day, start_time: "07:30" },
    };
    const seen = await review(orders, change);
    assert.deepEqual(await everything(), before);
    assert.deepEqual(problems(seen), [null, null]);
    assert.deepEqual(seen.rows[0]?.before, {
      status: "planned",
      lead_id: null,
      crew_id: null,
      scheduled_day: null,
      scheduled_shift_id: null,
      scheduled_start_time: null,
    });
    assert.deepEqual(seen.rows[0]?.after, {
      status: "scheduled",
      lead_id: person("Technician"),
      crew_id: crewA,
      scheduled_day: on(TODAY),
      scheduled_shift_id: day,
      scheduled_start_time: "07:30",
    });
    assert.deepEqual(
      seen.loads.map((load) => [load.day, load.crew_id, load.available]),
      [[on(TODAY), crewA, 8]],
    );
  });

  it("assigns, schedules, reassigns and moves one or several", async () => {
    const [first = "", second = ""] = orders;
    assert.deepEqual(await save(orders, { kind: "plan" }), { saved: 2 });
    assert.deepEqual(
      await save([first], { kind: "edit", lead_id: person("Technician") }),
      { saved: 1 },
    );
    assert.equal((await read(first)).status, "planned");
    assert.deepEqual(
      await save(orders, {
        kind: "edit",
        crew_id: crewA,
        place: { day: on(TODAY), shift_id: day, start_time: null },
      }),
      { saved: 2 },
    );
    for (const id of orders) {
      const order = await read(id);
      assert.deepEqual(
        [order.status, order.scheduled_day, order.crew_id],
        ["scheduled", on(TODAY), crewA],
      );
    }
    assert.equal((await read(first)).lead_id, person("Technician"));
    await save(orders, {
      kind: "edit",
      crew_id: crewB,
      lead_id: person("Team lead"),
      place: { day: on(TODAY + 1), shift_id: night, start_time: null },
    });
    const moved = await read(second);
    assert.deepEqual(
      [moved.status, moved.scheduled_day, moved.crew_id, moved.lead_id],
      ["scheduled", on(TODAY + 1), crewB, person("Team lead")],
    );
  });

  it("saves none when one changed after the review, and answers with a fresh review", async () => {
    const [first = "", second = ""] = orders;
    await save(orders, { kind: "plan" });
    const change = place(TODAY);
    const seen = await review(orders, change);
    await ok("Planner", "PATCH", `/api/work-orders/${second}`, {
      lead_id: person("Technician"),
    });
    const before = await everything();
    const res = await confirm(seen, change);
    assert.equal(res.status, 409);
    const refusal = parsePmRecoveryRefusal(res.body);
    assert.equal(refusal?.error, "recovery_changed");
    assert.deepEqual(refusal?.stale, [second]);
    assert.equal(
      refusal?.review?.rows[1]?.before?.lead_id,
      person("Technician"),
    );
    assert.deepEqual(await everything(), before);
    assert.equal((await read(first)).status, "planned");

    assert.ok(refusal?.review);
    assert.equal((await confirm(refusal.review, change)).status, 200);
    assert.equal((await read(second)).status, "scheduled");
  });

  it("saves none when the database refuses a later row", async () => {
    await save(orders, { kind: "plan" });
    const change = place(TODAY);
    const seen = await review(orders, change);
    const last = seen.rows.at(-1)?.work_order.id ?? "";
    await h.pool.query(
      `CREATE FUNCTION test_refuse_one() RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN
         IF NEW.id = '${last}' AND NEW.status = 'scheduled' THEN
           RAISE EXCEPTION 'work_order_shift_off';
         END IF;
         RETURN NEW;
       END $$;
       CREATE TRIGGER test_refuse_one BEFORE UPDATE ON work_order
         FOR EACH ROW EXECUTE FUNCTION test_refuse_one()`,
    );
    try {
      const before = await everything();
      const res = await confirm(seen, change);
      assert.equal(res.status, 409);
      const refusal = parsePmRecoveryRefusal(res.body);
      assert.equal(refusal?.error, "recovery_invalid");
      assert.deepEqual(refusal?.review && problems(refusal.review), [
        null,
        "The shift is off that day",
      ]);
      assert.deepEqual(await everything(), before);
    } finally {
      await h.pool.query("DROP TRIGGER test_refuse_one ON work_order");
      await h.pool.query("DROP FUNCTION test_refuse_one()");
    }
  });
});

describe("work that can't take the change", () => {
  it("says why for each one, and saves none while one is left in", async () => {
    const [first = "", second = ""] = orders;
    await save([second], { kind: "plan" });
    const change = place(TODAY);
    const seen = await review(orders, change);
    assert.deepEqual(problems(seen), ["Plan it first", null]);
    const res = await confirm(seen, change);
    assert.equal(res.status, 409);
    assert.equal(refusalOf(res.body).error, "recovery_invalid");
    assert.equal((await read(second)).scheduled_day, null);
    assert.deepEqual(problems(await review([second], { kind: "plan" })), [
      "Already past Approved",
    ]);
    assert.equal((await read(first)).status, "approved");
  });

  it("keeps started work where it is, but lets its lead change", async () => {
    const [id = ""] = orders;
    await save([id], { kind: "plan" });
    await save([id], {
      kind: "edit",
      lead_id: person("Technician"),
      place: { day: on(TODAY), shift_id: day, start_time: null },
    });
    await ok("Technician", "POST", `/api/work-orders/${id}/start`, {
      from: "scheduled",
    });
    assert.deepEqual(problems(await review([id], place(TODAY + 1))), [
      "Work has started, so its day and shift stay",
    ]);
    await save([id], { kind: "edit", lead_id: person("Team lead") });
    const order = await read(id);
    assert.deepEqual(
      [order.status, order.lead_id, order.scheduled_day],
      ["in_progress", person("Team lead"), on(TODAY)],
    );
  });

  it("keeps the shift, crew and lead rules", async () => {
    const [id = ""] = orders;
    await save([id], { kind: "plan" });
    // Saturday 18 October: both shifts are off.
    const [off] = problems(await review([id], place(TODAY + 3)));
    assert.match(off ?? "", /Day shift/);
    const wrongCrew: PmRecoveryChange = {
      kind: "edit",
      crew_id: crewB,
      place: { day: on(TODAY), shift_id: day, start_time: null },
    };
    assert.deepEqual(problems(await review([id], wrongCrew)), [
      "Crew B isn’t on Day shift",
    ]);
    for (const lead of ["Viewer", "Outsider"] as const)
      assert.deepEqual(
        problems(await review([id], { kind: "edit", lead_id: person(lead) })),
        ["Pick a lead who can work at this site"],
      );
    await ok("Planner", "PATCH", `/api/work-orders/${id}`, {
      assignee_ids: [person("Technician")],
    });
    assert.deepEqual(
      problems(
        await review([id], { kind: "edit", lead_id: person("Technician") }),
      ),
      ["The lead is already one of the others"],
    );
  });

  it("refuses work that left the recovery list", async () => {
    const [id = ""] = orders;
    const change: PmRecoveryChange = { kind: "plan" };
    const seen = await review([id], change);
    await ok("Supervisor", "POST", `/api/work-orders/${id}/cancel`, {
      from: "approved",
      reason: "Line stopped for cleaning",
    });
    const res = await confirm(seen, change);
    assert.equal(res.status, 409);
    assert.deepEqual(problems(freshReviewOf(res.body)), [
      "No longer open PM work",
    ]);
  });
});

describe("late work and locked weeks", () => {
  it("places late work with a warning, and leaves its compliance as it was", async () => {
    const compliance = async () => ({
      summary: await ok(
        "Viewer",
        "GET",
        `/api/sites/${site}/pm-compliance?days=30`,
      ),
      cycles: await ok(
        "Viewer",
        "GET",
        `/api/sites/${site}/pm-compliance/cycles?days=30`,
      ),
      recovery: parsePmRecoveryAnswer(await ok("Viewer", "GET", recovery())),
    });
    const before = await compliance();
    assert.deepEqual(
      before.recovery.rows.map((row) => row.status),
      ["late", "late"],
    );
    await save(orders, { kind: "plan" });
    const seen = await review(orders, place(TODAY + 1));
    assert.deepEqual(problems(seen), [null, null]);
    assert.ok(seen.rows.every((row) => row.after_window));
    await save(orders, place(TODAY + 1));
    assert.deepEqual(await compliance(), before);
  });

  it("asks for a reason in a locked week, records each change and keeps the baseline", async () => {
    const [first = "", second = ""] = orders;
    await save(orders, { kind: "plan" });
    await save([first], place(TODAY));
    await lock();
    const { baseline } = objectOf(await ok("Viewer", "GET", week()));
    assert.deepEqual(
      required(weekBaselineOf(baseline), "a baseline").entries.map(
        (entry) => entry.work_order_id,
      ),
      [first],
    );
    const change = place(TODAY + 1);
    const seen = await review(orders, change);
    assert.deepEqual(
      seen.rows.map((row) => [row.needs_reason, row.outside_baseline]),
      [
        [true, false],
        [true, true],
      ],
    );
    const before = await everything();
    for (const reason of [null, "   "]) {
      const none = await confirm(seen, change, reason);
      assert.deepEqual(
        [none.status, refusalOf(none.body).error],
        [409, "reason_required"],
      );
    }
    assert.deepEqual(await everything(), before);

    assert.equal(
      (await confirm(seen, change, "  Bearing arrived late ")).status,
      200,
    );
    const locked = objectOf(await ok("Viewer", "GET", week()));
    assert.deepEqual(locked.baseline, baseline);
    assert.ok(Array.isArray(locked.changes));
    assert.deepEqual(
      locked.changes
        .map((row: unknown) => {
          const c = required(weekScheduleChangeOf(row), "a week change");
          return [c.work_order_id, c.from_day, c.to_day, c.reason];
        })
        .sort(),
      [
        [first, on(TODAY), on(TODAY + 1), "Bearing arrived late"],
        [second, null, on(TODAY + 1), "Bearing arrived late"],
      ].sort(),
    );
  });

  it("asks again when the week was locked after the review", async () => {
    const [id = ""] = orders;
    await save([id], { kind: "plan" });
    const change = place(TODAY);
    const seen = await review([id], change);
    assert.equal(seen.rows[0]?.needs_reason, false);
    await lock();
    const res = await confirm(seen, change);
    assert.deepEqual(
      [res.status, refusalOf(res.body).error],
      [409, "reason_required"],
    );
    assert.equal((await read(id)).status, "planned");
    const fresh = freshReviewOf(res.body);
    assert.equal(fresh.rows[0]?.needs_reason, true);
    assert.equal((await confirm(fresh, change, "Added late")).status, 200);
  });

  it("asks when work leaves a locked week, and for a new lead inside one", async () => {
    const [id = ""] = orders;
    await save([id], { kind: "plan" });
    await save([id], place(TODAY));
    await lock();
    const touching: PmRecoveryChange[] = [
      place(TODAY + 7),
      { kind: "edit", lead_id: person("Technician") },
    ];
    for (const change of touching)
      assert.equal((await review([id], change)).rows[0]?.needs_reason, true);
    await save([id], place(TODAY + 7), "Moved to the shutdown");
    // The next week isn't locked, so nothing there needs a reason.
    assert.equal(
      (await review([id], { kind: "edit", crew_id: crewA })).rows[0]
        ?.needs_reason,
      false,
    );
  });
});
