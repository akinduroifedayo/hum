import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { type Locale, pseudo } from "@hum/i18n";
import { forReader } from "@hum/i18n/server";
import {
  type AuditEntryView,
  auditDisplayFields,
  type ChecklistFinding,
  dayIn,
} from "@hum/session";
import type { Change, Receipt } from "@hum/sync";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import { csv, importRunner, onlyId, upload } from "./import-runner.ts";
import {
  type Device,
  noCloseOutRequired,
  noonZone,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// Findings stay visible after an inspection is finished (#1701, Hum M6.5).
// Sample: Sample Works, Line 3. The Technician walks a route offline: the
// pump's guard fails its step and its discharge pressure reads above the
// limit; the fan is fine.

let h: SyncHarness;
let site: string;
let otherSite: string;
let skew = 0;
let lines = 0;
const people = new Map<string, { id: string; token: string }>();
const now = () => Date.now() + skew;
// A PM schedules by its site's own day, so the site keeps one day for the whole run.
const ZONE = noonZone();

// biome-ignore lint/suspicious/noExplicitAny: the helper exercises several HTTP response shapes
type Answer = Record<string, any>;

const person = (who: string) => people.get(who)?.id as string;

async function raw(who: string, method: string, path: string, body?: unknown) {
  const res = await h.app.request(path, {
    method,
    headers: {
      ...h.bearer(people.get(who)?.token ?? ""),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as Answer };
}

async function api(
  who: string,
  method: string,
  path: string,
  body?: unknown,
  status = 200,
): Promise<Answer> {
  const res = await raw(who, method, path, body);
  assert.equal(
    res.status,
    status,
    `${method} ${path}: ${JSON.stringify(res.body)}`,
  );
  return res.body;
}

async function member(name: string, roles: string[], at = site) {
  const id = await h.person(name);
  await withActor(h.appPool, h.admin, (tx) =>
    createRecord(tx, "site_member", { site_id: at, person_id: id, roles }),
  );
  people.set(name, { id, token: (await h.signIn(id)).token });
  return id;
}

async function push(
  device: { person_id: string; device_id: string },
  change: Partial<Change> &
    Pick<Change, "table" | "record_id" | "op" | "fields">,
): Promise<Receipt> {
  const [receipt] = await h.sync.push({ ...device, client: "phone" }, [
    {
      change_id: randomUUID(),
      site_id: site,
      base: {},
      made_at: new Date().toISOString(),
      made_offline: true,
      ...change,
    } as Change,
  ]);
  assert.ok(receipt);
  return receipt;
}

const phoneOf = async (who: string) => {
  const { person_id, device_id } = await h.signIn(person(who));
  return { person_id, device_id };
};

const move = (who: string, order: string, kind: string, from: string) =>
  api(who, "POST", `/api/work-orders/${order}/${kind}`, { from });

const checklist = (order: string, who = "Viewer") =>
  api(who, "GET", `/api/work-orders/${order}/checklist`);

const findings = async (order: string): Promise<ChecklistFinding[]> =>
  (await checklist(order)).findings;

const answer = (who: string, order: string, result: string, body: Answer) =>
  raw(
    who,
    "POST",
    `/api/work-orders/${order}/checklist/findings/${result}/responses`,
    { id: randomUUID(), ...body },
  );

const check = (title: string) => ({
  section: "",
  kind: "pass_fail",
  title,
  required: true,
  reading_min: null,
  reading_max: null,
  reading_unit: null,
});
const pressure = {
  ...check("Discharge pressure"),
  kind: "reading",
  reading_min: 2,
  reading_max: 6,
  reading_unit: "bar",
};

/** A route on its own line, started with the Technician leading. */
async function walk() {
  const name = `Line ${++lines}`;
  const { line, pump, fan } = await withActor(
    h.appPool,
    h.admin,
    async (tx) => {
      const line = await createRecord(tx, "location", { site_id: site, name });
      const at = { site_id: site, location_id: line.id };
      return {
        line: line.id,
        pump: (await createRecord(tx, "asset", { ...at, name: `${name} pump` }))
          .id,
        fan: (await createRecord(tx, "asset", { ...at, name: `${name} fan` }))
          .id,
      };
    },
  );
  const { pm } = await api(
    "Planner",
    "POST",
    `/api/sites/${site}/routes`,
    {
      location_id: line,
      title: `${name} weekly round`,
      interval_days: 7,
      start_on: dayIn(ZONE, new Date(now() - 7 * 86_400_000)),
      lead_days: 4,
      checkpoints: [
        {
          asset_id: pump,
          checklist: [check("Guard in place"), pressure],
        },
        { asset_id: fan, checklist: [check("Belt in place")] },
      ],
    },
    201,
  );
  const order = (
    await api("Viewer", "GET", `/api/sites/${site}/routes/${pm.id}`)
  ).open_work_order.id as string;
  await api("Planner", "PATCH", `/api/work-orders/${order}`, {
    lead_id: person("Technician"),
    assignee_ids: [],
  });
  await move("Planner", order, "plan", "approved");
  await readyToSchedule(h.appPool, person("Planner"), order);
  await move("Planner", order, "schedule", "planned");
  await move("Technician", order, "start", "scheduled");
  const shown = await checklist(order);
  const stepOf = (title: string) =>
    shown.steps.find((s: Answer) => s.title === title).id as string;
  return {
    order,
    route: pm.id as string,
    line,
    pump,
    stops: shown.checkpoints.map((c: Answer) => c.id) as string[],
    guard: stepOf("Guard in place"),
    pressure: stepOf("Discharge pressure"),
    belt: stepOf("Belt in place"),
  };
}
type Walk = Awaited<ReturnType<typeof walk>>;

/** Walks the route on a phone with no signal, up to Complete. */
function walkOn(phone: Device, w: Walk) {
  const made = (table: string, fields: Answer) =>
    phone.store.create(table, site, { work_order_id: w.order, ...fields })
      .record_id;
  const at = new Date().toISOString();
  const guard = made("checklist_result", {
    step_id: w.guard,
    outcome: "fail",
    recorded_at: at,
  });
  const high = made("checklist_result", {
    step_id: w.pressure,
    reading: 7.4,
    recorded_at: at,
  });
  made("checklist_result", {
    step_id: w.belt,
    outcome: "pass",
    recorded_at: at,
  });
  for (const checkpoint_id of w.stops)
    made("checkpoint_result", {
      checkpoint_id,
      status: "done",
      recorded_at: at,
    });
  made("checklist_signoff", { signed_at: at });
  phone.store.command("work_order", w.order, {
    kind: "complete",
    from: "in_progress",
  });
  return { guard, high };
}

/** A finished walk with both findings recorded online. */
async function walked() {
  const w = await walk();
  const phone = await phoneOf("Technician");
  const ids = { guard: randomUUID(), high: randomUUID() };
  const send = async (table: string, record_id: string, fields: Answer) => {
    const receipt = await push(phone, {
      table,
      record_id,
      op: "create",
      fields: { work_order_id: w.order, ...fields },
    });
    assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));
  };
  await send("checklist_result", ids.guard, {
    step_id: w.guard,
    outcome: "fail",
  });
  await send("checklist_result", ids.high, {
    step_id: w.pressure,
    reading: 7.4,
  });
  await send("checklist_result", randomUUID(), {
    step_id: w.belt,
    outcome: "pass",
  });
  for (const checkpoint_id of w.stops)
    await send("checkpoint_result", randomUUID(), {
      checkpoint_id,
      status: "done",
    });
  await send("checklist_signoff", randomUUID(), {});
  await move("Technician", w.order, "complete", "in_progress");
  return { ...w, ...ids, guardStep: w.guard, highStep: w.pressure };
}

const jobBody = (w: { line: string }, title: string, more: Answer = {}) => ({
  asset_id: null,
  location_id: w.line,
  title,
  work_type: "corrective",
  sub_type_id: null,
  description: null,
  estimated_hours: null,
  urgency: "normal",
  ...more,
});

const raise = (who: string, w: { line: string }, title: string, more = {}) =>
  raw(who, "POST", `/api/sites/${site}/work-orders`, jobBody(w, title, more));

async function repair(w: { line: string }, lead?: string) {
  const made = await raise("Planner", w, "Repack pump gland");
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const id = made.body.work_order.id as string;
  if (lead)
    await api("Planner", "PATCH", `/api/work-orders/${id}`, {
      lead_id: person(lead),
      assignee_ids: [],
    });
  return id;
}

const cancel = (id: string) =>
  api("Planner", "POST", `/api/work-orders/${id}/cancel`, {
    from: "approved",
    reason: "Raised twice",
  });

/** Everything the walk recorded, and the credit it earned. */
async function recorded(w: { order: string; route: string }) {
  const one = async (sql: string, id = w.order) =>
    (await h.pool.query(sql, [id])).rows;
  return {
    results: await one(
      "SELECT * FROM checklist_result WHERE work_order_id = $1 ORDER BY id",
    ),
    stops: await one(
      "SELECT * FROM checkpoint_result WHERE work_order_id = $1 ORDER BY id",
    ),
    signoffs: await one(
      "SELECT * FROM checklist_signoff WHERE work_order_id = $1",
    ),
    credit: await one(
      "SELECT * FROM pm_cycle_outcome WHERE pm_id = $1 ORDER BY id",
      w.route,
    ),
    status: await one(
      "SELECT status, status_since, version FROM work_order WHERE id = $1",
    ),
  };
}

const byStep = (all: ChecklistFinding[], step: string) => {
  const one = all.find((f) => f.step_id === step);
  assert.ok(one, "the step has a finding");
  return one;
};

before(async () => {
  h = await startSyncHarness({ now });
  site = (await h.createSite("Sample Works", [], [], ZONE)).id;
  otherSite = (await h.createSite("Sample Mill", [])).id;
  await noCloseOutRequired(h.appPool, site);
  await noCloseOutRequired(h.appPool, otherSite);
  for (const role of ["Planner", "Supervisor", "Technician", "Viewer"])
    await member(role, [role]);
  await member("Other tech", ["Technician"]);
});
after(() => h?.close());

describe("a route finished with no signal (#1701)", () => {
  it("keeps both findings, takes a repair and a reason, and leaves the inspection and its credit as they were", async () => {
    const w = await walk();
    const phone = await h.device(
      person("Technician"),
      `walk-${w.order}`,
      undefined,
      undefined,
      () => true,
    );
    await phone.engine.pull();
    const made = walkOn(phone, w);
    await phone.engine.syncUntilDrained();
    await phone.engine.syncUntilDrained();
    assert.deepEqual(phone.store.notApplied(), []);

    const before = await recorded(w);
    assert.equal(before.status[0]?.status, "complete");
    assert.equal(before.results.length, 3);
    assert.equal(before.credit.length, 1, "the route's cycle is credited once");
    const found = await findings(w.order);
    assert.deepEqual(
      found.map((f) => [f.id, f.kind, f.status, f.open, f.responsible_id]),
      [
        [made.guard, "failed_step", "needs_action", true, null],
        [made.high, "reading", "needs_action", true, null],
      ],
    );

    // Back out of signal: both are answered on the phone.
    const job = await repair(w, "Other tech");
    await phone.engine.pull();
    const at = new Date().toISOString();
    phone.store.create("checklist_finding_response", site, {
      work_order_id: w.order,
      result_id: made.high,
      kind: "link",
      linked_work_order_id: job,
      decided_at: at,
    });
    phone.store.create("checklist_finding_response", site, {
      work_order_id: w.order,
      result_id: made.guard,
      kind: "no_action",
      reason: "Guard was off for cleaning and is back on",
      decided_at: at,
    });
    await phone.engine.syncUntilDrained();
    await phone.engine.syncUntilDrained();
    assert.deepEqual(phone.store.notApplied(), []);

    const answered = await findings(w.order);
    const high = byStep(answered, w.pressure);
    assert.deepEqual(
      [high.status, high.open, high.work_order_id, high.responsible_id],
      ["linked", true, job, person("Other tech")],
      "a linked reading is still tracked",
    );
    const guard = byStep(answered, w.guard);
    assert.deepEqual(
      [guard.status, guard.open, guard.decision?.reason],
      ["no_action", false, "Guard was off for cleaning and is back on"],
    );
    assert.equal(guard.decision?.decided_by, person("Technician"));
    assert.deepEqual(await recorded(w), before);
    const kept = await h.pool.query(
      "SELECT made_offline FROM checklist_finding_response WHERE work_order_id = $1",
      [w.order],
    );
    assert.deepEqual(kept.rows, [
      { made_offline: true },
      { made_offline: true },
    ]);
    // The person's other phone gets both answers.
    const second = await h.device(person("Technician"), `second-${w.order}`);
    await second.engine.pull();
    assert.equal(second.store.records("checklist_finding_response").length, 2);
  });

  it("lands a response once when its reply is lost and the phone sends it again", async () => {
    const w = await walked();
    const phone = await phoneOf("Technician");
    const change = {
      change_id: randomUUID(),
      table: "checklist_finding_response",
      record_id: randomUUID(),
      op: "create" as const,
      fields: {
        work_order_id: w.order,
        result_id: w.high,
        kind: "link",
        linked_work_order_id: await repair(w),
      },
    };
    assert.equal((await push(phone, change)).outcome, "applied");
    assert.equal((await push(phone, change)).outcome, "applied");
    const again = await push(phone, { ...change, change_id: randomUUID() });
    assert.equal(again.outcome, "applied", JSON.stringify(again));
    const { rows } = await h.pool.query(
      "SELECT id FROM checklist_finding_response WHERE work_order_id = $1",
      [w.order],
    );
    assert.deepEqual(rows, [{ id: change.record_id }]);
  });

  it("keeps the first of two phones' answers and tells the second", async () => {
    const w = await walked();
    const link = (work: string) => ({
      table: "checklist_finding_response",
      record_id: randomUUID(),
      op: "create" as const,
      fields: {
        work_order_id: w.order,
        result_id: w.high,
        kind: "link",
        linked_work_order_id: work,
      },
    });
    const [one, two] = [await repair(w), await repair(w)];
    assert.equal(
      (await push(await phoneOf("Technician"), link(one))).outcome,
      "applied",
    );
    const late = await push(await phoneOf("Planner"), link(two));
    assert.deepEqual(
      late.outcome === "refused" && [late.reason, late.detail],
      ["invalid", "checklist_finding_linked"],
      JSON.stringify(late),
    );
    assert.equal(
      byStep(await findings(w.order), w.highStep).work_order_id,
      one,
    );
  });
});

describe("answering a finding (#1701)", () => {
  it("works from the API after the inspection is Closed, and reuses the link on a retry", async () => {
    const w = await walked();
    await move("Supervisor", w.order, "close", "complete");
    const before = await recorded(w);
    const job = await repair(w);
    const id = randomUUID();
    const link = { id, kind: "link", linked_work_order_id: job };
    const first = await answer("Technician", w.order, w.high, link);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(byStep(first.body.findings, w.highStep).status, "linked");
    for (const [who, body] of [
      ["Technician", link],
      ["Technician", { ...link, id: randomUUID() }],
      ["Planner", { ...link, id: randomUUID() }],
    ] as const)
      assert.equal((await answer(who, w.order, w.high, body)).status, 201);
    const { rows } = await h.pool.query(
      "SELECT id FROM checklist_finding_response WHERE work_order_id = $1",
      [w.order],
    );
    assert.deepEqual(rows, [{ id }]);
    const other = await answer("Planner", w.order, w.high, {
      kind: "link",
      linked_work_order_id: await repair(w),
    });
    assert.deepEqual(
      [other.status, other.body.error],
      [409, "checklist_finding_linked"],
    );
    const taken = await answer("Technician", w.order, w.high, {
      ...link,
      linked_work_order_id: await repair(w),
    });
    assert.deepEqual([taken.status, taken.body.error], [409, "id_taken"]);
    assert.deepEqual(await recorded(w), before);
  });

  it("raises one job from a step, however many people press at once, and links no other", async () => {
    const w = await walked();
    const more = { follow_up_of: w.order, follow_up_step_id: w.highStep };
    const sent = await Promise.all(
      ["Technician", "Planner", "Technician"].map((who) =>
        raise(who, w, "Failed: Discharge pressure", more),
      ),
    );
    assert.deepEqual(sent.map((s) => s.status).sort(), [201, 409, 409]);
    for (const s of sent.filter((s) => s.status === 409))
      assert.equal(s.body.error, "checklist_finding_linked");
    const job = sent.find((s) => s.status === 201)?.body.work_order.id;
    const high = byStep(await findings(w.order), w.highStep);
    assert.deepEqual(
      [high.status, high.open, high.work_order_id],
      ["linked", true, job],
    );
    const offline = await push(await phoneOf("Technician"), {
      table: "work_order",
      record_id: randomUUID(),
      op: "create",
      fields: jobBody(w, "Failed: Discharge pressure", more),
    });
    assert.equal(
      offline.outcome === "refused" && offline.detail,
      "checklist_finding_linked",
      JSON.stringify(offline),
    );
    // A follow-up and a link sent together also leave one.
    const both = await Promise.all([
      raise("Technician", w, "Failed: Guard in place", {
        follow_up_of: w.order,
        follow_up_step_id: w.guardStep,
      }),
      answer("Planner", w.order, w.guard, {
        kind: "link",
        linked_work_order_id: await repair(w),
      }),
    ]);
    assert.deepEqual(both.map((s) => s.status).sort(), [201, 409]);
  });

  it("needs action again when the linked work is cancelled, and stays tracked when a reading's work is done", async () => {
    const w = await walked();
    const [one, two] = [await repair(w), await repair(w, "Technician")];
    const link = (work: string) =>
      answer("Planner", w.order, w.high, {
        kind: "link",
        linked_work_order_id: work,
      });
    assert.equal((await link(one)).status, 201);
    await cancel(one);
    const again = byStep(await findings(w.order), w.highStep);
    assert.deepEqual(
      [again.status, again.work_order_id, again.responsible_id],
      ["needs_action", null, null],
    );
    assert.equal(
      (await link(one)).body.error,
      "checklist_finding_work_missing",
    );
    assert.equal((await link(two)).status, 201);
    await move("Planner", two, "plan", "approved");
    await readyToSchedule(h.appPool, person("Planner"), two);
    await move("Planner", two, "schedule", "planned");
    await move("Technician", two, "start", "scheduled");
    await move("Technician", two, "complete", "in_progress");
    const done = byStep(await findings(w.order), w.highStep);
    assert.deepEqual([done.status, done.open], ["work_done", true]);
  });

  it("takes a reason once, on a failed step only, and nothing overrides it", async () => {
    const w = await walked();
    const none = (result: string, reason: unknown = "Cleaned and refitted") =>
      answer("Technician", w.order, result, { kind: "no_action", reason });
    const reading = await none(w.high);
    assert.deepEqual(
      [reading.status, reading.body.error],
      [409, "checklist_finding_needs_recheck"],
    );
    assert.equal((await none(w.guard, "  ")).status, 400);
    assert.equal((await none(w.guard, undefined)).status, 201);
    assert.equal((await none(w.guard)).body.error, "checklist_finding_decided");
    const link = { kind: "link", linked_work_order_id: await repair(w) };
    const more = { follow_up_of: w.order, follow_up_step_id: w.guardStep };
    for (const res of [
      await answer("Planner", w.order, w.guard, link),
      await raise("Planner", w, "Refit guard", more),
      await raise("Technician", w, "Refit guard", more),
    ])
      assert.deepEqual(
        [res.status, res.body],
        [409, { error: "checklist_finding_decided" }],
      );
    // A phone hears the same, and again when the reply was lost.
    const phone = await phoneOf("Technician");
    for (const change of [
      {
        table: "checklist_finding_response",
        fields: { work_order_id: w.order, result_id: w.guard, ...link },
      },
      { table: "work_order", fields: jobBody(w, "Refit guard", more) },
    ]) {
      const sent = {
        change_id: randomUUID(),
        record_id: randomUUID(),
        op: "create" as const,
        ...change,
      };
      for (const replayed of [undefined, true])
        assert.deepEqual(await push(phone, sent), {
          change_id: sent.change_id,
          outcome: "refused",
          reason: "invalid",
          detail: "checklist_finding_decided",
          ...(replayed && { replayed }),
        });
    }
    const guard = byStep(await findings(w.order), w.guardStep);
    assert.deepEqual(
      [guard.status, guard.decision?.reason, guard.work_order_id],
      ["no_action", "Cleaned and refitted", null],
    );
    assert.deepEqual(
      (
        await h.pool.query(
          "SELECT id FROM work_order WHERE follow_up_step_id = $1",
          [w.guardStep],
        )
      ).rows,
      [],
    );
  });

  it("lets exactly the first of two answers win when both wait at once, in either order", async () => {
    type W = Awaited<ReturnType<typeof walked>>;
    const kinds = {
      reason: (w: W) =>
        answer("Technician", w.order, w.guard, {
          kind: "no_action",
          reason: "Cleaned and refitted",
        }),
      link: async (w: W, work: string) =>
        answer("Planner", w.order, w.guard, {
          kind: "link",
          linked_work_order_id: work,
        }),
      followUp: (w: W) =>
        raise("Planner", w, "Refit guard", {
          follow_up_of: w.order,
          follow_up_step_id: w.guardStep,
        }),
      phoneFollowUp: async (w: W) => {
        const receipt = await push(await phoneOf("Technician"), {
          table: "work_order",
          record_id: randomUUID(),
          op: "create",
          fields: jobBody(w, "Refit guard", {
            follow_up_of: w.order,
            follow_up_step_id: w.guardStep,
          }),
        });
        return receipt.outcome === "refused"
          ? { status: 409, body: { error: receipt.detail } }
          : { status: 201, body: {} };
      },
    };
    const waiting = async () =>
      (
        await h.pool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'`,
          [],
        )
      ).rows[0]?.n ?? 0;
    for (const [first, second] of [
      ["reason", "link"],
      ["link", "reason"],
      ["reason", "followUp"],
      ["followUp", "reason"],
      ["reason", "phoneFollowUp"],
      ["phoneFollowUp", "reason"],
      ["reason", "reason"],
    ] as const) {
      const w = await walked();
      const work = await repair(w);
      // Both are sent, and both wait for the inspection, before either goes on.
      const gate = await h.pool.connect();
      const sent = [];
      try {
        await gate.query("BEGIN");
        await gate.query("SELECT 1 FROM work_order WHERE id = $1 FOR UPDATE", [
          w.order,
        ]);
        for (const [i, kind] of [first, second].entries()) {
          sent.push(kinds[kind](w, work));
          const until = Date.now() + 10_000;
          while ((await waiting()) <= i) {
            assert.ok(Date.now() < until, `${kind} waits its turn`);
            await new Promise((done) => setTimeout(done, 10));
          }
        }
      } finally {
        await gate.query("COMMIT");
        gate.release();
      }
      const [one, two] = await Promise.all(sent);
      const said = `${first} then ${second}`;
      assert.equal(one?.status, 201, said);
      assert.deepEqual(
        [two?.status, two?.body.error],
        [
          409,
          first === "reason"
            ? "checklist_finding_decided"
            : "checklist_finding_linked",
        ],
        said,
      );
      const guard = byStep(await findings(w.order), w.guardStep);
      assert.equal(
        guard.status,
        first === "reason" ? "no_action" : "linked",
        said,
      );
    }
  });

  it("follows the finding's status once a reason no longer stands", async () => {
    const w = await walked();
    const none = () =>
      answer("Technician", w.order, w.guard, {
        kind: "no_action",
        reason: "Cleaned and refitted",
      });
    assert.equal((await none()).status, 201);
    // A later link superseded the reason, and then its work was cancelled.
    const later = await repair(w);
    const client = await h.pool.connect();
    try {
      await client.query("SELECT set_config('hum.actor', $1, false)", [
        person("Planner"),
      ]);
      await client.query("SET session_replication_role = replica");
      await client.query(
        `INSERT INTO checklist_finding_response (site_id, work_order_id, result_id,
           step_id, kind, linked_work_order_id, decided_at)
         VALUES ($1, $2, $3, $4, 'link', $5, now())`,
        [site, w.order, w.guard, w.guardStep, later],
      );
    } finally {
      await client.query("RESET session_replication_role; RESET hum.actor");
      client.release();
    }
    await cancel(later);
    assert.equal(
      byStep(await findings(w.order), w.guardStep).status,
      "needs_action",
    );
    const raised = await raise("Technician", w, "Refit guard", {
      follow_up_of: w.order,
      follow_up_step_id: w.guardStep,
    });
    assert.equal(raised.status, 201, JSON.stringify(raised.body));
    await cancel(raised.body.work_order.id);
    assert.equal((await none()).status, 201);
  });

  it("orders a reason and what came after it by more than the millisecond, as the database does", async () => {
    const day = "2026-12-29 12:01:00";
    for (const [name, reason, later, after, stands] of [
      ["a later link", `${day}.123456Z`, "link", `${day}.123789Z`, false],
      [
        "a link at one instant",
        `${day}.123456Z`,
        "link",
        `${day}.123456Z`,
        false,
      ],
      [
        "a later follow-up",
        `${day}.123456Z`,
        "raised",
        `${day}.123789Z`,
        false,
      ],
      [
        "an earlier follow-up",
        `${day}.123789Z`,
        "raised",
        `${day}.123456Z`,
        true,
      ],
    ] as const) {
      const w = await walked();
      const job = await repair(w);
      const client = await h.pool.connect();
      try {
        await client.query("SELECT set_config('hum.actor', $1, false)", [
          person("Planner"),
        ]);
        await client.query("SET session_replication_role = replica");
        const add = (at: string, link: string | null) =>
          client.query(
            `INSERT INTO checklist_finding_response (site_id, work_order_id, result_id,
               step_id, kind, linked_work_order_id, reason, decided_at, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, now(), $8)`,
            [
              site,
              w.order,
              w.guard,
              w.guardStep,
              link ? "link" : "no_action",
              link,
              link ? null : "Cleaned and refitted",
              at,
            ],
          );
        await add(reason, null);
        if (later === "link") await add(after, job);
        else
          await client.query(
            `UPDATE work_order SET follow_up_of = $2, follow_up_step_id = $3, created_at = $4
             WHERE id = $1`,
            [job, w.order, w.guardStep, after],
          );
      } finally {
        await client.query("RESET session_replication_role; RESET hum.actor");
        client.release();
      }
      await cancel(job);
      assert.equal(
        byStep(await findings(w.order), w.guardStep).status,
        stands ? "no_action" : "needs_action",
        name,
      );
      // What Hum shows is what it accepts.
      const raised = await raise("Technician", w, "Refit guard", {
        follow_up_of: w.order,
        follow_up_step_id: w.guardStep,
      });
      assert.equal(raised.status, stands ? 409 : 201, name);
    }
  });

  it("tells a Planner of another site nothing about the step", async () => {
    const w = await walked();
    await member("Other planner", ["Planner"], otherSite);
    await answer("Technician", w.order, w.guard, {
      kind: "no_action",
      reason: "Cleaned and refitted",
    });
    const place = await withActor(h.appPool, h.admin, (tx) =>
      createRecord(tx, "location", { site_id: otherSite, name: "Mill yard" }),
    );
    const asked = async (step: string) => {
      const res = await raw(
        "Other planner",
        "POST",
        `/api/sites/${otherSite}/work-orders`,
        jobBody({ line: place.id as string }, "Refit guard", {
          follow_up_of: w.order,
          follow_up_step_id: step,
        }),
      );
      return [res.status, res.body];
    };
    const said = await asked(w.guardStep);
    assert.deepEqual(said, await asked(w.highStep), "as for an unanswered one");
    assert.doesNotMatch(JSON.stringify(said), /finding|Cleaned/);
  });

  it("names the answer that stands by its own id, so its sender knows it", async () => {
    const w = await walked();
    const [link, none] = [randomUUID(), randomUUID()];
    await answer("Planner", w.order, w.high, {
      id: link,
      kind: "link",
      linked_work_order_id: await repair(w),
    });
    await answer("Technician", w.order, w.guard, {
      id: none,
      kind: "no_action",
      reason: "Cleaned and refitted",
    });
    const all = await findings(w.order);
    assert.equal(byStep(all, w.highStep).answer_id, link);
    assert.equal(byStep(all, w.guardStep).answer_id, none);
    const other = await walked();
    await raise("Planner", other, "Refit guard", {
      follow_up_of: other.order,
      follow_up_step_id: other.guardStep,
    });
    assert.equal(
      byStep(await findings(other.order), other.guardStep).answer_id,
      null,
    );
  });

  it("links open or Complete work, and a link stands once that work is Closed", async () => {
    const w = await walked();
    const done = await repair(w, "Technician");
    const link = (result: string) =>
      answer("Planner", w.order, result, {
        kind: "link",
        linked_work_order_id: done,
      });
    await move("Planner", done, "plan", "approved");
    await readyToSchedule(h.appPool, person("Planner"), done);
    await move("Planner", done, "schedule", "planned");
    await move("Technician", done, "start", "scheduled");
    await move("Technician", done, "complete", "in_progress");
    assert.equal((await link(w.high)).status, 201);
    await move("Supervisor", done, "close", "complete");
    const high = byStep(await findings(w.order), w.highStep);
    assert.deepEqual([high.status, high.work_order_id], ["work_done", done]);
    const late = await link(w.guard);
    assert.deepEqual(
      [late.status, late.body.error],
      [409, "checklist_finding_work_missing"],
    );
  });

  it("refuses a result that found nothing, another order's result, and work it can't be linked to", async () => {
    const [w, other] = [await walked(), await walked()];
    const job = await repair(w);
    const link = (result: string, work: string) =>
      answer("Planner", w.order, result, {
        kind: "link",
        linked_work_order_id: work,
      });
    const passed = (await checklist(w.order)).results.find(
      (r: Answer) => r.value.outcome === "pass",
    ).id;
    for (const result of [passed, other.high, randomUUID()])
      assert.equal(
        (await link(result, job)).body.error,
        "checklist_finding_invalid",
      );
    const away = await withActor(h.appPool, h.admin, async (tx) => {
      const place = await createRecord(tx, "location", {
        site_id: otherSite,
        name: "Mill floor",
      });
      return createRecord(tx, "work_order", {
        site_id: otherSite,
        location_id: place.id,
        title: "Mill job",
        work_type: "corrective",
        status: "approved",
        urgency: "normal",
        priority: 3,
        target_from: new Date().toISOString(),
        finish_by: new Date(Date.now() + 14_400_000).toISOString(),
      });
    });
    for (const work of [w.order, away.id, randomUUID()])
      assert.equal(
        (await link(w.high, work)).body.error,
        "checklist_finding_work_missing",
        work,
      );
    assert.equal(
      byStep(await findings(w.order), w.highStep).status,
      "needs_action",
    );
  });
});

