import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  completionsOf,
  type TodayContext,
  type TodayOrder,
  todayLists,
  todaySection,
} from "../src/today.ts";

// The technician's list for today (#161, story 10; DESIGN.md #145 Day
// list A; the product lead's calls on #161). Sample day: Thu 3 Dec at
// Dallas Plant 02 (America/Chicago), 08:05, Dana Reyes leading, on Crew A.

const DANA = "00000000-0000-4000-8000-00000000da0a";
const MARCO = "00000000-0000-4000-8000-00000000a1c0";
const CREW_A = "00000000-0000-4000-8000-0000000c4e0a";
const CREW_B = "00000000-0000-4000-8000-0000000c4e0b";
const DAY_SHIFT = "00000000-0000-4000-8000-0000000000d1";
const NIGHT_SHIFT = "00000000-0000-4000-8000-0000000000e1";
const TODAY = "2026-12-03";
const TZ = "America/Chicago";
/** 08:05 on Thu 3 Dec in Dallas. */
const NOW = new Date("2026-12-03T14:05:00.000Z");

const crews = [
  { id: CREW_A, member_ids: [DANA, MARCO], shift_id: null, archived_at: null },
  { id: CREW_B, member_ids: [MARCO], shift_id: null, archived_at: null },
];
const everyDay = {
  rotation_kind: "weekly" as const,
  days_of_week: [1, 2, 3, 4, 5, 6, 7],
  cycle_pattern: null,
  effective_on: "2026-01-01",
  archived_at: null,
};
const shifts = [
  { id: DAY_SHIFT, start_time: "06:00", end_time: "14:00", ...everyDay },
  { id: NIGHT_SHIFT, start_time: "18:00", end_time: "06:00", ...everyDay },
];

let n = 0;
function wo(over: Partial<TodayOrder> = {}): TodayOrder {
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    code: `WO-${1000 + n}`,
    status: "scheduled",
    status_since: "2026-12-02T15:00:00.000Z",
    priority: 3,
    finish_by: "2026-12-10T14:00:00.000Z",
    lead_id: DANA,
    assignee_ids: [],
    crew_id: null,
    scheduled_day: TODAY,
    scheduled_shift_id: DAY_SHIFT,
    scheduled_start_time: null,
    ...over,
  };
}

const ctx: TodayContext = {
  personId: DANA,
  crews,
  shifts,
  now: NOW,
  timeZone: TZ,
  worked: new Set<string>(),
  completions: new Map(),
};

describe("which work orders are mine today (#161)", () => {
  it("takes work I lead, work I'm another technician on, and my crew's work, scheduled for today", () => {
    assert.equal(todaySection(wo(), ctx), "up_next");
    assert.equal(
      todaySection(wo({ lead_id: MARCO, assignee_ids: [DANA] }), ctx),
      "up_next",
    );
    assert.equal(
      todaySection(wo({ lead_id: null, crew_id: CREW_A }), ctx),
      "up_next",
    );
  });

  it("leaves out work that isn't mine: another person's, another crew's, or nobody's", () => {
    assert.equal(todaySection(wo({ lead_id: MARCO }), ctx), null);
    assert.equal(
      todaySection(wo({ lead_id: null, crew_id: CREW_B }), ctx),
      null,
    );
    assert.equal(todaySection(wo({ lead_id: null }), ctx), null);
  });

  it("counts work I logged time on as mine, assigned or not (on-the-spot work, WO rule 4)", () => {
    const spot = wo({
      lead_id: null,
      status: "in_progress",
      scheduled_day: null,
    });
    assert.equal(
      todaySection(spot, { ...ctx, worked: new Set([spot.id]) }),
      "active",
    );
  });

  it("leaves out work for a later day, and work with no day that isn't started", () => {
    assert.equal(todaySection(wo({ scheduled_day: "2026-12-04" }), ctx), null);
    assert.equal(
      todaySection(wo({ status: "planned", scheduled_day: null }), ctx),
      null,
    );
  });

  it("puts my In progress work on top whatever its day, and On hold from another day under Carried over", () => {
    assert.equal(
      todaySection(
        wo({ status: "in_progress", scheduled_day: "2026-12-01" }),
        ctx,
      ),
      "active",
    );
    assert.equal(
      todaySection(wo({ status: "on_hold", scheduled_day: "2026-12-01" }), ctx),
      "carried_over",
    );
    assert.equal(
      todaySection(wo({ status: "on_hold", scheduled_day: null }), ctx),
      "carried_over",
    );
    assert.equal(
      todaySection(wo({ status: "on_hold", scheduled_day: "2026-12-05" }), ctx),
      null,
    );
    assert.equal(todaySection(wo({ status: "on_hold" }), ctx), "up_next");
  });
});

