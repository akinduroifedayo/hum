import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type PmComplianceCycle,
  type PmCoverageAnswer,
  type PmCoverageMachine,
  type PmCoveragePlan,
  parsePmCoverageAnswer,
  parsePmCoverageError,
  pmCoverageBars,
  pmCoverageGroups,
  pmCoverageHolds,
  pmCoverageIn,
  pmCoverageRows,
  pmCoverageTabCounts,
  pmDoughnut,
  pmDueFacts,
  pmDueRows,
  pmDueText,
  pmExceptionAfter,
  pmExceptionEnds,
  pmExceptionIsWithdrawn,
  pmExceptionNoticeText,
  pmExceptionProblem,
  pmExceptionSave,
  pmExceptionWithdraw,
  pmGapReason,
  pmGapText,
  pmMarkBrief,
  pmMarkKind,
  pmMarkName,
  pmNotCountedText,
  pmOutcomeLine,
  pmPageDays,
  pmPageText,
  pmRowLines,
  pmScopeChoices,
  pmSplitText,
  pmWeekGrid,
  pmWeekHead,
  pmWeeks,
  pmWeekText,
  pmWeekWindow,
  startPmException,
} from "../src/index.ts";

const hall = { id: "l-1", name: "Filling hall", code: "L-1" };
const yard = { id: "l-2", name: "Yard", code: "L-2" };

let made = 0;
function cycle(over: Partial<PmComplianceCycle> = {}): PmComplianceCycle {
  made += 1;
  const on = over.on ?? "2026-12-10";
  return {
    pm: {
      id: "pm-1",
      number: "PM-0101",
      name: "Nozzle check",
      kind: "asset",
      mode: "fixed",
    },
    asset: { id: "a-1", name: "Bottle filler", code: "BF-1" },
    crew: null,
    cycle: made,
    due_on: on,
    due_reading: null,
    on,
    outcome: "on_time",
    still_open: false,
    work_order: null,
    done_on: on,
    window_closed_on: on,
    days_after_window: null,
    reason: null,
    by: null,
    at: null,
    ...over,
  };
}
const late = (over: Partial<PmComplianceCycle> = {}) =>
  cycle({ outcome: "late", done_on: "2026-12-12", ...over });
const open = (over: Partial<PmComplianceCycle> = {}) =>
  cycle({ outcome: "late", still_open: true, done_on: null, ...over });

const plan = (over: Partial<PmCoveragePlan> = {}): PmCoveragePlan => ({
  id: "p-1",
  number: "PM-0101",
  name: "Nozzle check",
  kind: "asset",
  state: "on",
  switched_off_because: null,
  covers: false,
  ...over,
});
function machine(
  id: string,
  over: Partial<PmCoverageMachine> = {},
  location: typeof hall | null = hall,
): PmCoverageMachine {
  return {
    asset: { id, name: `Machine ${id}`, code: id.toUpperCase(), location },
    criticality: null,
    plans: [],
    exception: null,
    cover: "gap",
    ...over,
  };
}
const idle = (id: string, location: typeof hall) => {
  const { cover: _, ...row } = machine(id, {}, location);
  return row;
};
const exception = {
  id: "e-1",
  version: 3,
  reason: "Spare on the shelf",
  by_name: "Sam Kim",
  at: "2026-12-04T15:12:00Z",
};
function coverage(
  machines: PmCoverageMachine[],
  rest: Partial<PmCoverageAnswer> = {},
): PmCoverageAnswer {
  const answer: PmCoverageAnswer = {
    as_of: {
      day: "2026-12-29",
      at: "2026-12-29T13:02:00Z",
      time_zone: "America/Chicago",
    },
    may_except: true,
    counts: {
      in_service: 0,
      covered: 0,
      excepted: 0,
      gaps: 0,
      in_storage: 0,
      out_of_service: 0,
    },
    machines,
    in_storage: [],
    out_of_service: [],
    ...rest,
  };
  return pmCoverageIn(answer, { asset: null, location: null });
}

