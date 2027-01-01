import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import type { Role } from "@hum/session";
import { sweepIntervalProposals } from "../src/pm-interval-look.ts";
import { createPmIntervalProposalsService } from "../src/pm-interval-proposal.ts";
import { createPmsService, runPmSweep } from "../src/pms.ts";
import {
  beforeSwitching,
  gatedAi,
  neverLate,
  setAi,
  whileSwitching,
} from "./late-ai-race.ts";
import {
  count,
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// An interval proposal whose answer comes back after AI was switched off
// (#1800). A sweep asks for it, so no person waits on it. Invented data.

const CHECK = {
  section: "Checks",
  kind: "pass_fail",
  title: "Inlet filter condition",
  required: true,
  reading_min: null,
  reading_max: null,
  reading_unit: null,
};
const HOUR = 3_600_000;

describe("an interval proposal", () => {
  let h: SyncHarness;
  let ai: ReturnType<typeof gatedAi>;
  let site = "";
  let location = "";
  let clock = new Date(Date.UTC(2026, 9, 1, 12));
  let day = 0;
  const date = (n: number) => new Date(Date.UTC(2026, 9, 1 + n, 12));
  const setDay = (n: number) => {
    day = n;
    clock = date(n);
  };
  const people = new Map<string, { id: string; token: string }>();
  const set = (change: Parameters<typeof setAi>[3]) =>
    setAi(h.appPool, h.admin, site, change);

  async function api(
    who: Role,
    method: string,
    path: string,
    body?: object,
    // biome-ignore lint/suspicious/noExplicitAny: answers are read loosely
  ): Promise<any> {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...h.bearer(people.get(who)?.token ?? ""),
        "content-type": "application/json",
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    assert.ok(res.ok, `${method} ${path} ${text}`);
    return JSON.parse(text);
  }

  before(async () => {
    h = await startSyncHarness({ now: () => clock.getTime() });
    ai = gatedAi(h.appPool);
    site = (await h.createSite("Riverbend Plant", [])).id;
    await noCloseOutRequired(h.appPool, site);
    for (const role of ["Planner", "Technician"] as const) {
      const id = await h.person(`Sample ${role}`);
      people.set(role, { id, token: (await h.signIn(id)).token });
    }
    location = await withActor(h.pool, h.admin, async (tx) => {
      for (const [role, { id }] of people)
        await createRecord(tx, "site_member", {
          site_id: site,
          person_id: id,
          roles: [role],
        });
      return (
        await createRecord(tx, "location", { site_id: site, name: "Line 3" })
      ).id;
    });
    await set({ mode: "on" });
    ai.reply = () => ({
      proposal: {
        interval_days: 15,
        check: "c1",
        reading: null,
        work_orders: [],
      },
    });
  });
  after(() => h?.close());

  /** A PM on an asset of its own, done four times with nothing wrong. */
  async function steadyPm(): Promise<string> {
    const asset = await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "asset", {
        site_id: site,
        location_id: location,
        name: "Air Compressor AC-2",
      }),
    );
    const start = day + 1;
    setDay(start);
    const { pm } = await api("Planner", "POST", `/api/sites/${site}/pms`, {
      asset_id: asset.id,
      title: "Inspect inlet filter",
      checklist: [CHECK],
      interval_days: 10,
      start_on: date(start).toISOString().slice(0, 10),
      lead_days: 4,
    });
    for (let cycle = 1; cycle <= 4; cycle += 1) {
      const due = start + 10 * cycle;
      setDay(due - 4);
      await runPmSweep(h.appPool, clock);
      const order = (
        await api("Planner", "GET", `/api/sites/${site}/pms/${pm.id}`)
      ).open_work_order?.id;
      assert.ok(order);
      const move = (who: Role, kind: string, from: string) =>
        api(who, "POST", `/api/work-orders/${order}/${kind}`, { from });
      await move("Planner", "plan", "approved");
      await readyToSchedule(h.appPool, people.get("Planner")?.id ?? "", order);
      await move("Planner", "schedule", "planned");
      await move("Technician", "start", "scheduled");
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
            outcome: "pass",
            recorded_at: clock.toISOString(),
          },
        );
      setDay(due);
      await move("Technician", "complete", "in_progress");
    }
    return pm.id;
  }
  const look = () => sweepIntervalProposals(h.appPool, ai.gateway, clock, 50);
  const kept = () =>
    count(h.pool, "SELECT count(*) AS n FROM pm_interval_proposal");

  it("is never late, and nothing of it is kept", async () => {
    await neverLate({
      ai,
      feature: "pm_interval_proposals",
      set,
      async ask() {
        // Done with the rounds before: a withheld one asks again in an hour.
        await h.pool.query("UPDATE pm_interval_look SET retry_at = NULL");
        await steadyPm();
        return look();
      },
      given: (proposed: number) => proposed > 0,
      kept,
    });
  });

  it("is asked for again an hour later when AI is back on", async () => {
    await steadyPm();
    for (const moment of ["afterHeaders", "afterAnswer"] as const) {
      ai.at(moment, async () => {
        await set({ mode: "off" });
        await set({ mode: "on" });
      });
      assert.equal(await look(), 0, moment);
      clock = new Date(clock.getTime() + HOUR + 1000);
    }
    assert.equal(await look(), 1);
  });

  it("waits, kept, while AI is off, and the PM is still changed by hand", async () => {
    const pm = await steadyPm();
    assert.equal(await look(), 1);
    const proposals = createPmIntervalProposalsService({
      pool: h.appPool,
      gateway: ai.gateway,
      pms: createPmsService(h.appPool, () => clock.getTime()),
    });
    const planner = people.get("Planner")?.id ?? "";
    const waiting = async () => {
      const found = await proposals.waiting(planner, site, pm);
      assert.ok(!("error" in found), JSON.stringify(found));
      return found.proposal;
    };
    const first = await waiting();
    assert.ok(first);
    const before = await kept();
    await set({ mode: "off" });
    assert.equal(await waiting(), null);
    assert.equal(await kept(), before);
    await set({ mode: "on" });
    assert.equal((await waiting())?.id, first.id);
    await set({ mode: "off" });
    const path = `/api/sites/${site}/pms/${pm}`;
    const { version } = (await api("Planner", "GET", path)).pm;
    const { pm: edited } = await api("Planner", "PATCH", path, {
      version,
      interval_days: 12,
    });
    assert.equal(edited.interval_days, 12);
    await set({ mode: "on" });
  });

  it("is refused when the switch is saved first, and approved when the approval is", async () => {
    const proposals = createPmIntervalProposalsService({
      pool: h.appPool,
      gateway: ai.gateway,
      pms: createPmsService(h.appPool, () => clock.getTime()),
    });
    const planner = people.get("Planner")?.id ?? "";
    const stored = async (id: string) =>
      (
        await h.pool.query("SELECT * FROM pm_interval_proposal WHERE id = $1", [
          id,
        ])
      ).rows[0];
    for (const off of [
      { mode: "off" },
      { mode: "on", features: { pm_interval_proposals: false } },
    ] as const) {
      await set({ mode: "on", features: { pm_interval_proposals: true } });
      const pm = await steadyPm();
      assert.equal(await look(), 1);
      const found = await proposals.waiting(planner, site, pm);
      assert.ok("proposal" in found && found.proposal);
      const { id } = found.proposal;
      const before = await stored(id);
      const approve = () => proposals.approve(planner, site, pm, id);
      const dismiss = () =>
        proposals.dismiss(planner, site, pm, id, { reason: "Not now" });
      for (const act of [approve, dismiss]) {
        assert.deepEqual(
          await whileSwitching<object>(h.pool, h.admin, site, off, act),
          { error: "not_found" },
        );
        assert.deepEqual(await stored(id), before);
        await set({ mode: "on", features: { pm_interval_proposals: true } });
      }
      const { answer, waited } = await beforeSwitching<object>(
        h.pool,
        ["SELECT 1 FROM pm WHERE id = $1 FOR UPDATE", [pm]],
        approve,
        () => set(off),
      );
      assert.ok(!("error" in answer), JSON.stringify(answer));
      assert.ok(waited, "the switch waits for the whole of it");
      assert.equal((await stored(id)).state, "approved");
    }
    await set({ mode: "on", features: { pm_interval_proposals: true } });
  });
});
