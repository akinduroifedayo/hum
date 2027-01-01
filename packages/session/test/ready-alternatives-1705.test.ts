import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Alternative,
  type AlternativesInput,
  openingWindow,
  readyAlternatives,
} from "../src/ready-alternatives.ts";
import type { SiteCrew, SitePerson, SiteShift } from "../src/schedule.ts";
import { type WorkOrder, workOrderOf } from "../src/work-orders.ts";

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SITE = uuid(1);
const SHIFT = uuid(2);
const NIGHT = uuid(3);
const CREW = uuid(4);
const OTHER_CREW = uuid(5);
const MAYA = uuid(10);
const BEN = uuid(11);
const GUEST = uuid(12);
const ZONE = "America/Chicago";
const DAY = "2027-03-09";
const NOW = Date.parse("2027-03-08T12:00:00Z");

const shift = (
  id: string,
  start_time: string,
  end_time: string,
): SiteShift => ({
  id,
  site_id: SITE,
  name: id === SHIFT ? "Day shift" : "Night shift",
  start_time,
  end_time,
  rotation_kind: "weekly",
  days_of_week: [1, 2, 3, 4, 5],
  cycle_pattern: null,
  effective_on: "2027-01-01",
  archived_at: null,
  version: 1,
});
const crew = (
  id: string,
  member_ids: string[],
  shift_id = SHIFT,
): SiteCrew => ({
  id,
  site_id: SITE,
  name: id,
  shift_id,
  member_ids,
  archived_at: null,
  version: 1,
});
const person = (id: string, over: Partial<SitePerson> = {}): SitePerson => ({
  id,
  name: id,
  roles: ["Technician"],
  active: true,
  ...over,
});
const met = (check: string, ok: boolean) => ({ [check]: { met: ok } });

let n = 100;
function order(title: string, over: Record<string, unknown> = {}): WorkOrder {
  n += 1;
  const made = workOrderOf({
    id: uuid(n),
    site_id: SITE,
    code: `WO-${n}`,
    location_id: uuid(6),
    title,
    work_type: "corrective",
    status: "planned",
    status_since: "2027-03-01T12:00:00Z",
    urgency: "normal",
    priority: 3,
    priority_overridden: false,
    target_from: "2027-03-01T12:00:00Z",
    finish_by: "2027-03-20T12:00:00Z",
    estimated_hours: 1.5,
    planned_headcount: 1,
    assignee_ids: [],
    readiness: {},
    created_by: uuid(7),
    created_at: "2027-03-01T12:00:00Z",
    version: 1,
    ...over,
  });
  assert.ok(made, title);
  return { ...made, approval: null, ...(over.approval as object) };
}
const input = (
  orders: WorkOrder[],
  over: Partial<AlternativesInput> = {},
): AlternativesInput => ({
  opening: {
    day: DAY,
    shift_id: SHIFT,
    start_time: "09:00",
    hours: 2,
    crew_id: CREW,
    lead_id: MAYA,
  },
  orders,
  others: [],
  shifts: [shift(SHIFT, "06:00", "14:00"), shift(NIGHT, "22:00", "06:00")],
  crews: [crew(CREW, [MAYA, BEN])],
  people: [
    person(MAYA),
    person(BEN),
    person(GUEST, { roles: [], guest: true }),
  ],
  parts: [],
  assetStates: new Map(),
  timeZone: ZONE,
  now: NOW,
  ...over,
});
function look(orders: WorkOrder[], over: Partial<AlternativesInput> = {}) {
  const answer = readyAlternatives(input(orders, over));
  assert.ok(!("error" in answer), JSON.stringify(answer));
  return answer;
}
const titles = (rows: readonly Alternative[]) => rows.map((r) => r.order.title);
/** Each missing check as `check:state`, of the one job asked about. */
function gaps(one: WorkOrder, over: Partial<AlternativesInput> = {}) {
  const { ready, near } = look([one], over);
  assert.equal(ready.length + near.length, 1);
  return (near[0]?.missing ?? []).map((g) => `${g.check}:${g.state}`);
}
const busy = (over: Partial<WorkOrder>) => ({
  ...order("Other work", { status: "scheduled" }),
  lead_id: MAYA,
  scheduled_day: DAY,
  scheduled_shift_id: SHIFT,
  scheduled_start_time: "09:30",
  estimated_hours: 1,
  ...over,
});