describe("due work (#1709)", () => {
  const cycles = [
    open({ on: "2026-12-17" }),
    late({ on: "2026-12-16" }),
    cycle({ on: "2026-12-15", outcome: "skipped", done_on: null }),
    cycle({ on: "2026-12-14", outcome: "early" }),
    cycle({ on: "2026-12-13", outcome: "overdue", done_on: null }),
    cycle({ on: "2026-12-12" }),
    cycle({ on: "2026-12-11", outcome: "paused", done_on: null }),
  ];

  it("counts exactly the rows each tab opens", () => {
    const facts = pmDueFacts({ cycles, target: 95 });
    for (const tab of ["missed", "on_time", "left_out", "all"] as const)
      assert.equal(
        facts.tabs[tab],
        pmDueRows(cycles, { tab, query: "" }).length,
      );
    assert.equal(facts.missed, facts.totals.due - facts.totals.counts.on_time);
    assert.equal(
      facts.split.reduce((n, part) => n + part.count, 0),
      facts.missed,
    );
    assert.equal(
      pmSplitText(facts),
      "1 still open · 1 overdue · 1 done late · 1 early · 1 skipped",
    );
  });

  it("tells a late cycle still open from one done late", () => {
    assert.equal(pmMarkKind(open()), "still_open");
    assert.equal(pmMarkKind(late()), "late_done");
    // A route's stop that is done, while its work order is still open.
    assert.equal(pmMarkKind(late({ still_open: true })), "late_done");
    assert.equal(pmOutcomeLine(open(), "2026-12-29"), "Late · still open");
    assert.equal(pmOutcomeLine(late(), "2026-12-29"), "Late · done 12 Dec");
    assert.equal(
      pmOutcomeLine(late({ done_on: null }), "2026-12-29"),
      "Late · done",
    );
    assert.equal(
      pmOutcomeLine(
        cycle({ outcome: "skipped", done_on: null, reason: "no seal on site" }),
        "2026-12-29",
      ),
      "Skipped · no seal on site",
    );
  });

  it("finds machines by name or code and leaves the figures alone", () => {
    const other = { id: "a-2", name: "Case packer", code: "CP-04" };
    const both = [...cycles, open({ asset: other })];
    for (const query of ["packer", "cp04", " CP-04 "])
      assert.equal(pmDueRows(both, { tab: "all", query }).length, 1);
    assert.equal(pmDueFacts({ cycles: both, target: null }).missed, 6);
  });

  it("has no rate with nothing due", () => {
    const facts = pmDueFacts({
      cycles: [cycle({ outcome: "paused" })],
      target: 95,
    });
    assert.equal(facts.totals.rate, null);
    assert.equal(facts.totals.due, 0);
    assert.equal(facts.state, "no_data");
  });

  it("says the reading for work a meter governs", () => {
    assert.equal(
      pmDueText(
        cycle({ on: "2026-12-10", due_on: null, due_reading: 14020 }),
        "2026-12-29",
      ),
      "14,020 on the meter, 10 Dec",
    );
  });
});

