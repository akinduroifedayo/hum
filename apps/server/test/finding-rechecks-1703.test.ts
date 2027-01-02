import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AuditEntryView,
  auditDisplayFields,
  type ChecklistFinding,
  dayIn,
  microseconds,
  recheckReview,
  recheckWords,
} from "@hum/session";
import type { Change, Receipt } from "@hum/sync";
import {
  checklistOf,
  stepAnswers,
} from "../../mobile/src/work-orders/checklist.ts";
import { workOrdersOf } from "../../mobile/src/work-orders/store.ts";
import { parseConflictsView } from "../../web/src/conflicts-view.ts";
import { comparisonOf, reviewQueueOf } from "../../web/src/review-model.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import { csv, importRunner, onlyId, upload } from "./import-runner.ts";
import {
  callHeaders,
  closeOutRuleAt,
  noCloseOutRequired,
  noonZone,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// An abnormal reading stays open after its repair, until a person records a
// normal one or waives that (#1703, Hum M6.5). Sample: Sample Works. A PM
// inspection on a pump finds its guard off and its discharge pressure at 7.4
// bar, over the limit of 6. Technician does the inspection and the repair.

let h: SyncHarness;
let site: string;
let otherSite: string;
let skew = 0;
let lines = 0;
// A PM schedules by its site's own day, so the site keeps one day for the whole run.
const ZONE = noonZone();
const people = new Map<string, { id: string; token: string }>();

// biome-ignore lint/suspicious/noExplicitAny: the helper exercises several HTTP response shapes
type Answer = Record<string, any>;

const person = (who: string) => people.get(who)?.id as string;

async function raw(
  who: string,
  method: string,
  path: string,
  body?: unknown,
  headers = h.bearer(people.get(who)?.token ?? ""),
) {
  const res = await h.app.request(path, {
    method,
    headers: callHeaders(headers),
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

async function changeRoles(id: string, roles: string[]) {
  await withActor(h.appPool, h.admin, async (tx) => {
    const { rows } = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_member WHERE person_id = $1",
      [id],
    );
    await updateRecord(tx, "site_member", rows[0]?.id as string, { roles });
  });
}

const phoneOf = async (who: string) => {
  const { person_id, device_id } = await h.signIn(person(who));
  return { person_id, device_id };
};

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

const pushRecheck = async (who: string, w: Walk, more: Answer, extra = {}) =>
  push(await phoneOf(who), {
    table: "checklist_finding_recheck",
    record_id: randomUUID(),
    op: "create",
    fields: { work_order_id: w.order, result_id: w.high, ...more },
    ...extra,
  });

const move = (who: string, order: string, kind: string, from: string) =>
  api(who, "POST", `/api/work-orders/${order}/${kind}`, { from });

const recheck = (who: string, w: Walk, body: Answer, result = w.high) =>
  raw(
    who,
    "POST",
    `/api/work-orders/${w.order}/checklist/findings/${result}/rechecks`,
    { id: randomUUID(), ...body },
  );

async function recorded(who: string, w: Walk, body: Answer) {
  const res = await recheck(who, w, body);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body;
}

const reading = (value: number, recorded_at?: string) => ({
  kind: "reading",
  reading: value,
  ...(recorded_at && { recorded_at }),
});
const waiver = (reason: string) => ({ kind: "waiver", reason });

const link = async (w: Walk, job: string, result = w.high) => {
  const res = await raw(
    "Planner",
    "POST",
    `/api/work-orders/${w.order}/checklist/findings/${result}/responses`,
    { id: randomUUID(), kind: "link", linked_work_order_id: job },
  );
  assert.equal(res.status, 201, JSON.stringify(res.body));
};

const findings = async (w: Walk): Promise<ChecklistFinding[]> =>
  (await api("Viewer", "GET", `/api/work-orders/${w.order}/checklist`))
    .findings;

/** The abnormal reading's finding. What the database says of it must agree. */
async function high(w: Walk) {
  const found = (await findings(w)).filter((f) => f.step_id === w.pressure);
  assert.equal(found.length, 1, "one finding, however often it is read");
  const one = found[0] as ChecklistFinding;
  const { rows } = await h.pool.query(
    "SELECT hum_checklist_finding_settled_by($1) AS id",
    [w.pressure],
  );
  assert.equal(rows[0]?.id, one.settled_by, "as the database settles it");
  assert.equal(one.id, w.high);
  return one;
}
const state = async (w: Walk) => {
  const { status, open } = await high(w);
  return [status, open];
};

/** This moment, told apart from what comes before and after it. */
async function stamp() {
  await new Promise((done) => setTimeout(done, 5));
  const at = new Date().toISOString();
  await new Promise((done) => setTimeout(done, 5));
  return at;
}

const step = (title: string, more: Answer = {}) => ({
  section: "",
  kind: "pass_fail",
  title,
  required: true,
  reading_min: null,
  reading_max: null,
  reading_unit: null,
  ...more,
});

/** A Complete route walk with a failed guard and an abnormal pressure, which `high` adds to. */
async function walked(high: { made_at?: string; recorded_at?: string } = {}) {
  const name = `Line ${++lines}`;
  const { line, pump } = await withActor(h.appPool, h.admin, async (tx) => {
    const line = await createRecord(tx, "location", { site_id: site, name });
    const pump = await createRecord(tx, "asset", {
      site_id: site,
      location_id: line.id,
      name: `${name} pump`,
    });
    return { line: line.id, pump: pump.id };
  });
  const { pm } = await api(
    "Planner",
    "POST",
    `/api/sites/${site}/routes`,
    {
      location_id: line,
      title: `${name} weekly round`,
      interval_days: 7,
      start_on: dayIn(ZONE, new Date(Date.now() - 7 * 86_400_000)),
      lead_days: 4,
      checkpoints: [
        {
          asset_id: pump,
          checklist: [
            step("Guard in place"),
            step("Discharge pressure", {
              kind: "reading",
              reading_min: 2,
              reading_max: 6,
              reading_unit: "bar",
            }),
          ],
        },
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
  const shown = await api(
    "Viewer",
    "GET",
    `/api/work-orders/${order}/checklist`,
  );
  const stepOf = (title: string) =>
    shown.steps.find((s: Answer) => s.title === title).id as string;
  const w = {
    order,
    route: pm.id as string,
    pumpName: `${name} pump`,
    line,
    guard: randomUUID() as string,
    high: randomUUID() as string,
    guardStep: stepOf("Guard in place"),
    pressure: stepOf("Discharge pressure"),
  };
  const phone = await phoneOf("Technician");
  for (const [table, record_id, fields] of [
    ["checklist_result", w.guard, { step_id: w.guardStep, outcome: "fail" }],
    ["checklist_result", w.high, { step_id: w.pressure, reading: 7.4 }],
    [
      "checkpoint_result",
      randomUUID(),
      { checkpoint_id: shown.checkpoints[0].id, status: "done" },
    ],
    ["checklist_signoff", randomUUID(), {}],
  ] as [string, string, Answer][]) {
    const receipt = await push(phone, {
      table,
      record_id,
      op: "create",
      fields: {
        work_order_id: order,
        ...fields,
        ...(record_id === w.high &&
          high.recorded_at && { recorded_at: high.recorded_at }),
      },
      ...(record_id === w.high && high.made_at && { made_at: high.made_at }),
    });
    assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));
  }
  await move("Technician", order, "complete", "in_progress");
  return w;
}
type Walk = Awaited<ReturnType<typeof walked>>;

/** A repair linked to the abnormal reading, started by its lead. */
async function repairing(w: Walk, more: Answer = {}, linked = true) {
  const { work_order } = await api(
    "Planner",
    "POST",
    `/api/sites/${site}/work-orders`,
    {
      asset_id: null,
      location_id: w.line,
      title: "Reseat relief valve",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
      ...more,
    },
    201,
  );
  const job = work_order.id as string;
  await api("Planner", "PATCH", `/api/work-orders/${job}`, {
    lead_id: person("Repair tech"),
    assignee_ids: [],
  });
  if (linked && !more.follow_up_step_id) await link(w, job);
  await move("Planner", job, "plan", "approved");
  await readyToSchedule(h.appPool, person("Planner"), job);
  await move("Planner", job, "schedule", "planned");
  await move("Repair tech", job, "start", "scheduled");
  return job;
}

async function repaired(w: Walk) {
  const job = await repairing(w);
  await move("Repair tech", job, "complete", "in_progress");
  return job;
}

/** Everything the inspection recorded, and the PM credit it earned. */
async function kept(w: Walk) {
  const rows = async (sql: string, id = w.order) =>
    (await h.pool.query(sql, [id])).rows;
  return [
    await rows(
      "SELECT * FROM checklist_result WHERE work_order_id = $1 ORDER BY id",
    ),
    await rows("SELECT * FROM checkpoint_result WHERE work_order_id = $1"),
    await rows("SELECT * FROM checklist_signoff WHERE work_order_id = $1"),
    await rows("SELECT * FROM checklist_step WHERE work_order_id = $1"),
    await rows("SELECT * FROM work_order WHERE id = $1"),
    await rows("SELECT * FROM pm_cycle_outcome WHERE pm_id = $1", w.route),
  ];
}

const refusedAs = (res: { status: number; body: Answer }) => [
  res.status,
  res.body.error,
];

before(async () => {
  h = await startSyncHarness({ now: () => Date.now() + skew });
  site = (await h.createSite("Sample Works", [], [], ZONE)).id;
  otherSite = (await h.createSite("Sample Mill", [])).id;
  await noCloseOutRequired(h.appPool, site);
  for (const role of [
    "Planner",
    "Supervisor",
    "Manager",
    "Admin",
    "Technician",
    "Viewer",
  ])
    await member(role, [role]);
  await member("Repair tech", ["Technician"]);
});
after(() => h?.close());

describe("an abnormal reading after its repair (#1703)", () => {
  it("raises another follow-up only after a failed post-repair reading", async () => {
    const w = await walked();
    const original = await repaired(w);
    await recorded("Technician", w, reading(20));
    const job = await repairing(w, {
      follow_up_of: w.order,
      follow_up_step_id: w.pressure,
    });
    assert.equal((await agreed(w))[0], "linked");
    assert.deepEqual(
      new Set((await high(w)).repairs?.map((r) => r.id)),
      new Set([original, job]),
    );
    await move("Repair tech", job, "complete", "in_progress");
    assert.equal((await agreed(w))[0], "work_done");
    await recorded("Technician", w, reading(5));
    assert.equal((await agreed(w))[0], "verified");
  });
  it("serializes competing repeat links and replays the winner", async () => {
    const w = await walked();
    await repaired(w);
    const first = await repairing(w, {}, false);
    const second = await repairing(w, {}, false);
    await recorded("Technician", w, reading(19));
    const path = `/api/work-orders/${w.order}/checklist/findings/${w.high}/responses`;
    const send = (body: Answer) => raw("Planner", "POST", path, body);
    const requests = [first, second].map((linked_work_order_id) => ({
      id: randomUUID(),
      kind: "link",
      linked_work_order_id,
    }));
    const replies = await Promise.all(requests.map(send));
    assert.deepEqual(replies.map((r) => r.status).sort(), [201, 409]);
    const winner = requests[replies.findIndex((r) => r.status === 201)];
    assert.ok(winner);
    assert.equal((await send(winner)).status, 201);
    assert.equal((await high(w)).repairs?.length, 2);
    assert.equal((await agreed(w))[0], "linked");
  });
  it("replays a browser waiver after lost acknowledgement and stops a stale reading", async () => {
    const w = await walked();
    const path = `/api/work-orders/${w.order}/checklist/findings/${w.high}/rechecks?ifOpen=1`;
    const entry = { id: randomUUID(), ...waiver("Instrument replaced") };
    const inReview = async () => {
      const queue = await api(
        "Supervisor",
        "GET",
        `/api/sites/${site}/conflicts`,
      );
      return (
        queue.unassigned_rechecks?.some(
          (r: Answer) => r.id === w.order && r.step === w.pressure,
        ) ?? false
      );
    };
    assert.equal(await inReview(), true);
    for (let i = 0; i < 2; i++)
      assert.equal((await raw("Supervisor", "POST", path, entry)).status, 201);
    assert.deepEqual(
      refusedAs(
        await raw("Technician", "POST", path, {
          id: randomUUID(),
          ...reading(3),
        }),
      ),
      [409, "checklist_finding_decided"],
    );
    assert.equal((await high(w)).rechecks.length, 1);
    assert.equal(await inReview(), false);
  });
  it("permits one further repair only after a failed recheck, then waits for a new reading", async () => {
    const w = await walked();
    const original = await repaired(w);
    await recorded("Technician", w, reading(19));
    assert.equal((await high(w)).another_repair, true);
    await link(w, original);
    assert.equal((await high(w)).repairs?.length, 1);
    const next = await repairing(w);
    assert.equal((await agreed(w))[0], "linked");
    await recorded("Technician", w, reading(4));
    await move("Repair tech", next, "complete", "in_progress");
    assert.equal((await agreed(w))[0], "work_done");
    const found = await high(w);
    assert.equal(!!found.another_repair, false);
    assert.deepEqual(
      found.repairs?.map((r) => r.id),
      [original, next],
    );
    await recorded("Technician", w, reading(4));
    assert.equal((await agreed(w))[0], "verified");
  });
  it("stays open and waits for a recheck when the repair is Complete, then Closed", async () => {
    const w = await walked();
    const job = await repairing(w);
    assert.deepEqual(await state(w), ["linked", true]);
    await move("Repair tech", job, "complete", "in_progress");
    assert.deepEqual(await state(w), ["work_done", true]);
    await move("Supervisor", job, "close", "complete");
    assert.deepEqual(await state(w), ["work_done", true]);
  });

  it("stays open when the repair closes automatically", async () => {
    await closeOutRuleAt(h.appPool, site, "corrective", {
      required: [],
      close_automatically: true,
    } as never);
    try {
      const w = await walked();
      const job = await repaired(w);
      const { rows } = await h.pool.query(
        "SELECT status FROM work_order WHERE id = $1",
        [job],
      );
      assert.equal(rows[0]?.status, "closed", "no one pressed Close");
      assert.deepEqual(await state(w), ["work_done", true]);
      await recorded("Technician", w, reading(4.1));
      assert.deepEqual(await state(w), ["verified", false]);
    } finally {
      await closeOutRuleAt(h.appPool, site, "corrective", {
        required: [],
        close_automatically: false,
      } as never);
    }
  });

  it("is verified by a normal reading, which is kept beside an unchanged inspection", async () => {
    const w = await walked();
    await repaired(w);
    const before = await kept(w);
    const view = await recorded("Technician", w, reading(5.9));
    const found = await high(w);
    assert.deepEqual([found.status, found.open], ["verified", false]);
    assert.deepEqual(
      view.findings.find((f: Answer) => f.id === w.high),
      JSON.parse(JSON.stringify(found)),
      "the answer shows it at once",
    );
    assert.equal(found.rechecks.length, 1);
    const [one] = found.rechecks;
    assert.deepEqual(
      [one?.id, one?.kind, one?.reading, one?.recorded_by, one?.outside],
      [found.settled_by, "reading", 5.9, person("Technician"), null],
    );
    assert.equal(one?.recorded_by_name, "Technician");
    assert.ok(found.work_order_id, "the repair still shows");
    assert.deepEqual(await kept(w), before);
  });

  it("follows a job raised from the step as it does a linked one", async () => {
    const w = await walked();
    const job = await repairing(w, {
      follow_up_of: w.order,
      follow_up_step_id: w.pressure,
    });
    await recorded("Technician", w, reading(4.1));
    assert.deepEqual(await state(w), ["linked", true]);
    await move("Repair tech", job, "complete", "in_progress");
    assert.deepEqual(await state(w), ["work_done", true]);
    await recorded("Technician", w, reading(4.1));
    assert.deepEqual(await state(w), ["verified", false]);
  });

  it("is judged by the original step's limits, the limits themselves normal", async () => {
    const w = await walked();
    await repaired(w);
    for (const [value, status] of [
      [6.1, "work_done"],
      [1.9, "work_done"],
      [6, "verified"],
      [2, "verified"],
    ] as const) {
      await recorded("Technician", w, reading(value));
      assert.equal((await high(w)).status, status, `${value} bar`);
      await stamp();
    }
  });

  it("stays open on another abnormal reading, kept with the first finding", async () => {
    const w = await walked();
    const job = await repaired(w);
    const before = await kept(w);
    await recorded("Technician", w, reading(6.8));
    const found = await high(w);
    assert.deepEqual([found.status, found.open], ["work_done", true]);
    assert.equal(found.work_order_id, job);
    assert.deepEqual(
      found.rechecks.map((r) => [r.reading, r.outside?.side, r.result_id]),
      [[6.8, "over", w.high]],
    );
    assert.deepEqual(await kept(w), before);
    assert.equal((await findings(w)).length, 2, "the guard and the pressure");
  });

  it("isn't cleared by a reading from before the repair was finished, or by another inspection's", async () => {
    const w = await walked();
    const job = await repairing(w);
    const during = await stamp();
    await recorded("Technician", w, reading(4));
    assert.deepEqual(await state(w), ["linked", true]);
    await move("Repair tech", job, "complete", "in_progress");
    assert.deepEqual(await state(w), ["work_done", true]);
    // Sent now, but read before the repair was finished.
    await recorded("Technician", w, reading(4, during));
    assert.deepEqual(await state(w), ["work_done", true]);
    assert.equal((await high(w)).rechecks.length, 2, "each is still shown");

    const other = await walked();
    await repaired(other);
    assert.deepEqual(
      refusedAs(
        await recheck("Technician", { ...other, high: w.high }, reading(4)),
      ),
      [409, "checklist_finding_invalid"],
    );
    await recorded("Technician", other, reading(4));
    assert.deepEqual(await state(w), ["work_done", true]);
    assert.deepEqual(
      refusedAs(await recheck("Technician", w, reading(4), w.guard)),
      [409, "checklist_finding_invalid"],
      "a failed step takes no reading",
    );
  });

  it("keeps what was read after the repair when that is reopened later", async () => {
    const w = await walked();
    const job = await repaired(w);
    await recorded("Technician", w, reading(4));
    await api("Supervisor", "POST", `/api/work-orders/${job}/back`, {
      from: "complete",
      reason: "Torque not recorded",
    });
    assert.deepEqual(await state(w), ["verified", false]);
  });
});

describe("a retry, a reused id and readings out of order (#1703)", () => {
  it("returns the same recheck for the same id and content, and refuses other content", async () => {
    const w = await walked();
    await repaired(w);
    const at = await stamp();
    const made = { id: randomUUID(), ...reading(4, at) };
    const [one, two] = await Promise.all([
      recheck("Technician", w, made),
      recheck("Technician", w, made),
    ]);
    assert.deepEqual([one.status, two.status], [201, 201]);
    assert.equal((await recheck("Technician", w, made)).status, 201);
    assert.equal((await high(w)).rechecks.length, 1);
    for (const other of [
      { ...made, reading: 4.2 },
      { ...made, recorded_at: new Date(Date.parse(at) - 1000).toISOString() },
    ])
      assert.deepEqual(refusedAs(await recheck("Technician", w, other)), [
        409,
        "id_taken",
      ]);
    assert.deepEqual(
      refusedAs(
        await recheck("Supervisor", w, { id: made.id, ...waiver("Fine") }),
      ),
      [409, "id_taken"],
    );
    const other = await walked();
    assert.deepEqual(refusedAs(await recheck("Technician", other, made)), [
      409,
      "id_taken",
    ]);
    assert.equal((await high(w)).rechecks[0]?.reading, 4);
  });

  it("returns a waiver again on a retry, though it has settled the finding", async () => {
    const w = await walked();
    const made = { id: randomUUID(), ...waiver("Pump is being replaced") };
    for (let i = 0; i < 2; i++)
      assert.equal((await recheck("Supervisor", w, made)).status, 201);
    assert.equal((await high(w)).rechecks.length, 1);
  });

  it("gives one answer whichever order two readings arrive in, and opens again on a later abnormal one", async () => {
    for (const order of [
      ["normal", "abnormal"],
      ["abnormal", "normal"],
    ]) {
      for (const [last, status] of [
        ["abnormal", "work_done"],
        ["normal", "verified"],
      ]) {
        const w = await walked();
        await repaired(w);
        const [first, second] = [await stamp(), await stamp()];
        for (const kind of order)
          await recorded(
            "Technician",
            w,
            reading(kind === "normal" ? 4 : 7, kind === last ? second : first),
          );
        assert.equal(
          (await high(w)).status,
          status,
          `${order.join(" then ")}, ${last} read last`,
        );
      }
    }
  });
});

describe("waiving a recheck (#1703)", () => {
  it("takes the right to Close and a reason, and shows who waived it and when", async () => {
    const w = await walked();
    await repaired(w);
    const before = await kept(w);
    for (const who of ["Technician", "Planner", "Viewer"])
      assert.deepEqual(
        refusedAs(await recheck(who, w, waiver("Looks fine"))),
        [403, "role_refused"],
        who,
      );
    for (const reason of ["", "  \n\t", "\u00a0"])
      assert.deepEqual(
        refusedAs(await recheck("Supervisor", w, waiver(reason))),
        [400, "bad_request"],
      );
    assert.deepEqual(await state(w), ["work_done", true]);
    const from = Date.now();
    await recorded("Supervisor", w, waiver("  Gauge is removed for good "));
    const found = await high(w);
    assert.deepEqual([found.status, found.open], ["waived", false]);
    const [one] = found.rechecks;
    assert.deepEqual(
      [one?.kind, one?.reading, one?.reason, one?.recorded_by],
      ["waiver", null, "Gauge is removed for good", person("Supervisor")],
    );
    assert.ok(Date.parse(one?.recorded_at ?? "") >= from - 1);
    assert.deepEqual(await kept(w), before);
  });

  it("is refused once the finding is settled, and a later abnormal reading opens it again", async () => {
    const w = await walked();
    await repaired(w);
    await recorded("Technician", w, reading(4));
    assert.deepEqual(
      refusedAs(await recheck("Supervisor", w, waiver("Fine"))),
      [409, "checklist_finding_settled"],
    );
    await stamp();
    await recorded("Technician", w, reading(7));
    await recorded("Manager", w, waiver("Pump is being replaced"));
    assert.deepEqual(await state(w), ["waived", false]);
    await stamp();
    await recorded("Technician", w, reading(7.1));
    assert.deepEqual(await state(w), ["work_done", true]);
  });

  it("with no repair it is the decision, until another abnormal reading", async () => {
    const w = await walked();
    await recorded("Supervisor", w, waiver("Pump is being replaced"));
    const work = await walked();
    const job = await repairing(work);
    const body = { id: randomUUID(), kind: "link", linked_work_order_id: job };
    const path = `/api/work-orders/${w.order}/checklist/findings/${w.high}/responses`;
    assert.deepEqual(refusedAs(await raw("Planner", "POST", path, body)), [
      409,
      "checklist_finding_decided",
    ]);
    await stamp();
    await recorded("Technician", w, reading(7));
    assert.deepEqual(await state(w), ["needs_action", true]);
    assert.equal((await raw("Planner", "POST", path, body)).status, 201);
  });

  it("is the one way past a reading's recheck, and a failed step still takes a reason", async () => {
    const w = await walked();
    await repaired(w);
    const none = (who: string, result: string) =>
      raw(
        who,
        "POST",
        `/api/work-orders/${w.order}/checklist/findings/${result}/responses`,
        { id: randomUUID(), kind: "no_action", reason: "Looks fine" },
      );
    assert.deepEqual(refusedAs(await none("Technician", w.high)), [
      409,
      "checklist_finding_linked",
    ]);
    const fresh = await walked();
    assert.deepEqual(
      refusedAs(
        await raw(
          "Technician",
          "POST",
          `/api/work-orders/${fresh.order}/checklist/findings/${fresh.high}/responses`,
          { id: randomUUID(), kind: "no_action", reason: "Looks fine" },
        ),
      ),
      [409, "checklist_finding_needs_recheck"],
    );
    assert.equal((await none("Technician", w.guard)).status, 201);
    assert.deepEqual(await state(w), ["work_done", true]);
  });
});

describe("who settles an abnormal reading (#1703)", () => {
  it("is never an agent's key", async () => {
    const w = await walked();
    await repaired(w);
    const agent = await api(
      "Admin",
      "POST",
      "/api/agents",
      {
        name: "Round Bot",
        acts_for_id: null,
        sites: [{ site_id: site, roles: ["Supervisor"] }],
        company_role: null,
      },
      201,
    );
    for (const body of [reading(4), waiver("Fine")]) {
      const res = await raw(
        "",
        "POST",
        `/api/work-orders/${w.order}/checklist/findings/${w.high}/rechecks`,
        { id: randomUUID(), ...body },
        h.bearer(agent.key.key),
      );
      assert.equal(res.status, 403, JSON.stringify(res.body));
    }
    assert.deepEqual((await high(w)).rechecks, []);
  });

  it("is never Hum, a feed or an import: the database refuses them too", async () => {
    const w = await walked();
    await repaired(w);
    const add = (
      actor: string,
      source: string,
      role = "Supervisor",
      more: Answer = { kind: "reading", reading: 4 },
    ) =>
      withActor(h.pool, actor, async (tx) => {
        await tx.client.query(
          "SELECT set_config('hum.source', $1, true), set_config('hum.actor_role', $2, true)",
          [source, role],
        );
        await tx.client.query(
          `INSERT INTO checklist_finding_recheck
             (site_id, work_order_id, result_id, step_id, kind, reading, reason, recorded_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, now())`,
          [
            site,
            w.order,
            w.high,
            w.pressure,
            more.kind,
            more.reading ?? null,
            more.reason ?? null,
          ],
        );
      });
    for (const [actor, source] of [
      ["system:auto-close", "hum"],
      ["system:machine-feed", ""],
      [person("Supervisor"), "import"],
      [person("Supervisor"), "integration"],
      [randomUUID(), "person"],
    ] as const)
      await assert.rejects(
        add(actor, source),
        /checklist_finding_person_required/,
        `${actor}, ${source}`,
      );
    await assert.rejects(
      add(person("Technician"), "person", "Technician", waiver("Fine")),
      /role_refused/,
    );
    await assert.rejects(
      add(person("Supervisor"), "person", "Supervisor", waiver("   ")),
      /check constraint/,
    );
    assert.deepEqual((await high(w)).rechecks, []);
    await recorded("Technician", w, reading(4));
    for (const sql of [
      "UPDATE checklist_finding_recheck SET reading = 7",
      "DELETE FROM checklist_finding_recheck",
    ])
      await assert.rejects(h.pool.query(sql));
  });

  it("is someone on the inspection or a Supervisor for a reading, and nobody without the site", async () => {
    const w = await walked();
    await repaired(w);
    await member("Mill lead", ["Supervisor"], otherSite);
    for (const [who, refusal] of [
      ["Viewer", [403, "role_refused"]],
      ["Repair tech", [403, "work_order_not_assigned"]],
      ["Mill lead", [404, "not_found"]],
    ] as const)
      assert.deepEqual(
        refusedAs(await recheck(who, w, reading(4))),
        refusal,
        who,
      );
    assert.deepEqual(refusedAs(await recheck("Mill lead", w, waiver("Fine"))), [
      404,
      "not_found",
    ]);
    const may = async (who: string) => {
      const { may } = await api(
        who,
        "GET",
        `/api/work-orders/${w.order}/checklist`,
      );
      return [may.recheck, may.waive];
    };
    assert.deepEqual(await may("Technician"), [true, false]);
    assert.deepEqual(await may("Repair tech"), [false, false]);
    assert.deepEqual(await may("Supervisor"), [true, true]);
    assert.deepEqual(await may("Manager"), [false, true]);
    await recorded("Supervisor", w, reading(4));
  });

  it("refuses a phone whose right was taken away before it reached Hum", async () => {
    const w = await walked();
    await repaired(w);
    const id = await member(`Leaver ${lines}`, ["Supervisor"]);
    const phone = await phoneOf(`Leaver ${lines}`);
    await changeRoles(id, ["Technician"]);
    const send = (fields: Answer) =>
      push(phone, {
        table: "checklist_finding_recheck",
        record_id: randomUUID(),
        op: "create",
        fields: { work_order_id: w.order, result_id: w.high, ...fields },
      });
    for (const [fields, refusal] of [
      [waiver("Fine"), ["not_allowed", undefined]],
      [reading(4), ["invalid", "work_order_not_assigned"]],
    ] as const) {
      const receipt = await send(fields);
      assert.deepEqual(
        receipt.outcome === "refused" && [receipt.reason, receipt.detail],
        refusal,
        JSON.stringify(receipt),
      );
    }
    assert.deepEqual(await state(w), ["work_done", true]);
  });

  it("holds a reading made before the author's access ended, and files it under the time it was read", async () => {
    const w = await walked();
    await repaired(w);
    const at = await stamp();
    const {
      rows: [author],
    } = await h.pool.query<{ access_generation: number }>(
      "SELECT access_generation FROM person WHERE id = $1",
      [person("Technician")],
    );
    const id = randomUUID();
    const held = await pushRecheck("Technician", w, reading(4, at), {
      record_id: id,
      access: (author?.access_generation ?? 0) + 1,
    });
    assert.equal(held.outcome, "late", JSON.stringify(held));
    assert.deepEqual(await state(w), ["work_done", true]);
    const { rows } = await h.pool.query(
      "SELECT id, late_reason FROM sync_conflict WHERE record_id = $1",
      [id],
    );
    assert.equal(rows[0]?.late_reason, "access_ended");
    const path = `/api/sites/${site}/conflicts`;
    const queue = await api("Supervisor", "GET", path);
    const shown = queue.review.find((i: Answer) => i.row.id === rows[0]?.id);
    assert.equal(shown.record.work_order_id, w.order);
    assert.equal(shown.record.current_fields.inspection.step, w.pressure);
    assert.equal(shown.record.current_fields.inspection.current, null);
    const limited = await api("Viewer", "GET", path);
    const hidden = limited.review.find((i: Answer) => i.row.id === rows[0]?.id);
    assert.equal(hidden?.record?.current_fields?.inspection, undefined);
    const accepted = await push(await phoneOf("Supervisor"), {
      table: "sync_conflict",
      record_id: rows[0]?.id as string,
      op: "command",
      fields: { kind: "accept", seen: 0 },
    });
    assert.equal(accepted.outcome, "applied", JSON.stringify(accepted));
    skew += REVIEW_UNDO_GRACE_MS + 1;
    await h.sync.finalizeDue();
    skew = 0;
    const found = await high(w);
    assert.deepEqual([found.status, found.settled_by], ["verified", id]);
    assert.equal(
      Date.parse(found.rechecks[0]?.recorded_at ?? ""),
      Date.parse(at),
    );
    assert.equal(found.rechecks[0]?.recorded_by, person("Technician"));
  });

  it("orders two waiting writers under the inspection's lock, in either order", async () => {
    const waiting = async () =>
      (
        await h.pool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        )
      ).rows[0]?.n ?? 0;
    const kinds = {
      reading: (w: Walk) => recheck("Technician", w, reading(4)),
      waiver: (w: Walk) => recheck("Supervisor", w, waiver("Gauge removed")),
    };
    for (const [first, second, said, status] of [
      ["reading", "waiver", [201, 409], "verified"],
      ["waiver", "waiver", [201, 409], "waived"],
      ["waiver", "reading", [201, 201], "verified"],
    ] as const) {
      const w = await walked();
      await repaired(w);
      const gate = await h.pool.connect();
      const sent: ReturnType<typeof recheck>[] = [];
      try {
        await gate.query("BEGIN");
        await gate.query("SELECT 1 FROM work_order WHERE id = $1 FOR UPDATE", [
          w.order,
        ]);
        for (const [i, kind] of [first, second].entries()) {
          sent.push(kinds[kind](w));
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
      const answers = await Promise.all(sent);
      assert.deepEqual(
        answers.map((a) => a.status),
        said,
        `${first} then ${second}`,
      );
      if (said[1] === 409)
        assert.equal(answers[1]?.body.error, "checklist_finding_settled");
      assert.equal((await high(w)).status, status);
    }
  });
});

describe("an open recheck (#1703)", () => {
  it("still names who has it, or nobody", async () => {
    const w = await walked();
    const job = await repaired(w);
    assert.equal((await high(w)).responsible_id, person("Repair tech"));
    await recorded("Technician", w, reading(7));
    assert.equal((await high(w)).responsible_id, person("Repair tech"));
    await withActor(h.appPool, person("Planner"), (tx) =>
      updateRecord(tx, "work_order", job, { lead_id: null }),
    );
    const found = await high(w);
    assert.deepEqual([found.open, found.responsible_id], [true, null]);
  });
});

describe("rechecks made with no signal (#1703)", () => {
  it("land once when the reply is lost and the phone sends them again, and reach another phone", async () => {
    const w = await walked();
    let lost = true;
    const phone = await h.device(
      person("Technician"),
      `recheck-${w.order}`,
      (t) => ({
        ...t,
        pull: (...args) => t.pull(...args),
        push: async (...args) => {
          const answer = await t.push(...args);
          if (lost) {
            lost = false;
            throw new Error("signal lost");
          }
          return answer;
        },
      }),
      undefined,
      () => true,
    );
    await phone.engine.pull();
    await repaired(w);
    await phone.engine.pull();
    const [second, later] = [await stamp(), await stamp()];
    const made1 = phone.store.create("checklist_finding_recheck", site, {
      work_order_id: w.order,
      result_id: w.high,
      ...reading(7, second),
    }).record_id;
    const made2 = phone.store.create("checklist_finding_recheck", site, {
      work_order_id: w.order,
      result_id: w.high,
      ...reading(4, later),
    }).record_id;
    await phone.engine.syncUntilDrained().catch(() => {});
    assert.equal(lost, false, "the first reply was lost");
    await phone.engine.syncUntilDrained();
    await phone.engine.syncUntilDrained();
    assert.deepEqual(phone.store.notApplied(), []);
    assert.deepEqual(phone.store.outbox(), []);
    const found = await high(w);
    assert.deepEqual(
      found.rechecks.map((r) => [r.id, r.made_offline]),
      [
        [made1, true],
        [made2, true],
      ],
    );
    assert.deepEqual([found.status, found.settled_by], ["verified", made2]);

    const other = await h.device(person("Supervisor"), `other-${w.order}`);
    await other.engine.pull();
    assert.deepEqual(
      other.store
        .records("checklist_finding_recheck")
        .filter((r) => r.data.work_order_id === w.order)
        .map((r) => [r.id, Number(r.data.reading), r.data.step_id])
        .sort(),
      [
        [made1, 7, w.pressure],
        [made2, 4, w.pressure],
      ].sort(),
    );
    // A phone tells when the repair was finished from these, in Hum's order.
    const moves = other.store
      .records("work_order_event")
      .filter((r) => r.data.work_order_id === found.work_order_id)
      .sort((a, b) => Number(a.data.sync_seq) - Number(b.data.sync_seq));
    assert.equal(moves.at(-1)?.data.to_status, "complete");
    assert.ok(moves.every((r) => r.data.sync_seq && r.data.created_at));
  });

  it("apply once when one change is sent twice, and a reused id with other content is refused", async () => {
    const w = await walked();
    await repaired(w);
    const phone = await phoneOf("Technician");
    const change = {
      change_id: randomUUID(),
      table: "checklist_finding_recheck",
      record_id: randomUUID(),
      op: "create",
      made_at: await stamp(),
      fields: { work_order_id: w.order, result_id: w.high, ...reading(4) },
    } as const;
    const first = await push(phone, change);
    assert.equal(first.outcome, "applied", JSON.stringify(first));
    assert.deepEqual(await push(phone, change), { ...first, replayed: true });
    const other = { ...change.fields, reading: 4.4 };
    for (const again of [
      { ...change, fields: other },
      { ...change, change_id: randomUUID(), fields: other },
    ]) {
      const receipt = await push(phone, again);
      assert.equal(receipt.outcome, "refused", JSON.stringify(receipt));
    }
    assert.deepEqual(
      (await high(w)).rechecks.map((r) => r.reading),
      [4],
    );
  });

  it("don't count when a repair finished with no signal was finished after them", async () => {
    const w = await walked();
    const job = await repairing(w);
    const [early, done, late] = [await stamp(), await stamp(), await stamp()];
    // The readings reach Hum before the Complete does.
    for (const at of [early, late]) {
      const receipt = await pushRecheck("Technician", w, reading(4, at));
      assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));
    }
    assert.deepEqual(await state(w), ["linked", true]);
    const complete = await push(await phoneOf("Repair tech"), {
      table: "work_order",
      record_id: job,
      op: "command",
      fields: { kind: "complete", from: "in_progress" },
      made_at: done,
    });
    assert.equal(complete.outcome, "applied", JSON.stringify(complete));
    const found = await high(w);
    assert.equal(found.status, "verified");
    assert.equal(
      Date.parse(
        found.rechecks.find((r) => r.id === found.settled_by)?.recorded_at ??
          "",
      ),
      Date.parse(late),
    );
  });

  it("refuse a blank reason, both values at once, and a waiver from a Technician", async () => {
    const w = await walked();
    await repaired(w);
    for (const [who, fields, detail] of [
      ["Supervisor", waiver(" "), "bad_request"],
      ["Supervisor", { ...waiver("Fine"), reading: 4 }, "bad_request"],
      ["Technician", waiver("Fine"), "role_refused"],
    ] as const) {
      const receipt = await pushRecheck(who, w, fields);
      assert.equal(receipt.outcome, "refused", JSON.stringify(receipt));
      assert.ok(
        receipt.outcome === "refused" &&
          [receipt.detail, receipt.reason].some(
            (d) => d === detail || d === "not_allowed",
          ),
        JSON.stringify(receipt),
      );
    }
    assert.deepEqual((await high(w)).rechecks, []);
  });
});

describe("the record of a recheck (#1703)", () => {
  it("reads on the inspection's history under its author", async () => {
    const w = await walked();
    await repaired(w);
    await recorded("Technician", w, reading(7.1));
    await recorded("Supervisor", w, waiver("Gauge is removed for good"));
    const filter = new URLSearchParams({
      table: "work_order",
      record: w.order,
    });
    const { entries } = await api(
      "Viewer",
      "GET",
      `/api/sites/${site}/audit?${filter}`,
    );
    const shown = (entries as Answer[])
      .filter((e) => e.table === "checklist_finding_recheck")
      .map((e) => [
        e.action,
        ...auditDisplayFields(e as AuditEntryView).map(
          (f) => `${f.name}: ${f.after}`,
        ),
      ]);
    assert.deepEqual(shown, [
      [
        "Recheck waived",
        "Step: Discharge pressure",
        "Why the recheck was waived: Gauge is removed for good",
      ],
      ["Recheck reading recorded", "Step: Discharge pressure", "Reading: 7.1"],
    ]);
    const { rows } = await h.pool.query(
      `SELECT created_by FROM audit_entry WHERE table_name = 'checklist_finding_recheck'
         AND after_value ->> 'work_order_id' = $1 ORDER BY id`,
      [w.order],
    );
    assert.deepEqual(
      rows.map((r) => r.created_by).sort(),
      [person("Technician"), person("Supervisor")].sort(),
    );
  });
});

const lookingPhone = () => h.device(person("Viewer"), `look-${randomUUID()}`);
/** The finding on the phone of someone who has just pulled the site. */
async function onPhone(w: Walk, device?: Awaited<ReturnType<typeof h.device>>) {
  const reader = person("Viewer");
  const phone = device ?? (await lookingPhone());
  await phone.engine.pull();
  const me = { id: reader, name: "Viewer", role: "Viewer" as const };
  const order = { id: w.order, site_id: site, status: "complete" };
  const found = stepAnswers(
    checklistOf(phone.store, order, me),
    workOrdersOf(phone.store, site, me, []).orders,
    w.order,
  ).findings.get(w.pressure);
  assert.ok(found);
  return found;
}
/** What Hum answers, once the database and a phone that pulled it agree. */
async function agreed(w: Walk) {
  const one = await high(w);
  const said = [one.status, one.open, one.settled_by];
  const phone = await onPhone(w);
  assert.deepEqual([phone.status, phone.open, phone.settled_by], said);
  return said;
}

/** As the owner, past every rule: what no one at a plant can do. */
async function forced(sql: string, values: unknown[]) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN; SET LOCAL session_replication_role = replica");
    await client.query(sql, values);
    await client.query("COMMIT");
  } finally {
    client.release();
  }
}

const pushLink = async (w: Walk, job: string, at: string, extra = {}) =>
  push(await phoneOf("Technician"), {
    table: "checklist_finding_response",
    record_id: randomUUID(),
    op: "create",
    made_at: at,
    fields: {
      work_order_id: w.order,
      result_id: w.high,
      kind: "link",
      linked_work_order_id: job,
      decided_at: at,
    },
    ...extra,
  });
const pushFollowUp = async (w: Walk, job: string, at: string, extra = {}) =>
  push(await phoneOf("Planner"), {
    table: "work_order",
    record_id: job,
    op: "create",
    made_at: at,
    fields: {
      title: "Reseat relief valve",
      work_type: "corrective",
      urgency: "normal",
      location_id: w.line,
      follow_up_of: w.order,
      follow_up_step_id: w.pressure,
    },
    ...extra,
  });
const pushComplete = async (job: string, at: string) =>
  push(await phoneOf("Repair tech"), {
    table: "work_order",
    record_id: job,
    op: "command",
    made_at: at,
    fields: { kind: "complete", from: "in_progress" },
  });
/** Takes work made on a phone as far as In progress, by its lead. */
async function started(job: string) {
  await api("Planner", "PATCH", `/api/work-orders/${job}`, {
    lead_id: person("Repair tech"),
    assignee_ids: [],
  });
  await move("Planner", job, "plan", "approved");
  await readyToSchedule(h.appPool, person("Planner"), job);
  await move("Planner", job, "schedule", "planned");
  await move("Repair tech", job, "start", "scheduled");
}
const took = (receipt: Receipt) =>
  assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));