describe("today follows the shift (#161, product lead)", () => {
  const night = wo({
    scheduled_day: "2026-12-02",
    scheduled_shift_id: NIGHT_SHIFT,
  });
  const at = (iso: string) => ({ ...ctx, now: new Date(iso) });

  it("keeps work on a night shift that started yesterday in Up next, not carried over, until the shift ends", () => {
    // 02:00 and 05:59 on 3 Dec in Dallas.
    for (const now of [
      "2026-12-03T08:00:00.000Z",
      "2026-12-03T11:59:00.000Z",
    ]) {
      const c = at(now);
      assert.equal(todaySection(night, c), "up_next", now);
      assert.deepEqual(
        todayLists([night], c).carried_from.get(night.id),
        undefined,
      );
    }
  });

  it("carries it over once the shift has ended", () => {
    const c = at("2026-12-03T12:00:00.000Z");
    assert.equal(todaySection(night, c), "up_next");
    assert.equal(
      todayLists([night], c).carried_from.get(night.id),
      "2026-12-02",
    );
  });

  it("doesn't stretch yesterday's day shift past midnight", () => {
    const day = wo({ scheduled_day: "2026-12-02" });
    const c = at("2026-12-03T08:00:00.000Z");
    assert.equal(todayLists([day], c).carried_from.get(day.id), "2026-12-02");
  });
});

describe("unstarted work from a past day carries over (#161, product lead)", () => {
  it("puts it at the top of Up next with its own day, never dropped", () => {
    const today1 = wo({ priority: 1 });
    const monday = wo({ scheduled_day: "2026-11-30", priority: 4 });
    const planned = wo({
      status: "planned",
      scheduled_day: "2026-12-01",
      priority: 3,
    });
    const lists = todayLists([today1, monday, planned], ctx);
    assert.deepEqual(
      lists.up_next.map((w) => w.id),
      [planned.id, monday.id, today1.id],
    );
    assert.equal(lists.carried_from.get(monday.id), "2026-11-30");
    assert.equal(lists.carried_from.get(planned.id), "2026-12-01");
    assert.equal(lists.carried_from.get(today1.id), undefined);
  });
});

