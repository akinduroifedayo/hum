import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  DEFAULT_TIME_CATEGORIES,
  dayIn,
  parseAgentWithKey,
  parseApprovalRules,
  type Role,
} from "@hum/session";
import { briefFrom, briefRequest } from "../src/approval-brief.ts";
import {
  type ApprovalEvidence,
  createApprovalEvidenceService,
} from "../src/approval-evidence.ts";
import { createLabourService } from "../src/labour.ts";
import { createWorkOrderApprovalDecisionsService } from "../src/work-order-approval-decisions.ts";
import {
  callHeaders,
  noonZone,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

const PEOPLE = {
  Ada: "Admin",
  Grace: "Manager",
  Sam: "Supervisor",
  Lee: "Supervisor",
  Priya: "Planner",
  Dana: "Technician",
  Vic: "Viewer",
  Rita: "Requester",
} as const satisfies Record<string, Role>;
type Who = keyof typeof PEOPLE;

let h: SyncHarness;
let evidence: ReturnType<typeof createApprovalEvidenceService>;
let decisions: ReturnType<typeof createWorkOrderApprovalDecisionsService>;
let site = "";
let line = "";
let press = "";
let twin = "";
let agent = "";
let outsider = "";
let codes = 0;
const zone = noonZone();
const people = new Map<Who, string>();
const tokens = new Map<Who, string>();
const members = new Map<Who, string>();
const id = (who: Who) => people.get(who) as string;

async function ok(who: Who, method: string, path: string, body?: unknown) {
  const res = await h.app.request(`http://hum.test${path}`, {
    method,
    headers: callHeaders(h.bearer(tokens.get(who) ?? "")),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  // biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
  const answer = (await res.json()) as any;
  assert.ok(res.status < 300, `${res.status} ${JSON.stringify(answer)}`);
  return answer;
}

/** Rows a test needs in a state their own rules would take many steps to reach. */
const direct = (sql: string, values: unknown[]) =>
  withActor(h.pool, h.admin, async ({ client }) => {
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(sql, values);
  });

const rules = async (method: string, path = "", body?: unknown) =>
  parseApprovalRules(
    await ok("Ada", method, `/api/sites/${site}/approval-rules${path}`, body),
  );
const rule = (over: object = {}) =>
  rules("POST", "", {
    name: "Big jobs",
    work_type: null,
    cost_over: null,
    location_id: null,
    asset_id: null,
    approver_person_id: id("Grace"),
    approver_role: null,
    backup_person_id: id("Sam"),
    forbid_own_request: false,
    ...over,
  });

/** A work order that asks for approval, and its approval's id. */
async function ask(over: object = {}, who: Who = "Priya") {
  const { work_order } = await ok(
    who,
    "POST",
    `/api/sites/${site}/work-orders`,
    {
      asset_id: press,
      location_id: null,
      title: "Replace press seal",
      work_type: "corrective",
      sub_type_id: null,
      description: "Seal weeps and slows the line.",
      estimated_hours: null,
      urgency: "high",
      ...over,
    },
  );
  const { rows } = await h.pool.query<{ id: string; version: number }>(
    `SELECT id, version FROM work_order_approval
     WHERE work_order_id = $1 AND state = 'waiting'`,
    [work_order.id],
  );
  return {
    order: work_order.id as string,
    code: work_order.code as string,
    approval: rows[0]?.id ?? "",
    version: rows[0]?.version ?? 0,
  };
}

const minutesAgo = (n: number) =>
  new Date(Date.now() - n * 60_000).toISOString();

interface Past {
  asset?: string;
  day?: number;
  remedy?: string;
  parts?: { name: string; quantity: number }[];
}
/** A finished work order, with only what its close-out says. */
async function past({ asset = press, day = 1, remedy, parts }: Past = {}) {
  const order = randomUUID();
  const code = `EX-${++codes}`;
  await direct(
    `INSERT INTO work_order (id, site_id, code, asset_id, location_id, title, work_type,
       status, status_since, urgency, priority, target_from, finish_by, lead_id)
     VALUES ($1, $2, $3, $4, $5, 'Press leaks', 'corrective', 'complete', $6, 'normal', 3, $6, $6, $7)`,
    [
      order,
      site,
      code,
      asset,
      line,
      `2026-08-0${day}T10:00:00.000Z`,
      id("Dana"),
    ],
  );
  if (remedy || parts)
    await direct(
      `INSERT INTO work_order_closeout (id, site_id, remedy, parts_used)
       VALUES ($1, $2, $3, $4)`,
      [
        order,
        site,
        remedy ? JSON.stringify({ key: "other", text: remedy }) : null,
        JSON.stringify(parts ?? []),
      ],
    );
  return { id: order, code };
}
/** Time as Hum takes it, so the database records its cost. */
const time = (order: string, minutes: number, from = 200) =>
  withActor(h.pool, id("Dana"), ({ client }) =>
    client.query(
      `INSERT INTO work_order_time (site_id, work_order_id, person_id, kind, started_at, ended_at)
       VALUES ($1, $2, $3, 'manual', $4, $5)`,
      [site, order, id("Dana"), minutesAgo(from), minutesAgo(from - minutes)],
    ),
  );
/** A part issued from stock. `noCost` is how Hum records one it has no price for. */
async function issue(
  order: string,
  unitCost: number,
  quantity = 1,
  noCost = false,
) {
  const part = randomUUID();
  await direct(
    `INSERT INTO part (id, organisation_id, code, name, stock_unit)
     SELECT $1::uuid, organisation_id, ($1::uuid)::text, 'Shaft seal', 'each' FROM site WHERE id = $2`,
    [part, site],
  );
  await direct(
    `INSERT INTO part_movement (id, site_id, part_id, part_bin_id, work_order_id,
       quantity, unit_cost, amount, currency, no_cost, made_at)
     VALUES ($1, $2, $3, $3, $4, $5, $6, $7, 'EUR', $8, now())`,
    [
      randomUUID(),
      site,
      part,
      order,
      quantity,
      unitCost,
      unitCost * quantity,
      noCost,
    ],
  );
}
const setRate = (rate: string | null) =>
  ok("Ada", "POST", `/api/sites/${site}/labour-rates`, {
    target: { kind: "site_default" },
    rate,
    from: dayIn(zone, new Date()),
  });
async function openLabour(open: boolean) {
  await direct("DELETE FROM site_labour_setting WHERE site_id = $1", [site]);
  await direct(
    `INSERT INTO site_labour_setting (site_id, labour_cost_open, categories)
     VALUES ($1, $2, $3)`,
    [site, open, JSON.stringify(DEFAULT_TIME_CATEGORIES)],
  );
}

const setRoles = (who: Who, roles: Role[]) =>
  withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "site_member", members.get(who) as string, { roles }),
  );

async function read(who: Who, approval: string): Promise<ApprovalEvidence> {
  const answer = await evidence.read(id(who), approval);
  assert.ok("evidence" in answer, JSON.stringify(answer));
  assert.equal(answer.brief, null);
  return answer.evidence;
}
/** Why a person reads an approval, or why they can't. */
async function readerOf(person: string, approval: string) {
  const answer = await evidence.read(person, approval);
  return "error" in answer ? answer.error : answer.evidence.reader;
}

before(async () => {
  h = await startSyncHarness();
  const labour = createLabourService({ pool: h.appPool });
  evidence = createApprovalEvidenceService({
    pool: h.appPool,
    similarFixes: services(h.appPool).workOrders.similarFixes,
    labour,
  });
  decisions = createWorkOrderApprovalDecisionsService({ pool: h.appPool });
  people.set("Ada", h.admin);
  for (const who of Object.keys(PEOPLE) as Who[])
    if (who !== "Ada") people.set(who, await h.person(`${who} Sample`));
  outsider = await h.person("Omar Sample");
  site = (await h.createSite("Example Mill", [], undefined, zone)).id;
  await h.createSite("Example Yard", [outsider], ["Manager"]);
  await withActor(h.pool, h.admin, async (tx) => {
    for (const [who, person] of people)
      if (who !== "Ada")
        members.set(
          who,
          (
            await createRecord<RecordFields>(tx, "site_member", {
              site_id: site,
              person_id: person,
              roles: [PEOPLE[who]],
            })
          ).id,
        );
    const { rows } = await tx.client.query<{ id: string }>(
      "SELECT id FROM asset_type WHERE deleted_at IS NULL ORDER BY name LIMIT 1",
    );
    line = (
      await createRecord(tx, "location", { site_id: site, name: "Line 3" })
    ).id;
    const asset = async (name: string) =>
      (
        await createRecord(tx, "asset", {
          site_id: site,
          name,
          location_id: line,
          asset_type_id: rows[0]?.id,
        })
      ).id;
    press = await asset("Example Press");
    twin = await asset("Example Press 2");
  });
  for (const who of people.keys())
    tokens.set(who, (await h.signIn(id(who))).token);
  agent = parseAgentWithKey(
    await ok("Ada", "POST", "/api/agents", {
      name: "Example Agent",
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Manager"] }],
      company_role: null,
    }),
  ).agent.id;
});
after(() => h?.close());

beforeEach(async () => {
  for (const { id: old } of (await rules("GET")).rules)
    await rules("DELETE", `/${old}`);
  await rules("PATCH", "", { on: true });
  for (const who of members.keys()) await setRoles(who, [PEOPLE[who]]);
  await direct(
    "UPDATE work_order SET deleted_at = now() WHERE deleted_at IS NULL",
    [],
  );
  await openLabour(false);
  await setRate("60");
});

describe("what an approver goes by (#1492)", () => {
  it("answers the work, why, and what similar work took and cost, with their records", async () => {
    await rule();
    const newer = await past({ day: 5, remedy: "Seal replaced" });
    await time(newer.id, 90);
    await issue(newer.id, 25, 2);
    const older = await past({ asset: twin, day: 2 });
    await time(older.id, 30, 60);
    const { order, code, approval } = await ask();
    await ok("Priya", "PATCH", `/api/work-orders/${order}`, {
      estimated_cost: 4850,
    });
    const seen = await read("Grace", approval);
    const { finish_by, ...what } = seen.what;
    const row = (await ok("Grace", "GET", `/api/work-orders/${order}`))
      .work_order;
    assert.equal(finish_by, row.finish_by);
    assert.deepEqual(what, {
      title: "Replace press seal",
      work_type: "corrective",
      urgency: "high",
      asset: { id: press, code: what.asset?.code, name: "Example Press" },
      location: { id: line, code: what.location.code, name: "Line 3" },
      estimated_cost: 4850,
      currency: "EUR",
      source: { kind: "work_order", id: order, code },
    });
    assert.deepEqual(
      { ...seen.why, asked_at: "", rule: seen.why.rule.name },
      {
        description: "Seal weeps and slows the line.",
        rule: "Big jobs",
        asked_at: "",
        raised_by: { id: id("Priya"), name: "Priya Sample" },
        sources: [{ kind: "approval", id: approval, code: null }],
      },
    );
    const [first, second] = seen.similar;
    assert.deepEqual(first, {
      id: newer.id,
      code: newer.code,
      problem: "Press leaks",
      cause: null,
      remedy: "Seal replaced",
      parts: [{ name: "Shaft seal", quantity: 2 }],
      completed_at: "2026-08-05T10:00:00.000Z",
      other_asset: null,
      worked_ms: 90 * 60_000,
      cost: {
        currency: "EUR",
        total: "140.00",
        excludes_labour: false,
        labour: "90.00",
        parts: "50.00",
        services: null,
        other: null,
        unpriced: [],
      },
      source: { kind: "work_order", ...newer },
    });
    assert.deepEqual(
      [second?.id, second?.other_asset?.name, second?.cost.total],
      [older.id, "Example Press 2", "30.00"],
    );
  });

  it("keeps the cost recorded when the work was done, whatever the rate is now", async () => {
    await rule();
    const done = await past();
    await time(done.id, 60);
    const { approval } = await ask();
    await setRate("200");
    assert.equal(
      (await read("Grace", approval)).similar[0]?.cost.labour,
      "60.00",
    );
  });

  it("gives no labour cost to an approver who may not see it, until the site opens it", async () => {
    await rule();
    const done = await past();
    await time(done.id, 60);
    await issue(done.id, 25);
    const onlyTime = await past({ asset: twin });
    await time(onlyTime.id, 60, 100);
    const { approval } = await ask();
    const [seen, bare] = (await read("Sam", approval)).similar;
    assert.deepEqual(seen?.cost, {
      currency: "EUR",
      total: "25.00",
      excludes_labour: true,
      parts: "25.00",
      services: null,
      other: null,
      unpriced: [],
    });
    assert.equal(seen?.worked_ms, 60 * 60_000);
    assert.deepEqual([bare?.cost.total, bare?.cost.unpriced], [null, []]);
    await openLabour(true);
    const [open] = (await read("Sam", approval)).similar;
    assert.deepEqual(
      [open?.cost.total, open?.cost.labour, open?.cost.excludes_labour],
      ["85.00", "60.00", false],
    );
  });

  it("never gives 0 for time or money that isn't on record", async () => {
    await rule();
    await past({ day: 1 });
    const { approval } = await ask();
    const [empty] = (await read("Grace", approval)).similar;
    assert.equal(empty?.worked_ms, null);
    assert.deepEqual(empty?.cost, {
      currency: "EUR",
      total: null,
      excludes_labour: false,
      labour: null,
      parts: null,
      services: null,
      other: null,
      unpriced: [],
    });
    assert.equal((await read("Grace", approval)).what.estimated_cost, null);
  });

  it("says which kinds have no price, and gives the rest", async () => {
    await rule();
    const named = await past({
      day: 3,
      parts: [{ name: "Belt", quantity: 1 }],
    });
    await setRate(null);
    await time(named.id, 60);
    const mixed = await past({ day: 2 });
    await setRate("60");
    await time(mixed.id, 60, 100);
    await issue(mixed.id, 0, 1, true);
    const { approval } = await ask();
    const costs = (await read("Grace", approval)).similar.map((s) => s.cost);
    assert.deepEqual(
      costs.map((c) => [c.total, c.labour, c.parts, c.unpriced]),
      [
        [null, null, null, ["labour", "parts"]],
        ["60.00", "60.00", null, ["parts"]],
      ],
    );
    const supervisor = (await read("Sam", approval)).similar[0]?.cost;
    assert.deepEqual(supervisor?.unpriced, ["parts"]);
  });

  it("counts a part that costs 0 as priced, and only one with no cost as unpriced", async () => {
    await rule();
    const mixed = await past({ day: 3 });
    await issue(mixed.id, 0);
    await issue(mixed.id, 0, 1, true);
    const tiny = await past({ day: 2 });
    await issue(tiny.id, 0.001);
    const free = await past({ day: 1 });
    await issue(free.id, 0);
    const { approval } = await ask();
    for (const who of ["Grace", "Sam"] as const)
      assert.deepEqual(
        (await read(who, approval)).similar.map(({ cost }) => [
          cost.total,
          cost.parts,
          cost.unpriced,
        ]),
        [
          ["0.00", "0.00", ["parts"]],
          ["0.00", "0.00", []],
          ["0.00", "0.00", []],
        ],
        who,
      );
  });

  it("tells a rate of 0 from no rate only to an Admin", async () => {
    await rule();
    const unrated = await past({ day: 2 });
    await setRate(null);
    await time(unrated.id, 60);
    const free = await past({ day: 1 });
    await setRate("0");
    await time(free.id, 60, 100);
    await openLabour(true);
    const { approval } = await ask();
    const labour = async (who: Who) =>
      (await read(who, approval)).similar.map(({ cost }) => [
        cost.labour,
        cost.unpriced,
      ]);
    assert.deepEqual(await labour("Ada"), [
      [null, ["labour"]],
      ["0.00", []],
    ]);
    for (const who of ["Grace", "Sam"] as const)
      assert.deepEqual(
        await labour(who),
        [
          [null, ["labour"]],
          [null, ["labour"]],
        ],
        who,
      );
  });

  it("answers a real 0 as 0", async () => {
    await rule();
    await past();
    const { order, approval } = await ask();
    await ok("Priya", "PATCH", `/api/work-orders/${order}`, {
      estimated_cost: 0,
    });
    assert.equal((await read("Grace", approval)).what.estimated_cost, 0);
  });

  it("answers an empty list when nothing similar is finished", async () => {
    await rule();
    const { approval } = await ask();
    assert.deepEqual((await read("Grace", approval)).similar, []);
  });
});

describe("who reads it", () => {
  it("answers the approver, the backup and an Admin, and nobody else", async () => {
    await rule();
    const { approval } = await ask();
    const as = (who: Who) => readerOf(id(who), approval);
    assert.equal(await as("Grace"), "approver");
    assert.equal(await as("Sam"), "backup");
    assert.equal(await as("Ada"), "admin");
    for (const who of ["Lee", "Priya", "Dana", "Vic"] as const)
      assert.equal(await as(who), "approval_not_asked", who);
    assert.equal(await as("Rita"), "not_found");
    assert.equal(await readerOf(outsider, approval), "not_found");
    assert.equal(await readerOf(agent, approval), "approval_needs_person");
    assert.equal(await readerOf(id("Grace"), randomUUID()), "not_found");
    assert.equal(await readerOf(id("Grace"), "nonsense"), "not_found");
  });

  it("answers anyone who holds the role a rule names, and stops with the role", async () => {
    await rule({
      approver_person_id: null,
      approver_role: "Supervisor",
      backup_person_id: id("Grace"),
    });
    const { approval } = await ask();
    assert.equal(await readerOf(id("Lee"), approval), "approver");
    assert.equal(await readerOf(id("Grace"), approval), "backup");
    await setRoles("Lee", ["Technician"]);
    assert.equal(await readerOf(id("Lee"), approval), "approval_not_asked");
  });

  it("answers a technician a rule names, without labour cost", async () => {
    await rule({ approver_person_id: id("Dana") });
    const done = await past();
    await time(done.id, 60);
    const { approval } = await ask();
    const seen = await read("Dana", approval);
    assert.equal(seen.reader, "approver");
    assert.equal(seen.similar[0]?.cost.excludes_labour, true);
    assert.equal("labour" in (seen.similar[0]?.cost ?? {}), false);
  });

  it("refuses an approver who can no longer decide or no longer reads the site", async () => {
    await rule();
    const { approval } = await ask();
    await setRoles("Grace", ["Viewer"]);
    assert.equal(await readerOf(id("Grace"), approval), "role_refused");
    await setRoles("Grace", []);
    assert.equal(await readerOf(id("Grace"), approval), "not_found");
    await setRoles("Grace", ["Manager"]);
    const endAccess = (at: string | null) =>
      direct(
        "UPDATE person SET access_ended_at = $2, access_ended_by = $3 WHERE id = $1",
        [id("Grace"), at, at && h.admin],
      );
    await endAccess(minutesAgo(1));
    assert.equal(await readerOf(id("Grace"), approval), "not_found");
    await endAccess(null);
  });

  it("follows an Admin's reassignment", async () => {
    await rule();
    const { approval, version } = await ask();
    const moved = await decisions.reassign(id("Ada"), approval, {
      version,
      approver_person_id: id("Lee"),
    });
    assert.ok("reassigned" in moved, JSON.stringify(moved));
    assert.equal(await readerOf(id("Lee"), approval), "approver");
    assert.equal(await readerOf(id("Grace"), approval), "approval_not_asked");
    assert.equal(await readerOf(id("Sam"), approval), "backup");
  });

  it("tells a person their own request is left to someone else only when the rule forbids it", async () => {
    await rule({ approver_person_id: id("Priya"), forbid_own_request: true });
    const barred = await ask();
    assert.equal(await readerOf(id("Priya"), barred.approval), "own_request");
    assert.equal(await readerOf(id("Sam"), barred.approval), "backup");
    for (const { id: old } of (await rules("GET")).rules)
      await rules("DELETE", `/${old}`);
    await rule({ approver_person_id: id("Priya") });
    const allowed = await ask();
    assert.equal(await readerOf(id("Priya"), allowed.approval), "approver");
  });

  it("counts the person who sent the request it came from, and links it and its PM", async () => {
    await rule({ forbid_own_request: true });
    const { order, approval } = await ask();
    const [request, pm] = [randomUUID(), randomUUID()];
    await direct(
      `INSERT INTO request (id, site_id, asset_id, location_id, description, state,
         work_order_id, decided_at, decided_by, token_hash, device_hash, ip_hash, created_by)
       VALUES ($1, $2, $3, $4, 'Oil under the press', 'approved', $5, now(), $8, $6, $6, $6, $7)`,
      [
        request,
        site,
        press,
        line,
        order,
        "a".repeat(64),
        id("Grace"),
        id("Priya"),
      ],
    );
    await direct(
      `INSERT INTO pm (id, site_id, asset_id, code, title, interval_days, lead_days, start_on)
       VALUES ($1, $2, $3, 'PM-7', 'Monthly seal check', 30, 7, '2026-01-01')`,
      [pm, site, press],
    );
    await direct(
      "UPDATE work_order SET pm_id = $1, pm_version_id = $1, pm_cycle_index = 1, pm_due_on = '2026-01-31', pm_version = 1, pm_tolerance_days = 1, work_type = 'preventive' WHERE id = $2",
      [pm, order],
    );
    assert.equal(await readerOf(id("Grace"), approval), "own_request");
    assert.deepEqual((await read("Sam", approval)).why.sources, [
      { kind: "approval", id: approval, code: null },
      { kind: "request", id: request, code: null },
      { kind: "pm", id: pm, code: "PM-7" },
    ]);
  });

  it("still answers once decided, and not once ended", async () => {
    await rule();
    const decided = await ask();
    // Written as the service writes it, since what it is sent is #1488's to change.
    await withActor(h.appPool, id("Grace"), (tx) =>
      createRecord<RecordFields>(tx, "work_order_approval_decision", {
        approval_id: decided.approval,
        decision: "approved",
        reason: null,
        decided_as: "approver",
        own_request: false,
      }),
    );
    assert.equal((await read("Grace", decided.approval)).state, "approved");
    const ended = await ask();
    for (const { id: old } of (await rules("GET")).rules)
      await rules("DELETE", `/${old}`);
    assert.equal(await readerOf(id("Grace"), ended.approval), "approval_ended");
  });
});

it("briefs from the records read, and drops a fact the reader has since lost", async () => {
  await rule();
  const done = await past({ remedy: "Paid 900 for the seal" });
  await time(done.id, 60);
  const { approval } = await ask();
  const manager = await read("Grace", approval);
  assert.deepEqual(briefRequest(manager), {
    work_type: "corrective",
    urgency: "high",
    finish_by: 1,
    rule_asked: 1,
    similar_work: 1,
    similar_time: 1,
    similar_cost: 1,
  });
  const answer = { show: ["work_type", "rule_asked", "similar_cost"] };
  assert.deepEqual(briefFrom(answer, manager)?.similar, [
    {
      fact: "similar_cost",
      of: 1,
      least: "60.00",
      most: "60.00",
      currency: "EUR",
      excludes_labour: false,
      unpriced: false,
      sources: [{ kind: "work_order", ...done }],
    },
  ]);
  await setRoles("Grace", ["Supervisor"]);
  assert.equal(briefFrom(answer, await read("Grace", approval)), null);
});