const detail = (receipt: Receipt) =>
  receipt.outcome === "refused" ? receipt.detail : receipt.outcome;
const stamps = async (n: number) => {
  const out: string[] = [];
  while (out.length < n) out.push(await stamp());
  return out as [string, string, string, string, string];
};
function orders<T>(all: readonly T[]): T[][] {
  return all.length < 2
    ? [[...all]]
    : all.flatMap((one, i) =>
        orders(all.filter((_, j) => j !== i)).map((rest) => [one, ...rest]),
      );
}

describe("an abnormal reading no repair was ever linked to (#1703)", () => {
  it("is verified by a normal reading taken after it, once, and opened again by a later abnormal one", async () => {
    const w = await walked();
    const before = await kept(w);
    const made = { id: randomUUID(), ...reading(4, await stamp()) };
    for (let i = 0; i < 2; i++)
      assert.equal((await recheck("Technician", w, made)).status, 201);
    assert.deepEqual(await agreed(w), ["verified", false, made.id]);
    const one = await high(w);
    assert.equal(one.rechecks.length, 1, "a retry adds nothing");
    assert.equal(one.work_order_id, null);
    assert.deepEqual(
      refusedAs(await recheck("Technician", w, { ...made, reading: 4.2 })),
      [409, "id_taken"],
    );
    assert.deepEqual(
      refusedAs(await recheck("Supervisor", w, waiver("Fine"))),
      [409, "checklist_finding_settled"],
    );
    await recorded("Technician", w, reading(7));
    assert.deepEqual(await agreed(w), ["needs_action", true, null]);
    await recorded("Supervisor", w, waiver("Pump is being replaced"));
    assert.equal((await agreed(w))[0], "waived", "told apart from verified");
    assert.deepEqual(await kept(w), before);
  });

  it("isn't verified by a reading from before it, or by anyone who may not record it", async () => {
    const w = await walked();
    await recorded(
      "Technician",
      w,
      reading(4, new Date(Date.now() - 3_600_000).toISOString()),
    );
    assert.deepEqual(await agreed(w), ["needs_action", true, null]);
    for (const [who, body, refusal] of [
      ["Viewer", reading(4), "role_refused"],
      ["Repair tech", reading(4), "work_order_not_assigned"],
      ["Technician", waiver("Fine"), "role_refused"],
    ] as const)
      assert.deepEqual(refusedAs(await recheck(who, w, body)), [403, refusal]);
    const agent = await api(
      "Admin",
      "POST",
      "/api/agents",
      {
        name: "Second Round Bot",
        acts_for_id: null,
        sites: [{ site_id: site, roles: ["Supervisor"] }],
        company_role: null,
      },
      201,
    );
    for (const body of [reading(4), waiver("Fine")]) {
      const res = await raw(
        "",
        "POST",
        `/api/work-orders/${w.order}/checklist/findings/${w.high}/rechecks`,
        { id: randomUUID(), ...body },
        h.bearer(agent.key.key),
      );
      assert.equal(res.status, 403, JSON.stringify(res.body));
    }
    assert.deepEqual(await agreed(w), ["needs_action", true, null]);
  });

  it("takes no other answer once verified, until another abnormal reading", async () => {
    const w = await walked();
    const job = await repairing(w, {}, false);
    await recorded("Technician", w, reading(4));
    const answer = () =>
      raw(
        "Planner",
        "POST",
        `/api/work-orders/${w.order}/checklist/findings/${w.high}/responses`,
        {
          id: randomUUID(),
          kind: "link",
          linked_work_order_id: job,
          // A time in the past doesn't get past it.
          decided_at: "2026-01-01T00:00:00.000Z",
        },
      );
    assert.deepEqual(refusedAs(await answer()), [
      409,
      "checklist_finding_decided",
    ]);
    const now = await stamp();
    const online = { made_offline: false };
    for (const receipt of [
      await pushLink(w, job, now, online),
      await pushFollowUp(w, randomUUID(), now, online),
    ])
      assert.equal(detail(receipt), "checklist_finding_decided");
    assert.deepEqual(
      refusedAs(
        await raw("Planner", "POST", `/api/sites/${site}/work-orders`, {
          asset_id: null,
          location_id: w.line,
          title: "Reseat relief valve",
          work_type: "corrective",
          sub_type_id: null,
          description: null,
          estimated_hours: null,
          urgency: "normal",
          follow_up_of: w.order,
          follow_up_step_id: w.pressure,
        }),
      ),
      [409, "checklist_finding_decided"],
    );
    assert.equal((await agreed(w))[0], "verified", "refused work is none");
    await recorded("Technician", w, reading(7));
    assert.equal((await answer()).status, 201);
    assert.deepEqual(await agreed(w), ["linked", true, null]);
  });

  it("blocks undo of an imported repair until cancellation, then agrees on both phones", async () => {
    const w = await walked();
    const admin = people.get("Admin");
    assert.ok(admin);
    const imports = importRunner(h, admin.token, site);
    const report = await imports.load(
      upload(
        csv("repairs.csv", [
          ["ID", "Title", "Asset", "Status", "Priority", "Type"],
          ["R1", "Replace valve", w.pumpName, "Open", "Red", "Fix"],
        ]),
        {
          kind: "work_order",
          heads: {
            Title: "name",
            Asset: "asset",
            Status: "status",
            Priority: "priority",
            Type: "work_type",
          },
          words: {
            Status: { Open: "approved" },
            Priority: { Red: "high" },
            Type: { Fix: "corrective" },
          },
        },
      ),
    );
    const job = onlyId(report, "work_order");
    const before = await imports.look(report.id);
    assert.ok(before.state === "ready");
    await link(w, job);
    const blocked = await imports.look(report.id);
    assert.ok(blocked.state === "blocked", JSON.stringify(blocked));
    assert.deepEqual(
      blocked.dependents.map((d) => [d.kind, d.records.map((r) => r.id)]),
      [["work_order_use", [job]]],
    );
    const refused = await imports.undoWith(report.id, before.digest);
    assert.equal(refused.status, 409);
    assert.deepEqual(refused.body, { error: "undo_changed", undo: blocked });

    const held = await lookingPhone();
    const summary = (f: ChecklistFinding) => [
      f.status,
      f.open,
      f.work_order_id,
      f.settled_by,
    ];
    assert.deepEqual(summary(await onPhone(w, held)), [
      "linked",
      true,
      job,
      null,
    ]);
    await api("Planner", "POST", `/api/work-orders/${job}/cancel`, {
      from: "approved",
      reason: "Wrong valve",
    });
    await imports.undo(report.id);
    // The first phone missed cancellation. The second has never seen the order.
    const phones = [held, await lookingPhone()];
    const expectAll = async (expected: unknown[]) => {
      assert.deepEqual(summary(await high(w)), expected);
      for (const phone of phones)
        assert.deepEqual(summary(await onPhone(w, phone)), expected);
    };
    await expectAll(["needs_action", true, null, null]);
    for (const phone of phones) {
      const row = phone.store
        .records("work_order")
        .find((r) => r.id === job)?.data;
      assert.equal(row?.status, "cancelled");
      assert.ok(row.deleted_at);
    }
    const replacement = await repaired(w);
    await expectAll(["work_done", true, replacement, null]);
    const id = randomUUID();
    await recorded("Technician", w, { ...reading(4), id });
    await expectAll(["verified", false, replacement, id]);
  });

  it("still needs new finished work or a waiver when its repair was cancelled, removed or undone", async () => {
    for (const kind of ["link", "follow-up"] as const)
      for (const gone of ["cancelled", "deleted_at", "undone_at"] as const) {
        const w = await walked();
        const job = await repairing(
          w,
          kind === "link"
            ? {}
            : { follow_up_of: w.order, follow_up_step_id: w.pressure },
        );
        // This phone had the repair before it went.
        const held = await lookingPhone();
        const what = `${kind}, ${gone}`;
        assert.deepEqual((await onPhone(w, held)).work_order_id, job, what);
        if (gone === "cancelled")
          await api("Planner", "POST", `/api/work-orders/${job}/cancel`, {
            from: "in_progress",
            reason: "Raised twice",
          });
        else
          await forced(
            `UPDATE work_order SET ${gone} = now(), version = version + 1,
               sync_seq = nextval('hum_sync_seq'), sync_txid = pg_current_xact_id()
             WHERE id = $1`,
            [job],
          );
        for (const device of [held, await lookingPhone()]) {
          const phone = await onPhone(w, device);
          assert.deepEqual(
            [phone.status, phone.open, phone.work_order_id],
            ["needs_action", true, null],
            `${what}: before any recheck`,
          );
        }
        await recorded("Technician", w, reading(4));
        const one = await high(w);
        assert.deepEqual(
          [one.status, one.open, one.settled_by, one.work_order_id],
          ["needs_action", true, null, null],
          what,
        );
        // One that first pulls now is told of it too, so neither waits for it.
        const later = await lookingPhone();
        const phones = [
          ["had it", held],
          ["pulled since", later],
        ] as const;
        for (const [which, device] of phones) {
          const phone = await onPhone(w, device);
          assert.deepEqual(
            [phone.status, phone.open, phone.settled_by, phone.work_order_id],
            ["needs_action", true, null, null],
            `${what}: ${which}`,
          );
          const row = device.store
            .records("work_order")
            .find((r) => r.id === job)?.data;
          assert.deepEqual(
            [row?.status, row?.deleted_at != null],
            gone === "cancelled" ? ["cancelled", false] : ["in_progress", true],
            `${what}: ${which}, holds`,
          );
        }
        const again = await repaired(w);
        assert.deepEqual(await state(w), ["work_done", true], what);
        await recorded("Technician", w, reading(4));
        const done = await high(w);
        assert.deepEqual(
          [done.status, done.work_order_id],
          ["verified", again],
        );
        for (const [which, device] of phones) {
          const phone = await onPhone(w, device);
          assert.deepEqual(
            [phone.status, phone.open, phone.settled_by, phone.work_order_id],
            ["verified", false, done.settled_by, again],
            `${what}: ${which}`,
          );
        }
      }
    const w = await walked();
    const job = await repairing(w);
    await api("Planner", "POST", `/api/work-orders/${job}/cancel`, {
      from: "in_progress",
      reason: "Raised twice",
    });
    await recorded("Supervisor", w, waiver("Pump is being replaced"));
    assert.equal((await agreed(w))[0], "waived");
  });
});

