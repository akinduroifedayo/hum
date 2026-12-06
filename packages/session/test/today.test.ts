import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type TodayOrder, todayLists, todaySection } from "../src/today.ts";

// The technician's list for today (#161, story 10; DESIGN.md #145 Day
// list A). Sample day: Thu 3 Dec at Dallas Plant 02 (America/Chicago),
// Dana Reyes leading, on Crew A.

const DANA = "00000000-0000-4000-8000-00000000da0a";
const MARCO = "00000000-0000-4000-8000-00000000a1c0";
const CREW_A = "00000000-0000-4000-8000-0000000c4e0a";
const CREW_B = "00000000-0000-4000-8000-0000000c4e0b";
const TODAY = "2026-12-03";
const TZ = "America/Chicago";

const crews = [
  { id: CREW_A, member_ids: [DANA, MARCO] },
  { id: CREW_B, member_ids: [MARCO] },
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
    ...over,
  };
}

const ctx = {
  personId: DANA,
  crews,
  today: TODAY,
  timeZone: TZ,
  worked: new Set<string>(),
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

  it("leaves out work scheduled for another day unless it is In progress or On hold", () => {
    assert.equal(todaySection(wo({ scheduled_day: "2026-12-04" }), ctx), null);
    assert.equal(todaySection(wo({ scheduled_day: "2026-12-02" }), ctx), null);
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
    assert.equal(todaySection(wo({ status: "on_hold" }), ctx), "up_next");
  });

  it("shows work I finished today in the site's time zone as done, and never Cancelled work", () => {
    // 23:30 on 3 Dec in Dallas is 05:30 on 4 Dec in UTC.
    assert.equal(
      todaySection(
        wo({ status: "complete", status_since: "2026-12-04T05:30:00.000Z" }),
        ctx,
      ),
      "done",
    );
    assert.equal(
      todaySection(
        wo({ status: "closed", status_since: "2026-12-03T17:00:00.000Z" }),
        ctx,
      ),
      "done",
    );
    assert.equal(
      todaySection(
        wo({ status: "complete", status_since: "2026-12-03T05:30:00.000Z" }),
        ctx,
      ),
      null,
    );
    assert.equal(
      todaySection(
        wo({ status: "cancelled", status_since: "2026-12-03T17:00:00.000Z" }),
        ctx,
      ),
      null,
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

  it("splits the list into Active, Up next, Carried over and Done, each in that order", () => {
    const active = wo({ status: "in_progress", priority: 2 });
    const activeFirst = wo({ status: "in_progress", priority: 1 });
    const next = wo();
    const held = wo({ status: "on_hold", scheduled_day: "2026-12-01" });
    const done = wo({
      status: "complete",
      status_since: "2026-12-03T16:52:00.000Z",
    });
    const doneLater = wo({
      status: "complete",
      status_since: "2026-12-03T18:10:00.000Z",
    });
    const other = wo({ lead_id: MARCO });
    const lists = todayLists(
      [done, held, next, other, active, doneLater, activeFirst],
      ctx,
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