describe("who may answer a finding (#1701)", () => {
  it("is a Planner or someone doing the inspection, and nobody without the site", async () => {
    const w = await walked();
    const away = await member("Mill tech", ["Technician"], otherSite);
    assert.ok(away);
    const body = {
      kind: "link",
      linked_work_order_id: await repair(w),
    };
    const refused = async (who: string) => {
      const res = await answer(who, w.order, w.high, body);
      return [res.status, res.body.error];
    };
    assert.deepEqual(await refused("Viewer"), [403, "role_refused"]);
    assert.deepEqual(await refused("Other tech"), [
      403,
      "work_order_not_assigned",
    ]);
    assert.deepEqual(await refused("Mill tech"), [404, "not_found"]);
    const outside = await raw(
      "Mill tech",
      "GET",
      `/api/work-orders/${w.order}/checklist`,
    );
    assert.equal(outside.status, 404);
    const viaPhone = await push(await phoneOf("Other tech"), {
      table: "checklist_finding_response",
      record_id: randomUUID(),
      op: "create",
      fields: { work_order_id: w.order, result_id: w.high, ...body },
    });
    assert.equal(viaPhone.outcome, "refused");
    assert.equal((await answer("Planner", w.order, w.high, body)).status, 201);
  });

  it("refuses a phone whose role was taken away before it reached Hum", async () => {
    const w = await walked();
    const id = await member(`Leaver ${lines}`, ["Planner"]);
    const { device_id } = await h.signIn(id);
    await withActor(h.appPool, h.admin, async (tx) => {
      const { rows } = await tx.client.query<{ id: string }>(
        "SELECT id FROM site_member WHERE person_id = $1",
        [id],
      );
      await updateRecord(tx, "site_member", rows[0]?.id as string, {
        roles: ["Viewer"],
      });
    });
    const receipt = await push(
      { person_id: id, device_id },
      {
        table: "checklist_finding_response",
        record_id: randomUUID(),
        op: "create",
        fields: {
          work_order_id: w.order,
          result_id: w.guard,
          kind: "no_action",
          reason: "Looks fine",
        },
      },
    );
    assert.equal(
      receipt.outcome === "refused" && receipt.reason,
      "not_allowed",
      JSON.stringify(receipt),
    );
    assert.equal(byStep(await findings(w.order), w.guardStep).decision, null);
  });

  it("holds an answer made before the author's access ended, and files it without reopening the inspection", async () => {
    const w = await walked();
    await move("Supervisor", w.order, "close", "complete");
    const before = await recorded(w);
    const {
      rows: [author],
    } = await h.pool.query<{ access_generation: number }>(
      "SELECT access_generation FROM person WHERE id = $1",
      [person("Technician")],
    );
    const id = randomUUID();
    const held = await push(await phoneOf("Technician"), {
      table: "checklist_finding_response",
      record_id: id,
      op: "create",
      fields: {
        work_order_id: w.order,
        result_id: w.guard,
        kind: "no_action",
        reason: "Guard is back on",
      },
      access: (author?.access_generation ?? 0) + 1,
    });
    assert.equal(held.outcome, "late", JSON.stringify(held));
    assert.equal(byStep(await findings(w.order), w.guardStep).decision, null);
    const { rows } = await h.pool.query<{ id: string; late_reason: string }>(
      "SELECT id, late_reason FROM sync_conflict WHERE record_id = $1",
      [id],
    );
    assert.equal(rows[0]?.late_reason, "access_ended");
    const accepted = await push(await phoneOf("Supervisor"), {
      table: "sync_conflict",
      record_id: rows[0]?.id as string,
      op: "command",
      fields: { kind: "accept", seen: 0 },
    });
    assert.equal(accepted.outcome, "applied", JSON.stringify(accepted));
    skew += REVIEW_UNDO_GRACE_MS + 1;
    await h.sync.finalizeDue();
    const guard = byStep(await findings(w.order), w.guardStep);
    assert.equal(guard.status, "no_action");
    assert.equal(guard.decision?.decided_by, person("Technician"));
    assert.deepEqual(await recorded(w), before);
  });
});