describe("what reached Hum in another order than it was made (#1703)", () => {
  it("gives one answer for a repair linked before the reading, whichever of them and its Complete comes last", async () => {
    const all = orders(["link", "reading", "complete"] as const);
    for (const [when, status] of [
      ["before", "work_done"],
      ["after", "verified"],
    ] as const)
      for (const order of all) {
        const w = await walked();
        const job = await repairing(w, {}, false);
        const [linked, early, done, late] = await stamps(4);
        const at = when === "before" ? early : late;
        const send = {
          link: () => pushLink(w, job, linked),
          reading: () => pushRecheck("Technician", w, reading(4, at)),
          complete: () => pushComplete(job, done),
        };
        for (const one of order) took(await send[one]());
        const [said] = await agreed(w);
        assert.equal(said, status, `read ${when}: ${order.join(", ")}`);
      }
  });

  it("does the same for a follow-up raised before the reading", async () => {
    for (const [when, status] of [
      ["before", "work_done"],
      ["after", "verified"],
    ] as const)
      for (const order of [
        ["raised", "reading", "complete"],
        ["reading", "raised", "complete"],
        ["raised", "complete", "reading"],
      ] as const) {
        const w = await walked();
        const job = randomUUID();
        const [raised, early, done, late] = await stamps(4);
        const send = {
          raised: async () => {
            const receipt = await pushFollowUp(w, job, raised);
            await started(job);
            return receipt;
          },
          reading: () =>
            pushRecheck(
              "Technician",
              w,
              reading(4, when === "before" ? early : late),
            ),
          complete: () => pushComplete(job, done),
        };
        for (const one of order) took(await send[one]());
        const [said] = await agreed(w);
        assert.equal(said, status, `read ${when}: ${order.join(", ")}`);
      }
  });

  it("is opened by a job chosen with no signal after the reading, whichever arrives first", async () => {
    for (const kind of ["link", "follow-up"] as const)
      for (const order of orders(["reading", "job"] as const)) {
        const w = await walked();
        const phone = await lookingPhone();
        const job =
          kind === "link" ? await repairing(w, {}, false) : randomUUID();
        const [read, chosen] = await stamps(2);
        const id = randomUUID();
        for (const one of order) {
          took(
            one === "reading"
              ? await pushRecheck("Technician", w, reading(4, read), {
                  record_id: id,
                })
              : kind === "link"
                ? await pushLink(w, job, chosen)
                : await pushFollowUp(w, job, chosen),
          );
          if (one === order[0]) {
            const now = await agreed(w);
            assert.deepEqual(
              now,
              one === "reading"
                ? ["verified", false, id]
                : ["linked", true, null],
            );
            // This phone keeps what Hum said of the reading then.
            const held = await onPhone(w, phone);
            assert.deepEqual([held.status, held.open, held.settled_by], now);
          }
        }
        const what = `${kind}: ${order.join(", ")}`;
        assert.deepEqual(await agreed(w), ["linked", true, null], what);
        assert.equal((await high(w)).work_order_id, job);
        const held = await onPhone(w, phone);
        assert.deepEqual([held.status, held.open], ["linked", true], what);
      }
  });

  it("stays open when that later job is cancelled, until another repair is read after", async () => {
    for (const kind of ["link", "follow-up"] as const) {
      const w = await walked();
      const job =
        kind === "link" ? await repairing(w, {}, false) : randomUUID();
      const [read, chosen] = await stamps(2);
      took(await pushRecheck("Technician", w, reading(4, read)));
      took(
        kind === "link"
          ? await pushLink(w, job, chosen)
          : await pushFollowUp(w, job, chosen),
      );
      await api("Planner", "POST", `/api/work-orders/${job}/cancel`, {
        from: kind === "link" ? "in_progress" : "approved",
        reason: "Raised twice",
      });
      assert.deepEqual(await agreed(w), ["needs_action", true, null], kind);
      await recorded("Technician", w, reading(4));
      assert.deepEqual(await agreed(w), ["needs_action", true, null], kind);
      await repaired(w);
      assert.deepEqual(await agreed(w), ["work_done", true, null], kind);
      await recorded("Technician", w, reading(4));
      assert.equal((await agreed(w))[0], "verified", kind);
    }
  });

  it("doesn't lose a job chosen with no signal to a settlement an abnormal reading had ended", async () => {
    for (const settled of ["verified", "waived"] as const)
      for (const order of orders(["abnormal", "job"] as const)) {
        const w = await walked();
        const job = await repairing(w, {}, false);
        const [first, second, third] = await stamps(3);
        took(
          settled === "verified"
            ? await pushRecheck("Technician", w, reading(4, first))
            : await pushRecheck("Supervisor", w, {
                ...waiver("Pump is being replaced"),
                recorded_at: first,
              }),
        );
        assert.equal((await high(w)).status, settled);
        for (const one of order)
          took(
            one === "abnormal"
              ? await pushRecheck("Technician", w, reading(7, second))
              : await pushLink(w, job, third),
          );
        assert.deepEqual(
          await agreed(w),
          ["linked", true, null],
          `${settled}: ${order.join(", ")}`,
        );
        assert.equal((await high(w)).work_order_id, job);
      }
  });

  it("takes the earlier of two jobs though the later one came first, when the reading lies between them", async () => {
    const w = await walked();
    const [one, two] = [
      await repairing(w, {}, false),
      await repairing(w, {}, false),
    ];
    const [early, read, late] = await stamps(3);
    took(await pushRecheck("Technician", w, reading(4, read)));
    took(await pushLink(w, two, late));
    assert.deepEqual(await agreed(w), ["linked", true, null]);
    took(await pushLink(w, one, early));
    assert.deepEqual(await agreed(w), ["linked", true, null]);
  });

  it("takes a job that was closed or cancelled after it was chosen, and no other one", async () => {
    for (const ended of ["close", "cancel"] as const)
      for (const order of orders(["link", "reading"] as const)) {
        const w = await walked();
        const job = await repairing(w, {}, false);
        const [chosen, read] = await stamps(2);
        if (ended === "close") {
          await move("Repair tech", job, "complete", "in_progress");
          await move("Supervisor", job, "close", "complete");
        } else
          await api("Planner", "POST", `/api/work-orders/${job}/cancel`, {
            from: "in_progress",
            reason: "Raised twice",
          });
        for (const one of order)
          took(
            one === "link"
              ? await pushLink(w, job, chosen)
              : await pushRecheck("Technician", w, reading(4, read)),
          );
        assert.deepEqual(
          await agreed(w).then(([, ...rest]) => rest),
          [true, null],
          `${ended}: ${order.join(", ")}`,
        );
        const other = await walked();
        assert.equal(
          detail(await pushLink(other, job, await stamp())),
          "checklist_finding_work_missing",
          "chosen once it had ended",
        );
      }
  });
});