describe("weeks (#1709)", () => {
  it("cuts the first and last to the range and marks today's", () => {
    const weeks = pmWeeks({
      from: "2026-11-30",
      to: "2026-12-29",
      today: "2026-12-29",
    });
    assert.deepEqual(
      weeks.map((w) => pmWeekText(w, "2026-12-29")),
      [
        "30 Nov to 6 Dec",
        "7 to 13 Dec",
        "14 to 20 Dec",
        "21 to 27 Dec",
        "28 to 29 Dec, so far",
      ],
    );
    const [only] = pmWeeks({
      from: "2026-12-16",
      to: "2026-12-16",
      today: "2026-12-29",
    });
    assert.deepEqual(only, {
      from: "2026-12-16",
      to: "2026-12-16",
      so_far: false,
    });
  });

  it("keeps seven days a week over a clock change and the year's end", () => {
    for (const [from, to] of [
      ["2026-10-19", "2026-11-08"],
      ["2027-03-08", "2027-03-28"],
      ["2026-12-21", "2027-01-10"],
    ] as const) {
      const weeks = pmWeeks({ from, to, today: "2027-06-01" });
      assert.equal(weeks.length, 3);
      for (const w of weeks)
        assert.equal(Date.parse(w.to) - Date.parse(w.from), 6 * 86_400_000);
    }
    assert.equal(
      pmPageDays({ from: "2026-12-28", to: "2027-01-03" }, "2027-01-05"),
      "28 Dec 2026 to 3 Jan",
    );
  });

  const range = { from: "2026-12-09", to: "2026-12-29", today: "2026-12-29" };
  const packer = { id: "a-2", name: "Case packer", code: "CP-04" };
  const cycles = [
    open({ on: "2026-12-29", asset: packer }),
    cycle({ on: "2026-12-28" }),
    open({ on: "2026-12-20" }),
    late({ on: "2026-12-16" }),
    late({ on: "2026-12-14" }),
    cycle({ on: "2026-12-13", outcome: "paused", done_on: null }),
    cycle({ on: "2026-12-09" }),
  ];

  it("puts each mark under the week of its due day, all of them", () => {
    const grid = pmWeekGrid({ range, cycles }, { tab: "missed", query: "" });
    assert.equal(grid.count, 4);
    assert.equal(
      grid.rows.flatMap((r) => r.cells.flat()).length,
      pmDueRows(cycles, { tab: "missed", query: "" }).length,
    );
    const filler = grid.rows.find((r) => r.asset.id === "a-1");
    assert.deepEqual(
      filler?.cells.map((cell) => cell.map((c) => c.on)),
      [[], ["2026-12-14", "2026-12-16", "2026-12-20"], [], []],
    );
    assert.equal(filler?.count, 3);
  });

  it("totals every machine, whatever the tab and the search", () => {
    const of = (tab: "missed" | "all", query: string) =>
      pmWeekGrid({ range, cycles }, { tab, query }).totals;
    assert.deepEqual(of("missed", ""), [
      { on_time: 1, due: 1 },
      { on_time: 0, due: 3 },
      { on_time: 0, due: 0 },
      { on_time: 1, due: 2 },
    ]);
    assert.deepEqual(of("all", "packer"), of("missed", ""));
    assert.equal(pmPageText.onTimeOf(0, 0), "None due");
  });

  it("names every mark in full", () => {
    assert.equal(
      pmMarkName(late({ on: "2026-12-10" }), "2026-12-29"),
      "Bottle filler, Nozzle check, Late, done 12 Dec, due 10 Dec",
    );
  });
});

describe("the phone's narrow page (#1709)", () => {
  const today = "2026-12-29";

  it("shows five weeks at a time and reaches every one", () => {
    assert.deepEqual(pmWeekWindow(3, 0), {
      from: 0,
      to: 3,
      earlier: false,
      later: false,
    });
    for (const weeks of [5, 6, 13, 14]) {
      const seen = new Set<number>();
      let back = 0;
      for (;;) {
        const at = pmWeekWindow(weeks, back);
        assert.equal(at.to - at.from, 5, `${weeks} weeks, ${back} back`);
        assert.equal(at.later, back > 0);
        for (let n = at.from; n < at.to; n += 1) seen.add(n);
        if (!at.earlier) break;
        back += 1;
      }
      assert.equal(seen.size, weeks);
    }
  });

  it("heads a week by the days it covers", () => {
    const heads = pmWeeks({ from: "2026-12-02", to: "2026-12-29", today }).map(
      pmWeekHead,
    );
    assert.deepEqual(heads, [
      { day: "2-6", under: "Dec" },
      { day: "7", under: "Dec" },
      { day: "14", under: "Dec" },
      { day: "21", under: "Dec" },
      { day: "28 Dec", under: "so far" },
    ]);
    const [cut] = pmWeeks({ from: "2026-10-30", to: "2026-11-01", today });
    assert.ok(cut);
    assert.deepEqual(pmWeekHead(cut), { day: "30-1", under: "Nov" });
  });

  it("tells open from done late in a row, and gives a skip its reason", () => {
    assert.deepEqual(pmRowLines(late(), today), [
      "Nozzle check · late, done 12 Dec",
    ]);
    assert.deepEqual(pmRowLines(open(), today), ["Nozzle check · still open"]);
    assert.deepEqual(
      pmRowLines(
        cycle({ outcome: "skipped", done_on: null, reason: "No seal on site" }),
        today,
      ),
      ["Nozzle check", "Skipped · No seal on site"],
    );
  });

  it("names a mark in a machine's row by PM, outcome and due day", () => {
    assert.equal(
      pmMarkBrief(open({ on: "2026-12-17" }), today),
      "Nozzle check, Late, still open, due 17 Dec",
    );
  });
});

