import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { type ActorTx, createRecord, withActor } from "@hum/db";
import {
  addDays,
  siteToday,
  type WorkOrder,
  type WorkOrderDetail,
  weekStartOf,
} from "@hum/session";
import type { AiGateway } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import type {
  AlternativesAnswer,
  AlternativesRow,
} from "../src/ready-alternatives.ts";
import { createWeekDrafts } from "../src/week-draft.ts";
import { applyHoldCommand } from "../src/work-order-time.ts";
import {
  count,
  noCloseOutRequired,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// Ready alternatives for an opening, and confirming one (#1705), through the
// routes with the site's AI off.

const WEEK = addDays(weekStartOf(siteToday(new Date(), "UTC")), 14);
const DAY = addDays(WEEK, 1);

interface Refusal {
  error: string;
  rows: {
    work_order_id: string;
    reason: string;
    changed?: string[];
    missing?: { check: string; state: string }[];
  }[];
}
interface Opening {
  day: string;
  shift_id: string;
  start_time: string;
  hours: number;
  crew_id: string | null;
  lead_id: string | null;
}

const aiOff: AiGateway = {
  ready: async () => false,
  send: async () => assert.fail("nothing is sent to AI"),
};

describe("ready alternatives for an opening (#1705)", () => {
  let h: SyncHarness;
  let app: ReturnType<typeof createApp>;
  let planner: string;
  let second: string;
  let technician: string;
  let helper: string;
  let viewer: string;
  let outsider: string;
  let siteId: string;
  let place: string;
  let shift: string;
  let crew: string;
  let fan: string;
  let opening: Opening;
  let seals = 0;
  let guests = 0;
  /** The server's clock, when a test sets one. */
  let clock: number | null = null;
  /** When set, holds the next placement after its checks, before it is saved. */
  let beforeSave: (() => Promise<void>) | null = null;
  const tokens = new Map<string, string>();

  async function send(
    who: string,
    method: string,
    path: string,
    body?: unknown,
  ) {
    const response = await app.request(path, {
      method,
      headers: {
        ...h.bearer(tokens.get(who) ?? ""),
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, json: await response.json() };
  }
  async function api<T>(
    who: string,
    method: string,
    path: string,
    body?: unknown,
  ) {
    const { status, json } = await send(who, method, path, body);
    assert.ok(
      status < 300,
      `${method} ${path}: ${status} ${JSON.stringify(json)}`,
    );
    return json as T;
  }

  const query = (o: Opening) =>
    new URLSearchParams(
      Object.entries(o).flatMap(([k, v]) =>
        v === null ? [] : [[k, `${v}`] as [string, string]],
      ),
    );
  const alternatives = (o: Opening, who = planner, site = siteId) =>
    send(
      who,
      "GET",
      `/api/sites/${site}/weeks/${WEEK}/ready-alternatives?${query(o)}`,
    );
  async function look(o = opening, who = planner) {
    const { status, json } = await alternatives(o, who);
    assert.equal(status, 200, JSON.stringify(json));
    return json as AlternativesAnswer;
  }
  async function offer(id: string, o = opening, who = planner) {
    const answer = await look(o, who);
    const row = answer.ready.find((r) => r.work_order.id === id);
    assert.ok(row, `not ready: ${JSON.stringify(answer.near)}`);
    return row;
  }
  /** What is missing on one near match, as `check:state`. */
  async function gaps(id: string, o = opening) {
    const answer = await look(o);
    const row = [...answer.ready, ...answer.near].find(
      (r) => r.work_order.id === id,
    );
    assert.ok(row, "listed");
    return row.missing.map((m) => `${m.check}:${m.state}`);
  }
  const placing = (row: AlternativesRow, hours = opening.hours) => ({
    placements: [
      {
        work_order_id: row.work_order.id,
        version: row.work_order.version,
        ...row.placement,
        opening: {
          start_time: opening.start_time,
          hours,
          review_token: row.review_token,
        },
      },
    ],
  });
  const confirm = (body: unknown, who = planner, site = siteId) =>
    send(who, "POST", `/api/sites/${site}/weeks/${WEEK}/draft/confirm`, body);
  const read = async (id: string) =>
    (await api<WorkOrderDetail>(planner, "GET", `/api/work-orders/${id}`))
      .work_order;
  const audits = () =>
    count(h.pool, "SELECT count(*) AS n FROM audit_entry", []);

  /** Refused, naming what changed, with nothing written. */
  async function refused(
    row: AlternativesRow,
    changed: string[],
    missing: string[],
  ) {
    const was = await read(row.work_order.id);
    const entries = await audits();
    const { status, json } = await confirm(placing(row));
    assert.equal(status, 409, JSON.stringify(json));
    const [refusal] = (json as Refusal).rows;
    assert.equal((json as Refusal).error, "draft_invalid");
    assert.deepEqual(refusal?.changed, changed);
    assert.deepEqual(
      refusal?.missing?.map((m) => `${m.check}:${m.state}`),
      missing,
    );
    assert.ok(refusal?.reason);
    assert.deepEqual(await read(row.work_order.id), was);
    assert.equal(await audits(), entries);
    return refusal;
  }

  async function job(
    title: string,
    over: object = {},
    plan: object | null = null,
    status: "approved" | "planned" = "planned",
  ) {
    const { work_order } = await api<WorkOrderDetail>(
      planner,
      "POST",
      `/api/sites/${siteId}/work-orders`,
      {
        asset_id: null,
        location_id: place,
        title,
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 1.5,
        planned_headcount: 1,
        urgency: "normal",
        ...over,
      },
    );
    if (status === "planned")
      await api(planner, "POST", `/api/work-orders/${work_order.id}/plan`, {
        from: "approved",
      });
    if (plan)
      await api(planner, "PATCH", `/api/work-orders/${work_order.id}`, plan);
    return work_order.id;
  }
  const scheduled = async (title: string, plan: object, over: object = {}) => {
    const id = await job(title, over, {
      scheduled_day: DAY,
      scheduled_shift_id: shift,
      ...plan,
    });
    await api(planner, "POST", `/api/work-orders/${id}/schedule`, {
      from: "planned",
    });
    return id;
  };
  const applies = (id: string, check: string, on = true) =>
    api(planner, "PUT", `/api/work-orders/${id}/readiness/${check}`, {
      applies: on,
    });
  const mark = (id: string, check: string, met: boolean) =>
    api(second, "POST", `/api/work-orders/${id}/readiness/${check}/mark`, {
      met,
    });

  /** A seal of its own, with `stock` on the shelf. */
  async function seal(stock: number) {
    const name = `Example seal ${++seals}`;
    const made = await withActor(h.pool, h.admin, async (tx) => {
      const store = await createRecord(tx, "storeroom", {
        site_id: siteId,
        name,
      });
      const bin = await createRecord(tx, "storeroom_bin", {
        site_id: siteId,
        storeroom_id: store.id,
        name: "A01",
      });
      const { rows } = await tx.client.query(
        "SELECT organisation_id FROM site WHERE id = $1",
        [siteId],
      );
      const part = await createRecord(tx, "part", {
        site_id: siteId,
        organisation_id: rows[0].organisation_id,
        name,
        code: `SEAL-${seals}`,
        stock_unit: "each",
      });
      const placement = await createRecord(tx, "part_bin", {
        site_id: siteId,
        storeroom_id: store.id,
        bin_id: bin.id,
        part_id: part.id,
      });
      return { part: part.id, bin: bin.id, placement: placement.id };
    });
    if (stock)
      await api(
        h.admin,
        "POST",
        `/api/sites/${siteId}/parts/opening-balances`,
        {
          source: "person",
          rows: [
            {
              source_ref: name,
              part_id: made.part,
              bin_id: made.bin,
              quantity: stock,
              unit_cost: 2,
            },
          ],
        },
      );
    return made.placement;
  }
  async function reserve(order: string, part_bin_id: string) {
    const reservation_id = randomUUID();
    await api(planner, "POST", `/api/work-orders/${order}/part-reservations`, {
      kind: "reserve_part",
      reservation_id,
      part_bin_id,
      quantity: 1,
    });
    return reservation_id;
  }
  const reservedIsKitted = (on: boolean) =>
    api(h.admin, "PUT", `/api/sites/${siteId}/part-kitting`, {
      allow_reserved_as_kitted: on,
    });

  function gate() {
    let resolve = () => {};
    const promise = new Promise<void>((open) => {
      resolve = open;
    });
    return { promise, resolve };
  }
  /** Resolves once `sent` is answered, or some session waits for a lock. */
  async function settles(sent: Promise<unknown>) {
    let answered = false;
    const done = () => {
      answered = true;
    };
    sent.then(done, done);
    const until = performance.now() + 10_000;
    while (performance.now() < until) {
      if (answered) return "answered";
      const waiting = await count(
        h.pool,
        `SELECT count(*) AS n FROM pg_locks l JOIN pg_stat_activity a USING (pid)
           WHERE NOT l.granted AND a.datname = current_database()`,
        [],
      );
      if (Number(waiting) > 0) return "waiting";
    }
    return assert.fail("neither answered nor waiting");
  }
  /** The pool, with every work order update waiting for `beforeSave` once. */
  const pausing = (pool: typeof h.appPool) =>
    new Proxy(pool, {
      get(target, key) {
        if (key !== "connect") {
          const own = Reflect.get(target, key);
          return typeof own === "function" ? own.bind(target) : own;
        }
        return async () => {
          const client = await target.connect();
          return new Proxy(client, {
            get(real, name) {
              const own = Reflect.get(real, name);
              if (name !== "query")
                return typeof own === "function" ? own.bind(real) : own;
              return async (text: string, values?: unknown[]) => {
                const pause = beforeSave;
                if (pause && /^\s*UPDATE\s+"?work_order"?\s/i.test(text)) {
                  beforeSave = null;
                  await pause();
                }
                return real.query(text, values);
              };
            },
          });
        };
      },
    });

  before(async () => {
    h = await startSyncHarness();
    app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        ...services(h.appPool, undefined, undefined, () => clock ?? Date.now()),
        weekDrafts: createWeekDrafts({
          pool: pausing(h.appPool),
          gateway: aiOff,
          now: () => clock ?? Date.now(),
        }),
      },
    });
    planner = await h.person("Example Planner");
    second = await h.person("Example Second Planner");
    technician = await h.person("Example Technician");
    helper = await h.person("Example Helper");
    viewer = await h.person("Example Viewer");
    outsider = await h.person("Example Outside Planner");
    for (const person of [
      planner,
      second,
      technician,
      helper,
      viewer,
      outsider,
      h.admin,
    ])
      tokens.set(person, (await h.signIn(person)).token);
  });
  after(() => h.close());

  // A site for each test, so no backlog or hour is shared.
  beforeEach(async () => {
    clock = null;
    beforeSave = null;
    const site = await h.createSite("Example Assembly", [planner], ["Planner"]);
    siteId = site.id;
    await withActor(h.pool, h.admin, async (tx) => {
      for (const [person_id, roles] of [
        [second, ["Planner", "Supervisor"]],
        [technician, ["Technician"]],
        [helper, ["Technician"]],
        [viewer, ["Viewer"]],
      ] as const)
        await createRecord(tx, "site_member", {
          site_id: siteId,
          person_id,
          roles: [...roles],
        });
      place = (
        await createRecord(tx, "location", {
          site_id: siteId,
          name: "Example Line",
        })
      ).id;
      shift = (
        await createRecord(tx, "site_shift", {
          site_id: siteId,
          name: "Day shift",
          start_time: "06:00",
          end_time: "14:00",
          rotation_kind: "weekly",
          days_of_week: [1, 2, 3, 4, 5],
          effective_on: "2026-01-01",
        })
      ).id;
      crew = (
        await createRecord(tx, "site_crew", {
          site_id: siteId,
          name: "Crew A",
          shift_id: shift,
          member_ids: JSON.stringify([technician, helper]),
        })
      ).id;
    });
    opening = {
      day: DAY,
      shift_id: shift,
      start_time: "09:00",
      hours: 2,
      crew_id: crew,
      lead_id: technician,
    };
    fan = await job("Example fan repair");
  });

  it("offers the fan job ahead of one lacking its kit, and only reads", async () => {
    const gearbox = await job("Example gearbox repair", {
      urgency: "emergency",
    });
    await reserve(gearbox, await seal(0));
    const before = await audits();
    const both = await look();
    assert.deepEqual(
      both.ready.map((r) => r.work_order.title),
      ["Example fan repair"],
    );
    assert.deepEqual([both.ready_total, both.near_total], [1, 1]);
    const [near] = both.near;
    assert.equal(near?.work_order.id, gearbox);
    assert.equal(near?.review_token, undefined);
    const [kit, ...others] = near?.missing ?? [];
    assert.deepEqual(others, []);
    assert.ok(kit?.check === "parts_kitted");
    assert.deepEqual(
      [kit.state, kit.parts.map((p) => [p.name, p.shortage])],
      ["not_met", [[`Example seal ${seals}`, 1]]],
    );
    assert.equal(await audits(), before);

    // The fan job goes, and only the explained near match is left.
    await api(planner, "POST", `/api/work-orders/${fan}/cancel`, {
      from: "planned",
      reason: "Example reason",
    });
    const without = await look();
    assert.deepEqual(without.ready, []);
    assert.deepEqual(
      without.near.map((r) => [r.work_order.id, r.missing.length]),
      [[gearbox, 1]],
    );
  });

  it("schedules the chosen job once, and a retry changes nothing", async () => {
    const row = await offer(fan);
    const body = placing(row);
    const first = await confirm(body);
    assert.equal(first.status, 200, JSON.stringify(first.json));
    const saved = await read(fan);
    assert.deepEqual(
      [
        saved.status,
        saved.scheduled_day,
        saved.scheduled_shift_id,
        saved.scheduled_start_time,
        saved.crew_id,
        saved.lead_id,
      ],
      ["scheduled", DAY, shift, "09:00", crew, technician],
    );
    const entries = await audits();
    assert.deepEqual(await confirm(body), first);
    assert.deepEqual(await read(fan), saved);
    assert.equal(await audits(), entries);
    // Another planner didn't send it, so it is no retry of theirs.
    assert.equal((await confirm(body, second)).status, 409);
    // Once the job has moved on, a late copy still places nothing.
    await api(second, "POST", `/api/work-orders/${fan}/back`, {
      from: "scheduled",
      reason: "Example reason",
    });
    const back = await read(fan);
    await confirm(body);
    assert.deepEqual(await read(fan), back);
  });

  const state = (o: WorkOrder) => ({
    status: o.status,
    lead: o.lead_id,
    crew: o.crew_id,
    day: o.scheduled_day,
    shift: o.scheduled_shift_id,
    start: o.scheduled_start_time,
  });
  /** Refused as not what was offered, with nothing of it saved. */
  async function neverSaves(body: ReturnType<typeof placing>, over: object) {
    const [one] = body.placements;
    assert.ok(one);
    const was = await read(one.work_order_id);
    const entries = await audits();
    const sent = await confirm({ placements: [{ ...one, ...over }] });
    const now = await read(one.work_order_id);
    assert.deepEqual(
      { ...state(now), written: Number(await audits()) - Number(entries) },
      { ...state(was), written: 0 },
      `answered ${sent.status} ${JSON.stringify(sent.json)}`,
    );
    assert.deepEqual(now, was);
    assert.equal(sent.status, 409);
    return (sent.json as Refusal).rows[0];
  }

  it("never saves a placement other than the one it offered", async () => {
    await api(planner, "PATCH", `/api/work-orders/${fan}`, {
      lead_id: technician,
    });
    const row = await offer(fan, { ...opening, lead_id: null });
    assert.equal(row.placement.lead_id, technician);
    const body = placing(row);
    const others = [
      { lead_id: null },
      { lead_id: helper },
      { crew_id: null },
      { day: addDays(DAY, 1) },
      { shift_id: randomUUID() },
      { scheduled_start_time: "09:15" },
    ];
    for (const over of others) {
      const refusal = await neverSaves(body, over);
      assert.deepEqual(refusal?.changed, ["opening"], JSON.stringify(over));
      if (over.lead_id === null) assert.deepEqual(refusal.missing, []);
    }

    // The lead it kept goes in as offered, and so does a retry of it.
    const first = await confirm(body);
    assert.equal(first.status, 200, JSON.stringify(first.json));
    const saved = await read(fan);
    assert.deepEqual(state(saved), {
      status: "scheduled",
      lead: technician,
      crew,
      day: DAY,
      shift,
      start: "09:00",
    });
    const entries = await audits();
    assert.deepEqual(await confirm(body), first);
    assert.deepEqual(await read(fan), saved);
    assert.equal(await audits(), entries);
    // No other placement is answered as that saved one.
    for (const over of others) await neverSaves(body, over);
  });

  it("gives a crew a job with no lead, and a retry changes nothing", async () => {
    const body = placing(await offer(fan, { ...opening, lead_id: null }));
    assert.equal(body.placements[0]?.lead_id, null);
    const first = await confirm(body);
    assert.equal(first.status, 200, JSON.stringify(first.json));
    const saved = await read(fan);
    assert.deepEqual(
      [saved.status, saved.crew_id, saved.lead_id],
      ["scheduled", crew, null],
    );
    const entries = await audits();
    assert.deepEqual(await confirm(body), first);
    assert.equal(await audits(), entries);
    await neverSaves(body, { lead_id: technician });
  });

  it("applies two copies sent together once", async () => {
    const body = placing(await offer(fan));
    const answers = await Promise.all([confirm(body), confirm(body)]);
    assert.deepEqual(
      answers.map((a) => a.status),
      [200, 200],
    );
    assert.equal(
      await count(
        h.pool,
        `SELECT count(*) AS n FROM work_order_event
         WHERE work_order_id = $1 AND to_status = 'scheduled'`,
        [fan],
      ),
      1,
    );
  });

  it("refuses when a permit or lockout is no longer met", async () => {
    await applies(fan, "permit_or_lockout");
    assert.deepEqual(await gaps(fan), ["permit_or_lockout:not_met"]);
    await mark(fan, "permit_or_lockout", true);
    const row = await offer(fan);
    await mark(fan, "permit_or_lockout", false);
    await refused(row, ["permit_or_lockout"], ["permit_or_lockout:not_met"]);
    assert.deepEqual(await gaps(fan), ["permit_or_lockout:not_met"]);
    // Met again is still not what the planner looked at.
    await mark(fan, "permit_or_lockout", true);
    await refused(row, ["permit_or_lockout"], []);
    assert.equal((await confirm(placing(await offer(fan)))).status, 200);
  });

  it("refuses when its kit or its reservation changed", async () => {
    await reservedIsKitted(true);
    const source_id = await reserve(fan, await seal(1));
    const row = await offer(fan);
    const pump = await job("Example pump repair");
    const move = {
      kind: "move_part_reservation",
      reservation_id: randomUUID(),
      source_id,
      destination_work_order_id: pump,
      quantity: 1,
    };
    const moves = `/api/work-orders/${fan}/part-reservations`;
    const { review_token } = await api<{ review_token: string }>(
      second,
      "POST",
      `${moves}/preview`,
      move,
    );
    await api(second, "POST", moves, { ...move, review_token });
    await refused(
      row,
      ["parts_kitted", "reservation"],
      ["parts_kitted:not_met"],
    );
    assert.deepEqual(await gaps(fan), ["parts_kitted:not_met"]);

    // Still covered, but with another reservation than the one reviewed.
    const before = await offer(pump);
    await reserve(pump, await seal(1));
    await refused(before, ["reservation"], []);

    // Reserved alone stops counting as a kit.
    const held = await offer(pump);
    await reservedIsKitted(false);
    await refused(held, ["parts_kitted"], ["parts_kitted:unknown"]);
    assert.deepEqual(await gaps(pump), ["parts_kitted:unknown"]);
  });

  it("refuses when the person was given other work, and names the job", async () => {
    const row = await offer(fan);
    const other = await scheduled("Example conveyor repair", {
      lead_id: technician,
      scheduled_start_time: "10:00",
    });
    const refusal = await refused(row, ["crew_time"], ["crew_time:not_met"]);
    assert.match(refusal?.reason ?? "", /crew time/i);
    const answer = await look();
    assert.deepEqual(
      answer.work_orders.map((w) => w.id),
      [other],
    );
    assert.deepEqual(answer.people, [
      { id: technician, name: "Example Technician" },
    ]);
  });

  it("names the lead a job already has", async () => {
    const theirs = await job("Example chute repair", {}, { lead_id: helper });
    assert.deepEqual(await gaps(theirs), ["assignment:not_met"]);
    assert.deepEqual(
      (await look()).people.map((p) => p.id),
      [helper],
    );
  });

  it("refuses when the job itself changed", async () => {
    const edit = (change: object) =>
      api(second, "PATCH", `/api/work-orders/${fan}`, change);
    let row = await offer(fan);
    await edit({ estimated_hours: 3 });
    await refused(row, ["duration"], ["duration:not_met"]);
    await edit({ estimated_hours: 1 });
    row = await offer(fan);
    await edit({ title: "Example fan rebuild" });
    await refused(row, ["job"], []);
    row = await offer(fan);
    await edit({ assignee_ids: [helper] });
    await refused(row, ["crew_time", "assignment"], []);
    row = await offer(fan);
    await api(second, "POST", `/api/work-orders/${fan}/back`, {
      from: "planned",
      reason: "Example reason",
    });
    await refused(row, ["planned"], ["planned:not_met"]);
  });

  it("holds back what is too long, unknown, unapproved or busy", async () => {
    assert.deepEqual(await gaps(await job("Long", { estimated_hours: 3 })), [
      "duration:not_met",
    ]);
    assert.deepEqual(
      await gaps(await job("No estimate", { estimated_hours: null })),
      ["duration:unknown"],
    );
    assert.deepEqual(
      await gaps(await job("No crew size", { planned_headcount: null })),
      ["crew_size:unknown"],
    );
    assert.deepEqual(await gaps(await job("To plan", {}, null, "approved")), [
      "planned:not_met",
    ]);
    for (const check of ["machine_available", "tools_or_contractor_booked"]) {
      const id = await job(check);
      await applies(id, check);
      assert.deepEqual(await gaps(id), [`${check}:not_met`]);
    }
    // Only the shift is known of the technician's other job.
    const other = await scheduled("Example route", { lead_id: technician });
    assert.deepEqual(await gaps(fan), ["crew_time:unknown"]);
    assert.deepEqual((await look()).ready, []);
    await api(planner, "PATCH", `/api/work-orders/${other}`, {
      scheduled_start_time: "09:30",
    });
    assert.deepEqual(await gaps(fan), ["crew_time:not_met"]);
    await api(planner, "PATCH", `/api/work-orders/${other}`, {
      scheduled_start_time: "06:00",
    });
    assert.deepEqual(await gaps(fan), []);
  });

  it("holds back work that waits for approval, and asks again once it must", async () => {
    await api(h.admin, "POST", `/api/sites/${siteId}/approval-rules`, {
      name: "Costly work",
      work_type: null,
      cost_over: 1000,
      location_id: null,
      asset_id: null,
      approver_person_id: second,
      approver_role: null,
      backup_person_id: h.admin,
      forbid_own_request: false,
    });
    await api(h.admin, "PATCH", `/api/sites/${siteId}/approval-rules`, {
      on: true,
    });
    const row = await offer(fan);
    await api(planner, "PATCH", `/api/work-orders/${fan}`, {
      estimated_cost: 5000,
    });
    await refused(row, ["approval"], ["approval:not_met"]);
    assert.deepEqual(await gaps(fan), ["approval:not_met"]);
  });

  it("keeps the displaced job, its demand and the locked plan", async () => {
    await reservedIsKitted(true);
    const standby = await scheduled("Example standby service", {
      lead_id: technician,
      crew_id: crew,
      scheduled_start_time: "09:00",
    });
    await reserve(standby, await seal(0));
    await api(planner, "POST", `/api/sites/${siteId}/weeks/${WEEK}/lock`, {});
    const week = () =>
      api<{ baseline: unknown; changes: unknown[] }>(
        planner,
        "GET",
        `/api/sites/${siteId}/weeks/${WEEK}`,
      );
    const locked = (await week()).baseline;
    // While it still has the hours, they aren't an opening.
    assert.deepEqual(await gaps(fan), ["crew_time:not_met"]);
    await api(planner, "PATCH", `/api/work-orders/${standby}`, {
      scheduled_start_time: "11:00",
    });
    const was = await read(standby);
    const needs = () =>
      api(planner, "GET", `/api/work-orders/${standby}/part-reservations`);
    const demand = await needs();
    assert.equal((await confirm(placing(await offer(fan)))).status, 200);
    assert.deepEqual(await read(standby), was);
    assert.deepEqual(await needs(), demand);
    const now = await week();
    assert.deepEqual(now.baseline, locked);
    assert.equal(now.changes.length, 1);
  });

  it("gives one opening to one of two planners", async () => {
    const belt = await job("Example belt repair");
    const fanRow = await offer(fan);
    const beltRow = await offer(belt, opening, second);
    const answers = await Promise.all([
      confirm(placing(fanRow)),
      confirm(placing(beltRow), second),
    ]);
    assert.deepEqual(answers.map((a) => a.status).sort(), [200, 409]);
    const lost = answers.find((a) => a.status === 409)?.json as Refusal;
    assert.deepEqual(lost.rows[0]?.changed, ["crew_time"]);
    const states = [(await read(fan)).status, (await read(belt)).status];
    assert.deepEqual(states.sort(), ["planned", "scheduled"]);
  });

  it("gives one job to one of two planners", async () => {
    const mine = await offer(fan);
    const later = { ...opening, start_time: "11:00", lead_id: helper };
    const theirs = await offer(fan, later, second);
    const answers = await Promise.all([
      confirm(placing(mine)),
      confirm(placing(theirs), second),
    ]);
    assert.deepEqual(answers.map((a) => a.status).sort(), [200, 409]);
  });

  it("waits for a plan change already under way for the same person", async () => {
    const belt = await job("Example belt repair");
    const row = await offer(fan);
    const client = await h.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('hum.actor', $1, true)", [second]);
      await client.query(
        `UPDATE work_order SET lead_id = $2, scheduled_day = $3,
           scheduled_shift_id = $4, scheduled_start_time = '09:00' WHERE id = $1`,
        [belt, technician, DAY, shift],
      );
      const sent = confirm(placing(row));
      assert.equal(await settles(sent), "waiting");
      await client.query("COMMIT");
      const { status, json } = await sent;
      assert.equal(status, 409);
      assert.deepEqual((json as Refusal).rows[0]?.changed, ["crew_time"]);
    } finally {
      client.release();
    }
    assert.equal((await read(fan)).status, "planned");
  });

  it("leaves a job ready when other work overlaps on its machine", async () => {
    const asset_id = await withActor(h.pool, h.admin, async (tx) => {
      const made = await createRecord(tx, "asset", {
        site_id: siteId,
        name: "Example pump",
        location_id: place,
      });
      return made.id;
    });
    const pump = await job("Example pump repair", { asset_id });
    await scheduled(
      "Example motor repair",
      { lead_id: helper, scheduled_start_time: "09:30" },
      { asset_id },
    );
    const sent = await confirm(placing(await offer(pump)));
    assert.equal(sent.status, 200, JSON.stringify(sent.json));
  });

  describe("once the opening has begun", () => {
    let begins: number;
    const minutes = (n: number) => n * 60_000;
    beforeEach(async () => {
      begins = Date.parse((await look()).opening.starts_at);
      await api(planner, "PATCH", `/api/work-orders/${fan}`, {
        estimated_hours: 0.75,
      });
      clock = begins + minutes(45);
    });

    it("saves the time it offered and checked, and keeps the lead to it", async () => {
      const row = await offer(fan);
      assert.equal(row.placement.scheduled_start_time, "09:45");
      const belt = await job("Example belt repair", { estimated_hours: 0.5 });
      const rival = { ...opening, start_time: "10:00", hours: 1 };
      const before = await offer(belt, rival);
      const sent = await confirm(placing(row));
      assert.equal(sent.status, 200, JSON.stringify(sent.json));
      assert.equal((await read(fan)).scheduled_start_time, "09:45");

      // The fan job really runs until 10:30.
      assert.deepEqual(await gaps(belt, rival), ["crew_time:not_met"]);
      const body = placing(before, 1);
      const [one] = body.placements;
      assert.ok(one);
      one.opening.start_time = "10:00";
      const late = await confirm(body);
      assert.equal(late.status, 409);
      assert.deepEqual((late.json as Refusal).rows[0]?.changed, ["crew_time"]);
      assert.equal((await read(belt)).status, "planned");
      assert.deepEqual(
        await gaps(belt, { ...rival, start_time: "10:30", hours: 0.5 }),
        [],
      );
    });

    it("asks for another look once the offered start has passed", async () => {
      clock = begins + minutes(44) + 1;
      const row = await offer(fan);
      assert.equal(row.placement.scheduled_start_time, "09:45");
      clock = begins + minutes(45) + 1;
      await refused(row, ["opening"], []);
      // Neither the old start nor the new one goes in on the old look.
      const body = placing(row);
      const [one] = body.placements;
      assert.ok(one);
      for (const scheduled_start_time of ["09:00", "09:46"]) {
        const sent = await confirm({
          placements: [{ ...one, scheduled_start_time }],
        });
        assert.equal(sent.status, 409);
        assert.deepEqual((sent.json as Refusal).rows[0]?.changed, ["opening"]);
      }
      const again = await offer(fan);
      assert.equal(again.placement.scheduled_start_time, "09:46");
      assert.equal((await confirm(placing(again))).status, 200);
    });

    it("confirms up to the very start it offered", async () => {
      clock = begins + minutes(44) + 1;
      const row = await offer(fan);
      clock = begins + minutes(45);
      assert.equal((await confirm(placing(row))).status, 200);
    });

    it("answers a retry as saved after the start and the opening passed", async () => {
      const body = placing(await offer(fan));
      assert.equal((await confirm(body)).status, 200);
      const saved = await read(fan);
      const entries = await audits();
      for (const later of [46, 180]) {
        clock = begins + minutes(later);
        const sent = await confirm(body);
        assert.equal(sent.status, 200, JSON.stringify(sent.json));
      }
      assert.deepEqual(await read(fan), saved);
      assert.equal(await audits(), entries);
    });
  });

  it("offers no new lead the week's own rule refuses", async () => {
    guests += 1;
    const { guest } = await api<{ guest: { id: string } }>(
      h.admin,
      "POST",
      `/api/sites/${siteId}/guests`,
      {
        name: "Example Contractor",
        email: `contractor.${guests}@example.test`,
        ends_on: "2099-12-31",
      },
    );
    await applies(fan, "tools_or_contractor_booked");
    await mark(fan, "tools_or_contractor_booked", true);
    const theirs = { ...opening, lead_id: guest.id };
    assert.deepEqual(await gaps(fan, theirs), ["crew_time:not_met"]);
    // The plain confirm refuses the same lead, by the same rule.
    const { version } = (await read(fan)) as WorkOrder & { version: number };
    const sent = await confirm({
      placements: [
        {
          work_order_id: fan,
          version,
          day: DAY,
          shift_id: shift,
          crew_id: crew,
          lead_id: guest.id,
          scheduled_start_time: "09:00",
        },
      ],
    });
    assert.equal(sent.status, 409, JSON.stringify(sent.json));

    // Helping on it, they stay, and it goes in.
    await api(planner, "PATCH", `/api/work-orders/${fan}`, {
      assignee_ids: [guest.id],
    });
    const row = await offer(fan);
    assert.equal((await confirm(placing(row))).status, 200);
    assert.deepEqual((await read(fan)).assignee_ids, [guest.id]);
  });

  describe("while other work becomes active", () => {
    let stranger: string;
    before(async () => {
      stranger = await h.person("Example Other Technician");
      tokens.set(stranger, (await h.signIn(stranger)).token);
    });
    beforeEach(async () => {
      await noCloseOutRequired(h.pool, siteId);
      await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, "site_member", {
          site_id: siteId,
          person_id: stranger,
          roles: ["Technician"],
        }),
      );
    });
    const move = (who: string, id: string, kind: string, body: object) =>
      send(who, "POST", `/api/work-orders/${id}/${kind}`, body);
    async function begun(title: string, lead_id: string, day = DAY) {
      const id = await scheduled(title, { lead_id, scheduled_day: day });
      await api(lead_id, "POST", `/api/work-orders/${id}/start`, {
        from: "scheduled",
      });
      return id;
    }
    /** On hold, with no day: nothing but its people says when it runs. */
    async function onHold(title: string, lead_id: string, plan: object = {}) {
      const id = await begun(title, lead_id);
      const { holds } = await api<{ holds: { id: string }[] }>(
        lead_id,
        "POST",
        `/api/work-orders/${id}/hold`,
        { from: "in_progress", reason_key: "parts" },
      );
      await api(planner, "PATCH", `/api/work-orders/${id}`, {
        scheduled_day: null,
        scheduled_shift_id: null,
        ...plan,
      });
      const hold_id = holds.at(-1)?.id;
      assert.ok(hold_id);
      return { id, hold_id };
    }
    /** Runs `act` while a confirmation is checked but not saved. */
    async function betweenCheckAndSave(act: () => Promise<void>) {
      const row = await offer(fan);
      const reached = gate();
      const release = gate();
      beforeSave = () => {
        reached.resolve();
        return release.promise;
      };
      const sent = confirm(placing(row));
      await reached.promise;
      try {
        await act();
      } finally {
        release.resolve();
      }
      const { status, json } = await sent;
      assert.equal(status, 200, JSON.stringify(json));
    }

    it("keeps its people's work from becoming active until it is saved", async () => {
      const held = await onHold("Example held repair", technician);
      // Given to a crew alone, it may take any of them.
      const crewed = await onHold("Example crew repair", technician, {
        lead_id: null,
        crew_id: crew,
      });
      // In the week of another opening, so each fan job can still be offered.
      const far = addDays(DAY, 21);
      const done = await begun("Example done repair", technician, far);
      await api(technician, "POST", `/api/work-orders/${done}/complete`, {
        from: "in_progress",
      });
      const closed = await begun("Example closed repair", technician, far);
      for (const [who, kind, from] of [
        [technician, "complete", "in_progress"],
        [second, "close", "complete"],
      ] as const)
        await api(who, "POST", `/api/work-orders/${closed}/${kind}`, { from });
      for (const id of [done, closed])
        assert.ok(["complete", "closed"].includes((await read(id)).status));
      const early = await scheduled("Example later repair", {
        lead_id: technician,
        scheduled_day: far,
      });
      const reason = "Example reason";
      for (const [name, act] of [
        [
          "resume",
          () => move(technician, held.id, "resume", { hold_id: held.hold_id }),
        ],
        [
          "resume for a crew",
          () =>
            move(technician, crewed.id, "resume", { hold_id: crewed.hold_id }),
        ],
        [
          "start",
          () => move(technician, early, "start", { from: "scheduled" }),
        ],
        [
          "back",
          () => move(second, done, "back", { from: "complete", reason }),
        ],
        [
          "reopen",
          () => move(second, closed, "reopen", { from: "closed", reason }),
        ],
      ] as const) {
        fan = await job(`Example fan repair before ${name}`);
        const later: Promise<{ status: number; json: unknown }>[] = [];
        await betweenCheckAndSave(async () => {
          const sent = act();
          later.push(sent);
          assert.equal(await settles(sent), "waiting", name);
        });
        const [sent] = await Promise.all(later);
        assert.equal(
          sent?.status,
          200,
          `${name} ${JSON.stringify(sent?.json)}`,
        );
        await api(planner, "POST", `/api/work-orders/${fan}/cancel`, {
          from: "scheduled",
          reason,
        });
      }
    });

    /** A breakdown this person finds and starts on the spot, on its own machine. */
    async function breakdown(who: string) {
      const asset_id = await withActor(h.pool, h.admin, async (tx) => {
        const made = await createRecord(tx, "asset", {
          site_id: siteId,
          name: "Example press",
          location_id: place,
        });
        return made.id;
      });
      return () =>
        send(who, "POST", "/api/sync/push", {
          changes: [
            {
              change_id: randomUUID(),
              site_id: siteId,
              table: "work_order",
              record_id: randomUUID(),
              op: "create",
              base: {},
              made_at: new Date().toISOString(),
              fields: {
                title: "Example press jammed",
                asset_id,
                location_id: place,
                work_type: "breakdown",
                urgency: "high",
              },
              on_the_spot: {
                person_id: who,
                machine_stopped: false,
                timer_snapshot: [],
              },
            },
          ],
        });
    }

    it("keeps a breakdown one of them reports until it is saved", async () => {
      const report = await breakdown(technician);
      let sent: ReturnType<typeof send> | undefined;
      await betweenCheckAndSave(async () => {
        sent = report();
        assert.equal(await settles(sent), "waiting");
      });
      assert.match(JSON.stringify((await sent)?.json), /"applied"/);
    });

    it("keeps one of them from being added to other work until it is saved", async () => {
      const placed = await scheduled("Example shaft repair", {
        lead_id: stranger,
        scheduled_start_time: "09:30",
      });
      const under = await begun("Example chute repair", stranger);
      for (const id of [placed, under]) {
        fan = await job("Example fan repair");
        let sent: ReturnType<typeof send> | undefined;
        await betweenCheckAndSave(async () => {
          sent = send(second, "PATCH", `/api/work-orders/${id}`, {
            assignee_ids: [technician],
          });
          assert.equal(await settles(sent), "waiting");
        });
        assert.equal((await sent)?.status, 200);
        await api(planner, "POST", `/api/work-orders/${fan}/cancel`, {
          from: "scheduled",
          reason: "Example reason",
        });
        await api(planner, "PATCH", `/api/work-orders/${id}`, {
          assignee_ids: [],
        });
      }
    });

    it("never makes anyone else's work wait", async () => {
      const held = await onHold("Example held repair", stranger);
      const placed = await scheduled("Example shaft repair", {
        lead_id: stranger,
      });
      const under = await begun("Example chute repair", stranger);
      const report = await breakdown(stranger);
      await betweenCheckAndSave(async () => {
        for (const act of [
          report,
          () => move(stranger, held.id, "resume", { hold_id: held.hold_id }),
          () => move(stranger, placed, "start", { from: "scheduled" }),
          () =>
            move(stranger, under, "hold", {
              from: "in_progress",
              reason_key: "parts",
            }),
        ]) {
          const sent = act();
          assert.equal(await settles(sent), "answered");
          const { status, json } = await sent;
          assert.equal(status, 200, JSON.stringify(json));
          assert.doesNotMatch(JSON.stringify(json), /"refused"/);
        }
      });
    });

    it("waits for work being resumed, then counts it", async () => {
      const held = await onHold("Example held repair", technician);
      clock = Date.parse((await look()).opening.starts_at) - 3_600_000;
      const row = await offer(fan);
      const release = gate();
      const resumed = gate();
      const resuming = withActor(h.appPool, technician, async (tx: ActorTx) => {
        const answer = await applyHoldCommand(tx, technician, held.id, {
          kind: "resume",
          hold_id: held.hold_id,
        });
        assert.ok(!("error" in answer), JSON.stringify(answer));
        resumed.resolve();
        await release.promise;
      });
      await Promise.race([resumed.promise, resuming]);
      const sent = confirm(placing(row));
      try {
        assert.equal(await settles(sent), "waiting");
      } finally {
        release.resolve();
      }
      await resuming;
      const { status, json } = await sent;
      assert.equal(status, 409);
      const [refusal] = (json as Refusal).rows;
      assert.deepEqual(refusal?.changed, ["crew_time"]);
      assert.deepEqual(
        refusal?.missing?.map((m) => `${m.check}:${m.state}`),
        ["crew_time:unknown"],
      );
      assert.equal((await read(fan)).status, "planned");
    });
  });

  it("is a planner's, at their own site", async () => {
    const row = await offer(fan);
    for (const who of [viewer, technician]) {
      assert.deepEqual(await alternatives(opening, who), {
        status: 403,
        json: { error: "role_refused" },
      });
      assert.equal((await confirm(placing(row), who)).status, 403);
    }
    assert.deepEqual(await alternatives(opening, outsider), {
      status: 404,
      json: { error: "not_found" },
    });
    assert.equal((await confirm(placing(row), outsider)).status, 404);
    // Another site's job neither shows nor confirms here.
    const here = siteId;
    const other = await h.createSite(
      "Example Packaging",
      [planner],
      ["Planner"],
    );
    assert.equal((await confirm(placing(row), planner, other.id)).status, 409);
    const empty = await alternatives(opening, planner, other.id);
    assert.deepEqual(empty, {
      status: 409,
      json: { error: "opening_invalid", reason: "shift" },
    });
    assert.equal(siteId, here);
    assert.equal((await read(fan)).status, "planned");
  });

  it("refuses an opening or a request it can't read", async () => {
    for (const bad of [
      { start_time: "9am" },
      { hours: 0 },
      { hours: 30 },
      { day: addDays(WEEK, 9) },
      { shift_id: "x" },
      { crew_id: null, lead_id: null },
    ])
      assert.equal(
        (await alternatives({ ...opening, ...bad })).status,
        400,
        JSON.stringify(bad),
      );
    assert.deepEqual(await alternatives({ ...opening, start_time: "13:00" }), {
      status: 409,
      json: { error: "opening_invalid", reason: "outside_shift" },
    });
    const row = await offer(fan);
    const [one] = placing(row).placements;
    const belt = await offer(await job("Example belt repair"));
    for (const placements of [
      // Two jobs can't be reviewed for one opening.
      [one, ...placing(belt).placements],
      [{ ...one, scheduled_start_time: null }],
      [{ ...one, lead_id: undefined }],
      [{ ...one, opening: { ...one?.opening, review_token: undefined } }],
      [{ ...one, opening: { ...one?.opening, review_token: "nope" } }],
      [{ ...one, opening: { ...one?.opening, start_time: undefined } }],
      [{ ...one, opening: { ...one?.opening, start_time: "9am" } }],
    ])
      assert.equal((await confirm({ placements })).status, 400);
    // A token stands only for the opening it was given for.
    for (const change of [
      { scheduled_start_time: "10:00" },
      { opening: { ...one?.opening, hours: 3 } },
      { opening: { ...one?.opening, start_time: "08:30" } },
    ]) {
      const { status, json } = await confirm({
        placements: [{ ...one, ...change }],
      });
      assert.equal(status, 409);
      assert.deepEqual((json as Refusal).rows[0]?.changed, ["opening"]);
    }
  });

  it("leaves a placement without an opening as it was", async () => {
    await applies(fan, "permit_or_lockout");
    const { version } = (await read(fan)) as WorkOrder & { version: number };
    const sent = await confirm({
      placements: [
        {
          work_order_id: fan,
          version,
          day: DAY,
          shift_id: shift,
          crew_id: crew,
        },
      ],
    });
    assert.equal(sent.status, 200, JSON.stringify(sent.json));
  });

  it("still clears a lead when a placement without an opening says so", async () => {
    await api(planner, "PATCH", `/api/work-orders/${fan}`, {
      lead_id: technician,
    });
    const { version } = (await read(fan)) as WorkOrder & { version: number };
    const sent = await confirm({
      placements: [
        {
          work_order_id: fan,
          version,
          day: DAY,
          shift_id: shift,
          crew_id: crew,
          lead_id: null,
        },
      ],
    });
    assert.equal(sent.status, 200, JSON.stringify(sent.json));
    const saved = await read(fan);
    assert.deepEqual([saved.status, saved.lead_id], ["scheduled", null]);
  });
});