/**
 * Two phones link or raise a repair with no signal, A before a normal reading
 * and B after it, and a third phone takes the reading. Each is made in turn on
 * its own device, then they reach Hum in the order given.
 */
async function crossed(
  kinds: { A: Repair; B: Repair },
  arrival: readonly Sent[],
) {
  const w = await walked();
  const jobs = {
    A: kinds.A === "link" ? await repairing(w, {}, false) : randomUUID(),
    B: kinds.B === "link" ? await repairing(w, {}, false) : randomUUID(),
  };
  const sender = async (who: string) => {
    const name = `${who}-${randomUUID()}`;
    const device = await h.device(
      person(who),
      name,
      undefined,
      undefined,
      () => true,
    );
    await device.engine.pull();
    return device;
  };
  const phones = {
    A: await sender("Technician"),
    R: await sender("Technician"),
    B: await sender("Planner"),
  };
  const answer = async (one: "A" | "B") => {
    const at = await stamp();
    return kinds[one] === "link"
      ? phones[one].store.create("checklist_finding_response", site, {
          work_order_id: w.order,
          result_id: w.high,
          kind: "link",
          linked_work_order_id: jobs[one],
          decided_at: at,
        })
      : phones[one].store.create(
          "work_order",
          site,
          {
            title: "Reseat relief valve",
            work_type: "corrective",
            urgency: "normal",
            location_id: w.line,
            follow_up_of: w.order,
            follow_up_step_id: w.pressure,
          },
          undefined,
          jobs[one],
        );
  };
  const A = await answer("A");
  const R = phones.R.store.create("checklist_finding_recheck", site, {
    work_order_id: w.order,
    result_id: w.high,
    ...reading(4, await stamp()),
  });
  const B = await answer("B");
  const made = { A, R, B };
  const receipts = {} as Record<Sent, string>;
  for (const one of arrival) {
    await phones[one].engine.push();
    const { rows } = await h.pool.query<{ response: Receipt }>(
      "SELECT response FROM sync_change WHERE change_id = $1",
      [made[one].change_id],
    );
    receipts[one] = detail(rows[0]?.response as Receipt) ?? "refused";
  }
  return { w, jobs, phones, made, receipts };
}
type Repair = "link" | "follow-up";
type Sent = "A" | "R" | "B";
type Crossed = Awaited<ReturnType<typeof crossed>>;