describe("the record of an answer (#1701)", () => {
  it("is on the audit trail under its author, and can't be changed or removed", async () => {
    const w = await walked();
    const id = randomUUID();
    const reason = "Cleaned and refitted";
    const made = await answer("Technician", w.order, w.guard, {
      id,
      kind: "no_action",
      reason,
    });
    assert.equal(made.status, 201);
    const { rows } = await h.pool.query(
      `SELECT created_by, action, after_value ->> 'reason' AS reason FROM audit_entry
       WHERE table_name = 'checklist_finding_response' AND record_id = $1`,
      [id],
    );
    assert.deepEqual(rows, [
      { created_by: person("Technician"), action: "create", reason },
    ]);
    const filter = new URLSearchParams({
      table: "work_order",
      record: w.order,
    });
    const { entries } = await api(
      "Viewer",
      "GET",
      `/api/sites/${site}/audit?${filter}`,
    );
    const shown = entries.find(
      (e: Answer) => e.action === "Finding needs no action",
    );
    assert.ok(shown, "the inspection's history shows the decision");
    assert.deepEqual(
      ["Step", "Why no action is needed"].map(
        (name) => shown.fields.find((f: Answer) => f.name === name)?.after,
      ),
      ["Guard in place", reason],
    );
    for (const sql of [
      "UPDATE checklist_finding_response SET reason = 'Other' WHERE id = $1",
      "DELETE FROM checklist_finding_response WHERE id = $1",
    ])
      await assert.rejects(h.pool.query(sql, [id]));
  });
});