describe("done today is what I marked Complete today (#161, product lead)", () => {
  const event = (
    work_order_id: string,
    to_status: string,
    created_by: string,
    at: string,
  ) => ({
    work_order_id,
    to_status,
    created_by,
    made_at: null,
    created_at: at,
  });

  it("keys on the last move into Complete: who made it and when, by the site's day", () => {
    const a = wo().id;
    const b = wo().id;
    const map = completionsOf([
      event(a, "complete", MARCO, "2026-12-02T16:00:00.000Z"),
      event(a, "in_progress", DANA, "2026-12-02T17:00:00.000Z"),
      event(a, "complete", DANA, "2026-12-03T15:00:00.000Z"),
      event(a, "closed", MARCO, "2026-12-03T16:00:00.000Z"),
      event(b, "scheduled", DANA, "2026-12-03T15:00:00.000Z"),
      {
        ...event(b, "complete", DANA, "2026-12-03T16:00:00.000Z"),
        made_at: "2026-12-03T15:30:00.000Z",
      },
    ]);
    assert.deepEqual(map.get(a), { by: DANA, at: "2026-12-03T15:00:00.000Z" });
    assert.deepEqual(map.get(b), {
      by: DANA,
      at: "2026-12-03T15:30:00.000Z",
    });
  });

  it("uses the latest server completion even when its phone clock was behind", () => {
    const id = wo().id;
    const earlier = event(id, "complete", MARCO, "2026-12-03T19:00:00.000Z");
    const later = {
      ...event(id, "complete", DANA, "2026-12-03T19:20:00.000Z"),
      made_at: "2026-12-03T18:30:00.000Z",
    };
    assert.deepEqual(completionsOf([later, earlier]).get(id), {
      by: DANA,
      at: later.made_at,
    });
  });

  it("uses a queued Complete after server events despite device clock skew", () => {
    const id = wo().id;
    const server = event(id, "complete", MARCO, "2026-12-03T19:00:00.000Z");
    const pending = event(id, "complete", DANA, "2026-12-03T18:30:00.000Z");
    assert.deepEqual(completionsOf([server], [pending]).get(id), {
      by: DANA,
      at: pending.created_at,
    });
  });

  it("shows work I completed today, Closed since or not, and not what someone else completed or what I completed yesterday", () => {
    const mine = wo({ status: "complete" });
    const closed = wo({ status: "closed", lead_id: MARCO });
    const marcos = wo({ status: "complete" });
    const yesterday = wo({ status: "closed" });
    const reopened = wo({ status: "in_progress" });
    // 23:30 on 3 Dec in Dallas is 05:30 on 4 Dec in UTC.
    const late = wo({ status: "complete" });
    const c: TodayContext = {
      ...ctx,
      now: new Date("2026-12-04T05:45:00.000Z"),
      completions: new Map([
        [mine.id, { by: DANA, at: "2026-12-03T16:52:00.000Z" }],
        [closed.id, { by: DANA, at: "2026-12-03T18:10:00.000Z" }],
        [marcos.id, { by: MARCO, at: "2026-12-03T16:00:00.000Z" }],
        [yesterday.id, { by: DANA, at: "2026-12-02T20:00:00.000Z" }],
        [reopened.id, { by: DANA, at: "2026-12-03T15:00:00.000Z" }],
        [late.id, { by: DANA, at: "2026-12-04T05:30:00.000Z" }],
      ]),
    };
    assert.equal(todaySection(mine, c), "done");
    assert.equal(todaySection(closed, c), "done", "closed since, still done");
    assert.equal(todaySection(marcos, c), null);
    assert.equal(todaySection(yesterday, c), null);
    assert.equal(todaySection(reopened, c), "active");
    assert.equal(todaySection(late, c), "done");
    assert.equal(
      todaySection(wo({ status: "cancelled" }), c),
      null,
      "never Cancelled work",
    );
  });
});