/** What Hum stores of the three, what waits for review, and what each phone holds as refused. */
async function keptOf({ w, phones, made }: Crossed) {
  const names = new Map(
    (["A", "R", "B"] as const).map((one) => [made[one].record_id, one]),
  );
  const ids = async (sql: string) =>
    (await h.pool.query<{ id: string }>(sql, [w.order])).rows
      .map(({ id }) => names.get(id))
      .sort()
      .join("");
  const { rows } = await h.pool.query(
    "SELECT 1 FROM sync_conflict WHERE record_id = ANY($1)",
    [[...names.keys()]],
  );
  return {
    responses: await ids(
      "SELECT id FROM checklist_finding_response WHERE work_order_id = $1",
    ),
    raised: await ids("SELECT id FROM work_order WHERE follow_up_of = $1"),
    rechecks: await ids(
      "SELECT id FROM checklist_finding_recheck WHERE work_order_id = $1",
    ),
    review: rows.length,
    refused: (["A", "R", "B"] as const)
      .filter((one) => phones[one].store.notApplied().length > 0)
      .join(""),
  };
}

// Hum takes one answer to a finding, so the second of these to arrive is
// refused (#1701) unless the reading lies between them. A refused link is no
// repair. Whichever Hum takes keeps the finding open, also one linked after the
// reading, until a normal reading after it is finished (Ife, 2027-01-01).
describe("two repairs chosen with no signal, either side of a normal reading (#1703)", () => {
  const takes = {
    ARB: "A",
    ABR: "A",
    RAB: "A",
    RBA: "AB",
    BRA: "AB",
    BAR: "B",
  };
  for (const A of ["link", "follow-up"] as const)
    for (const B of ["link", "follow-up"] as const)
      it(`waits for a reading after what Hum took, in all six orders: A a ${A}, B a ${B}`, async () => {
        const kinds = { A, B };
        for (const arrival of orders(["A", "R", "B"] as const)) {
          const what = arrival.join("") as keyof typeof takes;
          const c = await crossed(kinds, arrival);
          const taken = takes[what];
          const of = (kind: Repair) =>
            (["A", "B"] as const)
              .filter((one) => taken.includes(one) && kinds[one] === kind)
              .join("");
          const answer = (one: "A" | "B") =>
            taken.includes(one) ? "applied" : "checklist_finding_linked";
          assert.deepEqual(
            c.receipts,
            { A: answer("A"), R: "applied", B: answer("B") },
            what,
          );
          assert.deepEqual(
            await keptOf(c),
            {
              responses: of("link"),
              raised: of("follow-up"),
              rechecks: "R",
              review: 0,
              refused: taken === "AB" ? "" : taken === "A" ? "B" : "A",
            },
            what,
          );
          assert.deepEqual(await agreed(c.w), ["linked", true, null], what);
          const jobs = (["A", "B"] as const).filter((x) => taken.includes(x));
          for (const one of jobs)
            if (kinds[one] === "follow-up") await started(c.jobs[one]);
          const [early, done, later] = await stamps(3);
          for (const one of jobs) took(await pushComplete(c.jobs[one], done));
          const waits = ["work_done", true, null];
          assert.deepEqual(await agreed(c.w), waits, `${what}, finished`);
          for (const at of [early, done]) {
            took(await pushRecheck("Technician", c.w, reading(4, at)));
            assert.deepEqual(
              await agreed(c.w),
              waits,
              `${what}, read ${at === done ? "as" : "before"} it finished`,
            );
          }
          const id = randomUUID();
          took(
            await pushRecheck("Technician", c.w, reading(4, later), {
              record_id: id,
            }),
          );
          assert.deepEqual(await agreed(c.w), ["verified", false, id], what);
        }
      });

  it("opens a finding verified after repair A when Hum takes repair B", async () => {
    for (const ended of ["finished", "cancelled"] as const) {
      const w = await walked();
      const [A, B] = [
        await repairing(w, {}, false),
        await repairing(w, {}, false),
      ];
      const [chosen, done, read, later] = await stamps(4);
      const first = randomUUID();
      took(
        await pushRecheck("Technician", w, reading(4, read), {
          record_id: first,
        }),
      );
      took(await pushLink(w, B, later));
      // A and its Complete come last, and the reading was after them.
      took(await pushLink(w, A, chosen));
      took(await pushComplete(A, done));
      assert.deepEqual(await agreed(w), ["linked", true, null]);
      assert.equal((await high(w)).work_order_id, B);
      if (ended === "finished") took(await pushComplete(B, await stamp()));
      else
        await api("Planner", "POST", `/api/work-orders/${B}/cancel`, {
          from: "in_progress",
          reason: "Raised twice",
        });
      assert.deepEqual(await agreed(w), ["work_done", true, null], ended);
      const again = await pushRecheck("Technician", w, reading(4));
      took(again);
      const [status, open, by] = await agreed(w);
      assert.deepEqual([status, open], ["verified", false], ended);
      assert.notEqual(by, first, "the earlier reading never counts again");
    }
  });

  it("refuses repair B while the finished repair A answers the finding, and that changes nothing", async () => {
    for (const kind of ["link", "follow-up"] as const) {
      const w = await walked();
      await repaired(w);
      const B = kind === "link" ? await repairing(w, {}, false) : randomUUID();
      took(await pushRecheck("Technician", w, reading(4)));
      const before = await agreed(w);
      assert.equal(before[0], "verified");
      const at = await stamp();
      assert.equal(
        detail(
          kind === "link"
            ? await pushLink(w, B, at)
            : await pushFollowUp(w, B, at),
        ),
        "checklist_finding_linked",
      );
      assert.deepEqual(await agreed(w), before);
    }
  });

  it("keeps a reading taken after the work was finished, though that was linked later", async () => {
    const w = await walked();
    const job = await repairing(w, {}, false);
    const [done, read, chosen] = await stamps(3);
    took(await pushComplete(job, done));
    const id = randomUUID();
    took(
      await pushRecheck("Technician", w, reading(4, read), { record_id: id }),
    );
    took(await pushLink(w, job, chosen));
    assert.deepEqual(await agreed(w), ["verified", false, id]);
  });

  it("keeps the earlier one refused when its phone sends the same change again", async () => {
    for (const A of ["link", "follow-up"] as const) {
      const c = await crossed({ A, B: "link" }, ["B", "A", "R"]);
      const { rows } = await h.pool.query(
        "SELECT payload, device_id FROM sync_change WHERE change_id = $1",
        [c.made.A.change_id],
      );
      const [again] = await h.sync.push(
        {
          person_id: person("Technician"),
          device_id: rows[0].device_id,
          client: "phone",
        },
        [rows[0].payload],
      );
      assert.equal(detail(again as Receipt), "checklist_finding_linked");
      assert.deepEqual(await agreed(c.w), ["linked", true, null]);
      // As a new change, which no screen sends, it is judged anew: made before
      // the reading, and B after it.
      took(
        await push(
          { person_id: person("Technician"), device_id: rows[0].device_id },
          { ...rows[0].payload, change_id: randomUUID() },
        ),
      );
      assert.deepEqual(await agreed(c.w), ["linked", true, null]);
    }
  });
});

