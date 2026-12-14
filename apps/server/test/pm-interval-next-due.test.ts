import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  intervalNextDueOf,
  PM_DEFAULT_SHARE,
  pmDay,
  pmShownState,
  type Role,
  readIntervalProposalAnswer,
  readPmOutcome,
  readPmRow,
  readPmRowOpenOrder,
  siteToday,
} from "@hum/session";
import type { AiGateway } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { sweepIntervalProposals } from "../src/pm-interval-look.ts";
import { createPmIntervalProposalsService } from "../src/pm-interval-proposal.ts";
import { createPmsService, runPmSweep } from "../src/pms.ts";
import {
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

const ROLES = ["Planner", "Technician"] as const satisfies readonly Role[];
type Who = (typeof ROLES)[number];

let h: SyncHarness;
let app: ReturnType<typeof createApp>;
let today = 0;
let clock = new Date(Date.UTC(2026, 9, 1, 12));
const date = (n: number) => new Date(Date.UTC(2026, 9, 1 + n, 12));
const on = (n: number) => date(n).toISOString().slice(0, 10);
const setDay = (n: number) => {
  today = Math.max(today, n);
  clock = date(today);
};
const people = new Map<Who, { id: string; token: string }>();

// biome-ignore lint/suspicious/noExplicitAny: test answers are read loosely
type Body = any;

let siteOn = "";
let proposed: Record<string, number> = {};
const gateway: AiGateway = {
  ready: async (site) => site === siteOn,
  send: async () => ({
    sent: true,
    status: 200,
    body: {
      proposal: { check: "c1", reading: null, work_orders: [], ...proposed },
    },
  }),
};

async function api(
  who: Who,
  method: string,
  path: string,
  body?: unknown,
  status = 200,
): Promise<Body> {
  const res = await app.request(`http://hum.test${path}`, {
    method,
    headers: {
      ...h.bearer(people.get(who)?.token ?? ""),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const read = await res.json();
  assert.equal(res.status, status, `${method} ${path} ${JSON.stringify(read)}`);
  return read;
}

async function freshSite() {
  const { id } = await h.createSite("Riverbend Plant", []);
  await noCloseOutRequired(h.appPool, id);
  const asset = await withActor(h.pool, h.admin, async (tx) => {
    for (const role of ROLES)
      await createRecord(tx, "site_member", {
        site_id: id,
        person_id: people.get(role)?.id,
        roles: [role],
      });
    const org = await tx.client.query(
      "SELECT organisation_id FROM site WHERE id = $1",
      [id],
    );
    const type = await createRecord(tx, "asset_type", {
      organisation_id: org.rows[0].organisation_id,
      name: `Compressor ${randomUUID().slice(0, 6)}`,
    });
    const location = await createRecord(tx, "location", {
      site_id: id,
      name: "Line 3",
    });
    return createRecord(tx, "asset", {
      site_id: id,
      location_id: location.id,
      asset_type_id: type.id,
      name: "Air Compressor AC-2",
    });
  });
  siteOn = id;
  return { id, asset: asset.id as string };
}

const CHECKLIST = [
  {
    section: "Checks",
    kind: "pass_fail",
    title: "Inlet filter condition",
    required: true,
    reading_min: null,
    reading_max: null,
    reading_unit: null,
  },
];

async function newPm(site: { id: string; asset: string }, fields: object) {
  const { pm } = await api(
    "Planner",
    "POST",
    `/api/sites/${site.id}/pms`,
    {
      asset_id: site.asset,
      title: "Inspect inlet filter",
      checklist: CHECKLIST,
      ...fields,
    },
    201,
  );
  return `/api/sites/${site.id}/pms/${pm.id}`;
}

const move = (who: Who, order: string, kind: string, from: string) =>
  api(who, "POST", `/api/work-orders/${order}/${kind}`, { from });

async function complete(path: string, day: number, outcome: "pass" | "fail") {
  const order = (await api("Planner", "GET", path)).open_work_order?.id;
  assert.ok(order, "the cycle has an order");
  await move("Planner", order, "plan", "approved");
  await readyToSchedule(h.appPool, people.get("Planner")?.id ?? "", order);
  await move("Planner", order, "schedule", "planned");
  await move("Technician", order, "start", "scheduled");
  const steps = await h.pool.query<{ id: string }>(
    "SELECT id FROM checklist_step WHERE work_order_id = $1 AND deleted_at IS NULL",
    [order],
  );
  for (const step of steps.rows)
    await api(
      "Technician",
      "POST",
      `/api/work-orders/${order}/checklist/results`,
      {
        id: randomUUID(),
        step_id: step.id,
        outcome,
        recorded_at: clock.toISOString(),
      },
      201,
    );
  setDay(day);
  await move("Technician", order, "complete", "in_progress");
}

async function page(path: string) {
  const raw = await api("Planner", "GET", path);
  const pm = readPmRow(raw.pm);
  const proposal = readIntervalProposalAnswer(
    await api("Planner", "GET", `${path}/interval-proposal`),
  )?.proposal;
  assert.ok(pm);
  assert.ok(proposal, "a proposal waits");
  const assetState = pm.asset_state ?? "in_service";
  return {
    pm,
    approve: () =>
      api(
        "Planner",
        "POST",
        `${path}/interval-proposal/${proposal.id}/approve`,
      ),
    next: intervalNextDueOf(proposal, {
      pm,
      today: siteToday(clock, proposal.time_zone),
      siteShare: pm.effective_tolerance_share ?? PM_DEFAULT_SHARE,
      assetState,
      state: pm.state ?? pmShownState(pm.switched_off, assetState),
      open: readPmRowOpenOrder(raw.open_work_order),
      meter: pm.meter ?? null,
      lastDue: readPmOutcome(raw.outcomes[0])?.due_on ?? null,
    }),
  };
}

const LEAD = 3;
const saved = async (path: string) => {
  const { pm, open_work_order: open } = await api("Planner", "GET", path);
  return { next: pm.next_due_on, every: pm.interval_days, open };
};

async function timePm(
  mode: "fixed" | "floating",
  to: number,
  { cycles, late = 0 }: { cycles: number; late?: number },
) {
  const site = await freshSite();
  const start = today + 1;
  setDay(start);
  const path = await newPm(site, {
    mode,
    interval_days: 10,
    start_on: on(start),
    lead_days: LEAD,
  });
  let due = start + 10;
  for (let i = 0; i < cycles; i += 1) {
    setDay(due - LEAD);
    await runPmSweep(h.appPool, clock);
    await complete(path, due + late, to < 10 ? "fail" : "pass");
    due += 10 + (mode === "floating" ? late : 0);
  }
  proposed = { interval_days: to };
  assert.equal(await sweepIntervalProposals(h.appPool, gateway, clock, 50), 1);
  return { path, start, due };
}

type Due = [string | null, number | null];
const duePoints = (from: Due, to: Due, opens = false) => ({
  kind: "points",
  from: { due_on: from[0], due_reading: from[1] },
  to: { due_on: to[0], due_reading: to[1] },
  opens,
});
const points = (from: number, to: number, opens = false) =>
  duePoints([on(from), null], [on(to), null], opens);

/** The page's due points after a save, and the open work order's. */
const savedPoint = async (path: string) => {
  const raw = await api("Planner", "GET", path);
  const pm = readPmRow(raw.pm);
  const open = readPmRowOpenOrder(raw.open_work_order);
  return {
    due_on: pm?.next_due_on ?? null,
    due_reading: pm?.next_due_reading ?? null,
    open: open && { due_on: open.due_on, due_reading: open.due_reading },
  };
};

/**
 * A PM on a counter started at 1,000, every 500, completed three times with
 * checks that fail for a shorter interval. Its next due reading is then 3,000.
 */
async function meterPm(
  fields: object,
  to: { meter_interval: number; interval_days?: number },
  { late = 0 }: { late?: number } = {},
) {
  const site = await freshSite();
  const start = today + 1;
  setDay(start);
  const value = (n: number) => ({
    id: randomUUID(),
    value: n,
    source: "typed",
    recorded_at: clock.toISOString(),
  });
  const { meter } = await api(
    "Planner",
    "POST",
    `/api/sites/${site.id}/assets/${site.asset}/meters`,
    {
      name: "Compressor strokes",
      kind: "counter",
      unit: "strokes",
      starting_reading: value(1000),
    },
  );
  const path = await newPm(site, {
    meter_id: meter.id,
    meter_interval: 500,
    start_reading: 1000,
    ...fields,
  });
  const read = (n: number) => {
    setDay(today + 20);
    return api(
      "Technician",
      "POST",
      `/api/sites/${site.id}/meters/${meter.id}/readings`,
      value(n),
    );
  };
  let due = 1500;
  for (let i = 0; i < 3; i += 1) {
    await read(due + late);
    await complete(path, today, to.meter_interval < 500 ? "fail" : "pass");
    due += 500 + (late > 0 ? late : 0);
  }
  proposed = to;
  assert.equal(await sweepIntervalProposals(h.appPool, gateway, clock, 50), 1);
  return { path, start, read };
}

before(async () => {
  h = await startSyncHarness({ now: () => clock.getTime() });
  const now = () => clock.getTime();
  app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...services(h.appPool, undefined, undefined, now),
      pmIntervalProposals: createPmIntervalProposalsService({
        pool: h.appPool,
        gateway,
        pms: createPmsService(h.appPool, now),
      }),
    },
  });
  for (const who of ROLES) {
    const id = await h.person(`Sample ${who}`);
    people.set(who, { id, token: (await h.signIn(id)).token });
  }
});
after(() => h?.close());

describe("the next due the card promises is the one approving saves (#526)", () => {
  const cases = [
    { name: "fixed, longer", mode: "fixed", to: 15, cycles: 3, days: [40, 45] },
    { name: "fixed, shorter", mode: "fixed", to: 7, cycles: 3, days: [40, 35] },
    {
      name: "fixed, longer, and due earlier",
      mode: "fixed",
      to: 15,
      cycles: 4,
      days: [50, 45],
    },
    {
      name: "floating, longer",
      mode: "floating",
      to: 15,
      cycles: 3,
      days: [40, 45],
    },
    {
      name: "floating, shorter",
      mode: "floating",
      to: 7,
      cycles: 3,
      days: [40, 35],
    },
    {
      name: "floating completed 2 days late, longer, and due earlier",
      mode: "floating",
      to: 15,
      cycles: 3,
      late: 2,
      days: [46, 45],
    },
  ] as const;
  for (const { name, mode, to, days, ...worked } of cases)
    it(name, async () => {
      const { path, start } = await timePm(mode, to, worked);
      const { pm, next, approve } = await page(path);
      assert.deepEqual(next, points(start + days[0], start + days[1]));
      assert.equal(pm.next_due_on, on(start + days[0]));
      await approve();
      assert.deepEqual(await saved(path), {
        next: on(start + days[1]),
        every: to,
        open: null,
      });
    });

  for (const mode of ["fixed", "floating"] as const)
    it(`${mode} with an open work order: it keeps its due date, and the new interval follows it`, async () => {
      const { path, due } = await timePm(mode, 15, { cycles: 3 });
      setDay(due - LEAD);
      await runPmSweep(h.appPool, clock);
      const was = await saved(path);
      const { next, approve } = await page(path);
      assert.deepEqual(next, {
        kind: "open_order",
        code: was.open.code,
        at: { due_on: on(due), due_reading: null },
      });
      await approve();
      const kept = await saved(path);
      assert.equal(kept.every, 15);
      assert.equal(kept.open.id, was.open.id);
      assert.equal(kept.open.pm_due_on, on(due));
      assert.equal(kept.next, mode === "fixed" ? on(due + 10) : null);
      await complete(path, due, "pass");
      assert.deepEqual(await saved(path), {
        next: on(due + 15),
        every: 15,
        open: null,
      });
    });

  for (const mode of ["fixed", "floating"] as const)
    it(`${mode}, a new due date inside the lead time: approving opens its work order, and Next due is the one after`, async () => {
      const { path, start } = await timePm(mode, 7, { cycles: 4 });
      const { next, approve } = await page(path);
      assert.deepEqual(next, points(start + 50, start + 42, true));
      await approve();
      const after = await saved(path);
      assert.equal(after.open.pm_due_on, on(start + 42));
      assert.equal(after.next, mode === "fixed" ? on(start + 49) : null);
    });

  const meterCases = [
    {
      name: "fixed meter PM, shorter",
      fields: { mode: "fixed" },
      to: { meter_interval: 333 },
      due: 2833,
    },
    {
      name: "fixed meter PM, longer",
      fields: { mode: "fixed" },
      to: { meter_interval: 700 },
      due: 3200,
    },
    {
      name: "floating meter PM completed 40 past its due reading, shorter",
      fields: { mode: "floating" },
      late: 40,
      to: { meter_interval: 333 },
      due: 2953,
      was: 3120,
    },
  ] as const;
  for (const { name, to, due, ...worked } of meterCases)
    it(name, async () => {
      const { path } = await meterPm(worked.fields, to, {
        late: "late" in worked ? worked.late : 0,
      });
      const { next, approve } = await page(path);
      const was = "was" in worked ? worked.was : 3000;
      assert.deepEqual(next, duePoints([null, was], [null, due]));
      await approve();
      const after = await savedPoint(path);
      assert.deepEqual(after, { due_on: null, due_reading: due, open: null });
    });

  for (const mode of ["fixed", "floating"] as const)
    it(`${mode} combined PM: the meter's due reading moves and the date stays`, async () => {
      const { path } = await meterPm(
        { mode, interval_days: 300, start_on: on(today + 1), lead_days: 3 },
        { meter_interval: 333 },
      );
      const { pm, next, approve } = await page(path);
      const day = pm.next_due_on;
      assert.ok(day);
      assert.deepEqual(next, duePoints([day, 3000], [day, 2833]));
      await approve();
      assert.deepEqual(await savedPoint(path), {
        due_on: day,
        due_reading: 2833,
        open: null,
      });
    });

  it("combined PM: both due points move", async () => {
    const { path, start } = await meterPm(
      {
        mode: "fixed",
        interval_days: 300,
        start_on: on(today + 1),
        lead_days: 3,
      },
      { meter_interval: 333, interval_days: 200 },
    );
    const { pm, next, approve } = await page(path);
    await approve();
    const after = await savedPoint(path);
    // The last cycle was due on day 340 of the plan, so 200 days is used up.
    assert.equal(after.due_on, on(start + 400));
    assert.notEqual(after.due_on, pm.next_due_on);
    assert.deepEqual(
      next,
      duePoints([pm.next_due_on, 3000], [after.due_on, after.due_reading]),
    );
  });

  for (const mode of ["fixed", "floating"] as const)
    it(`${mode} meter PM with a reading inside the new lead: approving opens its work order`, async () => {
      const { path, read } = await meterPm({ mode }, { meter_interval: 333 });
      await read(2810);
      const { next, approve } = await page(path);
      assert.deepEqual(next, duePoints([null, 3000], [null, 2833], true));
      await approve();
      const after = await savedPoint(path);
      assert.deepEqual(after.open, { due_on: null, due_reading: 2833 });
      assert.equal(after.due_reading, mode === "fixed" ? 3166 : null);
    });

  for (const fields of [{}, { interval_days: 300, lead_days: 3 }])
    it(`a ${"lead_days" in fields ? "combined" : "meter"} PM with an open work order: it keeps its due point`, async () => {
      const { path, read } = await meterPm(
        {
          mode: "fixed",
          ...fields,
          ...("lead_days" in fields && { start_on: on(today + 1) }),
        },
        { meter_interval: 333 },
      );
      await read(2960);
      const was = await savedPoint(path);
      assert.equal(was.open?.due_reading, 3000);
      const { next, approve } = await page(path);
      assert.ok(next?.kind === "open_order");
      assert.deepEqual(next.at, was.open);
      await approve();
      const after = await savedPoint(path);
      assert.deepEqual(after.open, was.open);
      assert.deepEqual(
        [after.due_on, after.due_reading],
        [was.due_on, was.due_reading],
      );
    });

  it("an interval changed by hand with a work order open saves the same", async () => {
    const points = [];
    for (const byHand of [true, false]) {
      const { path, due } = await timePm("fixed", 15, { cycles: 3 });
      setDay(due - LEAD);
      await runPmSweep(h.appPool, clock);
      const { pm, approve } = await page(path);
      if (byHand)
        await api("Planner", "PATCH", path, {
          version: pm.version,
          interval_days: 15,
        });
      else await approve();
      const { next, every, open } = await saved(path);
      points.push({
        every,
        next: pmDay(next) - pmDay(on(due)),
        open: pmDay(open.pm_due_on) - pmDay(on(due)),
      });
    }
    assert.deepEqual(points[0], { every: 15, next: 10, open: 0 });
    assert.deepEqual(points[1], points[0]);
  });
});
