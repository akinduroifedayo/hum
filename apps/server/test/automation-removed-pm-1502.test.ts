import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import type { AutomationRuleInput, RuleEventKind } from "@hum/session";
import type { TakeAction } from "../src/automation-engine.ts";
import { raiseWorkOrder } from "../src/automation-raise.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { runPmSweep } from "../src/pms.ts";
import { automationPlant } from "./automation-plant.ts";
import { csv, idIn, importRunner, upload } from "./import-runner.ts";
import {
  noCloseOutRequired,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

/**
 * PMs an import's undo removes from an asset that stays (#1484, #1502). Their
 * changes and recorded cycles are about the PM, so once it is gone no rule may
 * act on them. Every PM, edit and undo here goes through the real routes.
 */

let h: SyncHarness;
let clock = new Date();
before(async () => {
  h = await startSyncHarness({ now: () => clock.getTime() });
});
after(() => h?.close());

const PM_EVENTS = [
  "pm_created",
  "pm_changed",
  "pm_cycle_outcome_recorded",
] as const satisfies readonly RuleEventKind[];
type PmEvent = (typeof PM_EVENTS)[number];

const DAY = 86_400_000;

/** One PM on the pump, first due in ten days, too far off to have work yet. */
const plans = (title: string) =>
  upload(
    csv("plans.csv", [
      ["ID", "Title", "Asset", "Every", "Due"],
      [
        "P1",
        title,
        "Feed pump",
        "7",
        new Date(clock.getTime() + 10 * DAY).toISOString().slice(0, 10),
      ],
    ]),
    {
      kind: "pm",
      heads: {
        Title: "title",
        Asset: "asset",
        Every: "interval_days",
        Due: "first_due",
      },
    },
  );

let plants = 0;
/** A plant whose pump was never imported, with one rule on each PM event. */
async function plant() {
  const at = await automationPlant(h, `Example Spring Works ${++plants}`);
  await noCloseOutRequired(h.appPool, at.site);
  const imports = importRunner(h, (await h.signIn(h.admin)).token, at.site);
  const rule = (event: PmEvent): AutomationRuleInput => ({
    name: `On ${event}`,
    event,
    conditions: [],
    actions: [
      {
        kind: "raise_work_order",
        title: "Check the spring",
        work_type: "corrective",
        urgency: "normal",
      },
      { kind: "notify", people: [at.tech], roles: [], crews: [] },
    ],
  });
  for (const event of PM_EVENTS)
    await at.addOn(at.planner, at.site, rule(event));

  const path = (pm: string) => `/api/sites/${at.site}/pms/${pm}`;
  const send = async (method: string, to: string, body?: unknown) => {
    const answer = await at.call(at.planner, method, to, body);
    assert.ok(answer.status < 300, `${to} ${answer.text}`);
    return answer.json();
  };
  const retitle = async (pm: string, title: string) => {
    const { version } = (await at.read(at.planner, path(pm))).pm;
    await send("PATCH", path(pm), { version, title });
  };
  /** Switched on, then off before its first cycle was due. The scheduler records the two it then misses. */
  const onAndOff = async (pm: string) => {
    await send("POST", `${path(pm)}/switch-on`);
    await send("POST", `${path(pm)}/switch-off`, { reason: "Line is down" });
    const now = clock;
    try {
      clock = new Date(now.getTime() + 18 * DAY);
      await runPmSweep(h.appPool, clock);
    } finally {
      clock = now;
    }
    const { rows } = await h.pool.query(
      "SELECT outcome FROM pm_cycle_outcome WHERE pm_id = $1",
      [pm],
    );
    assert.deepEqual(
      rows.map(({ outcome }) => outcome),
      ["switched_off", "switched_off"],
    );
  };
  /** The PM's events of these kinds, oldest first, as the database keeps them. */
  const eventsOf = async (pm: string, ...kinds: PmEvent[]) => {
    const { rows } = await h.pool.query<{ id: string; record_table: string }>(
      `SELECT id, record_table FROM hum_event
       WHERE site_id = $1 AND record_id = $2 AND kind = ANY ($3) ORDER BY created_at, id`,
      [at.site, pm, kinds],
    );
    // Each names the PM itself: a cycle's own row is only in what it changed.
    for (const { record_table } of rows) assert.equal(record_table, "pm");
    assert.ok(rows.length > 0, `no ${kinds}`);
    return rows.map(({ id }) => id);
  };
  const matches = async (event: PmEvent) => {
    const seen = await at.service.preview(at.planner, at.site, rule(event));
    assert.ok("matches" in seen, JSON.stringify(seen));
    return seen.matches.map(({ event_id }) => event_id).sort();
  };
  /** What rules made here, once everyone who should be told has been. */
  const made = async () => {
    await dispatchEvents(h.appPool, { enqueuePush: h.push.enqueue });
    const { rows } = await h.pool.query(
      `SELECT (SELECT count(*)::int FROM automation_rule_run WHERE site_id = $1) AS runs,
              (SELECT count(*)::int FROM work_order
               WHERE site_id = $1 AND created_by = 'system:automation') AS orders,
              (SELECT count(*)::int FROM hum_event
               WHERE site_id = $1 AND kind = 'automation_rule_notice') AS notices,
              (SELECT count(*)::int FROM notification WHERE site_id = $1) AS told`,
      [at.site],
    );
    return rows[0];
  };
  const waiting = async (ids: string[]) =>
    (
      await h.pool.query(
        `SELECT 1 FROM hum_event_read WHERE event_id = ANY ($1::uuid[])
           AND reader = 'automation_rules' AND read_at IS NULL`,
        [ids],
      )
    ).rowCount;
  const isGone = async (pm: string) =>
    assert.equal((await at.call(at.planner, "GET", path(pm))).status, 404);
  return {
    ...at,
    imports,
    retitle,
    onAndOff,
    eventsOf,
    matches,
    made,
    waiting,
    isGone,
  };
}
type Plant = Awaited<ReturnType<typeof plant>>;

const NOTHING = { runs: 0, orders: 0, notices: 0, told: 0 };

/** Every row the PM's story is kept in, which an undo and a rule leave as they are. */
const historyOf = async (pm: string) =>
  (
    await h.pool.query(
      `SELECT 'audit' AS kept, to_jsonb(a) AS row FROM audit_entry a WHERE a.record_id = $1
       UNION ALL SELECT 'event', to_jsonb(e) - 'dispatched_at' FROM hum_event e WHERE e.record_id = $1
       UNION ALL SELECT 'cycle', to_jsonb(o) FROM pm_cycle_outcome o WHERE o.pm_id = $1
       UNION ALL SELECT 'run', to_jsonb(r) FROM automation_rule_run r WHERE r.record_id = $1`,
      [pm],
    )
  ).rows.map((row) => JSON.stringify(row));
const stillHolds = async (pm: string, before: string[]) => {
  const now = new Set(await historyOf(pm));
  assert.deepEqual(
    before.filter((row) => !now.has(row)),
    [],
  );
};

/** Waits until `n` connections are held up by a lock. */
const locksHeld = async (n: number) => {
  for (const end = Date.now() + 10_000; Date.now() < end; await delay(20)) {
    const { rowCount } = await h.pool.query(
      `SELECT 1 FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if ((rowCount ?? 0) >= n) return;
  }
  assert.fail(`${n} never waited`);
};
const deadlocks = async () =>
  Number(
    (
      await h.pool.query(
        "SELECT pg_stat_force_next_flush(), deadlocks FROM pg_stat_database WHERE datname = current_database()",
      )
    ).rows[0].deadlocks,
  );

/** An imported PM with a change and, switched on and off, its cycles. */
async function importedPm(at: Plant) {
  const batch = await at.imports.load(plans("Grease the spring"));
  const pm = idIn(batch, "P1");
  await at.retitle(pm, "Grease the main spring");
  await at.onAndOff(pm);
  const changes = await at.eventsOf(pm, "pm_changed");
  const cycles = await at.eventsOf(pm, "pm_cycle_outcome_recorded");
  return { batch, pm, changes, cycles, events: [...changes, ...cycles] };
}

test("a change and a cycle of a PM the undo removed start no rule, and the preview leaves them out", async () => {
  const at = await plant();
  const { batch, pm, changes, cycles, events } = await importedPm(at);
  assert.deepEqual(await at.matches("pm_changed"), changes.toSorted());
  assert.deepEqual(
    await at.matches("pm_cycle_outcome_recorded"),
    cycles.toSorted(),
  );
  const before = await historyOf(pm);

  await at.imports.undo(batch.id);
  await at.isGone(pm);
  for (const event of PM_EVENTS) assert.deepEqual(await at.matches(event), []);
  assert.equal(await at.deliver(events), events.length);
  assert.equal(await at.waiting(events), 0);
  assert.deepEqual(await at.made(), NOTHING);
  await stillHolds(pm, before);
});

test("a PM made by hand and then removed starts no rule on its creation either", async () => {
  const at = await plant();
  const pm = await at.make(
    "pm",
    {
      site_id: at.site,
      asset_id: at.pump,
      title: "Grease the spring",
      interval_days: 60,
      lead_days: 4,
      start_on: "2099-01-01",
    },
    at.planner,
  );
  const events = await at.eventsOf(pm, "pm_created");
  assert.deepEqual(await at.matches("pm_created"), events);
  await at.remove("pm", pm);
  assert.deepEqual(await at.matches("pm_created"), []);
  await at.deliver(events);
  assert.equal(await at.waiting(events), 0);
  assert.deepEqual(await at.made(), NOTHING);
});

test("what a rule did before the undo stays, and isn't done or told again after it", async () => {
  const at = await plant();
  const { batch, pm, events } = await importedPm(at);
  await at.deliver(events);
  const did = await at.made();
  assert.equal(did.runs, events.length);
  assert.ok(did.orders > 0 && did.told > 0, JSON.stringify(did));
  const before = await historyOf(pm);
  await at.imports.undo(batch.id);
  await at.isGone(pm);
  await at.deliver(events);
  await at.deliver(events);
  assert.deepEqual(await at.made(), did);
  await stillHolds(pm, before);
});

/** A person's undo, as the page sends it: its plan is read before the race. */
async function readyUndo(at: Plant, batch: string) {
  const look = await at.imports.look(batch);
  assert.ok(look.state === "ready", JSON.stringify(look));
  return async () => (await at.imports.undoWith(batch, look.digest)).status;
}

/**
 * Starts `run` while `undo` is under way: it holds its PMs and has still to
 * lock the site's places. Both have ended on return.
 */
async function duringUndo<T>(
  at: Plant,
  undo: () => Promise<number>,
  run: () => Promise<T>,
): Promise<T> {
  const holder = await h.pool.connect();
  try {
    await holder.query("BEGIN");
    await holder.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('location:' || $1::text, 0))",
      [at.site],
    );
    const undoing = undo();
    await locksHeld(1);
    const running = run();
    await locksHeld(2);
    await holder.query("COMMIT");
    assert.equal(await undoing, 200);
    return await running;
  } finally {
    await holder.query("ROLLBACK");
    holder.release();
  }
}

test("a refreshed PM someone then edited, which the undo leaves, still starts its rules, once", async () => {
  const at = await plant();
  const first = await at.imports.load(plans("Grease the spring"));
  const pm = idIn(first, "P1");
  const file = plans("Oil the spring");
  const second = await at.imports.load({
    ...file,
    sources: file.sources.map((s) => ({
      ...s,
      continues: first.id,
      continues_file: file.file_name,
    })),
  });
  assert.equal(second.counts.refreshed, 1, JSON.stringify(second.outcomes));
  await at.retitle(pm, "Oil the main spring");
  await at.onAndOff(pm);
  const changes = await at.eventsOf(pm, "pm_changed");
  const cycles = await at.eventsOf(pm, "pm_cycle_outcome_recorded");
  const undo = await readyUndo(at, second.id);
  const before = await deadlocks();
  // The run comes while the undo holds the PM, and goes on once it lets go.
  const running = await duringUndo(at, undo, () => at.deliver(changes));
  assert.equal(running, changes.length);
  const { refreshes } = await at.imports.report(second.id);
  assert.deepEqual(
    refreshes?.edited.map(({ id }) => id),
    [pm],
  );
  assert.equal(
    (await at.read(at.planner, `/api/sites/${at.site}/pms/${pm}`)).pm.title,
    "Oil the main spring",
  );
  assert.deepEqual(await at.matches("pm_changed"), changes.toSorted());
  assert.deepEqual(
    await at.matches("pm_cycle_outcome_recorded"),
    cycles.toSorted(),
  );
  await at.deliver(cycles);
  const did = await at.made();
  const events = [...changes, ...cycles];
  assert.equal(did.runs, events.length);
  assert.equal(did.notices, events.length);
  assert.equal(did.orders, 2);
  await at.deliver(events);
  assert.deepEqual(await at.made(), did);
  assert.equal(await deadlocks(), before);
});

const raise: TakeAction = (tx, run, action) => {
  assert.ok(action.kind === "raise_work_order");
  return raiseWorkOrder(tx, run, action);
};

test("an undo that comes during a run waits for it, then removes the PM and keeps what the rule did", async () => {
  const at = await plant();
  const { batch, pm, events } = await importedPm(at);
  const [first = "", ...rest] = events;
  const undo = await readyUndo(at, batch.id);
  const before = await deadlocks();
  let undoing: Promise<number> | undefined;
  let over = false;
  await at.deliver([first], async (tx, run, action) => {
    if (action.kind !== "raise_work_order") return null;
    if (!undoing) {
      undoing = undo().finally(() => {
        over = true;
      });
      await locksHeld(1);
    }
    assert.equal(over, false);
    // The work it raises takes more locks, with the undo already waiting.
    return raise(tx, run, action);
  });
  assert.equal(await undoing, 200);
  await at.isGone(pm);
  const did = await at.made();
  assert.deepEqual([did.runs, did.orders], [1, 1]);
  // Neither the change that ran nor those still waiting start anything now.
  await at.deliver([first, ...rest]);
  assert.deepEqual(await at.made(), did);
  assert.equal(await deadlocks(), before);
});

test("a run that comes during an undo waits for it, then does nothing", async (t) => {
  const errors = t.mock.method(console, "error", () => {});
  const at = await plant();
  const { batch, pm, events } = await importedPm(at);
  const undo = await readyUndo(at, batch.id);
  const before = await deadlocks();
  const read = await duringUndo(at, undo, () => at.deliver(events));
  assert.equal(read, events.length);
  await at.isGone(pm);
  assert.equal(await at.waiting(events), 0);
  assert.deepEqual(await at.made(), NOTHING);
  assert.equal(errors.mock.callCount(), 0);
  assert.equal(await deadlocks(), before);
});

test("a run and the scheduler or a person's edit of the same PM never hold each other up", async () => {
  const at = await plant();
  const batch = await at.imports.load(plans("Grease the spring"));
  const pm = idIn(batch, "P1");
  await at.retitle(pm, "Grease the main spring");
  const path = `/api/sites/${at.site}/pms/${pm}`;
  const on = await at.call(at.planner, "POST", `${path}/switch-on`);
  assert.equal(on.status, 200, on.text);
  const changes = await at.eventsOf(pm, "pm_changed");
  const last = changes.at(-1) ?? assert.fail();
  const before = await deadlocks();
  const now = clock;
  try {
    clock = new Date(now.getTime() + 12 * DAY);
    // The scheduler opens the PM's work while the run holds the PM.
    let swept = 0;
    await at.deliver([last], async (tx, run, action) => {
      if (action.kind !== "raise_work_order") return null;
      swept = await runPmSweep(h.appPool, clock);
      await at.retitle(pm, "Grease both springs");
      return raise(tx, run, action);
    });
    assert.ok(swept > 0);
    assert.equal((await at.made()).orders, 1);
  } finally {
    clock = now;
  }
  // The other way round: a step on the PM is under way when the run starts.
  const step = await h.pool.connect();
  try {
    await step.query("BEGIN");
    await step.query("SELECT 1 FROM pm WHERE id = $1 FOR NO KEY UPDATE", [pm]);
    const next = (await at.eventsOf(pm, "pm_changed")).at(-1);
    assert.ok(next && next !== last);
    assert.equal(await at.deliver([next]), 1);
    assert.equal(await at.waiting([next]), 0);
    await step.query("COMMIT");
  } finally {
    step.release();
  }
  assert.equal((await at.made()).runs, 2);
  assert.equal(await deadlocks(), before);
});