describe("a repair Hum hasn't taken (#1703)", () => {
  /** Sends the one made before the reading from someone whose access ended. */
  async function hold(w: Walk, kind: Repair, job: string, at: string) {
    const who = kind === "link" ? "Technician" : "Planner";
    const { rows: author } = await h.pool.query(
      "SELECT access_generation FROM person WHERE id = $1",
      [person(who)],
    );
    const access = { access: author[0].access_generation + 1 };
    const held =
      kind === "link"
        ? await pushLink(w, job, at, access)
        : await pushFollowUp(w, job, at, access);
    assert.equal(held.outcome, "late", JSON.stringify(held));
    const { rows } = await h.pool.query(
      "SELECT id FROM sync_conflict WHERE site_id = $1 ORDER BY sync_seq DESC LIMIT 1",
      [site],
    );
    return async () => {
      took(
        await push(await phoneOf("Supervisor"), {
          table: "sync_conflict",
          record_id: rows[0].id,
          op: "command",
          fields: { kind: "accept", seen: 0 },
        }),
      );
      skew += REVIEW_UNDO_GRACE_MS + 1;
      await h.sync.finalizeDue();
    };
  }

  async function heldReview(w: Walk) {
    const path = `/api/sites/${site}/conflicts`;
    const queue = reviewQueueOf(
      parseConflictsView(await api("Supervisor", "GET", path)),
    );
    const item = queue.items.find((i) => i.entry.fields.result_id === w.high);
    assert.ok(item);
    const context = item.record?.current_fields?.inspection;
    const view = recheckReview(item.entry.fields, context);
    assert.ok(view);
    const limited = await api("Viewer", "GET", path);
    const marker = limited.review.find(
      (i: Answer) => i.row.id === item.entry.id,
    );
    assert.equal(marker?.record?.current_fields?.inspection, undefined);
    return { item, view };
  }

  it("Review retains the governing waiver after a later offline normal reading before completion", async () => {
    const w = await walked();
    const repair = await repairing(w);
    const reason = "Instrument replaced at shutdown";
    await recorded("Supervisor", w, waiver(reason));
    const [read, chosen] = await stamps(2);
    took(
      await pushRecheck("Technician", w, reading(4, read), { made_at: read }),
    );
    await move("Repair tech", repair, "complete", "in_progress");
    const truth = await high(w);
    assert.equal(truth.status, "waived");
    assert.equal(truth.rechecks.at(-1)?.reading, 4);
    const waiverRow = truth.rechecks.find((r) => r.id === truth.settled_by);
    assert.ok(waiverRow);
    await hold(w, "link", await repairing(w, {}, false), chosen);
    const { view } = await heldReview(w);
    const now = view.lines.find((line) => line.startsWith(recheckWords.now));
    assert.ok(now?.includes(recheckWords.waived), now);
    assert.ok(view.current.includes(reason));
    assert.ok(view.current.includes(waiverRow.recorded_by_name));
    assert.equal(
      Date.parse(view.current.split(" · ").at(-1) ?? ""),
      Date.parse(waiverRow.recorded_at),
    );
  });

  it("Review distinguishes the submitted link from the standing repair", async () => {
    const w = await walked();
    const current = await repairing(w);
    const proposed = await repairing(w, {}, false);
    const code = async (id: string) =>
      (
        await h.pool.query<{ code: string }>(
          "SELECT code FROM work_order WHERE id=$1",
          [id],
        )
      ).rows[0]?.code;
    const standing = await code(current);
    const sent = await code(proposed);
    assert.ok(standing && sent && standing !== sent);
    await hold(w, "link", proposed, await stamp());
    const { item, view } = await heldReview(w);
    assert.ok(
      view.lines.some(
        (line) =>
          line.startsWith(recheckWords.repair) && line.includes(standing),
      ),
    );
    assert.ok(view.submitted.includes(sent), JSON.stringify(view));
    assert.ok(
      view.lines.some(
        (line) => line.includes(sent) && !line.includes(standing),
      ),
    );
    assert.ok(comparisonOf(item).some((row) => String(row.now).includes(sent)));
    assert.equal((await high(w)).work_order_id, current);
  });

  it("Review withholds the proposed job code when it belongs to another site", async () => {
    const w = await walked();
    const foreign = await withActor(h.appPool, h.admin, async (tx) => {
      const location = await createRecord(tx, "location", {
        site_id: otherSite,
        name: "Other line",
      });
      return createRecord(tx, "work_order", {
        site_id: otherSite,
        location_id: location.id,
        title: "Inspect cooling loop",
        work_type: "inspection",
        status: "approved",
        urgency: "normal",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(),
      });
    });
    assert.ok("code" in foreign && typeof foreign.code === "string");
    const foreignCode = foreign.code;
    assert.ok(foreignCode);
    await hold(w, "link", String(foreign.id), await stamp());
    const { item, view } = await heldReview(w);
    assert.equal(item.entry.fields.linked_work_order_id, foreign.id);
    assert.equal(view.submitted, "");
    assert.ok(
      !JSON.stringify(item.record?.current_fields?.inspection).includes(
        foreignCode,
      ),
    );
    assert.ok(
      !comparisonOf(item).some((row) => String(row.now).includes(foreignCode)),
    );
  });

  it("changes nothing while held for review, and opens the finding once accepted", async () => {
    for (const kind of ["link", "follow-up"] as const)
      for (const order of [
        ["held", "reading", "accepted"],
        ["reading", "held", "accepted"],
        ["held", "accepted", "reading"],
      ] as const) {
        const w = await walked();
        const job =
          kind === "link" ? await repairing(w, {}, false) : randomUUID();
        const [chosen, read] = await stamps(2);
        const id = randomUUID();
        let accept = async () => {};
        for (const one of order) {
          if (one === "held") accept = await hold(w, kind, job, chosen);
          else if (one === "accepted") await accept();
          else
            took(
              await pushRecheck("Technician", w, reading(4, read), {
                record_id: id,
              }),
            );
          const done = order.slice(0, order.indexOf(one) + 1);
          if (kind === "link") {
            await h.sync.finalizeDue();
            const alerts = await h.pool.query(
              "SELECT payload FROM hum_event WHERE kind='recheck_reopened' AND record_id=$1",
              [w.order],
            );
            assert.deepEqual(
              alerts.rows.map((r) => r.payload),
              done.includes("accepted") &&
                order.indexOf("reading") < order.indexOf("accepted")
                ? [{ person_ids: [person("Repair tech")], step_id: w.pressure }]
                : [],
            );
          }
          assert.deepEqual(
            await agreed(w),
            done.includes("accepted")
              ? ["linked", true, null]
              : done.includes("reading")
                ? ["verified", false, id]
                : ["needs_action", true, null],
            `${kind}: ${done.join(", ")}`,
          );
        }
      }
  });

  it("changes nothing when refused, before or after the reading arrives", async () => {
    for (const kind of ["link", "follow-up"] as const)
      for (const order of orders(["refused", "reading"] as const)) {
        const w = await walked();
        const job = await repairing(w, {}, false);
        const [chosen, read] = await stamps(2);
        const id = randomUUID();
        for (const one of order)
          if (one === "reading")
            took(
              await pushRecheck("Technician", w, reading(4, read), {
                record_id: id,
              }),
            );
          else {
            const phone = await phoneOf("Repair tech");
            const receipt = await push(phone, {
              ...(kind === "link"
                ? {
                    table: "checklist_finding_response",
                    fields: {
                      work_order_id: w.order,
                      result_id: w.high,
                      kind: "link",
                      linked_work_order_id: job,
                      decided_at: chosen,
                    },
                  }
                : {
                    table: "work_order",
                    fields: {
                      title: "Reseat relief valve",
                      work_type: "corrective",
                      urgency: "normal",
                      location_id: w.line,
                      follow_up_of: w.order,
                      follow_up_step_id: w.pressure,
                    },
                  }),
              record_id: randomUUID(),
              op: "create",
              made_at: chosen,
            });
            assert.equal(receipt.outcome, "refused", JSON.stringify(receipt));
          }
        assert.deepEqual(
          await agreed(w),
          ["verified", false, id],
          `${kind}: ${order.join(", ")}`,
        );
      }
  });

  it("leaves a waiver in force when Hum takes it later, until another abnormal reading", async () => {
    for (const kind of ["link", "follow-up"] as const)
      for (const order of orders(["waiver", "job"] as const)) {
        const w = await walked();
        const job =
          kind === "link" ? await repairing(w, {}, false) : randomUUID();
        const [waived, chosen] = await stamps(2);
        const id = randomUUID();
        for (const one of order)
          took(
            one === "waiver"
              ? await pushRecheck(
                  "Supervisor",
                  w,
                  {
                    ...waiver("Pump is being replaced"),
                    recorded_at: waived,
                  },
                  { record_id: id },
                )
              : kind === "link"
                ? await pushLink(w, job, chosen)
                : await pushFollowUp(w, job, chosen),
          );
        const what = `${kind}: ${order.join(", ")}`;
        assert.deepEqual(await agreed(w), ["waived", false, id], what);
        await recorded("Technician", w, reading(7));
        assert.deepEqual(await agreed(w), ["linked", true, null], what);
      }
  });
});