describe("the doughnut (#1709)", () => {
  const draw = (on_time: number, due: number) =>
    pmDoughnut({ on_time, due, size: 160, ring: 18 });
  it("is not drawn with nothing due", () => assert.equal(draw(0, 0), null));
  it("is one whole ring at 0 and 100 percent", () => {
    const none = draw(0, 40);
    assert.equal(none?.on_time, null);
    assert.ok(none?.missed);
    const all = draw(40, 40);
    assert.equal(all?.missed, null);
    assert.equal(all?.on_time, none?.missed);
    assert.equal(all?.gaps, null);
  });
  it("keeps a slice of one in hundreds visible, at either end", () => {
    // 1 of 1000 would be under half a pixel round the ring.
    for (const n of [1, 999]) {
      const ring = draw(n, 1000);
      assert.ok(ring?.on_time && ring.missed && ring.gaps);
      // The cut's outer end is at least a few pixels from the top, 80.
      const end = Number(/L([\d.]+) -?[\d.]+$/.exec(ring.gaps)?.[1]);
      assert.ok(Math.abs(end - 80) > 5, ring.gaps);
    }
    assert.notEqual(draw(1, 100)?.on_time, draw(99, 100)?.on_time);
  });
});

describe("machines with no active PM (#1709)", () => {
  const site = coverage(
    [
      machine("a", { criticality: "A" }),
      machine("b", { criticality: "D" }, yard),
      machine("c", {}, null),
      machine("d", {
        cover: "covered",
        plans: [plan({ covers: true }), plan({ id: "p-2", covers: true })],
      }),
      machine("e", { cover: "excepted", exception }, yard),
    ],
    {
      in_storage: [idle("s", yard)],
      out_of_service: [idle("o", hall)],
    },
  );

  it("narrows every figure, bar, tab and not counted with the scope", () => {
    for (const [scope, gaps, inService, left] of [
      [{ asset: null, location: null }, 3, 5, "1 in storage, 1 out of service"],
      [{ asset: null, location: "l-2" }, 1, 2, "1 in storage"],
      [{ asset: null, location: "none" }, 1, 1, null],
      [{ asset: "d", location: null }, 0, 1, null],
      [{ asset: "a", location: "l-2" }, 0, 0, null],
    ] as const) {
      const shown = pmCoverageIn(site, scope);
      assert.equal(shown.counts.gaps, gaps);
      assert.equal(shown.counts.in_service, inService);
      assert.equal(pmNotCountedText(shown), left && `Not counted: ${left}`);
      const bars = pmCoverageBars(shown, site);
      assert.equal(
        bars.reduce((n, bar) => n + bar.gaps, 0),
        gaps,
      );
      const tabs = pmCoverageTabCounts(shown);
      for (const tab of ["gap", "excepted", "covered", "all"] as const)
        assert.equal(
          tabs[tab],
          pmCoverageRows(shown, { tab, query: "" }).length,
        );
    }
  });

  it("keeps D where the plant has it, and always not scored", () => {
    assert.deepEqual(
      pmCoverageBars(site).map((b) => b.level),
      ["A", "B", "C", "D", null],
    );
    assert.deepEqual(
      pmCoverageBars(coverage([machine("a")])).map((b) => b.level),
      ["A", "B", "C", null],
    );
  });

  it("groups the rows critical first, not scored last", () => {
    const rows = pmCoverageRows(site, { tab: "gap", query: "" });
    assert.deepEqual(
      pmCoverageGroups(rows).map((g) => [g.level, g.rows.length]),
      [
        ["A", 1],
        ["D", 1],
        [null, 1],
      ],
    );
  });

  it("gives every reason in words", () => {
    const off = (because: PmCoveragePlan["switched_off_because"]) =>
      plan({ state: "switched_off", switched_off_because: because });
    for (const [plans, words] of [
      [[], "No PM, not on a route"],
      [[off("import")], "Imported PM not switched on"],
      [[off("person")], "PM switched off"],
      [[off(null)], "PM switched off"],
      [[off("type_default")], "Default PM not switched on"],
      [[plan({ state: "ended" })], "PM ended"],
      [[plan({ state: "paused" })], "PM paused"],
      [
        [plan({ state: "ended" }), off("import"), off("person")],
        "Imported PM not switched on · 2 more PMs",
      ],
    ] as const)
      assert.equal(pmGapText({ plans: [...plans] }), words);
    assert.equal(
      pmGapReason({ plans: [off("person"), plan({ state: "paused" })] }).plan
        ?.state,
      "paused",
    );
  });

  it("offers machines and places that no PM touches", () => {
    const { asset, location } = pmScopeChoices(
      site,
      { asset: [{ id: "z", name: "Gone press", code: null }], location: [] },
      "No location",
    );
    assert.equal(asset.length, 8);
    assert.deepEqual(
      location.map((l) => l.id),
      ["l-1", "none", "l-2"],
    );
  });

  it("checks the answer where it arrives", () => {
    assert.deepEqual(
      parsePmCoverageAnswer(JSON.parse(JSON.stringify(site))),
      site,
    );
    assert.throws(
      () => parsePmCoverageAnswer({ ...site, may_except: "yes" }),
      /may_except/,
    );
  });
});

