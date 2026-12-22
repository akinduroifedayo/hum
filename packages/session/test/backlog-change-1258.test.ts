import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Backlog,
  type BacklogOrder,
  backlogCausesOf,
  backlogChangeSections,
  backlogChangeText,
  backlogExplainPayload,
  backlogFigures,
  backlogFiguresWithinInsightThreshold,
  backlogFollowUpReply,
  backlogGapText,
  backlogOrderChangeText,
  backlogPlaceText,
  compareBacklog,
  hasSameBacklogOrderRecords,
  isBacklogChangeMaterial,
  parseBacklogCauseAnswer,
  parseBacklogChange,
  parseBacklogFollowUpAnswer,
  readBacklogQuestion,
} from "../src/index.ts";

const BEFORE = "2026-12-15T15:00:00.000Z";
const AFTER = "2026-12-22T15:00:00.000Z";
const ZONE = "America/Chicago";

const order = (
  id: string,
  line: string | null,
  over: Partial<BacklogOrder> = {},
): BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title: `Job ${id}`,
  status: "approved",
  priority: 3,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 1.5,
  planned_headcount: 2,
  labour_hours_override: null,
  assigned: [],
  asset: { id: `as-${id}`, code: `AST-${id}`, name: "Filler" },
  locations:
    line === null
      ? []
      : [
          { id: "hall", code: null, name: "Packaging" },
          { id: line, code: null, name: line },
        ],
  ...over,
});
const orders = (line: string, from: number, count: number) =>
  Array.from({ length: count }, (_, i) => order(`${from + i}`, line));
const backlog = (as_of: string, list: BacklogOrder[]): Backlog => ({
  state: "available",
  site_id: "site-1",
  as_of,
  definition: "Definition words.",
  orders: list,
  limits: { count: 20, hours: 150.5 },
});
const example = () =>
  compareBacklog(
    backlog(BEFORE, [...orders("Line 3", 1, 5), ...orders("Line 4", 20, 13)]),
    backlog(AFTER, [...orders("Line 3", 1, 10), ...orders("Line 4", 20, 14)]),
  );

describe("comparing two dated Backlogs", () => {
  it("reproduces 18 to 24 with Line 3 from 5 to 10", () => {
    const change = example();
    assert.equal(
      backlogChangeText(change, ZONE),
      "Backlog went from 18 on 15 Dec 2026, 09:00 to 24 on 22 Dec 2026, 09:00.",
    );
    assert.equal(change.attribution.state, "complete");
    if (change.attribution.state !== "complete") return;
    assert.deepEqual(change.attribution.places.map(backlogPlaceText), [
      "Line 3 went from 5 to 10.",
      "Line 4 went from 13 to 14.",
    ]);
    assert.equal(change.joined.length, 6);
    assert.equal(change.left.length, 0);
    assert.equal(isBacklogChangeMaterial(change), true);
  });

  it("reports an asset leaving Line 3 as a move, not as a membership change", () => {
    const change = compareBacklog(
      backlog(BEFORE, [order("1", "Line 3")]),
      backlog(AFTER, [order("1", "Line 4")]),
    );
    assert.deepEqual([change.joined, change.left], [[], []]);
    assert.equal(change.attribution.state, "complete");
    if (change.attribution.state !== "complete") return;
    assert.equal(change.attribution.moved.length, 1);
    assert.deepEqual(change.attribution.places.map(backlogPlaceText), [
      "Line 3 went from 1 to 0.",
      "Line 4 went from 0 to 1.",
    ]);
    assert.equal(
      backlogOrderChangeText(change, "1"),
      "Moved from Line 3 to Line 4",
    );
  });

  it("keeps the counts and withholds the lines when a place is unknown", () => {
    for (const [was, is] of [
      [null, "Line 3"],
      ["Line 3", null],
    ] as const) {
      const change = compareBacklog(
        backlog(BEFORE, [order("1", was)]),
        backlog(AFTER, [order("1", is), order("2", "Line 3")]),
      );
      assert.equal(change.joined.length, 1);
      assert.deepEqual(change.attribution, { state: "withheld" });
    }
  });

  it("lists the dated jobs, and answers by priority with the matching jobs", () => {
    const change = compareBacklog(
      backlog(BEFORE, [order("1", "Line 3"), order("2", "Line 3")]),
      backlog(AFTER, [
        order("2", "Line 3", { priority: 1 }),
        order("3", "Line 3"),
      ]),
    );
    assert.deepEqual(
      backlogChangeSections(change, "jobs", ZONE).map((s) => [
        s.title,
        s.orders.map((o) => o.id),
      ]),
      [
        ["2 work orders on 15 Dec 2026, 09:00", ["1", "2"]],
        ["2 work orders on 22 Dec 2026, 09:00", ["2", "3"]],
      ],
    );
    assert.deepEqual(
      backlogChangeSections(change, "priority", ZONE).map((s) => [
        s.title,
        s.orders.map((o) => o.id),
      ]),
      [
        ["P1 went from 0 to 1.", ["2"]],
        ["P3 went from 2 to 1.", ["3"]],
      ],
    );
    assert.equal(backlogOrderChangeText(change, "1"), "Left Backlog");
    assert.equal(backlogOrderChangeText(change, "3"), "Joined Backlog");
    assert.equal(backlogOrderChangeText(change, "2"), null);
  });

  it("dates the gap when there is no earlier record", () => {
    const gap = {
      state: "unavailable",
      site_id: "site-1",
      as_of: BEFORE,
      definition: "Definition words.",
      reason: "before_history",
      recorded_from: "2026-12-20T15:00:00.000Z",
    } as const;
    assert.match(backlogGapText(gap, ZONE), /20 Dec 2026.*15 Dec 2026/);
    assert.match(
      backlogGapText({ ...gap, reason: "incomplete_history" }, ZONE),
      /incomplete/,
    );
  });
});

