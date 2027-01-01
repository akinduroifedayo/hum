import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AuditEntryView,
  auditDisplayFields,
  type ChecklistFinding,
  dayIn,
} from "@hum/session";
import type { Change, Receipt } from "@hum/sync";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import {
  callHeaders,
  closeOutRuleAt,
  noCloseOutRequired,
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

/** A Complete route walk with a failed guard and an abnormal pressure. */
async function walked() {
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
      start_on: dayIn("UTC", new Date(Date.now() - 7 * 86_400_000)),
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
      fields: { work_order_id: order, ...fields },
    });
    assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));
  }
  await move("Technician", order, "complete", "in_progress");
  return w;
}
type Walk = Awaited<ReturnType<typeof walked>>;

/** A repair linked to the abnormal reading, started by its lead. */
async function repairing(w: Walk, more: Answer = {}) {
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
  if (!more.follow_up_step_id) await link(w, job);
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
  site = (await h.createSite("Sample Works", [])).id;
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
    const early = await recorded("Technician", w, reading(4));
    assert.ok(early, "a normal reading with no repair is kept");
    assert.deepEqual(await state(w), ["needs_action", true]);
    const job = await repairing(w);
    const during = await stamp();
    await recorded("Technician", w, reading(4));
    assert.deepEqual(await state(w), ["linked", true]);
    await move("Repair tech", job, "complete", "in_progress");
    assert.deepEqual(await state(w), ["work_done", true]);
    // Sent now, but read before the repair was finished.
    await recorded("Technician", w, reading(4, during));
    assert.deepEqual(await state(w), ["work_done", true]);
    assert.equal((await high(w)).rechecks.length, 3, "each is still shown");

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