describe("documenting an exception (#1709)", () => {
  const gap = machine("a");
  const held = machine("a", { cover: "excepted", exception });
  const newId = () => "new-id";

  it("sends the same id on every try, and the version on a change", () => {
    const form = startPmException(gap, "made-once");
    const sent = pmExceptionSave(form, "  Run to failure ");
    assert.deepEqual(sent, {
      method: "POST",
      path: "",
      body: { id: "made-once", asset_id: "a", reason: "Run to failure" },
    });
    const { form: again, notice } = pmExceptionAfter(
      form,
      { error: "no_connection" },
      null,
      newId,
    );
    assert.equal(notice.kind, "retry");
    assert.deepEqual(pmExceptionSave(again, "Run to failure"), sent);
    assert.deepEqual(pmExceptionSave(startPmException(held, "x"), "New"), {
      method: "PUT",
      path: "/e-1",
      body: { version: 3, reason: "New" },
    });
    assert.deepEqual(pmExceptionWithdraw(exception), {
      method: "POST",
      path: "/e-1/withdraw",
      body: { version: 3 },
    });
  });

  it("needs a reason of 500 characters at most", () => {
    assert.equal(pmExceptionProblem("  "), "blank");
    assert.equal(pmExceptionProblem("x".repeat(500)), null);
    assert.equal(pmExceptionProblem("x".repeat(501)), "too_long");
  });

  it("says each refusal plainly and what the next press does", () => {
    const form = startPmException(held, "x");
    const newer = coverage([
      machine("a", {
        cover: "excepted",
        exception: { ...exception, version: 4, reason: "Retiring in May" },
      }),
    ]);
    const changed = pmExceptionAfter(
      form,
      {
        error: "pm_exception_changed",
        by_name: "Sam Kim",
        at: "2026-12-29T13:05:00Z",
      },
      newer,
      newId,
    );
    assert.equal(changed.form.editing?.version, 4);
    assert.ok(changed.notice.kind === "changed");
    assert.equal(
      pmExceptionNoticeText(changed.notice, "America/Chicago"),
      "Sam Kim changed this at 29 Dec 07:05. It now says “Retiring in May”. Save again to replace it.",
    );
    const withdrawn = pmExceptionAfter(
      form,
      { error: "not_found" },
      coverage([gap]),
      newId,
    );
    assert.equal(withdrawn.notice.kind, "withdrawn");
    assert.deepEqual(pmExceptionSave(withdrawn.form, "Again").body, {
      id: "new-id",
      asset_id: "a",
      reason: "Again",
    });
    for (const [error, kind] of [
      ["asset_covered", "covered"],
      ["asset_not_in_service", "not_in_service"],
      ["role_refused", "role"],
      ["not_found", "gone"],
    ] as const) {
      const { notice } = pmExceptionAfter(form, { error }, null, newId);
      assert.equal(notice.kind, kind);
      assert.ok(pmExceptionEnds(notice));
    }
  });

  it("is done when a withdrawal finds the exception already gone", () => {
    const gap = machine("a-1");
    const form = startPmException({ ...gap, exception }, "id-1");
    const { notice } = pmExceptionAfter(
      form,
      { error: "not_found" },
      coverage([gap]),
      () => "id-2",
    );
    assert.equal(pmExceptionIsWithdrawn(notice), true);
  });

  it("asks to withdraw again, not to save, when someone changed it first", () => {
    const changed = {
      kind: "changed",
      by_name: "Sam Kim",
      at: "2026-12-04T15:12:00.000Z",
      theirs: "Spare",
    } as const;
    assert.match(
      pmExceptionNoticeText(changed, "America/Chicago", true),
      /It now says “Spare”. Withdraw again to take it back.$/,
    );
    assert.match(
      pmExceptionNoticeText({ kind: "retry" }, "America/Chicago", true),
      /withdraw/,
    );
  });

  it("never ends a quoted reason with two stops", () => {
    for (const [theirs, save, withdraw] of [
      [
        "Spare",
        "It now says “Spare”. Save again to replace it.",
        "It now says “Spare”. Withdraw again to take it back.",
      ],
      [
        "Kept as a spare.",
        "It now says “Kept as a spare.” Save again to replace it.",
        "It now says “Kept as a spare.” Withdraw again to take it back.",
      ],
      [
        "Spare?",
        "It now says “Spare?” Save again to replace it.",
        "It now says “Spare?” Withdraw again to take it back.",
      ],
    ] as const)
      for (const [withdrawing, words] of [
        [false, save],
        [true, withdraw],
      ] as const)
        assert.ok(
          pmExceptionNoticeText(
            {
              kind: "changed",
              by_name: "Sam Kim",
              at: "2026-12-04T15:12:00.000Z",
              theirs,
            },
            "America/Chicago",
            withdrawing,
          ).endsWith(words),
          words,
        );
  });

  it("finds the first try when its answer was lost and the words changed", () => {
    const form = startPmException(gap, "e-1");
    const after = pmExceptionAfter(
      form,
      { error: "id_taken" },
      coverage([held]),
      newId,
    );
    assert.equal(after.notice.kind, "saved_before");
    assert.deepEqual(after.form.editing, { id: "e-1", version: 3 });
  });

  it("keeps its id when the view after a used id couldn't be read", () => {
    const form = startPmException(gap, "e-1");
    const after = pmExceptionAfter(form, { error: "id_taken" }, null, newId);
    assert.equal(after.notice.kind, "retry");
    assert.equal(after.form, form);
  });

  it("knows whether a view holds what a save left", () => {
    const saved = coverage([held]);
    assert.ok(pmCoverageHolds(coverage([held]), saved));
    assert.ok(!pmCoverageHolds(coverage([gap]), saved));
    assert.ok(!pmCoverageHolds(saved, coverage([gap])));
    const newer = { ...held, exception: { ...exception, version: 9 } };
    assert.ok(!pmCoverageHolds(saved, coverage([newer])));
  });

  it("reads only refusals it knows", () => {
    assert.deepEqual(parsePmCoverageError({ error: "asset_covered" }), {
      error: "asset_covered",
    });
    assert.deepEqual(
      parsePmCoverageError({
        error: "invalid",
        field: "reason",
        problem: "too_long",
      }),
      { error: "invalid", field: "reason", problem: "too_long" },
    );
    for (const body of [null, "no", { error: "else" }, { error: "invalid" }])
      assert.equal(parsePmCoverageError(body), null);
  });
});
