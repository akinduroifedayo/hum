import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createWeekApi } from "../src/week-api.ts";
import {
  baseline,
  change,
  DAY_SHIFT,
  lockedWeek,
  order,
  SITE,
  uuid,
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

const lockedView = {
  week: lockedWeek(),
  baseline: baseline([uuid(101)]),
  changes: [change({})],
  report: {
    baselineCount: 1,
    completedCount: 0,
    compliance: 0,
    complianceText: "0 of 1 · 0%",
    breakIn: [{ work_order_id: uuid(102), why: "added" }],
    breakInCount: 1,
  },
};

describe("week API client", () => {
  it("reads a week that was never locked", async () => {
    const { api, sent } = server(200, {
      week: null,
      baseline: null,
      changes: [],
      report: null,
    });
    assert.deepEqual(await api.week(SITE, WEEK), {
      ok: true,
      value: { week: null, baseline: null, changes: [], report: null },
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
    assert.deepEqual(res.value.report?.breakIn, [
      { work_order_id: uuid(102), why: "added" },
    ]);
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
            preview: {},
            warnings: [],
            valid: true,
          },
        ],
        leftInBacklog: [],
        totals: [],
      },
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
          },
        ],
      },
    });
    assert.deepEqual(sent, [
      { url: `${weekPath}/draft`, method: "POST", body: {} },
    ]);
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

  it("confirms the placements and reads the result", async () => {
    const { api, sent } = server(200, { scheduled: 9, left_in_backlog: 2 });
    const placements = [
      {
        work_order_id: uuid(101),
        version: 3,
        day: "2026-12-08",
        shift_id: DAY_SHIFT.id,
        crew_id: null,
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