describe("a waiver made with no signal (#1703)", () => {
  /** Waived, read high again, then waived again with no signal. */
  async function twice(order: readonly ("abnormal" | "waiver")[]) {
    const w = await walked();
    const [first, high2, second] = await stamps(3);
    const id = randomUUID();
    took(
      await pushRecheck("Supervisor", w, {
        ...waiver("Pump is being replaced"),
        recorded_at: first,
      }),
    );
    for (const one of order)
      took(
        one === "abnormal"
          ? await pushRecheck("Technician", w, reading(7, high2))
          : await pushRecheck(
              "Supervisor",
              w,
              { ...waiver("Still being replaced"), recorded_at: second },
              { record_id: id },
            ),
      );
    return { w, id };
  }

  it("is kept and decides whether it or the abnormal reading before it arrives first", async () => {
    for (const order of orders(["abnormal", "waiver"] as const)) {
      const { w, id } = await twice(order);
      assert.deepEqual(
        await agreed(w),
        ["waived", false, id],
        order.join(", then "),
      );
      assert.equal((await high(w)).rechecks.length, 3);
    }
  });

  it("is kept after a normal reading too, by when it was made", async () => {
    for (const repair of [false, true]) {
      const w = await walked();
      if (repair) await repaired(w);
      const [waived, read] = await stamps(2);
      const id = randomUUID();
      took(
        await pushRecheck("Technician", w, reading(4, read), { record_id: id }),
      );
      // Made while the phone had signal, and sent only once it had it again.
      took(
        await pushRecheck(
          "Supervisor",
          w,
          { ...waiver("Gauge is removed"), recorded_at: waived },
          { made_at: waived, made_offline: false },
        ),
      );
      assert.deepEqual(await agreed(w), ["verified", false, id]);
      assert.equal((await high(w)).rechecks.length, 2);
    }
  });

  it("keeps its other rules: the right to Close, a reason, one id for one waiver", async () => {
    const { w } = await twice(["waiver", "abnormal"]);
    const [author] = [await member(`Closer ${lines}`, ["Supervisor"])];
    const phone = await phoneOf(`Closer ${lines}`);
    const change = {
      table: "checklist_finding_recheck",
      record_id: randomUUID(),
      op: "create" as const,
      fields: {
        work_order_id: w.order,
        result_id: w.high,
        ...waiver("Spare is on its way"),
        recorded_at: await stamp(),
      },
    };
    const sent = { ...change, change_id: randomUUID() };
    const first = await push(phone, sent);
    took(first);
    took(await push(phone, { ...change, change_id: randomUUID() }));
    const before = (await high(w)).rechecks.length;
    assert.equal(before, 4, "one record for both sends");
    const other = {
      ...change,
      fields: { ...change.fields, reason: "Another reason" },
    };
    assert.equal(detail(await push(phone, other)), "id_taken");
    for (const reason of ["", " \n"])
      assert.equal(
        detail(await pushRecheck("Supervisor", w, waiver(reason))),
        "bad_request",
      );
    await changeRoles(author, ["Technician"]);
    const late = await push(phone, {
      ...change,
      record_id: randomUUID(),
    });
    assert.equal(
      late.outcome === "refused" && late.reason,
      "not_allowed",
      "the right was taken away before it arrived",
    );
    assert.equal((await high(w)).rechecks.length, before);
  });

  it("gives nobody with signal a way past a finding already settled", async () => {
    const w = await walked();
    await recorded("Technician", w, reading(4));
    const past = "2026-01-01T00:00:00.000Z";
    assert.deepEqual(
      refusedAs(
        await recheck("Supervisor", w, {
          ...waiver("Fine"),
          recorded_at: past,
        }),
      ),
      [409, "checklist_finding_settled"],
    );
    for (const more of [
      { made_offline: true },
      { offline: true },
      { made_at: past },
    ])
      assert.deepEqual(
        refusedAs(
          await recheck("Supervisor", w, { ...waiver("Fine"), ...more }),
        ),
        [400, "bad_request"],
      );
    assert.equal(
      detail(
        await pushRecheck("Supervisor", w, waiver("Fine"), {
          made_offline: false,
        }),
      ),
      "checklist_finding_settled",
    );
    // The database refuses it from any other writer too.
    await assert.rejects(
      withActor(h.pool, person("Supervisor"), async (tx) => {
        await tx.client.query(
          "SELECT set_config('hum.source', 'person', true), set_config('hum.actor_role', 'Supervisor', true)",
        );
        await tx.client.query(
          `INSERT INTO checklist_finding_recheck
             (site_id, work_order_id, result_id, step_id, kind, reason, recorded_at)
           VALUES ($1, $2, $3, $4, 'waiver', 'Fine', $5)`,
          [site, w.order, w.high, w.pressure, past],
        );
      }),
      /checklist_finding_settled/,
    );
    assert.equal((await high(w)).rechecks.length, 1);
  });
});

