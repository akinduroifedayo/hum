import assert from "node:assert/strict";
import { it } from "node:test";
import {
  DEFAULT_HOLD_REASONS,
  defaultPrioritySetting,
  type Role,
  sampleSession,
  type TimeEntryInput,
  type WorkOrder,
  type WorkOrderDetail,
  type WorkOrderHold,
  type WorkOrderTime,
  withRole,
} from "@hum/session";
import {
  createJobTimer,
  type HomeJobsInput,
  homeJobsOf,
} from "../src/home-jobs.ts";
import { type DetailState, detailAfter } from "../src/work-orders-model.ts";

const SITE = "00000000-0000-4000-8000-000000000d02";
const ME = "00000000-0000-4000-8000-000000000101";
const MATE = "00000000-0000-4000-8000-000000000102";
const AT = "2026-12-22T15:00:00.000Z";
const TODAY = "2026-12-22";

function order(id: string, over: Partial<WorkOrder> = {}): WorkOrder {
  return {
    id,
    site_id: SITE,
    code: id,
    asset_id: null,
    location_id: "line-1",
    title: `Job ${id}`,
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: 1,
    status: "scheduled",
    status_since: "2026-12-22T08:00:00.000Z",
    urgency: "normal",
    priority: 3,
    priority_overridden: false,
    target_from: "2026-12-21T08:00:00.000Z",
    finish_by: "2026-12-30T08:00:00.000Z",
    lead_id: ME,
    assignee_ids: [],
    crew_id: null,
    scheduled_day: TODAY,
    scheduled_shift_id: null,
    scheduled_start_time: null,
    readiness: [],
    follow_up_of: null,
    created_by: MATE,
    created_at: "2026-12-21T08:00:00.000Z",
    version: 1,
    ...over,
  };
}

function detailOf(
  work_order: WorkOrder,
  over: Partial<WorkOrderDetail> = {},
): WorkOrderDetail {
  return {
    work_order,
    events: [],
    media: [],
    holds: [],
    time: [],
    late_time: [],
    closeout: null,
    late_closeout: [],
    ...over,
  };
}

const started = (work_order_id: string): WorkOrderTime => ({
  id: "time-1",
  site_id: SITE,
  work_order_id,
  person_id: ME,
  kind: "start",
  started_at: "2026-12-22T14:30:00.000Z",
  ended_at: null,
  hold_id: null,
  stop_reason: null,
  created_by: ME,
  created_at: "2026-12-22T14:30:00.000Z",
});

const hold = (work_order_id: string): WorkOrderHold => ({
  id: "hold-1",
  site_id: SITE,
  work_order_id,
  reason_key: "parts",
  reason: "Waiting for parts",
  note: null,
  from_status: "in_progress",
  started_at: "2026-12-22T14:00:00.000Z",
  held_by_name: "Marco Vélez",
  ended_at: null,
  end_kind: null,
  ended_by: null,
  ended_by_name: null,
  created_by: MATE,
  created_at: "2026-12-22T14:00:00.000Z",
  version: 1,
});

const loaded = (detail: WorkOrderDetail): DetailState => ({
  kind: "loaded",
  detail,
  at: AT,
});

const viewOf = (work_orders: WorkOrder[]) => ({
  work_orders,
  sub_types: [],
  priority_setting: defaultPrioritySetting,
  shifts: [],
  crews: [],
  people: [],
});

function home(
  orders: WorkOrder[],
  details: Record<string, DetailState> = {},
  over: Partial<HomeJobsInput> = {},
): HomeJobsInput {
  return {
    session: withRole(sampleSession, "Technician"),
    personId: ME,
    works: { list: { kind: "loaded", view: viewOf(orders), at: AT }, details },
    chosen: null,
    holdReasons: DEFAULT_HOLD_REASONS,
    now: new Date(AT),
    ...over,
  };
}

function ready(input: HomeJobsInput) {
  const jobs = homeJobsOf(input);
  assert.ok(jobs.state === "ready", jobs.state);
  return jobs;
}
const ids = (orders: readonly WorkOrder[]) => orders.map(({ id }) => id);

it("lists my shift: work in progress, then to do by priority, then held", () => {
  const jobs = ready(
    home([
      order("later", { scheduled_day: "2026-12-23" }),
      order("low", { priority: 4 }),
      order("held", { status: "on_hold", priority: 1 }),
      order("high", { priority: 2 }),
      order("working", { status: "in_progress", priority: 4 }),
      order("mates", { lead_id: MATE }),
    ]),
  );
  assert.deepEqual(ids(jobs.active), ["working"]);
  assert.deepEqual(ids(jobs.to_do), ["high", "low"]);
  assert.deepEqual(ids(jobs.on_hold), ["held"]);
  assert.equal(jobs.selected?.order.id, "working");
});

it("opens on the next job when none is active, and on a held one when all are held", () => {
  const held = order("held", { status: "on_hold", priority: 1 });
  assert.equal(ready(home([held, order("next")])).selected?.order.id, "next");
  const { selected } = ready(
    home([held], { held: loaded(detailOf(held, { holds: [hold("held")] })) }),
  );
  assert.ok(selected?.detail.state === "ready");
  assert.equal(selected.detail.hold?.reason, "Waiting for parts");
  assert.equal(selected.detail.time.myTimer.canStart, false);
});

it("tells an empty shift from one still loading and one that failed to read", () => {
  const empty = ready(home([]));
  assert.deepEqual([empty.active, empty.to_do, empty.on_hold], [[], [], []]);
  assert.equal(empty.selected, null);
  const reading = (list: HomeJobsInput["works"]["list"]) =>
    homeJobsOf(home([], {}, { works: { list, details: {} } }));
  assert.deepEqual(reading({ kind: "loading" }), { state: "loading" });
  assert.deepEqual(
    reading({
      kind: "failed",
      failure: { error: "no_connection" },
      view: null,
      at: null,
    }),
    { state: "failed", failure: "no_connection" },
  );
});

