import assert from "node:assert/strict";
import { after, before, beforeEach, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  type PmRecoveryChange,
  type PmRecoveryReview,
  type PmRecoverySuggestion,
  parsePmRecoveryAnswer,
  parsePmRecoveryReview,
  parsePmRecoverySuggestion,
  type Role,
  type WorkOrder,
} from "@hum/session";
import { runPmSweep } from "../src/pms.ts";
import { createWeekDrafts } from "../src/week-draft.ts";
import {
  applyWorkOrderCommand,
  applyWorkOrderUpdate,
} from "../src/work-orders.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const WEEK = "2026-12-14";
const WED = "2026-12-16";
const ZONE = "Pacific/Kiritimati";

let h: SyncHarness;
let clock = new Date("2026-12-09T00:00:00.000Z");
let site: string;
let shift: string;
let crew: string;
let sites = 0;

type Who = Role | "Outsider";
const people = new Map<Who, { id: string; token: string }>();
const MEMBERS: Role[] = [
  "Planner",
  "Manager",
  "Technician",
  "Viewer",
  "Requester",
];
const person = (who: Who) => people.get(who)?.id ?? "";

async function call(who: Who, method: string, path: string, body?: unknown) {
  const res = await h.app.request(path, {
    method,
    headers: {
      ...h.bearer(people.get(who)?.token ?? ""),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, data: (await res.json()) as unknown };
}

async function api<T>(
  who: Who,
  method: string,
  path: string,
  body?: unknown,
  status = 200,
): Promise<T> {
  const res = await call(who, method, path, body);
  assert.equal(
    res.status,
    status,
    `${method} ${path} ${JSON.stringify(res.data)}`,
  );
  return res.data as T;
}

const planPath = (week = WEEK) =>
  `/api/sites/${site}/weeks/${week}/recovery-plan`;
const planFor = async (who: Who = "Planner", week = WEEK) =>
  parsePmRecoverySuggestion(await api(who, "GET", planPath(week)));
const errorOf = (data: unknown) => (data as { error?: string }).error;
const outcomeOf = (plan: PmRecoverySuggestion, id: string) => {
  const outcome = plan.jobs.find((j) => j.work_order_id === id)?.outcome;
  return outcome?.kind === "held" ? outcome.reason.kind : outcome?.kind;
};

async function orderAt(id: string): Promise<WorkOrder> {
  return (
    await api<{ work_order: WorkOrder }>(
      "Planner",
      "GET",
      `/api/work-orders/${id}`,
    )
  ).work_order;
}

const placed = async (id: string) => {
  const order = await orderAt(id);
  return [order.status, order.scheduled_day];
};

const placement = async (id: string, day = WED) => ({
  work_order_id: id,
  version: (await orderAt(id)).version,
  day,
  shift_id: shift,
  crew_id: crew,
});

const confirm = (who: Who, placements: unknown[], reason?: string | null) =>
  call(who, "POST", `${planPath()}/confirm`, { placements, reason });

interface WeekAnswer {
  week: { locked: boolean } | null;
  baseline: { id: string; entries: { work_order_id: string }[] } | null;
  changes: {
    work_order_id: string;
    from_day: string | null;
    to_day: string | null;
    reason: string | null;
  }[];
}
const weekAt = (start = WEEK) =>
  api<WeekAnswer>("Planner", "GET", `/api/sites/${site}/weeks/${start}`);
const lockWeek = (start = WEEK) =>
  api("Planner", "POST", `/api/sites/${site}/weeks/${start}/lock`, {});
const changesAt = async (start = WEEK) =>
  (await weekAt(start)).changes
    .map((c) => [c.work_order_id, c.from_day, c.to_day, c.reason])
    .sort();

const recoveryPath = () => `/api/sites/${site}/pm-compliance/recovery`;
const byHand = (day: string): PmRecoveryChange => ({
  kind: "edit",
  crew_id: crew,
  place: { day, shift_id: shift, start_time: null },
});
const reviewByHand = async (id: string, change: PmRecoveryChange) =>
  parsePmRecoveryReview(
    await api("Planner", "POST", `${recoveryPath()}/review`, {
      work_order_ids: [id],
      change,
    }),
  );
const confirmByHand = (seen: PmRecoveryReview, change: PmRecoveryChange) =>
  call("Planner", "POST", `${recoveryPath()}/confirm`, {
    orders: seen.rows.map(({ work_order }) => ({
      work_order_id: work_order.id,
      version: work_order.version,
    })),
    change,
    reason: null,
  });

async function makeJob(
  name: string,
  hours: number | null = 5,
  plan = true,
  begins = { on: "2026-12-09", at: "2026-12-09T00:00:00.000Z" },
) {
  const asset = await withActor(h.appPool, h.admin, async (tx) => {
    const location = await createRecord(tx, "location", {
      site_id: site,
      name: `${name} bay`,
    });
    return (
      await createRecord(tx, "asset", {
        site_id: site,
        location_id: location.id,
        name,
      })
    ).id as string;
  });
  const now = clock;
  clock = new Date(begins.at);
  const { pm } = await api<{ pm: { id: string } }>(
    "Planner",
    "POST",
    `/api/sites/${site}/pms`,
    {
      asset_id: asset,
      title: `Service ${name}`,
      mode: "fixed",
      start_on: begins.on,
      interval_days: 7,
      lead_days: 3,
    },
    201,
  );
  clock = now;
  await runPmSweep(h.appPool, clock);
  const page = await api<{ open_work_order: { id: string } | null }>(
    "Planner",
    "GET",
    `/api/sites/${site}/pms/${pm.id}`,
  );
  const id = page.open_work_order?.id;
  assert.ok(id, `no open work order for ${name}`);
  if (hours !== null)
    await api("Planner", "PATCH", `/api/work-orders/${id}`, {
      estimated_hours: hours,
    });
  if (plan)
    await api("Planner", "POST", `/api/work-orders/${id}/plan`, {
      from: "approved",
    });
  return id;
}

async function untilWaiting() {
  for (let i = 0; i < 200; i++) {
    const { rows } = await h.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_locks
       WHERE locktype = 'advisory' AND NOT granted
         AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
    );
    if ((rows[0]?.n ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail("the confirm never waited for the week's lock");
}

async function whileOpen<T>(
  inside: Parameters<typeof withActor<void>>[2],
  during: () => Promise<T>,
): Promise<T> {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let open = Promise.resolve();
  await new Promise<void>((ready, failed) => {
    open = withActor(h.appPool, person("Planner"), async (tx) => {
      await inside(tx);
      ready();
      await held;
    });
    open.catch(failed);
  });
  try {
    return await during();
  } finally {
    release();
    await open;
  }
}

before(async () => {
  h = await startSyncHarness({ now: () => clock.getTime() });
  for (const who of [...MEMBERS, "Outsider"] as Who[]) {
    const id = await h.person(`Sample ${who}`);
    people.set(who, { id, token: (await h.signIn(id)).token });
  }
});
after(() => h?.close());

async function openSite(timeZone: string) {
  site = (
    await h.createSite(`Example Plan ${++sites}`, [], ["Viewer"], timeZone)
  ).id;
  await withActor(h.appPool, h.admin, async (tx) => {
    for (const role of MEMBERS)
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person(role),
        roles: [role],
      });
  });
  shift = (
    await api<{ id: string }>(
      "Planner",
      "POST",
      `/api/sites/${site}/shifts`,
      {
        name: "Day shift",
        start_time: "06:00",
        end_time: "14:00",
        rotation_kind: "weekly",
        days_of_week: [1, 2, 3, 4, 5],
        effective_on: "2026-11-30",
      },
      201,
    )
  ).id;
  crew = (
    await api<{ id: string }>(
      "Planner",
      "POST",
      `/api/sites/${site}/crews`,
      {
        name: "Crew A",
        shift_id: shift,
        member_ids: [person("Technician")],
      },
      201,
    )
  ).id;
}

beforeEach(async () => {
  clock = new Date("2026-12-13T12:00:00.000Z");
  await openSite(ZONE);
});

it("suggests on-time slots without writing, and explains what it holds", async () => {
  const belt = await makeJob("Belt B-1");
  const fan = await makeJob("Fan F-2", null);
  const pump = await makeJob("Pump P-3", 2, false);
  const plan = await planFor();
  assert.equal(plan.can_apply, true);
  assert.equal(plan.today, WEEK);
  assert.equal(outcomeOf(plan, belt), "slot");
  assert.equal(outcomeOf(plan, fan), "no_estimate");
  assert.equal(outcomeOf(plan, pump), "needs_planning");
  assert.deepEqual(await placed(belt), ["planned", null]);

  const done = await confirm("Planner", [await placement(belt)]);
  assert.deepEqual(done, {
    status: 200,
    data: { scheduled: 1, left_in_backlog: 2 },
  });
  assert.deepEqual(await placed(belt), ["scheduled", WED]);
  assert.equal(outcomeOf(await planFor(), belt), undefined);
});

const THU = "2026-12-17";

/** The site's only shift becomes Thursday night, 22:00 to 06:00 on Friday. */
const onlyThursdayNight = () =>
  api("Planner", "PATCH", `/api/sites/${site}/shifts/${shift}`, {
    version: 1,
    start_time: "22:00",
    end_time: "06:00",
    rotation_kind: "weekly",
    days_of_week: [4],
  });

it("neither suggests nor confirms a night shift that runs past the window's end", async () => {
  await onlyThursdayNight();
  const belt = await makeJob("Belt B-1", 5);
  assert.equal(outcomeOf(await planFor(), belt), "no_open_slot");
  const rows = [await placement(belt, THU)];
  const refused = await confirm("Planner", rows);
  assert.equal(refused.status, 409);
  assert.deepEqual(refused.data, {
    error: "draft_invalid",
    rows: [
      {
        work_order_id: belt,
        reason:
          "No on-time shift has enough open hours. Choose a shift yourself.",
      },
    ],
  });
  assert.deepEqual(await placed(belt), ["planned", null]);
  assert.equal((await orderAt(belt)).version, rows[0]?.version);
});

it("confirms night work that ends at midnight, and rechecks an edited start time", async () => {
  await onlyThursdayNight();
  const belt = await makeJob("Belt B-1", 2);
  assert.equal(outcomeOf(await planFor(), belt), "slot");
  const row = await placement(belt, THU);
  const later = await confirm("Planner", [
    { ...row, scheduled_start_time: "22:30" },
  ]);
  assert.equal(later.status, 409);
  assert.equal(errorOf(later.data), "draft_invalid");
  assert.deepEqual(await placed(belt), ["planned", null]);

  const exact = await confirm("Planner", [
    { ...row, scheduled_start_time: "22:00" },
  ]);
  assert.equal(exact.status, 200, JSON.stringify(exact.data));
  assert.deepEqual(await placed(belt), ["scheduled", THU]);
});

it("neither suggests nor confirms a shift that ended before the clock repeated its hour", async () => {
  const week = "2026-10-26";
  const sunday = "2026-11-01";
  clock = new Date("2026-11-01T06:29:00.000Z");
  await openSite("America/Chicago");
  const setShift = (version: number, start_time: string, end_time: string) =>
    api("Planner", "PATCH", `/api/sites/${site}/shifts/${shift}`, {
      version,
      start_time,
      end_time,
      rotation_kind: "weekly",
      days_of_week: [7],
      effective_on: "2026-10-01",
    });
  const confirmed = (row: unknown) =>
    call("Planner", "POST", `${planPath(week)}/confirm`, {
      placements: [row],
    });
  await setShift(1, "01:30", "01:55");
  const belt = await makeJob("Belt B-1", 0.25, true, {
    on: "2026-10-25",
    at: "2026-10-25T18:00:00.000Z",
  });
  assert.equal(outcomeOf(await planFor("Planner", week), belt), "slot");

  clock = new Date("2026-11-01T07:25:00.000Z");
  assert.equal(outcomeOf(await planFor("Planner", week), belt), "no_open_slot");
  const row = await placement(belt, sunday);
  const ended = await confirmed(row);
  assert.equal(ended.status, 409);
  assert.equal(errorOf(ended.data), "recovery_taken");
  assert.deepEqual(await placed(belt), ["planned", null]);
  assert.equal((await orderAt(belt)).version, row.version);

  await setShift(2, "02:30", "03:30");
  assert.equal(outcomeOf(await planFor("Planner", week), belt), "slot");
  const upcoming = await confirmed(row);
  assert.equal(upcoming.status, 200, JSON.stringify(upcoming.data));
  assert.deepEqual(await placed(belt), ["scheduled", sunday]);
});

it("still lets a Planner place work by hand on a night that runs past the window", async () => {
  await onlyThursdayNight();
  const belt = await makeJob("Belt B-1", 5);
  const fan = await makeJob("Fan F-2", 5);
  const change = byHand(THU);
  const byRecovery = await confirmByHand(
    await reviewByHand(belt, change),
    change,
  );
  assert.deepEqual(byRecovery, { status: 200, data: { saved: 1 } });
  assert.deepEqual(await placed(belt), ["scheduled", THU]);

  const drafts = createWeekDrafts({
    pool: h.appPool,
    gateway: {
      ready: async () => false,
      send: async () => ({ sent: false, reason: "site_off" }),
    },
    now: () => clock.getTime(),
  });
  assert.deepEqual(
    await drafts.confirm(person("Planner"), site, WEEK, [
      await placement(fan, THU),
    ]),
    { scheduled: 1, left_in_backlog: 0 },
  );
  assert.deepEqual(await placed(fan), ["scheduled", THU]);
});

it("lets only a Planner apply it: a Manager alone reads it and is refused", async () => {
  const belt = await makeJob("Belt B-1");
  const rows = [await placement(belt)];
  for (const who of ["Manager", "Technician", "Viewer"] as const) {
    assert.equal((await planFor(who)).can_apply, false, who);
    assert.equal((await confirm(who, rows)).status, 403, who);
  }
  for (const who of ["Requester", "Outsider"] as const) {
    assert.equal((await call(who, "GET", planPath())).status, 404, who);
    assert.notEqual((await confirm(who, rows)).status, 200, who);
  }
  assert.deepEqual(await placed(belt), ["planned", null]);
});

it("refuses the whole batch when any row is not eligible", async () => {
  const belt = await makeJob("Belt B-1");
  const pump = await makeJob("Pump P-3", 2, false);
  const good = await placement(belt);

  const unplanned = await confirm("Planner", [good, await placement(pump)]);
  assert.equal(unplanned.status, 409);
  assert.equal(errorOf(unplanned.data), "draft_invalid");

  const outside = await confirm("Planner", [
    await placement(belt, "2026-12-18"),
  ]);
  assert.equal(errorOf(outside.data), "draft_invalid");

  await api("Planner", "PATCH", `/api/work-orders/${belt}`, {
    estimated_hours: 4,
  });
  const stale = await confirm("Planner", [good]);
  assert.equal(errorOf(stale.data), "draft_invalid");
  assert.deepEqual(await placed(belt), ["planned", null]);
});

it("counts the whole batch against the shift, which ordinary placement only warns about", async () => {
  const belt = await makeJob("Belt B-1");
  const fan = await makeJob("Fan F-2");
  const both = await confirm("Planner", [
    await placement(belt),
    await placement(fan),
  ]);
  assert.equal(both.status, 409);
  assert.equal(errorOf(both.data), "recovery_taken");
  assert.deepEqual(await placed(belt), ["planned", null]);
  assert.deepEqual(await placed(fan), ["planned", null]);
});

it("offers late work no slot and refuses one sent anyway", async () => {
  const belt = await makeJob("Belt B-1");
  clock = new Date("2026-12-17T12:00:00.000Z");
  assert.equal(outcomeOf(await planFor(), belt), "late");
  const late = await confirm("Planner", [await placement(belt, "2026-12-18")]);
  assert.equal(late.status, 409);
  assert.deepEqual(await placed(belt), ["planned", null]);
});

it("sees an ordinary placement that takes the slot while it waits", async () => {
  const belt = await makeJob("Belt B-1");
  const fan = await makeJob("Fan F-2");
  const rows = [await placement(belt)];
  const result = await whileOpen(
    async (tx) => {
      const saved = await applyWorkOrderUpdate(tx, person("Planner"), fan, {
        crew_id: crew,
        scheduled_day: WED,
        scheduled_shift_id: shift,
      });
      assert.ok(!("error" in saved));
      const moved = await applyWorkOrderCommand(
        tx,
        person("Planner"),
        fan,
        { kind: "schedule", from: "planned" },
        site,
      );
      assert.ok(!("error" in moved));
    },
    async () => {
      const waiting = confirm("Planner", rows);
      await untilWaiting();
      return { waiting };
    },
  );
  const refused = await result.waiting;
  assert.equal(refused.status, 409);
  assert.equal(errorOf(refused.data), "recovery_taken");
  assert.deepEqual(await placed(belt), ["planned", null]);
  assert.deepEqual(await placed(fan), ["scheduled", WED]);
});

it("lets one of two confirms have the last open hours", async () => {
  const belt = await makeJob("Belt B-1");
  const fan = await makeJob("Fan F-2");
  const [one, two] = [await placement(belt), await placement(fan)];
  const answers = await Promise.all([
    confirm("Planner", [one]),
    confirm("Planner", [two]),
  ]);
  assert.deepEqual(answers.map((a) => a.status).sort(), [200, 409]);
  const statuses = [(await placed(belt))[0], (await placed(fan))[0]];
  assert.deepEqual(statuses.sort(), ["planned", "scheduled"]);
});

it("suggests around work placed by hand on the same report, and moves none of it", async () => {
  const belt = await makeJob("Belt B-1");
  const fan = await makeJob("Fan F-2");
  const first = (await planFor()).jobs.find((j) => j.work_order_id === belt);
  assert.ok(first?.outcome.kind === "slot");
  const { day } = first.outcome;
  const suggested = await placement(belt, day);

  const change = byHand(day);
  const saved = await confirmByHand(await reviewByHand(fan, change), change);
  assert.deepEqual(saved, { status: 200, data: { saved: 1 } });

  const taken = await confirm("Planner", [suggested]);
  assert.equal(taken.status, 409);
  assert.equal(errorOf(taken.data), "recovery_taken");
  assert.deepEqual(await placed(belt), ["planned", null]);

  const fresh = await planFor();
  assert.equal(outcomeOf(fresh, fan), undefined);
  const next = fresh.jobs.find((j) => j.work_order_id === belt)?.outcome;
  assert.ok(next?.kind === "slot");
  assert.notEqual(next.day, day);
  const done = await confirm("Planner", [await placement(belt, next.day)]);
  assert.equal(done.status, 200);
  assert.deepEqual(await placed(belt), ["scheduled", next.day]);
  assert.deepEqual(await placed(fan), ["scheduled", day]);

  const list = parsePmRecoveryAnswer(
    await api("Planner", "GET", recoveryPath()),
  );
  assert.deepEqual(
    list.rows.map((row) => row.work_order.id).sort(),
    [belt, fan].sort(),
  );
});

it("refuses a change by hand reviewed before the suggestion was applied", async () => {
  const belt = await makeJob("Belt B-1");
  const change = byHand("2026-12-17");
  const seen = await reviewByHand(belt, change);
  assert.equal((await confirm("Planner", [await placement(belt)])).status, 200);
  const stale = await confirmByHand(seen, change);
  assert.equal(stale.status, 409);
  assert.equal(errorOf(stale.data), "recovery_changed");
  assert.deepEqual(await placed(belt), ["scheduled", WED]);
});

it("asks why in a locked week, records it on each change and keeps the lock and baseline", async () => {
  const belt = await makeJob("Belt B-1", 2);
  const fan = await makeJob("Fan F-2", 2);
  const pump = await makeJob("Pump P-3", 2);
  assert.deepEqual((await planFor()).locked_weeks, []);
  assert.equal((await confirm("Planner", [await placement(belt)])).status, 200);
  await lockWeek();
  const { week, baseline } = await weekAt();
  assert.equal(week?.locked, true);
  assert.deepEqual(
    baseline?.entries.map((entry) => entry.work_order_id),
    [belt],
  );
  assert.deepEqual((await planFor()).locked_weeks, [WEEK]);

  const rows = [await placement(fan), await placement(pump)];
  for (const reason of [undefined, null, "   "])
    assert.deepEqual(await confirm("Planner", rows, reason), {
      status: 409,
      data: { error: "reason_required" },
    });
  assert.equal((await confirm("Planner", rows, "x".repeat(501))).status, 400);
  assert.deepEqual(await placed(fan), ["planned", null]);
  assert.deepEqual(await placed(pump), ["planned", null]);
  assert.deepEqual(await changesAt(), []);

  const done = await confirm("Planner", rows, "  Crew A has open hours ");
  assert.equal(done.status, 200, JSON.stringify(done.data));
  assert.deepEqual(
    await changesAt(),
    [
      [fan, null, WED, "Crew A has open hours"],
      [pump, null, WED, "Crew A has open hours"],
    ].sort(),
  );
  const after = await weekAt();
  assert.deepEqual(after.week, week);
  assert.deepEqual(after.baseline, baseline);
});

it("writes nothing when the week is locked while the confirm waits", async () => {
  const belt = await makeJob("Belt B-1");
  const rows = [await placement(belt)];
  assert.deepEqual((await planFor()).locked_weeks, []);
  const result = await whileOpen(
    async (tx) => {
      await tx.client.query(
        "SELECT pg_advisory_xact_lock(hum_planner_week_key($1, $2))",
        [site, WEEK],
      );
      const made = await tx.client.query<{ id: string }>(
        `INSERT INTO planner_week_baseline (site_id, week_start)
         VALUES ($1, $2) RETURNING id`,
        [site, WEEK],
      );
      await createRecord(tx, "planner_week", {
        site_id: site,
        week_start: WEEK,
        locked: true,
        baseline_id: made.rows[0]?.id,
      });
    },
    async () => {
      const waiting = confirm("Planner", rows, null);
      await untilWaiting();
      return { waiting };
    },
  );
  assert.deepEqual(await result.waiting, {
    status: 409,
    data: { error: "reason_required" },
  });
  assert.deepEqual(await placed(belt), ["planned", null]);
  assert.equal((await orderAt(belt)).version, rows[0]?.version);
  const { week, changes } = await weekAt();
  assert.equal(week?.locked, true);
  assert.deepEqual(changes, []);
});

it("takes no reason in place of the right to plan or an open slot", async () => {
  const belt = await makeJob("Belt B-1");
  const fan = await makeJob("Fan F-2");
  const rows = [await placement(belt)];
  assert.equal((await confirm("Planner", [await placement(fan)])).status, 200);
  await lockWeek();
  const why = "Belt is squealing";
  assert.equal((await confirm("Manager", rows, why)).status, 403);
  const full = await confirm("Planner", rows, why);
  assert.equal(full.status, 409);
  assert.equal(errorOf(full.data), "recovery_taken");
  assert.deepEqual(await placed(belt), ["planned", null]);
  assert.deepEqual(await placed(fan), ["scheduled", WED]);
  assert.deepEqual(await changesAt(), []);
});

it("asks why when work leaves another locked week, and records none for an unlocked one", async () => {
  const next = "2026-12-21";
  const belt = await makeJob("Belt B-1", 2);
  const fan = await makeJob("Fan F-2", 2);
  await api("Planner", "PATCH", `/api/work-orders/${belt}`, {
    crew_id: crew,
    scheduled_day: next,
    scheduled_shift_id: shift,
  });
  await lockWeek(next);
  assert.deepEqual((await planFor()).locked_weeks, [next]);
  const rows = [await placement(belt), await placement(fan)];
  assert.equal(
    errorOf((await confirm("Planner", rows)).data),
    "reason_required",
  );
  assert.deepEqual(await placed(belt), ["planned", next]);
  assert.deepEqual(await placed(fan), ["planned", null]);

  const why = "Due before the shutdown";
  assert.equal((await confirm("Planner", rows, why)).status, 200);
  assert.deepEqual(await changesAt(next), [[belt, next, WED, why]]);
  assert.deepEqual(await changesAt(), []);
});

it("shows no review by hand to a Planner made Manager while it waits", async () => {
  const belt = await makeJob("Belt B-1");
  const change = byHand(WED);
  const seen = await reviewByHand(belt, change);
  await api("Planner", "PATCH", `/api/work-orders/${belt}`, {
    estimated_hours: 4,
  });
  const result = await whileOpen(
    async (tx) => {
      await tx.client.query(
        "SELECT pg_advisory_xact_lock(hum_planner_week_key($1, $2))",
        [site, WEEK],
      );
    },
    async () => {
      const waiting = confirmByHand(seen, change);
      await untilWaiting();
      await withActor(h.appPool, h.admin, (tx) =>
        tx.client.query(
          "UPDATE site_member SET roles = '{Manager}' WHERE site_id = $1 AND person_id = $2",
          [site, person("Planner")],
        ),
      );
      return { waiting };
    },
  );
  assert.deepEqual(await result.waiting, {
    status: 403,
    data: { error: "role_refused" },
  });
});

it("rechecks rights after it waits: a Planner made Manager writes nothing", async () => {
  const belt = await makeJob("Belt B-1");
  const rows = [await placement(belt)];
  const result = await whileOpen(
    async (tx) => {
      await tx.client.query(
        "SELECT pg_advisory_xact_lock(hum_planner_week_key($1, $2))",
        [site, WEEK],
      );
    },
    async () => {
      const waiting = confirm("Planner", rows);
      await untilWaiting();
      await withActor(h.appPool, h.admin, (tx) =>
        tx.client.query(
          "UPDATE site_member SET roles = '{Manager}' WHERE site_id = $1 AND person_id = $2",
          [site, person("Planner")],
        ),
      );
      return { waiting };
    },
  );
  assert.equal((await result.waiting).status, 403);
  const { rows: left } = await h.pool.query(
    "SELECT status, scheduled_day FROM work_order WHERE id = $1",
    [belt],
  );
  assert.deepEqual(left, [{ status: "planned", scheduled_day: null }]);
});