describe("times within one millisecond (#1703)", () => {
  const SECOND = "2026-12-20T10:00:00";
  const at = (micros: number) =>
    `${SECOND}.${String(micros).padStart(6, "0")}Z`;
  /** The abnormal reading at .100900, and its repair's moves far from it. */
  async function readAt(w: Walk, micros: number) {
    await forced("UPDATE checklist_result SET recorded_at = $2 WHERE id = $1", [
      w.high,
      at(micros),
    ]);
  }

  it("order a normal reading against the abnormal one, with and without a repair", async () => {
    for (const repair of [true, false])
      for (const [normal, settles] of [
        [100_500, false],
        [100_900, false],
        [100_901, true],
      ] as const) {
        const w = await walked();
        await readAt(w, 100_900);
        if (repair) {
          const job = await repaired(w);
          await forced(
            `UPDATE work_order_event SET made_at = $2, created_at = $2 WHERE work_order_id = $1`,
            [job, at(50)],
          );
          await forced(
            "UPDATE checklist_finding_response SET decided_at = $2 WHERE result_id = $1",
            [w.high, at(40)],
          );
        }
        took(await pushRecheck("Technician", w, reading(4, at(normal))));
        const open = repair ? "work_done" : "needs_action";
        assert.equal(
          (await agreed(w))[0],
          settles ? "verified" : open,
          `${repair ? "with" : "no"} repair, .${normal}`,
        );
        const view = await api(
          "Viewer",
          "GET",
          `/api/work-orders/${w.order}/checklist`,
        );
        assert.equal(
          view.results.find((r: Answer) => r.id === w.high).recorded_at,
          at(100_900),
        );
      }
  });

  it("order a normal reading against the repair's finish, and a link against the reading", async () => {
    for (const [linked, finished, normal, status] of [
      [100_100, 200_900, 200_500, "work_done"],
      [100_100, 200_500, 200_900, "verified"],
      // Linked just after the reading or just before it, it waits all the same.
      [200_900, 300_000, 200_500, "work_done"],
      [200_500, 300_000, 200_900, "work_done"],
    ] as const) {
      const w = await walked();
      await readAt(w, 100_000);
      const job = await repaired(w);
      await forced(
        `UPDATE work_order_event SET made_at = $2, created_at = $3
         WHERE work_order_id = $1 AND to_status = 'complete'`,
        [job, at(finished), at(finished + 50)],
      );
      await forced(
        "UPDATE checklist_finding_response SET decided_at = $2 WHERE result_id = $1",
        [w.high, at(linked)],
      );
      took(await pushRecheck("Technician", w, reading(4, at(normal))));
      assert.equal(
        (await agreed(w))[0],
        status,
        `linked .${linked}, finished .${finished}, read .${normal}`,
      );
    }
  });

  it("tell two sends of one id apart", async () => {
    const w = await walked();
    const made = { id: randomUUID(), ...reading(4, at(300_500)) };
    for (const [recorded_at, status] of [
      [at(300_500), 201],
      [at(300_500), 201],
      [at(300_900), 409],
      [`${SECOND}.3005+00:00`, 201],
    ] as const)
      assert.equal(
        (await recheck("Technician", w, { ...made, recorded_at })).status,
        status,
        recorded_at,
      );
    // A time ahead of Hum's clock is kept as Hum's, and sent again it is the same.
    const ahead = {
      id: randomUUID(),
      ...reading(4, new Date(Date.now() + 3_600_000).toISOString()),
    };
    for (let i = 0; i < 2; i++)
      assert.equal((await recheck("Technician", w, ahead)).status, 201);
    assert.equal((await high(w)).rechecks.length, 2);
  });
});

describe("times within one millisecond, as devices send them (#1703)", () => {
  /** A millisecond gone by, to name each of its microseconds. */
  async function instant() {
    const ms = (await stamp()).slice(0, -1);
    return (micros: number) => `${ms}${String(micros).padStart(3, "0")}Z`;
  }
  /** The same moment on a clock this far from UTC. */
  function zoned(at: string, offset: "+05:30" | "-06:00") {
    const minutes = offset === "+05:30" ? 330 : -360;
    const local = new Date(Date.parse(at) + minutes * 60_000).toISOString();
    return `${local.slice(0, 19)}${at.slice(19, -1)}${offset}`;
  }
  const whole = (column: string) =>
    `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
  const storedAt = async (sql: string, id: string) =>
    (await h.pool.query<{ at: string }>(sql, [id])).rows.map((r) => r.at);
  const finishedAt = (job: string) =>
    storedAt(
      `SELECT ${whole("made_at")} AS at FROM work_order_event
       WHERE work_order_id = $1 AND to_status = 'complete'`,
      job,
    );
  /** One recheck's time, as the database, the API and a phone that pulled it have it. */
  async function readAs(w: Walk, id: string, at: string) {
    assert.deepEqual(
      await storedAt(
        `SELECT ${whole("recorded_at")} AS at FROM checklist_finding_recheck WHERE id = $1`,
        id,
      ),
      [at],
    );
    const timeIn = (f: ChecklistFinding) =>
      f.rechecks.find((r) => r.id === id)?.recorded_at ?? "";
    assert.equal(microseconds(timeIn(await high(w))), microseconds(at));
    assert.equal(microseconds(timeIn(await onPhone(w))), microseconds(at));
  }

  it("order a reading against the repair's Complete, whichever arrives first and in any time zone", async () => {
    for (const [done, read, status] of [
      [900, 500, "work_done"],
      [500, 500, "work_done"],
      [500, 900, "verified"],
    ] as const)
      for (const order of orders(["reading", "complete"] as const))
        for (const zones of [false, true]) {
          const w = await walked();
          const job = await repairing(w);
          const at = await instant();
          const id = randomUUID();
          const send = {
            reading: () =>
              pushRecheck(
                "Technician",
                w,
                reading(4, zones ? zoned(at(read), "-06:00") : at(read)),
                { record_id: id },
              ),
            complete: () =>
              pushComplete(job, zones ? zoned(at(done), "+05:30") : at(done)),
          };
          for (const one of order) took(await send[one]());
          const what = `finished .${done}, read .${read}: ${order.join(", ")}${zones ? ", zoned" : ""}`;
          assert.deepEqual(await finishedAt(job), [at(done)], what);
          await readAs(w, id, at(read));
          assert.deepEqual(
            await agreed(w),
            status === "verified"
              ? ["verified", false, id]
              : ["work_done", true, null],
            what,
          );
        }
  });

  it("order a reading against the abnormal one, whether its own time or the change's says when", async () => {
    for (const named of ["recorded_at", "made_at"] as const)
      for (const [found, read, status] of [
        [900, 500, "needs_action"],
        [500, 500, "needs_action"],
        [500, 900, "verified"],
      ] as const) {
        const at = await instant();
        const w = await walked({ [named]: at(found) });
        const id = randomUUID();
        took(
          await pushRecheck(
            "Technician",
            w,
            named === "recorded_at" ? reading(4, at(read)) : reading(4),
            {
              record_id: id,
              ...(named === "made_at" && { made_at: at(read) }),
            },
          ),
        );
        const what = `${named}: found .${found}, read .${read}`;
        assert.deepEqual(
          await storedAt(
            `SELECT ${whole("recorded_at")} AS at FROM checklist_result WHERE id = $1`,
            w.high,
          ),
          [at(found)],
          what,
        );
        await readAs(w, id, at(read));
        assert.deepEqual(
          await agreed(w),
          status === "verified"
            ? ["verified", false, id]
            : ["needs_action", true, null],
          what,
        );
      }
  });

  it("admit a job chosen no later than the reading that verified the finding, and one chosen after it only with no signal", async () => {
    for (const kind of ["link", "follow-up"] as const)
      for (const offline of [false, true])
        for (const [chosen, read] of [
          [500, 900],
          [500, 500],
          [900, 500],
        ] as const) {
          const w = await walked();
          const job =
            kind === "link" ? await repairing(w, {}, false) : randomUUID();
          const at = await instant();
          const id = randomUUID();
          took(
            await pushRecheck("Technician", w, reading(4, at(read)), {
              record_id: id,
            }),
          );
          assert.deepEqual(await agreed(w), ["verified", false, id]);
          const sent = { made_offline: offline };
          const receipt =
            kind === "link"
              ? await pushLink(w, job, at(chosen), sent)
              : await pushFollowUp(w, job, at(chosen), sent);
          const what = `${kind} .${chosen}, read .${read}, ${offline ? "no " : ""}signal`;
          const admitted = offline || chosen <= read;
          assert.equal(
            detail(receipt),
            admitted ? "applied" : "checklist_finding_decided",
            what,
          );
          assert.deepEqual(
            await agreed(w),
            admitted ? ["linked", true, null] : ["verified", false, id],
            what,
          );
          const made = await storedAt(
            kind === "link"
              ? `SELECT ${whole("decided_at")} AS at FROM checklist_finding_response
                 WHERE linked_work_order_id = $1`
              : `SELECT ${whole("made_at")} AS at FROM work_order_event
                 WHERE work_order_id = $1 AND to_status IS NOT NULL`,
            job,
          );
          assert.deepEqual(
            kind === "link" && !admitted ? [] : made,
            admitted ? [at(chosen)] : [],
            what,
          );
        }
  });

  it("keep the moment of a time written any way a device's clock reads, as the change's own", async () => {
    for (const [write, kept] of [
      [(t: string) => `${t.slice(0, 19)}.1234567Z`, ".123457"],
      [(t: string) => new Date(t).toUTCString(), ".000000"],
      [
        (t: string) =>
          `${new Date(t).toUTCString().slice(5, 25)}.1239 GMT+0000 (UTC)`,
        ".123900",
      ],
    ] as const) {
      const w = await walked();
      const job = await repairing(w);
      const t = new Date(Date.now() - 2_000).toISOString();
      const sent = write(t);
      const expected = [`${t.slice(0, 19)}${kept}Z`];
      const id = randomUUID();
      took(await pushComplete(job, sent));
      assert.deepEqual(await finishedAt(job), expected, sent);
      took(
        await pushRecheck("Technician", w, reading(4, sent), {
          record_id: id,
        }),
      );
      await readAs(w, id, expected[0] as string);
      assert.equal((await agreed(w))[0], "work_done", "read as it finished");
    }
  });
});
