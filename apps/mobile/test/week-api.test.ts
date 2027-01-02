import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { weekApi } from "../src/work-orders/week-api.ts";

// The online-only week calls (#175) go through humFetch's options.fetch here.

const SERVER = "https://hum.example.test";
const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const PRIYA = "0d9c8b7a-6f5e-4d3c-8b2a-1f0e9d8c7b6a";
const WEEK_ID = "5a000000-0000-4000-8000-000000000001";
const B1 = "5b000000-0000-4000-8000-000000000001";
const WO = "40000000-0000-4000-8000-00000000000a";

interface Sent {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function server(status: number, answer: unknown) {
  const sent: Sent[] = [];
  return {
    sent,
    fetch: async (url: string, init: RequestInit) => {
      sent.push({
        url,
        method: init.method ?? "GET",
        headers: init.headers as Record<string, string>,
        body:
          init.body === undefined ? undefined : JSON.parse(String(init.body)),
      });
      return new Response(JSON.stringify(answer), {
        status,
        headers: { "content-type": "application/json" },
      });
    },
  };
}

const week = {
  id: WEEK_ID,
  site_id: SITE,
  week_start: "2026-12-07",
  locked: true,
  baseline_id: B1,
  locked_at: "2026-12-04T20:20:00.000Z",
  locked_by: PRIYA,
  locked_by_name: "Priya Nair",
  unlocked_at: null,
  unlocked_by: null,
  unlocked_by_name: null,
  unlock_reason: null,
  version: 1,
};
const baseline = {
  id: B1,
  site_id: SITE,
  week_start: "2026-12-07",
  entries: [],
  locked_by_name: "Priya Nair",
  created_by: PRIYA,
  created_at: "2026-12-04T20:20:00.000Z",
};

describe("the week calls", () => {
  it("locks with a JSON body and the session token, and reads the week back", async () => {
    const report = {
      baselineCount: 0,
      completedCount: 0,
      compliance: null,
      complianceText: "No work in the plan",
      breakIn: [{ work_order_id: WO, why: "worked" }],
      breakInCount: 1,
      breakInWorkedCount: 1,
      breakInWorkedMs: 5_400_000,
    };
    const event = {
      id: "5d000000-0000-4000-8000-000000000001",
      site_id: SITE,
      week_start: week.week_start,
      kind: "locked",
      baseline_id: B1,
      reason: null,
      actor_name: week.locked_by_name,
      created_by: PRIYA,
      created_at: week.locked_at,
    };
    const baselines = [{ number: 1, baseline, report }];
    const hum = server(200, {
      week,
      baseline,
      changes: [],
      report,
      baselines,
      events: [event],
    });
    const answer = await weekApi(SERVER, "tok", SITE, {
      fetch: hum.fetch,
    }).lock("2026-12-07");
    assert.equal(answer.kind, "ok");
    assert.equal(answer.kind === "ok" && answer.value.week?.locked, true);
    assert.deepEqual(answer.kind === "ok" && answer.value.baselines, baselines);
    assert.deepEqual(answer.kind === "ok" && answer.value.events, [event]);
    const [call] = hum.sent;
    assert.equal(
      call?.url,
      `${SERVER}/api/sites/${SITE}/weeks/2026-12-07/lock`,
    );
    assert.equal(call?.method, "POST");
    assert.deepEqual(call?.body, {}, "the CSRF guard refuses an empty body");
    assert.equal(call?.headers["content-type"], "application/json");
    assert.equal(call?.headers.authorization, "Bearer tok");
  });

  it("sends the unlock reason and passes on a refusal", async () => {
    const hum = server(400, { error: "reason_required" });
    const answer = await weekApi(SERVER, "tok", SITE, {
      fetch: hum.fetch,
    }).unlock("2026-12-07", "Retool");
    assert.deepEqual(hum.sent[0]?.body, { reason: "Retool" });
    assert.deepEqual(answer, {
      kind: "refused",
      error: { error: "reason_required" },
    });
  });

  it("is unreachable with no connection, so nothing changed", async () => {
    const answer = await weekApi(SERVER, "tok", SITE, {
      fetch: () => Promise.reject(new TypeError("Network request failed")),
    }).lock("2026-12-07");
    assert.deepEqual(answer, { kind: "unreachable" });
  });

  it("reads whether Draft week is available", async () => {
    const hum = server(200, { available: false });
    const answer = await weekApi(SERVER, "tok", SITE, {
      fetch: hum.fetch,
    }).draftAvailable("2026-12-07");
    assert.deepEqual(answer, { kind: "ok", value: false });
    assert.equal(hum.sent[0]?.method, "GET");
  });

  it("reads a draft as placements, and AI off or unavailable as such", async () => {
    const row = {
      order: { id: WO },
      day: "2026-12-08",
      shift_id: "s-day",
      crew_id: null,
      reason: "Free hours",
    };
    const hum = server(200, {
      proposal: { rows: [row], leftInBacklog: [], totals: [] },
      held_pms: [],
    });
    const api = weekApi(SERVER, "tok", SITE, { fetch: hum.fetch });
    assert.deepEqual(await api.draft("2026-12-07"), {
      kind: "ok",
      value: {
        kind: "placements",
        placements: [
          {
            work_order_id: WO,
            day: "2026-12-08",
            shift_id: "s-day",
            crew_id: null,
            reason: "Free hours",
          },
        ],
        held: [],
        rejected: { total: 0, rows: [] },
      },
    });
    assert.deepEqual(hum.sent[0]?.body, {});
    const off = server(200, { proposal: null, reason: "ai_off" });
    assert.deepEqual(
      await weekApi(SERVER, "tok", SITE, { fetch: off.fetch }).draft(
        "2026-12-07",
      ),
      { kind: "ok", value: { kind: "ai_off" } },
    );
    const down = server(200, { proposal: null, reason: "unavailable" });
    assert.deepEqual(
      await weekApi(SERVER, "tok", SITE, { fetch: down.fetch }).draft(
        "2026-12-07",
      ),
      { kind: "ok", value: { kind: "unavailable" } },
    );
  });

  it("reads the PMs a draft left in the backlog, and why (#533)", async () => {
    const held = [
      {
        work_order_id: WO,
        reason: { kind: "no_forecast", reason: "no_readings" },
      },
      { work_order_id: "wo-2", reason: { kind: "outside_window" } },
    ];
    const hum = server(200, {
      proposal: { rows: [], leftInBacklog: [], totals: [] },
      held_pms: held,
    });
    const answer = await weekApi(SERVER, "tok", SITE, {
      fetch: hum.fetch,
    }).draft("2026-12-07");
    assert.deepEqual(answer, {
      kind: "ok",
      value: {
        kind: "placements",
        placements: [],
        held,
        rejected: { total: 0, rows: [] },
      },
    });
    // A draft with no held list isn't Hum's answer.
    const bare = server(200, {
      proposal: { rows: [], leftInBacklog: [], totals: [] },
    });
    assert.notEqual(
      (
        await weekApi(SERVER, "tok", SITE, { fetch: bare.fetch }).draft(
          "2026-12-07",
        )
      ).kind,
      "ok",
    );
  });

  it("reads the week's PMs, and refuses an answer that isn't them (#533)", async () => {
    const pm = {
      work_order_id: WO,
      asset_id: null,
      due_this_week: true,
      due_on: "2026-12-09",
      due_reading: null,
      forecast: null,
      governing: "time",
      day: "2026-12-09",
      window: {
        kind: "days",
        from: "2026-12-08",
        through: "2026-12-10",
        forecast: false,
        opened: false,
      },
      no_forecast: null,
      group_key: null,
    };
    const hum = server(200, { pms: [pm] });
    const answer = await weekApi(SERVER, "tok", SITE, {
      fetch: hum.fetch,
    }).pms("2026-12-07");
    assert.deepEqual(answer, { kind: "ok", value: [pm] });
    assert.equal(hum.sent[0]?.method, "GET");
    assert.match(hum.sent[0]?.url ?? "", /\/weeks\/2026-12-07\/pms$/);
    const odd = server(200, { pms: [{ work_order_id: WO }] });
    assert.notEqual(
      (
        await weekApi(SERVER, "tok", SITE, { fetch: odd.fetch }).pms(
          "2026-12-07",
        )
      ).kind,
      "ok",
    );
  });

  it("reads a 409 draft_invalid with the rows that can't be scheduled", async () => {
    const hum = server(409, {
      error: "draft_invalid",
      rows: [{ work_order_id: WO, reason: "No longer Planned" }],
    });
    const placements = [
      {
        work_order_id: WO,
        version: 3,
        day: "2026-12-08",
        shift_id: "s",
        crew_id: null,
        lead_id: PRIYA,
        scheduled_start_time: "08:30",
      },
    ];
    const answer = await weekApi(SERVER, "tok", SITE, {
      fetch: hum.fetch,
    }).confirm("2026-12-07", placements);
    assert.deepEqual(hum.sent[0]?.body, { placements });
    assert.deepEqual(answer, {
      kind: "refused",
      error: {
        error: "draft_invalid",
        rows: [{ work_order_id: WO, reason: "No longer Planned" }],
      },
    });
  });

  it("reads the recovery plan, and refuses an answer that isn't one (#1265)", async () => {
    const plan = {
      week_start: "2026-12-07",
      today: "2026-12-08",
      can_apply: false,
      locked_weeks: ["2026-12-07"],
      jobs: [
        {
          work_order_id: WO,
          code: "WO-118",
          title: "Check the belt",
          status: "late",
          criticality: "A",
          closes_on: "2026-12-04",
          outcome: { kind: "held", reason: { kind: "late" } },
        },
      ],
    };
    const hum = server(200, plan);
    assert.deepEqual(
      await weekApi(SERVER, "tok", SITE, { fetch: hum.fetch }).recoveryPlan(
        "2026-12-07",
      ),
      { kind: "ok", value: plan },
    );
    assert.equal(hum.sent[0]?.method, "GET");
    assert.match(hum.sent[0]?.url ?? "", /\/weeks\/2026-12-07\/recovery-plan$/);
    const odd = server(200, { ...plan, can_apply: "yes" });
    assert.notEqual(
      (
        await weekApi(SERVER, "tok", SITE, { fetch: odd.fetch }).recoveryPlan(
          "2026-12-07",
        )
      ).kind,
      "ok",
    );
  });

  it("confirms a recovery plan and reads a slot that was taken (#1265)", async () => {
    const rows = [{ work_order_id: WO, reason: "This slot is no longer open" }];
    const hum = server(409, { error: "recovery_taken", rows });
    assert.deepEqual(
      await weekApi(SERVER, "tok", SITE, {
        fetch: hum.fetch,
      }).confirmRecovery("2026-12-07", [], "Late parts"),
      { kind: "refused", error: { error: "recovery_taken", rows } },
    );
    assert.deepEqual(hum.sent[0]?.body, {
      placements: [],
      reason: "Late parts",
    });
    assert.match(
      hum.sent[0]?.url ?? "",
      /\/weeks\/2026-12-07\/recovery-plan\/confirm$/,
    );
  });

  it("sends a move in a locked week with its reason on the work order PATCH", async () => {
    const hum = server(200, {});
    const api = weekApi(SERVER, "tok", SITE, { fetch: hum.fetch });
    await api.move(
      WO,
      {
        scheduled_day: "2026-12-10",
        scheduled_shift_id: "s",
        crew_id: null,
        lead_id: null,
      },
      "Crew A short-handed",
    );
    await api.schedule(WO);
    assert.deepEqual(
      hum.sent.map((s) => [s.method, s.url.replace(SERVER, ""), s.body]),
      [
        [
          "PATCH",
          `/api/work-orders/${WO}`,
          {
            scheduled_day: "2026-12-10",
            scheduled_shift_id: "s",
            crew_id: null,
            lead_id: null,
            reason: "Crew A short-handed",
          },
        ],
        ["POST", `/api/work-orders/${WO}/schedule`, { from: "planned" }],
      ],
    );
  });
});