describe("what a reader sees of an answer in history (#1701)", () => {
  type Shown = [name: string, before: string | null, after: string | null];
  /** The inspection's entries as the web and the phone read them, by action. */
  const history = async (who: string, order: string, locale: Locale = "en") =>
    forReader(locale, async () => {
      const filter = new URLSearchParams({
        table: "work_order",
        record: order,
      });
      const { entries } = await api(
        who,
        "GET",
        `/api/sites/${site}/audit?${filter}`,
      );
      return (entries as AuditEntryView[])
        .filter((e) => e.table === "checklist_finding_response")
        .map((e) => ({
          sent: JSON.stringify(e),
          shown: auditDisplayFields(e).map(
            (f): Shown => [f.name, f.before, f.after],
          ),
        }));
    });
  const answered = async (work?: string) => {
    const w = await walked();
    const job = work ?? (await repair(w));
    for (const [result, body] of [
      [w.guard, { kind: "no_action", reason: "Cleaned and refitted" }],
      [w.high, { kind: "link", linked_work_order_id: job }],
    ] as const)
      assert.equal(
        (await answer("Planner", w.order, result, body)).status,
        201,
      );
    return { ...w, job, repair: `${await codeOf(job)} Repack pump gland` };
  };

  it("is the step with its reason, or the step with the linked work order, in every language", async () => {
    const w = await answered();
    for (const [locale, name] of [
      ["en", (words: string) => words],
      ["pseudo", pseudo],
    ] as const)
      for (const who of ["Viewer", "Technician"])
        assert.deepEqual(
          (await history(who, w.order, locale)).map((e) => e.shown),
          [
            [
              [name("Step"), null, "Discharge pressure"],
              [name("Linked work order"), null, w.repair],
            ],
            [
              [name("Step"), null, "Guard in place"],
              [name("Why no action is needed"), null, "Cleaned and refitted"],
            ],
          ],
          `${who}, ${locale}`,
        );
  });

  /** The link keeps its step, and says nothing of its work order; the reason beside it stays. */
  const linkIsHidden = async (order: string, secrets: readonly string[]) => {
    const entries = await history("Viewer", order);
    assert.deepEqual(
      entries.map((e) => e.shown),
      [
        [
          ["Step", null, "Discharge pressure"],
          ["Linked work order", null, "Not available"],
        ],
        [
          ["Step", null, "Guard in place"],
          ["Why no action is needed", null, "Cleaned and refitted"],
        ],
      ],
    );
    for (const secret of secrets)
      assert.ok(!entries[0]?.sent.includes(secret), `${secret} is never sent`);
  };
  const codeOf = async (id: string) =>
    (await h.pool.query("SELECT code FROM work_order WHERE id = $1", [id]))
      .rows[0].code as string;

  it("never names a work order at another site, or shows the id of one that is gone", async () => {
    const w = await answered();
    await member("Far planner", ["Planner"], otherSite);
    const mill = await withActor(h.appPool, h.admin, (tx) =>
      createRecord(tx, "location", { site_id: otherSite, name: "Mill floor" }),
    );
    const elsewhere = await api(
      "Far planner",
      "POST",
      `/api/sites/${otherSite}/work-orders`,
      jobBody({ line: mill.id }, "Private mill repair"),
      201,
    );
    const far = elsewhere.work_order.id as string;
    // Hum refuses such a link, so the stored entry is pointed at one directly.
    for (const [id, ...words] of [
      [far, await codeOf(far), "Private mill repair"],
      [randomUUID(), w.repair],
    ] as const) {
      const client = await h.pool.connect();
      try {
        await client.query(
          "BEGIN; SET LOCAL session_replication_role = replica",
        );
        const { rowCount } = await client.query(
          `UPDATE audit_entry
           SET after_value = jsonb_set(after_value, '{linked_work_order_id}', to_jsonb($2::text))
           WHERE table_name = 'checklist_finding_response'
             AND after_value ->> 'work_order_id' = $1
             AND after_value ->> 'kind' = 'link'`,
          [w.order, id],
        );
        assert.equal(rowCount, 1);
        await client.query("COMMIT");
      } finally {
        client.release();
      }
      await linkIsHidden(w.order, [id, ...words]);
    }
    const outside = await raw(
      "Far planner",
      "GET",
      `/api/sites/${site}/audit?table=work_order&record=${w.order}`,
    );
    assert.ok([403, 404].includes(outside.status), String(outside.status));
  });

  it("hides an imported repair once it is cancelled and its import undone", async () => {
    await member("Importer", ["Admin"]);
    const imports = importRunner(
      h,
      people.get("Importer")?.token as string,
      site,
    );
    const work = upload(
      csv("work.csv", [
        ["ID", "Title", "Asset"],
        ["X1", "Imported repair", "A1"],
      ]),
      {
        kind: "work_order",
        heads: { Title: "name", Asset: "asset" },
      },
    );
    const report = await imports.load(
      upload(
        csv("places.csv", [
          ["ID", "Name"],
          ["L1", "Import bay"],
        ]),
        {
          kind: "location",
          heads: { Name: "name" },
        },
      ),
      upload(
        csv("machines.csv", [
          ["ID", "Name", "At"],
          ["A1", "Imported mill", "L1"],
        ]),
        {
          kind: "asset",
          heads: { Name: "name", At: "location" },
        },
      ),
      {
        ...work,
        sources: work.sources.map((source) => ({
          ...source,
          mappings: source.mappings.map((mapping) => ({
            ...mapping,
            blanks: {
              status: "approved",
              priority: "normal",
              work_type: "corrective",
            },
          })),
        })),
      },
    );
    const job = onlyId(report, "work_order");
    const w = await answered(job);
    const code = await codeOf(job);
    assert.deepEqual((await history("Viewer", w.order))[0]?.shown, [
      ["Step", null, "Discharge pressure"],
      ["Linked work order", null, `${code} Imported repair`],
    ]);

    await cancel(job);
    await imports.undo(report.id);
    const gone = await raw("Viewer", "GET", `/api/work-orders/${job}`);
    assert.equal(gone.status, 404, JSON.stringify(gone.body));
    await linkIsHidden(w.order, [job, code, "Imported repair"]);
  });
});