describe("when an observation repeats", () => {
  it("compares figures, so only a material change is new", () => {
    const seen = backlogFigures(example().after);
    const now = (line3: number, line4: number) =>
      backlogFigures(
        backlog(AFTER, [
          ...orders("Line 3", 1, line3),
          ...orders("Line 4", 40, line4),
        ]),
      );
    assert.equal(backlogFiguresWithinInsightThreshold(seen, now(10, 14)), true);
    assert.equal(backlogFiguresWithinInsightThreshold(seen, now(12, 14)), true);
    assert.equal(
      backlogFiguresWithinInsightThreshold(seen, now(13, 14)),
      false,
    );
    assert.equal(backlogFiguresWithinInsightThreshold(seen, now(7, 17)), false);
  });

  it("offers nothing for a small change", () => {
    const change = compareBacklog(
      backlog(BEFORE, orders("Line 3", 1, 3)),
      backlog(AFTER, orders("Line 3", 1, 5)),
    );
    assert.equal(isBacklogChangeMaterial(change), false);
  });
});

describe("possible causes", () => {
  const asset = { id: "as-9", code: "AST-9", name: "Filler" };
  const change = compareBacklog(
    backlog(BEFORE, [order("1", "Line 3", { asset })]),
    backlog(AFTER, [
      order("1", "Line 3", { asset }),
      order("2", "Line 3", { asset, priority: 1 }),
      order("3", "Line 3", { asset, priority: 2 }),
      order("4", "Line 3"),
    ]),
  );
  const cited = (kind: string, order_ids: string[]) => ({
    causes: [{ kind, order_ids }],
  });

  it("keeps one only when the jobs it cites support it", () => {
    for (const kind of ["shared_asset", "urgent_work"]) {
      const body = cited(kind, ["2", "3"]);
      assert.deepEqual(backlogCausesOf(body, change), body.causes);
    }
    for (const body of [
      cited("shared_asset", ["2", "4"]),
      cited("shared_asset", ["1", "2"]),
      cited("shared_asset", ["2"]),
      cited("shared_asset", ["2", "2"]),
      cited("urgent_work", ["3", "4"]),
      cited("urgent_work", ["2", "99"]),
      cited("bad_operators", ["2", "3"]),
      {
        causes: [{ ...cited("shared_asset", ["2", "3"]).causes[0], why: "x" }],
      },
      { causes: "none" },
      null,
    ])
      assert.equal(backlogCausesOf(body, change), null, JSON.stringify(body));
    assert.deepEqual(backlogCausesOf({ causes: [] }, change), []);
  });

  it("sends the changed jobs without their titles, people or labour", () => {
    const { sources } = backlogExplainPayload(
      compareBacklog(
        backlog(BEFORE, []),
        backlog(AFTER, [
          order("2", "Line 3", {
            asset,
            assigned: [{ id: "p-1", name: "Dana Reyes" }],
          }),
        ]),
      ),
    );
    assert.deepEqual(
      sources.map((source) => JSON.parse(source)),
      [
        {
          order_id: "2",
          change: "joined",
          priority: 3,
          asset: "AST-9",
          location: "Line 3",
        },
      ],
    );
  });

  it("tells AI off from no answer and from no supported cause", () => {
    for (const body of [
      { state: "ai_off" },
      { state: "unavailable" },
      { state: "answered", causes: [] },
    ])
      assert.deepEqual(parseBacklogCauseAnswer(body), body);
    assert.throws(() => parseBacklogCauseAnswer({ causes: [] }));
  });
});