it("keeps the last list with its time after a failed refresh, and drops it once access is lost", () => {
  const list = { kind: "failed", view: viewOf([order("a")]), at: AT } as const;
  const after = (error: "no_connection" | "role_refused") => {
    const works = { list: { ...list, failure: { error } }, details: {} };
    return home([], {}, { works });
  };
  const jobs = ready(after("no_connection"));
  assert.deepEqual(ids(jobs.to_do), ["a"]);
  assert.equal(jobs.as_of, AT);
  assert.equal(jobs.failure, "no_connection");
  assert.deepEqual(homeJobsOf(after("role_refused")), {
    state: "lost",
    loss: "access",
  });
});

it("shows no shift to someone without a personal list, a Supervisor included", () => {
  for (const role of ["Supervisor", "Viewer", "Requester"] as Role[])
    assert.deepEqual(
      homeJobsOf(
        home([order("a")], {}, { session: withRole(sampleSession, role) }),
      ),
      { state: "hidden" },
    );
});

it("draws nothing from another site's list while this site's is on its way", () => {
  assert.deepEqual(homeJobsOf(home([order("a", { site_id: "elsewhere" })])), {
    state: "loading",
  });
});

it("keeps the chosen job across a return, and moves on when it leaves the shift", () => {
  const chosen = { chosen: "b" };
  const both = [order("a", { priority: 1 }), order("b")];
  assert.equal(ready(home(both, {}, chosen)).selected?.order.id, "b");
  const done = [order("a"), order("b", { status: "complete" })];
  assert.equal(ready(home(done, {}, chosen)).selected?.order.id, "a");
});

it("drops a job, its row and its details once the server no longer shows it", () => {
  const gone = detailAfter(
    loaded(detailOf(order("a"))),
    { ok: false, error: { error: "not_found" } },
    AT,
  );
  const jobs = ready(home([order("a")], { a: gone }, { chosen: "a" }));
  assert.deepEqual(jobs.to_do, []);
  assert.equal(jobs.selected, null);
});

it("keeps earlier details with the reason a refresh failed", () => {
  const stale = detailAfter(
    loaded(detailOf(order("a"))),
    { ok: false, error: { error: "no_connection" } },
    "2026-12-22T15:05:00.000Z",
  );
  const { selected } = ready(home([order("a")], { a: stale }));
  assert.ok(selected?.detail.state === "ready");
  assert.equal(selected.detail.as_of, AT);
  assert.equal(selected.detail.failure, "no_connection");
});

/** Home over a server that answers with the work order's own record. */
function timer(answer: { error: "work_order_timer_running" } | null = null) {
  const working = order("a", { status: "in_progress" });
  const sent: [string, TimeEntryInput][] = [];
  const read: string[] = [];
  const state = {
    input: home([working], { a: loaded(detailOf(working)) }),
    online: true,
  };
  const press = createJobTimer({
    read: () => ({
      ...state.input,
      online: state.online,
      works: {
        ...state.input.works,
        logTime: async (id, entry) => {
          sent.push([id, entry]);
          await Promise.resolve();
          if (answer) return { ok: false, error: answer };
          const detail = detailOf(working, {
            time: entry.kind === "start" ? [started(id)] : [],
          });
          state.input = home([working], { [id]: loaded(detail) });
          return { ok: true, value: detail };
        },
        loadDetail: async (id) => {
          read.push(id);
          return null;
        },
        reload: () => read.push("list"),
      },
    }),
  });
  const mine = () => {
    const { selected } = ready(state.input);
    assert.ok(selected?.detail.state === "ready");
    return selected.detail.time.myTimer;
  };
  return { state, sent, read, press, mine };
}

it("starts and stops my timer through the work order's own time entry", async () => {
  const { press, sent, mine } = timer();
  assert.deepEqual(await press("a", { kind: "start" }), { ok: true });
  assert.equal(mine().running, true);
  assert.deepEqual(await press("a", { kind: "stop", category: "normal" }), {
    ok: true,
  });
  assert.equal(mine().running, false);
  assert.deepEqual(sent, [
    ["a", { kind: "start" }],
    ["a", { kind: "stop", reason: "stopped_by_me", category: "normal" }],
  ]);
});

it("sends nothing the job doesn't offer now", async () => {
  const refused = { ok: false, error: { error: "not_offered" } };
  const { state, press, sent } = timer();
  const stop = { kind: "stop", category: "normal" } as const;
  assert.deepEqual(await press("a", stop), refused);
  assert.deepEqual(await press("unknown", { kind: "start" }), refused);
  state.online = false;
  assert.deepEqual(await press("a", { kind: "start" }), refused);
  state.online = true;
  state.input = {
    ...state.input,
    session: withRole(sampleSession, "Viewer"),
  };
  assert.deepEqual(await press("a", { kind: "start" }), refused);
  assert.deepEqual(sent, []);
});

it("sends one entry for a double press", async () => {
  const { press, sent } = timer();
  const answers = await Promise.all([
    press("a", { kind: "start" }),
    press("a", { kind: "start" }),
  ]);
  const saved = answers.map(({ ok }) => ok);
  assert.deepEqual(saved, [true, false]);
  assert.equal(sent.length, 1);
});

it("reads the job again when the server refuses the timer", async () => {
  const error = { error: "work_order_timer_running" } as const;
  const { press, read } = timer(error);
  assert.deepEqual(await press("a", { kind: "start" }), { ok: false, error });
  assert.deepEqual(read, ["a", "list"]);
});