describe("the order of today's list (#161, story 10)", () => {
  it("orders by priority, then the earliest finish by, then the code, and a work order with no code yet last", () => {
    const p1 = wo({ priority: 1, code: "WO-2000" });
    const p3late = wo({ priority: 3, finish_by: "2026-12-12T14:00:00.000Z" });
    const p3a = wo({ priority: 3, code: "WO-1500" });
    const p3b = wo({ priority: 3, code: "WO-1600" });
    const queued = wo({ priority: 3, code: null });
    const p2 = wo({ priority: 2 });
    const lists = todayLists([p3late, queued, p3b, p2, p3a, p1], ctx);
    assert.deepEqual(
      lists.up_next.map((w) => w.id),
      [p1, p2, p3a, p3b, queued, p3late].map((w) => w.id),
    );
  });

  it("breaks priority ties by scheduled start and leaves untimed jobs last", () => {
    const laterHighPriority = wo({
      priority: 2,
      scheduled_start_time: "15:00",
    });
    const earlier = wo({ priority: 3, scheduled_start_time: "09:00" });
    const later = wo({ priority: 3, scheduled_start_time: "13:00" });
    const untimed = wo({ priority: 3, finish_by: "2026-12-03T12:00:00.000Z" });
    assert.deepEqual(
      todayLists([later, untimed, earlier, laterHighPriority], ctx).up_next,
      [laterHighPriority, earlier, later, untimed],
    );
  });

  it("splits the list into Active, Up next, Carried over and Done, each in that order", () => {
    const active = wo({ status: "in_progress", priority: 2 });
    const activeFirst = wo({ status: "in_progress", priority: 1 });
    const next = wo();
    const held = wo({ status: "on_hold", scheduled_day: "2026-12-01" });
    const done = wo({ status: "complete" });
    const doneLater = wo({ status: "complete" });
    const other = wo({ lead_id: MARCO });
    const lists = todayLists(
      [done, held, next, other, active, doneLater, activeFirst],
      {
        ...ctx,
        completions: new Map([
          [done.id, { by: DANA, at: "2026-12-03T13:52:00.000Z" }],
          [doneLater.id, { by: DANA, at: "2026-12-03T14:00:00.000Z" }],
        ]),
      },
    );
    assert.deepEqual(
      {
        active: lists.active.map((w) => w.id),
        up_next: lists.up_next.map((w) => w.id),
        carried_over: lists.carried_over.map((w) => w.id),
        done: lists.done.map((w) => w.id),
      },
      {
        active: [activeFirst.id, active.id],
        up_next: [next.id],
        carried_over: [held.id],
        done: [doneLater.id, done.id],
      },
    );
  });
});

describe("done follows the person's shift (#161, product lead)", () => {
  const onShift = (shift: string, now: string): TodayContext => ({
    ...ctx,
    now: new Date(now),
    crews: [
      {
        id: CREW_A,
        member_ids: [DANA, MARCO],
        shift_id: shift,
        archived_at: null,
      },
    ],
  });
  const doneAt = (c: TodayContext, at: string) => {
    const order = wo({ status: "complete" });
    return todaySection(order, {
      ...c,
      completions: new Map([[order.id, { by: DANA, at }]]),
    });
  };

  it("shows what I completed during my current shift, not before it started", () => {
    // Day shift, 08:05 on Thu 3 Dec in Dallas.
    const c = onShift(DAY_SHIFT, "2026-12-03T14:05:00.000Z");
    assert.equal(doneAt(c, "2026-12-03T12:30:00.000Z"), "done", "06:30");
    assert.equal(doneAt(c, "2026-12-03T11:00:00.000Z"), null, "05:00");
    assert.equal(doneAt(c, "2026-12-02T19:00:00.000Z"), null, "yesterday");
  });

  it("keeps a night shift's work done before midnight while the shift runs", () => {
    // Night shift, 02:00 on Thu 3 Dec in Dallas.
    const c = onShift(NIGHT_SHIFT, "2026-12-03T08:00:00.000Z");
    assert.equal(doneAt(c, "2026-12-03T04:00:00.000Z"), "done", "22:00 Wed");
    assert.equal(doneAt(c, "2026-12-02T23:00:00.000Z"), null, "17:00 Wed");
  });

  it("between shifts, shows the most recent shift until the next one starts", () => {
    // Day shift, 20:00 on Thu 3 Dec, then 05:30 on Fri 4 Dec in Dallas.
    const evening = onShift(DAY_SHIFT, "2026-12-04T02:00:00.000Z");
    assert.equal(doneAt(evening, "2026-12-03T19:00:00.000Z"), "done");
    assert.equal(
      doneAt(evening, "2026-12-03T21:00:00.000Z"),
      null,
      "15:00 after the shift ended",
    );
    const dawn = onShift(DAY_SHIFT, "2026-12-04T11:30:00.000Z");
    assert.equal(doneAt(dawn, "2026-12-03T19:00:00.000Z"), "done");
    const next = onShift(DAY_SHIFT, "2026-12-04T12:30:00.000Z");
    assert.equal(doneAt(next, "2026-12-03T19:00:00.000Z"), null);
  });
});
