import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  intervalNextDueOf,
  PM_DEFAULT_SHARE,
  pmShownState,
  type Role,
  readIntervalProposalAnswer,
  readPmOpenOrder,
  readPmOutcome,
  readPmRow,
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
      open: readPmOpenOrder(raw.open_work_order),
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

const points = (from: number, to: number) => ({
  kind: "points",
  from: { due_on: on(from), due_reading: null },
  to: { due_on: on(to), due_reading: null },
});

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
      assert.deepEqual(next, points(start + 50, start + 42));
      await approve();
      const after = await saved(path);
      assert.equal(after.open.pm_due_on, on(start + 42));
      assert.equal(after.next, mode === "fixed" ? on(start + 49) : null);
    });

  it("a meter PM has no line yet", async () => {
    const site = await freshSite();
    setDay(today + 1);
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
      mode: "fixed",
      meter_id: meter.id,
      meter_interval: 500,
      start_reading: 1000,
    });
    for (const due of [1500, 2000, 2500]) {
      setDay(today + 20);
      await api(
        "Technician",
        "POST",
        `/api/sites/${site.id}/meters/${meter.id}/readings`,
        value(due),
      );
      await complete(path, today, "fail");
    }
    proposed = { meter_interval: 333 };
    assert.equal(
      await sweepIntervalProposals(h.appPool, gateway, clock, 50),
      1,
    );
    assert.equal((await page(path)).next, null);
  });
});