describe("a typed follow-up", () => {
  const change = compareBacklog(
    backlog(BEFORE, [order("1", "Line 3")]),
    backlog(AFTER, [
      order("1", "Line 3"),
      order("2", "Line 3", { priority: 1 }),
    ]),
  );
  const now = (after: BacklogOrder[], as_of = AFTER) => ({
    before: change.before,
    after: backlog(as_of, after),
    insight: { ai: true, hidden: false, offered: false },
  });

  it("reads priority questions", () => {
    for (const [question, levels] of [
      ["by priority", [1, 2, 3, 4]],
      ["  Break it down by priority? ", [1, 2, 3, 4]],
      ["show P1", [1]],
      ["Show me the p2 and P1 jobs, please.", [1, 2]],
      ["priority 3", [3]],
      ["which work orders are P1 or P4?", [1, 4]],
    ] as const)
      assert.deepEqual(readBacklogQuestion(question), levels, question);
  });

  it("refuses the whole question when part of it asks for something else", () => {
    for (const question of [
      "",
      "show jobs",
      "show P1 on Line 3",
      "why did P1 rise",
      "not P1",
      "P1-3",
      "priority 1-3",
      "show P5",
      "show P0",
      "2 jobs by priority",
      "x".repeat(300),
    ])
      assert.equal(readBacklogQuestion(question), null, question);
  });

  it("answers with both dates and only the matching jobs", () => {
    const reply = (levels: (1 | 2 | 3 | 4)[]) =>
      backlogFollowUpReply(
        { about: change, answer: { state: "answered", levels } },
        ZONE,
      );
    const p1 = reply([1]);
    assert.equal(
      p1.text,
      "1 matching work order on 22 Dec 2026, 09:00, compared with 15 Dec 2026, 09:00.",
    );
    assert.deepEqual(
      p1.sections.map((s) => [s.title, s.orders.map((o) => o.id)]),
      [["P1 went from 0 to 1.", ["2"]]],
    );
    assert.match(reply([2]).text, /^0 matching work orders/);
    assert.deepEqual(reply([2]).sections, []);
  });

  it("suggests what works when it can't answer", () => {
    const { text, sections } = backlogFollowUpReply(
      { about: change, answer: { state: "unsupported" } },
      ZONE,
    );
    assert.match(text, /“by priority” or “show P1”/);
    assert.deepEqual(sections, []);
  });

  it("belongs to the jobs it was asked about", () => {
    const later = "2026-12-22T15:05:00.000Z";
    const { orders } = change.after;
    assert.equal(hasSameBacklogOrderRecords(change, now(orders, later)), true);
    assert.equal(
      hasSameBacklogOrderRecords(change, now(orders.slice(1))),
      false,
    );
    const estimated = orders.map((o) => ({ ...o, labour_hours_override: 9 }));
    assert.equal(hasSameBacklogOrderRecords(change, now(estimated)), false);
    const other = now(orders);
    other.after.site_id = "site-2";
    assert.equal(hasSameBacklogOrderRecords(change, other), false);
  });

  it("refuses an answer with no known priority", () => {
    for (const levels of [[], [5], ["1"], undefined])
      assert.throws(() =>
        parseBacklogFollowUpAnswer({ state: "answered", levels }),
      );
    for (const body of [
      { state: "answered", levels: [1] },
      { state: "unsupported" },
      { state: "ai_off" },
    ])
      assert.deepEqual(parseBacklogFollowUpAnswer(body), body);
  });
});

describe("reading the comparison", () => {
  const body = () => ({
    before: backlog(BEFORE, [order("1", null)]),
    after: backlog(AFTER, []),
    insight: { ai: true, hidden: false, offered: false },
  });

  it("keeps both dates and an unknown place", () => {
    assert.deepEqual(parseBacklogChange(body()), body());
  });

  it("keeps a missing past, and refuses a missing present", () => {
    const { orders: _, limits: __, ...scope } = backlog(BEFORE, []);
    const missing = {
      ...scope,
      state: "unavailable" as const,
      reason: "before_history" as const,
      recorded_from: null,
    };
    assert.deepEqual(
      parseBacklogChange({ ...body(), before: missing }).before,
      missing,
    );
    assert.throws(() => parseBacklogChange({ ...body(), after: missing }));
    assert.throws(() => parseBacklogChange({ ...body(), insight: {} }));
  });
});
