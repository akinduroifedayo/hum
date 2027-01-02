import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createWeekApi } from "../src/week-api.ts";
import {
  baseline,
  change,
  DAY_SHIFT,
  event,
  lockedWeek,
  order,
  SITE,
  uuid,
  view,
  WEEK,
} from "./week-fixtures.ts";

interface Sent {
  url: string;
  method: string;
  body: unknown;
}

function server(status: number, body?: unknown) {
  const sent: Sent[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    sent.push({
      url: String(input),
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    return body === undefined
      ? new Response(null, { status })
      : Response.json(body, { status });
  };
  return { api: createWeekApi(fetchImpl), sent };
}

const offline: typeof fetch = async () => {
  throw new TypeError("Failed to fetch");
};

const weekPath = `/api/sites/${SITE}/weeks/${WEEK}`;

const lockedView = view({
  week: lockedWeek(),
  baseline: baseline([uuid(101)]),
  changes: [change({})],
  events: [event()],
  report: {
    baselineCount: 1,
    completedCount: 0,
    compliance: 0,
    complianceText: "0 of 1 · 0%",
    breakIn: [{ work_order_id: uuid(102), why: "added" }],
    breakInCount: 1,
    breakInWorkedCount: 1,
    breakInWorkedMs: 5_400_000,
  },
});

describe("week API client", () => {
  it("reads a week that was never locked", async () => {
    const { api, sent } = server(200, view());
    assert.deepEqual(await api.week(SITE, WEEK), {
      ok: true,
      value: view(),
    });
    assert.deepEqual(sent, [{ url: weekPath, method: "GET", body: undefined }]);
  });

  it("reads a locked week with its baseline, changes and report", async () => {
    const { api } = server(200, lockedView);
    const res = await api.week(SITE, WEEK);
    assert.ok(res.ok);
    assert.equal(res.value.week?.locked, true);
    assert.deepEqual(
      res.value.baseline?.entries.map((e) => e.work_order_id),
      [uuid(101)],
    );
    assert.equal(res.value.changes[0]?.reason, "Crew A is short a fitter");
    assert.deepEqual(res.value.baselines, lockedView.baselines);
    assert.deepEqual(res.value.events, [event()]);
    assert.deepEqual(res.value.report?.breakIn, [
      { work_order_id: uuid(102), why: "added" },
    ]);
    assert.equal(res.value.report?.breakInWorkedCount, 1);
    assert.equal(res.value.report?.breakInWorkedMs, 5_400_000);
  });

  it("treats a malformed week as a server error", async () => {
    const { api } = server(200, { ...lockedView, week: { locked: "yes" } });
    assert.deepEqual(await api.week(SITE, WEEK), {
      ok: false,
      error: { error: "server_error", status: 200 },
    });
  });

  it("locks with a JSON body, which the CSRF guard needs", async () => {
    const { api, sent } = server(200, lockedView);
    const res = await api.lock(SITE, WEEK);
    assert.ok(res.ok);
    assert.deepEqual(sent, [
      { url: `${weekPath}/lock`, method: "POST", body: {} },
    ]);
  });

  it("unlocks with the reason and reads a refusal", async () => {
    const { api, sent } = server(400, { error: "reason_required" });
    assert.deepEqual(await api.unlock(SITE, WEEK, "Shutdown moved"), {
      ok: false,
      error: { error: "reason_required" },
    });
    assert.deepEqual(sent, [
      {
        url: `${weekPath}/unlock`,
        method: "POST",
        body: { reason: "Shutdown moved" },
      },
    ]);
  });

  it("reports a refused role and a lost connection", async () => {
    assert.deepEqual(
      await server(403, { error: "role_refused" }).api.lock(SITE, WEEK),
      { ok: false, error: { error: "role_refused" } },
    );
    assert.deepEqual(await createWeekApi(offline).lock(SITE, WEEK), {
      ok: false,
      error: { error: "no_connection" },
    });
  });

  it("asks whether Draft week is available", async () => {
    const yes = server(200, { available: true });
    assert.deepEqual(await yes.api.draftAvailable(SITE, WEEK), {
      ok: true,
      value: true,
    });
    assert.deepEqual(yes.sent, [
      { url: `${weekPath}/draft`, method: "GET", body: undefined },
    ]);
    assert.deepEqual(
      await server(200, { available: false }).api.draftAvailable(SITE, WEEK),
      { ok: true, value: false },
    );
  });

  it("reads Hum's draft as placements", async () => {
    const belt = order({});
    const { api, sent } = server(200, {
      proposal: {
        rows: [
          {
            order: belt,
            day: "2026-12-08",
            shift_id: DAY_SHIFT.id,
            crew_id: null,
            reason: "Crew A has hours",
            lead_id: uuid(51),
            start_time: "07:30",
            preview: {},
            warnings: [],
            valid: true,
          },
        ],
        leftInBacklog: [],
        totals: [],
      },
      held_pms: [
        {
          work_order_id: uuid(52),
          reason: { kind: "no_forecast", reason: "few_readings" },
        },
      ],
    });
    assert.deepEqual(await api.draft(SITE, WEEK), {
      ok: true,
      value: {
        placements: [
          {
            work_order_id: belt.id,
            day: "2026-12-08",
            shift_id: DAY_SHIFT.id,
            crew_id: null,
            reason: "Crew A has hours",
            lead_id: uuid(51),
            start_time: "07:30",
          },
        ],
        held_pms: [
          {
            work_order_id: uuid(52),
            reason: { kind: "no_forecast", reason: "few_readings" },
          },
        ],
        // An older server sends no rejected rows (#1799).
        rejected: { total: 0, rows: [] },
      },
    });
    assert.deepEqual(sent, [
      { url: `${weekPath}/draft`, method: "POST", body: {} },
    ]);
  });

  it("treats a draft without its held PMs as a server error", async () => {
    const res = await server(200, {
      proposal: { rows: [], leftInBacklog: [], totals: [] },
    }).api.draft(SITE, WEEK);
    assert.deepEqual(res, {
      ok: false,
      error: { error: "server_error", status: 200 },
    });
  });

  it("reads the week's PMs (#533)", async () => {
    const pm = {
      work_order_id: uuid(60),
      asset_id: uuid(61),
      due_this_week: true,
      due_on: "2026-12-10",
      due_reading: null,
      forecast: null,
      governing: "time",
      day: "2026-12-10",
      window: {
        kind: "days",
        from: "2026-12-07",
        through: "2026-12-13",
        forecast: false,
        opened: false,
      },
      no_forecast: null,
      group_key: `${uuid(61)}:2026-12-07`,
    };
    const { api, sent } = server(200, { pms: [pm] });
    assert.deepEqual(await api.pms(SITE, WEEK), { ok: true, value: [pm] });
    assert.deepEqual(sent, [
      { url: `${weekPath}/pms`, method: "GET", body: undefined },
    ]);
    assert.deepEqual(
      await server(200, { pms: [{ ...pm, window: "soon" }] }).api.pms(
        SITE,
        WEEK,
      ),
      { ok: false, error: { error: "server_error", status: 200 } },
    );
    assert.deepEqual(
      await server(404, { error: "not_found" }).api.pms(SITE, WEEK),
      { ok: false, error: { error: "not_found" } },
    );
  });

  it("reads why there is no draft", async () => {
    assert.deepEqual(
      await server(200, { proposal: null, reason: "ai_off" }).api.draft(
        SITE,
        WEEK,
      ),
      { ok: true, value: { placements: null, reason: "ai_off" } },
    );
    assert.deepEqual(
      await server(200, { proposal: null, reason: "unavailable" }).api.draft(
        SITE,
        WEEK,
      ),
      { ok: true, value: { placements: null, reason: "unavailable" } },
    );
  });

  it("reads the rows Hum couldn't use, in a mixed answer and when none could be (#1799)", async () => {
    const rejected = {
      total: 1,
      rows: [{ row: 2, work_order_id: uuid(101), reason: "outside_week" }],
    };
    const mixed = {
      proposal: { rows: [], leftInBacklog: [], totals: [] },
      held_pms: [],
      rejected_placements: rejected,
    };
    assert.deepEqual(await server(200, mixed).api.draft(SITE, WEEK), {
      ok: true,
      value: { placements: [], held_pms: [], rejected },
    });
    assert.deepEqual(
      await server(200, {
        proposal: null,
        reason: "all_rejected",
        rejected_placements: rejected,
      }).api.draft(SITE, WEEK),
      {
        ok: true,
        value: { placements: null, reason: "all_rejected", rejected },
      },
    );
    assert.deepEqual(
      await server(200, { ...mixed, rejected_placements: "two" }).api.draft(
        SITE,
        WEEK,
      ),
      { ok: false, error: { error: "server_error", status: 200 } },
    );
  });

  it("confirms the placements and reads the result", async () => {
    const { api, sent } = server(200, { scheduled: 9, left_in_backlog: 2 });
    const placements = [
      {
        work_order_id: uuid(101),
        version: 3,
        day: "2026-12-08",
        shift_id: DAY_SHIFT.id,
        crew_id: null,
        lead_id: uuid(51),
        scheduled_start_time: null,
      },
    ];
    assert.deepEqual(await api.confirmDraft(SITE, WEEK, placements), {
      ok: true,
      value: { scheduled: 9, left_in_backlog: 2 },
    });
    assert.deepEqual(sent, [
      {
        url: `${weekPath}/draft/confirm`,
        method: "POST",
        body: { placements },
      },
    ]);
  });

  it("reads the recovery plan, and refuses an answer that isn't one (#1265)", async () => {
    const plan = {
      week_start: WEEK,
      today: "2026-12-08",
      can_apply: true,
      locked_weeks: [WEEK],
      jobs: [
        {
          work_order_id: uuid(101),
          code: "WO-101",
          title: "Grease the drive bearings",
          status: "at_risk",
          criticality: "A",
          closes_on: "2026-12-10",
          outcome: {
            kind: "slot",
            day: "2026-12-09",
            shift_id: DAY_SHIFT.id,
            crew_id: null,
            shift_name: "Day shift",
            crew_name: null,
          },
        },
        {
          work_order_id: uuid(102),
          code: "WO-102",
          title: "Check the belt",
          status: "late",
          criticality: null,
          closes_on: "2026-12-04",
          outcome: { kind: "held", reason: { kind: "late" } },
        },
      ],
    };
    const { api, sent } = server(200, plan);
    assert.deepEqual(await api.recoveryPlan(SITE, WEEK), {
      ok: true,
      value: plan,
    });
    assert.deepEqual(sent, [
      { url: `${weekPath}/recovery-plan`, method: "GET", body: undefined },
    ]);
    assert.deepEqual(
      await server(200, {
        ...plan,
        jobs: [{ ...plan.jobs[1], outcome: { kind: "held", reason: "late" } }],
      }).api.recoveryPlan(SITE, WEEK),
      { ok: false, error: { error: "server_error", status: 200 } },
    );
  });

  it("confirms a recovery plan and reads a slot that was taken (#1265)", async () => {
    const rows = [
      { work_order_id: uuid(101), reason: "This slot is no longer open" },
    ];
    const { api, sent } = server(409, { error: "recovery_taken", rows });
    assert.deepEqual(await api.confirmRecovery(SITE, WEEK, [], "Late parts"), {
      ok: false,
      error: { error: "recovery_taken", rows },
    });
    assert.deepEqual(sent, [
      {
        url: `${weekPath}/recovery-plan/confirm`,
        method: "POST",
        body: { placements: [], reason: "Late parts" },
      },
    ]);
    assert.deepEqual(
      await server(409, { error: "reason_required" }).api.confirmRecovery(
        SITE,
        WEEK,
        [],
        null,
      ),
      { ok: false, error: { error: "reason_required" } },
    );
  });

  it("reads the rows Hum refused on confirm", async () => {
    const { api } = server(409, {
      error: "draft_invalid",
      rows: [{ work_order_id: uuid(101), reason: "No longer Planned" }],
    });
    assert.deepEqual(await api.confirmDraft(SITE, WEEK, []), {
      ok: false,
      error: {
        error: "draft_invalid",
        rows: [{ work_order_id: uuid(101), reason: "No longer Planned" }],
      },
    });
  });
});