describe("an answer that waited on a phone (#1701)", () => {
  it("never replaces the reason that came first, tells its author, and stands when the chosen job is cancelled", async () => {
    const w = await walked();
    const job = await repair(w);
    const phone = await h.device(person("Technician"), "Waiting phone");
    await phone.engine.syncUntilDrained();
    // Chosen with no signal, before the other person's reason.
    phone.store.create("checklist_finding_response", site, {
      work_order_id: w.order,
      result_id: w.guard,
      kind: "link",
      linked_work_order_id: job,
    });
    assert.equal(
      (
        await answer("Other tech", w.order, w.guard, {
          kind: "no_action",
          reason: "Guard was refitted",
        })
      ).status,
      403,
      "someone off the job may not answer",
    );
    assert.equal(
      (
        await answer("Planner", w.order, w.guard, {
          kind: "no_action",
          reason: "Guard was refitted",
        })
      ).status,
      201,
    );
    await phone.engine.syncUntilDrained();
    const stands = async () => {
      const guard = byStep(await findings(w.order), w.guardStep);
      return [guard.status, guard.decision?.reason, guard.work_order_id];
    };
    const kept = ["no_action", "Guard was refitted", null];
    assert.deepEqual(await stands(), kept);
    const refused = phone.store.notApplied();
    assert.deepEqual(
      refused.map((r) => [r.change.table, r.reason, r.detail]),
      [["checklist_finding_response", "invalid", "checklist_finding_decided"]],
    );
    // The phone shows the reason that stands, with its own link under review.
    assert.deepEqual(
      phone.store
        .records("checklist_finding_response")
        .filter((r) => r.data.result_id === w.guard && r.version > 0)
        .map((r) => r.data.reason),
      ["Guard was refitted"],
    );
    await cancel(job);
    await phone.engine.syncUntilDrained();
    assert.deepEqual(await stands(), kept);
    assert.equal(phone.store.notApplied().length, 1);
  });
});
