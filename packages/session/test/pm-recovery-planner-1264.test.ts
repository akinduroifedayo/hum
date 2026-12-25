import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type PmRecoveryConfirm,
  type PmRecoveryPlan,
  type PmRecoveryReview,
  type PmRecoveryReviewRequest,
  type PmRecoveryReviewRow,
  type PmRecoverySaved,
  parsePmRecoveryRefusal,
  parsePmRecoveryReview,
  readPmRecoveryConfirm,
  readPmRecoveryReviewRequest,
} from "../src/pm-recovery-plan.ts";
import {
  pmRecoveryChangeLines,
  pmRecoveryLoadLine,
  pmRecoveryWarnings,
} from "../src/pm-recovery-plan-copy.ts";
import {
  createPmRecoveryPlanner,
  emptyPmRecoveryForm,
  type PmRecoveryAnswered,
  pmRecoveryChangeOf,
  pmRecoveryMaySave,
  pmRecoveryShifts,
  withPmRecoveryCrew,
  withPmRecoveryDay,
} from "../src/pm-recovery-planner.ts";
import type { SiteCrew, SiteShift } from "../src/schedule.ts";

const uuid = (n: number) =>
  `c1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [A, B, CREW, DAYS, NIGHTS] = [1, 2, 3, 4, 5].map(uuid) as [
  string,
  string,
  string,
  string,
  string,
];
const MONDAY = "2026-12-21";
const SATURDAY = "2026-12-26";

const shift = (id: string, name: string, days: number[]): SiteShift => ({
  id,
  site_id: "s1",
  name,
  start_time: "06:00",
  end_time: "14:00",
  rotation_kind: "weekly",
  days_of_week: days,
  cycle_pattern: null,
  effective_on: "2026-01-01",
  archived_at: null,
  version: 1,
});
const crew: SiteCrew = {
  id: CREW,
  site_id: "s1",
  name: "Crew A",
  shift_id: DAYS,
  member_ids: [],
  archived_at: null,
  version: 1,
};
const rota = {
  shifts: [
    shift(DAYS, "Day shift", [1, 2, 3, 4, 5]),
    shift(NIGHTS, "Weekend shift", [6, 7]),
  ],
  crews: [crew],
};
const names = { ...rota, people: [] };

const plan = (over: Partial<PmRecoveryPlan> = {}): PmRecoveryPlan => ({
  status: "planned",
  lead_id: null,
  crew_id: null,
  scheduled_day: null,
  scheduled_shift_id: null,
  scheduled_start_time: null,
  ...over,
});
const row = (
  id: string,
  over: Partial<PmRecoveryReviewRow> = {},
): PmRecoveryReviewRow => ({
  work_order: { id, number: "WO-1", title: "Inspect seals", version: 7 },
  before: plan(),
  after: plan({ crew_id: CREW }),
  problem: null,
  after_window: false,
  outside_baseline: false,
  needs_reason: false,
  unmet: [],
  ...over,
});
const review = (...rows: PmRecoveryReviewRow[]): PmRecoveryReview => ({
  rows,
  loads: [],
});
const ok = <T>(value: T) => ({ kind: "ok", value }) as const;

function planning(
  ids: string[],
  reviews: PmRecoveryAnswered<PmRecoveryReview>[],
  saves: PmRecoveryAnswered<PmRecoverySaved>[] = [],
) {
  const asked: PmRecoveryReviewRequest[] = [];
  const confirmed: PmRecoveryConfirm[] = [];
  const saved: [number, boolean][] = [];
  const refused: string[] = [];
  const planner = createPmRecoveryPlanner({
    ids,
    api: {
      review: async (request) => {
        asked.push(request);
        return reviews.shift() ?? assert.fail("an unexpected review");
      },
      confirm: async (request) => {
        confirmed.push(request);
        return saves.shift() ?? assert.fail("an unexpected save");
      },
    },
    onSaved: (count, finished) => saved.push([count, finished]),
    onRefused: (error) => refused.push(error),
  });
  return { planner, asked, confirmed, saved, refused };
}
const toCrew = { ...emptyPmRecoveryForm, crew: CREW };
const toMonday = { ...emptyPmRecoveryForm, day: MONDAY, shift: DAYS };

describe("the manual recovery form (#1264)", () => {
  it("sends only the fields the Planner set, and null to clear one", () => {
    assert.deepEqual(
      pmRecoveryChangeOf({ ...emptyPmRecoveryForm, lead: null }),
      { kind: "edit", lead_id: null },
    );
    assert.deepEqual(pmRecoveryChangeOf({ ...toMonday, start: " 07:30 " }), {
      kind: "edit",
      place: { day: MONDAY, shift_id: DAYS, start_time: "07:30" },
    });
  });

  it("says what is missing before it asks Hum", () => {
    for (const [form, notice] of [
      [emptyPmRecoveryForm, "nothing_set"],
      [{ ...emptyPmRecoveryForm, day: MONDAY }, "place_incomplete"],
      [{ ...toMonday, start: "7.30" }, "start_invalid"],
    ] as const)
      assert.deepEqual(pmRecoveryChangeOf(form), { notice });
  });

  it("offers only shifts working on the day, and brings a crew's own", () => {
    const monday = withPmRecoveryDay(toCrew, MONDAY, rota);
    assert.equal(monday.shift, DAYS);
    assert.deepEqual(
      pmRecoveryShifts({ day: SATURDAY }, rota.shifts).map((s) => s.id),
      [NIGHTS],
    );
    assert.equal(withPmRecoveryDay(monday, SATURDAY, rota).shift, "");
    const dayOnly = { ...emptyPmRecoveryForm, day: MONDAY };
    assert.equal(withPmRecoveryCrew(dayOnly, CREW, rota).shift, DAYS);
    assert.deepEqual(
      withPmRecoveryDay({ ...monday, start: "07:30" }, "", rota),
      toCrew,
    );
  });
});

describe("reviewing and saving a manual recovery (#1264)", () => {
  it("saves nothing until a review is on screen, then sends its versions", async () => {
    const both = review(row(A), row(B));
    const at = planning([A, B], [ok(both)], [ok({ saved: 2 })]);
    at.planner.edit(toCrew);
    await at.planner.save();
    assert.deepEqual(at.confirmed, []);
    await at.planner.review();
    assert.equal(at.planner.read().step, "review");
    assert.deepEqual(at.confirmed, []);
    await at.planner.save();
    assert.deepEqual(at.confirmed, [
      {
        orders: [A, B].map((work_order_id) => ({ work_order_id, version: 7 })),
        change: { kind: "edit", crew_id: CREW },
        reason: null,
      },
    ]);
    assert.deepEqual(at.saved, [[2, true]]);
  });

  it("holds the save while work can't take the change, until it is left out", async () => {
    const blocked = row(B, { after: null, problem: "On hold" });
    const both = review(row(A), blocked);
    const at = planning([A, B], [ok(both), ok(review(row(A)))]);
    at.planner.edit(toCrew);
    await at.planner.review();
    assert.equal(pmRecoveryMaySave(at.planner.read()), false);
    await at.planner.save();
    assert.deepEqual(at.confirmed, []);
    await at.planner.leaveOut();
    assert.deepEqual(at.asked[1]?.work_order_ids, [A]);
    assert.equal(pmRecoveryMaySave(at.planner.read()), true);
  });

  it("reviews the move to Planned by itself, then the change it was for", async () => {
    const approved = row(A, {
      before: plan({ status: "approved" }),
      after: null,
      problem: "Move it to Planned first",
    });
    const moved = row(A, { before: approved.before, after: plan() });
    const placed = row(A, {
      after: plan({ scheduled_day: MONDAY, scheduled_shift_id: DAYS }),
    });
    const at = planning(
      [A],
      [ok(review(approved)), ok(review(moved)), ok(review(placed))],
      [ok({ saved: 1 }), ok({ saved: 1 })],
    );
    at.planner.edit(toMonday);
    await at.planner.review();
    await at.planner.planFirst();
    assert.deepEqual(at.asked[1]?.change, { kind: "plan" });
    assert.deepEqual(at.confirmed, []);
    await at.planner.save();
    assert.deepEqual(at.saved, [[1, false]]);
    assert.deepEqual(at.asked[2], at.asked[0]);
    assert.equal(at.confirmed.length, 1);
    await at.planner.save();
    assert.deepEqual(at.saved.at(-1), [1, true]);
  });

  it("asks for a reason when a locked week changes, and sends it trimmed", async () => {
    const at = planning(
      [A],
      [ok(review(row(A, { needs_reason: true })))],
      [ok({ saved: 1 })],
    );
    at.planner.edit(toCrew);
    await at.planner.review();
    at.planner.setReason("  ");
    await at.planner.save();
    assert.equal(at.planner.read().notice, "reason_blank");
    assert.equal(at.confirmed.length, 0);
    at.planner.setReason(" Seal kit arrived early ");
    await at.planner.save();
    assert.equal(at.confirmed[0]?.reason, "Seal kit arrived early");
  });

  it("shows the fresh review when work changed since the last one", async () => {
    const fresh = review(row(A, { before: plan({ lead_id: "p1" }) }));
    const at = planning(
      [A],
      [ok(review(row(A)))],
      [
        {
          kind: "refused",
          refusal: { error: "recovery_changed", stale: [A], review: fresh },
        },
      ],
    );
    at.planner.edit(toCrew);
    await at.planner.review();
    await at.planner.save();
    const state = at.planner.read();
    assert.equal(state.notice, "changed");
    assert.equal(state.review, fresh);
    assert.deepEqual(state.stale, [A]);
    assert.deepEqual(at.saved, []);
    assert.deepEqual(at.refused, []);
  });

  it("names what changed until a new review of it is there", async () => {
    const at = planning(
      [A],
      [ok(review(row(A))), { kind: "unreachable" }, ok(review(row(A)))],
      [
        {
          kind: "refused",
          refusal: {
            error: "recovery_changed",
            stale: [A],
            review: review(row(A)),
          },
        },
      ],
    );
    at.planner.edit(toCrew);
    await at.planner.review();
    await at.planner.save();
    const again = at.planner.reviewAgain();
    assert.equal(at.planner.read().busy, "review_again");
    assert.deepEqual(at.planner.read().stale, [A]);
    await again;
    assert.equal(at.planner.read().notice, "review_failed");
    assert.deepEqual(at.planner.read().stale, [A]);
    await at.planner.reviewAgain();
    assert.deepEqual(at.planner.read().stale, []);
  });

  it("asks to check again after a save Hum didn't answer", async () => {
    const already = row(A, { before: plan({ crew_id: CREW }) });
    const at = planning(
      [A],
      [ok(review(row(A))), ok(review(already))],
      [{ kind: "unreachable" }],
    );
    at.planner.edit(toCrew);
    await at.planner.review();
    await at.planner.save();
    assert.equal(at.planner.read().notice, "save_unknown");
    await at.planner.save();
    assert.equal(at.confirmed.length, 1);
    await at.planner.reviewAgain();
    assert.equal(at.planner.read().notice, "nothing_changes");
    assert.equal(pmRecoveryMaySave(at.planner.read()), false);
  });

  it("hands back a lost role, and keeps the form when Hum is out of reach", async () => {
    const at = planning(
      [A],
      [
        { kind: "unreachable" },
        {
          kind: "refused",
          refusal: { error: "role_refused", stale: [], review: null },
        },
      ],
    );
    at.planner.edit(toCrew);
    await at.planner.review();
    assert.equal(at.planner.read().notice, "review_failed");
    assert.deepEqual(at.planner.read().form, toCrew);
    await at.planner.review();
    assert.deepEqual(at.refused, ["role_refused"]);
  });
});

describe("the words of a manual recovery review (#1264)", () => {
  it("names each changed field, before and after", () => {
    const lines = pmRecoveryChangeLines(
      { before: plan(), after: plan({ crew_id: CREW }) },
      names,
    );
    assert.deepEqual(lines, [
      {
        field: "Crew",
        text: "Crew: No crew → Crew A",
        spoken: "Crew, from No crew to Crew A",
      },
    ]);
  });

  it("warns that late work still counts as late, without blocking it", () => {
    const late = row(A, { after_window: true });
    assert.deepEqual(pmRecoveryWarnings(late), [
      "After its on-time window. It still counts as late.",
    ]);
  });

  it("says when a crew's shift goes over its hours", () => {
    const load = {
      day: MONDAY,
      shift_id: DAYS,
      crew_id: CREW,
      before: 4,
      after: 10,
      available: 8,
    };
    const { text, over } = pmRecoveryLoadLine(load, names);
    assert.match(text, /^Crew A · .* · Day shift/);
    assert.ok(over);
    assert.equal(pmRecoveryLoadLine({ ...load, after: 8 }, names).over, null);
  });
});

describe("manual recovery bodies (#1264)", () => {
  const change = { kind: "edit", crew_id: CREW };
  it("reads a review request, and refuses doubles, blanks and stray fields", () => {
    const body = { work_order_ids: [A, B], change };
    assert.deepEqual(readPmRecoveryReviewRequest(body), body);
    for (const bad of [
      { ...body, work_order_ids: [] },
      { ...body, work_order_ids: [A, A] },
      { ...body, work_order_ids: [A, "WO-2"] },
      { ...body, change: { kind: "edit" } },
      { ...body, change: { ...change, status: "completed" } },
      { ...body, change: { kind: "edit", place: { day: MONDAY } } },
    ])
      assert.equal(readPmRecoveryReviewRequest(bad), null);
  });

  it("needs a version for every confirmed work order", () => {
    const orders = [{ work_order_id: A, version: 7 }];
    assert.deepEqual(readPmRecoveryConfirm({ orders, change, reason: "  " }), {
      orders,
      change,
      reason: null,
    });
    assert.equal(
      readPmRecoveryConfirm({
        orders: [{ work_order_id: A }],
        change,
        reason: null,
      }),
      null,
    );
  });

  it("reads back a review and a refusal, and nothing malformed", () => {
    const sent = review(row(A));
    assert.deepEqual(parsePmRecoveryReview(sent), sent);
    assert.throws(() => parsePmRecoveryReview({ rows: [{}], loads: [] }));
    assert.deepEqual(
      parsePmRecoveryRefusal({
        error: "recovery_changed",
        stale: [A],
        review: sent,
      }),
      { error: "recovery_changed", stale: [A], review: sent },
    );
    assert.equal(parsePmRecoveryRefusal("nope"), null);
  });
});