describe("ready alternatives for an opening (#1705)", () => {
  it("offers a fitting fan job, and keeps one lacking its kit apart", () => {
    const fan = order("Fan repair", { priority: 3 });
    const kit = order("Gearbox repair", {
      priority: 1,
      readiness: met("parts_kitted", false),
    });
    const parts = [
      {
        work_order_id: kit.id,
        reservation_id: uuid(60),
        part_id: uuid(61),
        code: "SEAL-1",
        name: "Example seal",
        requested: 1,
        picked: 0,
        reserved: 0,
        shortage: 1,
      },
    ];
    const both = look([kit, fan], { parts });
    assert.deepEqual(titles(both.ready), ["Fan repair"]);
    assert.deepEqual(titles(both.near), ["Gearbox repair"]);
    assert.deepEqual(both.near[0]?.missing, [
      {
        check: "parts_kitted",
        state: "not_met",
        parts: [
          {
            part_id: uuid(61),
            code: "SEAL-1",
            name: "Example seal",
            shortage: 1,
            reserved: 0,
          },
        ],
      },
    ]);
    const without = look([kit], { parts });
    assert.deepEqual(without.ready, []);
    assert.deepEqual(titles(without.near), ["Gearbox repair"]);
  });

  it("calls a kit with no shortage that nobody confirmed unknown", () => {
    assert.deepEqual(
      gaps(order("Kit", { readiness: met("parts_kitted", false) })),
      ["parts_kitted:unknown"],
    );
  });

  it("names every other check that applies and isn't met", () => {
    for (const check of [
      "machine_available",
      "permit_or_lockout",
      "tools_or_contractor_booked",
    ]) {
      assert.deepEqual(gaps(order(check, { readiness: met(check, false) })), [
        `${check}:not_met`,
      ]);
      assert.deepEqual(gaps(order(check, { readiness: met(check, true) })), []);
    }
  });

  it("needs a known duration that fits what is left of the opening", () => {
    assert.deepEqual(gaps(order("Exact", { estimated_hours: 2 })), []);
    assert.deepEqual(gaps(order("Long", { estimated_hours: 2.25 })), [
      "duration:not_met",
    ]);
    assert.deepEqual(gaps(order("None", { estimated_hours: null })), [
      "duration:unknown",
    ]);
    // 09:45 in Chicago: an hour and a quarter is left.
    const now = Date.parse("2027-03-09T15:45:00Z");
    assert.deepEqual(gaps(order("Late", { estimated_hours: 1.5 }), { now }), [
      "duration:not_met",
    ]);
    assert.deepEqual(
      gaps(order("Short", { estimated_hours: 1.25 }), { now }),
      [],
    );
  });

  it("holds back unplanned, unapproved and retired-machine work", () => {
    assert.deepEqual(gaps(order("Approved", { status: "approved" })), [
      "planned:not_met",
    ]);
    assert.deepEqual(gaps(order("Requested", { status: "requested" })), [
      "planned:not_met",
      "approval:not_met",
    ]);
    const waiting = {
      state: "waiting",
      emergency: false,
      started_before: false,
    };
    const held = (approval: object) =>
      gaps({
        ...order("Waiting"),
        approval: approval as WorkOrder["approval"] & object,
      });
    assert.deepEqual(held(waiting), ["approval:not_met"]);
    assert.deepEqual(held({ state: "held" }), ["approval:not_met"]);
    // An emergency may start, but nobody has approved it.
    assert.deepEqual(held({ ...waiting, emergency: true }), [
      "approval:unknown",
    ]);
    const asset_id = uuid(70);
    const on = (state: "in_service" | "out_of_service" | "retired") =>
      gaps(order("Machine", { asset_id }), {
        assetStates: new Map([[asset_id, state]]),
      });
    assert.deepEqual(on("retired"), ["machine:not_met"]);
    assert.deepEqual(on("out_of_service"), []);
  });

  it("needs the person free for the whole opening", () => {
    const fan = order("Fan repair");
    const at = (over: Partial<WorkOrder>) =>
      gaps(fan, { others: [busy(over)] });
    assert.deepEqual(at({}), ["crew_time:not_met"]);
    // Touching either end is not an overlap.
    assert.deepEqual(at({ scheduled_start_time: "08:00" }), []);
    assert.deepEqual(at({ scheduled_start_time: "11:00" }), []);
    // Only the shift is known, or only the start.
    assert.deepEqual(at({ scheduled_start_time: null }), ["crew_time:unknown"]);
    assert.deepEqual(
      at({ scheduled_start_time: "07:00", estimated_hours: null }),
      ["crew_time:unknown"],
    );
    assert.deepEqual(at({ status: "complete" }), []);
    assert.deepEqual(at({ lead_id: BEN }), []);
    // A night job that runs into the morning.
    assert.deepEqual(
      at({
        scheduled_day: "2027-03-08",
        scheduled_shift_id: NIGHT,
        scheduled_start_time: "04:00",
        estimated_hours: 6,
      }),
      ["crew_time:unknown"],
    );
  });

  it("isn't sure of a member while their crew has work naming nobody", () => {
    const crewJob = busy({ lead_id: null, crew_id: CREW });
    assert.deepEqual(gaps(order("Fan"), { others: [crewJob] }), [
      "crew_time:unknown",
    ]);
    // Ben leads a job for two: Maya may be the other one.
    const pair = busy({ lead_id: BEN, crew_id: CREW, planned_headcount: 2 });
    assert.deepEqual(gaps(order("Fan"), { others: [pair] }), [
      "crew_time:unknown",
    ]);
  });

  it("isn't sure while the person is on a job that has outrun its plan", () => {
    const now = Date.parse("2027-03-09T14:30:00Z");
    const fan = order("Fan", { estimated_hours: 1 });
    const started = (over: Partial<WorkOrder>) =>
      gaps(fan, { now, others: [busy({ status: "in_progress", ...over })] });
    const unscheduled = {
      scheduled_day: null,
      scheduled_shift_id: null,
      scheduled_start_time: null,
    };
    assert.deepEqual(started(unscheduled), ["crew_time:unknown"]);
    assert.deepEqual(started({ scheduled_start_time: "07:00" }), [
      "crew_time:unknown",
    ]);
    // Going as planned, and done at 09:00.
    assert.deepEqual(started({ scheduled_start_time: "08:00" }), []);
    // It says nothing about tomorrow.
    assert.deepEqual(
      gaps(fan, {
        others: [busy({ status: "in_progress", ...unscheduled })],
      }),
      [],
    );
  });

  it("needs a person Hum knows is on that shift", () => {
    assert.deepEqual(gaps(order("Fan"), { crews: [crew(CREW, [BEN])] }), [
      "crew_time:unknown",
    ]);
    assert.deepEqual(
      gaps(order("Fan"), {
        people: [person(MAYA, { active: false }), person(BEN)],
      }),
      ["crew_time:not_met"],
    );
  });

  it("needs enough free people for the crew size, and a known size", () => {
    assert.deepEqual(gaps(order("No size", { planned_headcount: null })), [
      "crew_size:unknown",
    ]);
    const pair = order("Pair", { planned_headcount: 2 });
    assert.deepEqual(gaps(pair), []);
    assert.deepEqual(gaps(order("Three", { planned_headcount: 3 })), [
      "crew_size:not_met",
    ]);
    assert.deepEqual(gaps(pair, { others: [busy({ lead_id: BEN })] }), [
      "crew_size:not_met",
      "crew_time:not_met",
    ]);
    assert.deepEqual(
      gaps(pair, {
        others: [busy({ lead_id: BEN, scheduled_start_time: null })],
      }),
      ["crew_size:unknown", "crew_time:unknown"],
    );
  });

  it("checks the others already on the job, and a contractor only once booked", () => {
    const withBen = order("With Ben", { assignee_ids: [BEN] });
    assert.deepEqual(gaps(withBen), []);
    assert.deepEqual(gaps(withBen, { others: [busy({ lead_id: BEN })] }), [
      "crew_time:not_met",
    ]);
    assert.deepEqual(gaps(order("Guest", { assignee_ids: [GUEST] })), [
      "crew_time:unknown",
    ]);
    assert.deepEqual(
      gaps(
        order("Booked", {
          assignee_ids: [GUEST],
          readiness: met("tools_or_contractor_booked", true),
        }),
      ),
      [],
    );
  });

  it("doesn't take work from another person, crew or day", () => {
    for (const over of [
      { lead_id: BEN },
      { crew_id: OTHER_CREW },
      { assignee_ids: [MAYA] },
      { scheduled_day: "2027-03-11", scheduled_shift_id: SHIFT },
    ])
      assert.ok(
        gaps(order("Theirs", over)).includes("assignment:not_met"),
        JSON.stringify(over),
      );
    // A day alone that is this one, or a lead who is this one, is no obstacle.
    assert.deepEqual(
      gaps(
        order("Hers", {
          lead_id: MAYA,
          crew_id: CREW,
          scheduled_day: DAY,
          scheduled_shift_id: SHIFT,
        }),
      ),
      [],
    );
  });

  it("offers a crew's opening with nobody named, keeping a job's own lead", () => {
    const opening = { ...input([]).opening, lead_id: null };
    const plain = look([order("Fan")], { opening });
    assert.equal(plain.ready[0]?.placement.lead_id, null);
    const bens = look([order("Fan", { lead_id: BEN })], { opening });
    assert.equal(bens.ready[0]?.placement.lead_id, BEN);
  });

  it("orders by priority, then the nearest finish date, then number", () => {
    const rows = [
      order("d", { priority: 2, code: "WO-9" }),
      order("c", { priority: 2, code: "WO-8" }),
      order("b", { priority: 2, finish_by: "2027-03-10T12:00:00Z" }),
      order("a", { priority: 1 }),
    ];
    for (const list of [rows, [...rows].reverse()])
      assert.deepEqual(titles(look(list).ready), ["a", "b", "c", "d"]);
    // Near matches put the one with the fewest missing checks first.
    const two = order("two", {
      priority: 1,
      estimated_hours: 9,
      planned_headcount: null,
    });
    const one = order("one", { priority: 4, estimated_hours: 9 });
    assert.deepEqual(titles(look([two, one]).near), ["one", "two"]);
  });

  it("leaves out work that is placed, started or done", () => {
    for (const status of ["in_progress", "on_hold", "complete", "cancelled"])
      assert.deepEqual(look([order(status, { status })]).near, []);
    const placed = order("placed", {
      status: "scheduled",
      scheduled_day: DAY,
      scheduled_shift_id: SHIFT,
    });
    assert.deepEqual([look([placed]).ready, look([placed]).near], [[], []]);
  });

  it("refuses an opening that isn't one", () => {
    const why = (over: object, more: Partial<AlternativesInput> = {}) => {
      const made = input([], more);
      const answer = openingWindow({
        ...made,
        opening: { ...made.opening, ...over },
      });
      return "error" in answer ? answer.reason : null;
    };
    assert.equal(why({}), null);
    assert.equal(why({ shift_id: uuid(99) }), "shift");
    assert.equal(why({ day: "2027-03-07" }), "off_shift");
    assert.equal(why({ start_time: "13:00" }), "outside_shift");
    assert.equal(why({ start_time: "05:00" }), "outside_shift");
    assert.equal(why({ crew_id: OTHER_CREW }), "crew");
    assert.equal(why({}, { crews: [crew(CREW, [MAYA], NIGHT)] }), "crew");
    assert.equal(why({}, { now: Date.parse("2027-03-09T17:00:00Z") }), "over");
    // 02:00 on a night shift is the next morning.
    const night = openingWindow({
      ...input([]),
      crews: [crew(CREW, [MAYA], NIGHT)],
      opening: {
        ...input([]).opening,
        shift_id: NIGHT,
        start_time: "02:00",
      },
    });
    assert.ok(!("error" in night));
    assert.equal(night.starts_at, "2027-03-10T08:00:00.000Z");
  });
});
