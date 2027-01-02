import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { siteDayBoundary } from "@hum/session";
import { NO_WORK_FILTERS } from "@hum/session/work-report";
import { workDaysAt, workNote, workWhy } from "@hum/session/work-report-words";
import {
  calendarWeeks,
  chartText,
  draftDates,
  kindChoices,
  monthStep,
  nowRows,
  nowTarget,
  openDatesDraft,
  periodRows,
  pickDay,
  pickEnd,
  pickPreset,
  splitText,
  sumRows,
} from "../src/reports/work-report-model.ts";
import { workPlot } from "../src/reports/work-report-plot.ts";
import type { WorkReportStore } from "../src/reports/work-report-store.ts";
import {
  activeFilters,
  isNarrowed,
  type ListChoice,
  startingChoice,
  withoutFilters,
  workListOf,
} from "../src/work-orders/list.ts";
import {
  AS_OF,
  asked,
  cacheFor,
  down,
  jobId,
  later,
  movesOf,
  ok,
  phoneWork,
  refused,
  reportOf,
  sent,
  settle,
  TODAY,
  ZONE,
} from "./work-report-1707-samples.ts";

const MONTH = { from: "2026-11-30", to: TODAY };
const dated = (...asks: Parameters<typeof reportOf>) => {
  const read = reportOf(...asks);
  assert.ok(read.report);
  return { read, report: read.report, at: workDaysAt(read) };
};
/** The report a press was drawn from: the one on screen. */
const drawnBy = (store: WorkReportStore) => {
  const answer = store.answer();
  assert.ok(answer);
  return answer;
};
const opened = async (...asks: Parameters<typeof phoneWork>) => {
  const phone = phoneWork(...asks);
  phone.store.follow(true);
  await settle();
  return phone;
};

describe("the dates", () => {
  it("open on the last 30 days, and move by their own length", async () => {
    const { store, reports } = await opened();
    assert.deepEqual(store.days(), MONTH);
    assert.equal(store.shifted("later"), null, "no day after today");
    store.shift("earlier");
    await settle();
    assert.deepEqual(store.days(), { from: "2026-10-31", to: "2026-11-29" });
    store.shift("later");
    await settle();
    assert.deepEqual(store.days(), MONTH);
    assert.equal(store.shifted("later"), null);
    assert.equal(reports.length, 3);
  });

  it("stay as they are until Show, and keep ready-made dates ready-made", () => {
    const draft = openDatesDraft("days30", TODAY);
    assert.equal(draftDates(draft), "days30");
    assert.equal(draftDates(pickPreset("year", TODAY)), "year");
    const start = pickDay(draft, "2026-12-07");
    assert.equal(start.end, "to", "the end comes next");
    assert.deepEqual(draftDates(pickDay(start, "2026-12-11")), {
      from: "2026-12-07",
      to: "2026-12-11",
    });
    assert.deepEqual(
      draftDates(pickDay(start, "2026-12-01")),
      { from: "2026-12-01", to: "2026-12-01" },
      "the ends never cross",
    );
    assert.equal(pickEnd(draft, "to").month, "2026-12-01");
  });

  it("offer no day to come, and none before the records start", () => {
    const at = { today: TODAY, recorded: "2026-12-03", movedBefore: [] };
    const draft = { ...openDatesDraft("days30", TODAY), month: "2026-12-01" };
    const weeks = calendarWeeks(draft, at);
    assert.equal(weeks[0]?.[0], null, "1 Dec is a Tuesday");
    const day = (number: string) =>
      weeks.flat().find((each) => each?.number === number);
    assert.equal(day("2")?.off, "no_record");
    assert.match(day("2")?.spoken ?? "", /no record/);
    assert.equal(day("3")?.off, null);
    assert.equal(day("29")?.mark, "to");
    assert.equal(day("30")?.off, "later");
    assert.equal(monthStep("2026-12-01", "next", at), null);
    assert.equal(monthStep("2026-12-01", "previous", at), null);
    assert.equal(
      monthStep("2026-12-01", "previous", {
        today: TODAY,
        recorded: null,
        movedBefore: [],
      }),
      "2026-11-01",
    );
  });
});

describe("a late answer never replaces a newer choice", () => {
  it("Earlier, then This year before the answer comes", async () => {
    const slow = later<ReturnType<typeof ok<ReturnType<typeof sent>>>>();
    const { store, reports } = await opened({
      report: (query, ask) =>
        ask === 2 ? slow.answer : ok(sent(reportOf(asked(query)))),
    });
    store.shift("earlier");
    store.choose({ dates: "year" });
    await settle();
    assert.equal(reports[1]?.signal.aborted, true);
    slow.come(ok(sent(reportOf({ from: "2026-10-31", to: "2026-11-29" }))));
    await settle();
    assert.equal(store.answer()?.read.report?.from, "2026-01-01");
    assert.equal(store.current(), true);
  });

  for (const [name, change] of [
    ["typed dates", { dates: { from: "2026-12-07", to: "2026-12-11" } }],
    ["filters", { filters: { ...NO_WORK_FILTERS, asset: jobId(1) } }],
  ] as const)
    it(`${name}, chosen while another answer is on its way`, async () => {
      const slow = later<ReturnType<typeof down & never>>();
      const { store } = await opened({
        report: (query, ask) =>
          ask === 2 ? slow.answer : ok(sent(reportOf(asked(query)))),
      });
      store.shift("earlier");
      store.choose(change);
      await settle();
      const shown = store.answer();
      slow.come(down as never);
      await settle();
      assert.equal(store.answer(), shown);
      assert.equal(store.status(), "idle", "nor does its failure");
      assert.equal(store.current(), true);
    });

  for (const [name, end] of [
    ["leaving the page", "leave"],
    ["signing out, or another site", "close"],
  ] as const)
    it(name, async () => {
      const files = new Map<string, string>();
      const slow = later<ReturnType<typeof ok<ReturnType<typeof sent>>>>();
      const { store, lists } = await opened(
        { report: () => slow.answer },
        cacheFor("s1", "p1", files),
      );
      store[end]();
      slow.come(ok(sent(reportOf(MONTH))));
      await settle();
      assert.equal(store.answer(), null);
      assert.equal(files.size, 0, "nothing is kept of it");
      assert.equal(lists.length, 0);
    });

  it("a list, once another kind or another row is open", async () => {
    const slow = later<ReturnType<typeof ok<ReturnType<typeof movesOf>>>>();
    const { store } = await opened({
      moves: (query, ask) => (ask === 1 ? slow.answer : ok(movesOf(query))),
    });
    store.openJobs({ row: null, kind: null }, drawnBy(store));
    store.chooseKind("finished", drawnBy(store));
    await settle();
    slow.come(ok(movesOf("", 90)));
    await settle();
    assert.equal(store.jobs()?.list?.total, 1);
  });
});

describe("what the phone keeps", () => {
  it("opens offline on the last report, with its own dates and time", async () => {
    const files = new Map<string, string>();
    const first = await opened({}, cacheFor("s1", "p1", files));
    first.store.choose({ dates: "year" });
    await settle();
    const { store, reports } = phoneWork({}, cacheFor("s1", "p1", files));
    assert.equal(store.choice().dates, "year");
    assert.equal(store.current(), true);
    assert.equal(store.answer()?.savedAt, Date.parse(AS_OF));
    store.shift("earlier");
    await settle();
    assert.equal(store.current(), false, "the saved dates aren't these");
    assert.equal(reports.length, 0, "nothing is asked with no connection");
  });

  it("is one person's at one site, and goes at sign-out", async () => {
    const files = new Map<string, string>();
    await opened({}, cacheFor("s1", "p1", files));
    assert.equal(
      phoneWork({}, cacheFor("s2", "p1", files)).store.answer(),
      null,
    );
    assert.equal(
      phoneWork({}, cacheFor("s1", "p2", files)).store.answer(),
      null,
    );
    assert.ok(phoneWork({}, cacheFor("s1", "p1", files)).store.answer());
    cacheFor("s1", "p1", files).forget();
    assert.equal(
      phoneWork({}, cacheFor("s1", "p1", files)).store.answer(),
      null,
    );
  });

  it("goes when Hum refuses the person the report", async () => {
    const files = new Map<string, string>();
    await opened({}, cacheFor("s1", "p1", files));
    const { store } = await opened(
      { report: () => refused("access_ended") },
      cacheFor("s1", "p1", files),
    );
    assert.equal(store.status(), "gone");
    assert.equal(store.answer(), null);
    assert.equal(files.size, 0);
  });

  it("isn't shown to someone signed out", async () => {
    const { store, lost } = await opened({
      report: () => refused("session_ended"),
    });
    assert.deepEqual(lost, ["session_ended"]);
    assert.equal(store.answer(), null);
  });

  it("keeps the old figures while others load, and after they fail", async () => {
    const { store } = await opened({
      report: (query, ask) =>
        ask === 2 ? down : ok(sent(reportOf(asked(query)))),
    });
    store.shift("earlier");
    assert.equal(store.status(), "loading");
    assert.ok(store.answer());
    await settle();
    assert.equal(store.status(), "failed");
    assert.equal(store.answer()?.read.report?.from, MONTH.from);
    store.reload();
    await settle();
    assert.equal(store.status(), "idle");
    assert.equal(store.current(), true);
  });
});

describe("the jobs behind a figure", () => {
  it("come a page at a time", async () => {
    const { store, lists } = await opened({
      moves: (query) => ok(movesOf(query, 230)),
    });
    store.openJobs({ row: null, kind: null }, drawnBy(store));
    await settle();
    assert.equal(store.jobs()?.list?.rows.length, 100);
    store.moreJobs(drawnBy(store));
    store.moreJobs(drawnBy(store));
    await settle();
    assert.equal(store.jobs()?.list?.rows.length, 200, "one page a press");
    store.moreJobs(drawnBy(store));
    await settle();
    const list = store.jobs()?.list;
    assert.equal(list?.rows.length, 230);
    assert.equal(list?.cursor, null);
    assert.equal(new Set(list?.rows.map(({ id }) => id)).size, 230);
    assert.equal(lists.length, 3);
  });

  it("keep the pages that came when the next one fails", async () => {
    const { store } = await opened({
      moves: (query, ask) => (ask === 2 ? down : ok(movesOf(query, 150))),
    });
    store.openJobs({ row: null, kind: null }, drawnBy(store));
    await settle();
    store.moreJobs(drawnBy(store));
    await settle();
    assert.equal(store.jobs()?.notice, "failed");
    assert.equal(store.jobs()?.list?.rows.length, 100);
    store.retryJobs();
    await settle();
    assert.equal(store.jobs()?.notice, null);
    assert.equal(store.jobs()?.list?.rows.length, 150);
  });

  it("keep their rows and offer a refresh when work changed", async () => {
    const { store, reports } = await opened({
      moves: (query, ask) =>
        ask === 2 ? refused("records_changed") : ok(movesOf(query, 150)),
    });
    store.openJobs({ row: null, kind: null }, drawnBy(store));
    await settle();
    store.moreJobs(drawnBy(store));
    await settle();
    assert.equal(store.jobs()?.notice, "changed");
    assert.equal(store.jobs()?.list?.rows.length, 100);
    store.refreshJobs();
    await settle();
    assert.equal(store.jobs()?.notice, null);
    assert.equal(reports.length, 2, "the figures are read again too");
  });

  it("stop asking when the figures change every time", async () => {
    let from = 0;
    const minute = (n: number) =>
      new Date(Date.parse(AS_OF) + n * 60_000).toISOString();
    const { store, reports, lists } = await opened({
      report: (query, ask) =>
        ok(sent(reportOf(asked(query), { asOf: minute(ask) }))),
      moves: (query, ask) =>
        from && ask > from
          ? refused("figures_changed")
          : ok(movesOf(query, 150)),
    });
    store.openJobs({ row: null, kind: null }, drawnBy(store));
    await settle();
    from = lists.length;
    store.moreJobs(drawnBy(store));
    for (let n = 0; n < 5; n += 1) await settle();
    assert.equal(reports.length, 2, "read again by itself once");
    assert.equal(lists.length, from + 2);
    assert.equal(store.jobs()?.notice, "changed");
    assert.equal(store.jobs()?.busy, false);
    assert.equal(store.jobs()?.list?.rows.length, 100, "the rows stay");
    from = 0;
    store.refreshJobs();
    await settle();
    assert.equal(store.jobs()?.notice, null);
  });

  describe("Try again reads what failed", () => {
    /** Each request since the last look: a page of moves by its cursor. */
    const requests = ({ reports, lists }: ReturnType<typeof phoneWork>) => {
      const asks = [
        ...reports.map(() => "report"),
        ...lists.map(
          ({ query }) =>
            `moves ${new URLSearchParams(query).get("cursor") ?? "first"}`,
        ),
      ];
      reports.length = 0;
      lists.length = 0;
      return asks;
    };
    for (const [what, size, failing, asks] of [
      ["the refresh, with no more to come", 3, "moves", ["moves first"]],
      ["the refresh, with more to come", 150, "moves", ["moves first"]],
      ["Show more", 150, "more", ["moves 100"]],
      ["the report", 3, "report", ["report", "moves first"]],
      [
        "the report, with more to come",
        150,
        "report",
        ["report", "moves first"],
      ],
    ] as const)
      it(what, async () => {
        let broken = false;
        const phone = await opened({
          report: (query) =>
            broken && failing === "report"
              ? down
              : ok(sent(reportOf(asked(query)))),
          moves: (query) => (broken ? down : ok(movesOf(query, size))),
        });
        const { store } = phone;
        store.openJobs({ row: null, kind: null }, drawnBy(store));
        await settle();
        broken = true;
        if (failing === "more") store.moreJobs(drawnBy(store));
        else store.refreshJobs();
        await settle();
        assert.equal(store.jobs()?.notice, "failed");
        requests(phone);
        broken = false;
        store.retryJobs();
        assert.equal(store.jobs()?.notice, "failed", "it stays meanwhile");
        assert.equal(store.jobs()?.busy, true);
        await settle();
        assert.deepEqual(requests(phone), asks);
        assert.equal(store.jobs()?.notice, null);
        assert.equal(store.status(), "idle");
      });

    it("is over when it asks nothing, or loses its connection", async () => {
      for (const [how, retried] of [
        ["asks nothing", false],
        ["goes offline", true],
      ] as const) {
        let broken = false;
        const held = later<void>();
        const { store } = await opened({
          moves: async (query, ask) => {
            if (ask > 2) await held.answer;
            return broken ? down : ok(movesOf(query, 150));
          },
        });
        store.openJobs({ row: null, kind: null }, drawnBy(store));
        await settle();
        broken = true;
        store.moreJobs(drawnBy(store));
        await settle();
        if (retried) store.retryJobs();
        store.follow(false);
        if (!retried) store.retryJobs();
        broken = false;
        store.follow(true);
        await settle();
        // This read is Hum's own, so nothing of the retry is left on it.
        assert.equal(store.jobs()?.busy, true, how);
        assert.equal(store.jobs()?.notice, null, how);
        held.come();
        await settle();
      }
    });
  });

  it("stay with Try again while it reads, and count each failure", async () => {
    const waits = [later<void>(), later<void>()];
    const { store } = await opened({
      moves: async (query, ask) => {
        if (ask === 1) return down;
        await waits[ask - 2]?.answer;
        return ask === 2 ? down : ok(movesOf(query, 3));
      },
    });
    store.openJobs({ row: null, kind: null }, drawnBy(store));
    await settle();
    assert.equal(store.jobs()?.failures, 1);
    store.retryJobs();
    await settle();
    assert.deepEqual(
      [store.jobs()?.notice, store.jobs()?.busy],
      ["failed", true],
    );
    waits[0]?.come();
    await settle();
    assert.deepEqual(
      [store.jobs()?.notice, store.jobs()?.busy, store.jobs()?.failures],
      ["failed", false, 2],
    );
    store.retryJobs();
    waits[1]?.come();
    await settle();
    assert.equal(store.jobs()?.notice, null);
  });

  it("never show under other dates than they were read for", async () => {
    let asOf = AS_OF;
    const held = later<void>();
    const { store } = await opened({
      report: (query) => {
        const read = reportOf(asked(query), { asOf });
        // Past midnight the same choice is for other days.
        if (asOf !== AS_OF && read.report) read.report.from = "2026-12-01";
        return ok(sent(read));
      },
      moves: async (query, ask) => {
        if (ask > 1) await held.answer;
        return ok(movesOf(query, 3));
      },
    });
    store.openJobs({ row: null, kind: null }, drawnBy(store));
    await settle();
    assert.equal(store.jobs()?.list?.rows.length, 3);
    asOf = "2026-12-29T13:20:00.000Z";
    store.reload();
    await settle();
    assert.equal(store.jobs()?.list, null);
    assert.equal(store.jobs()?.totals, null);
    held.come();
    await settle();
    assert.equal(store.jobs()?.list?.rows.length, 3);
  });

  it("go at once when Hum refuses them, before the figures are read", async () => {
    const held = later<void>();
    const { store, reports } = await opened({
      report: async (query, ask) => {
        if (ask > 1) await held.answer;
        return ask > 1 ? down : ok(sent(reportOf(asked(query))));
      },
      moves: (query, ask) =>
        ask === 2 ? refused("access_ended") : ok(movesOf(query, 150)),
    });
    store.openJobs({ row: null, kind: null }, drawnBy(store));
    await settle();
    store.moreJobs(drawnBy(store));
    await settle();
    assert.equal(reports.length, 2, "Hum is asked again");
    assert.equal(store.jobs()?.list, null);
    assert.equal(store.jobs()?.totals, null);
    held.come();
    await settle();
    assert.equal(store.jobs()?.list, null, "nor do they come back");
  });

  it("mark the row they came from until the dates change", async () => {
    const { store } = await opened();
    store.openJobs(
      { row: { from: "2026-12-28", to: TODAY }, kind: null },
      drawnBy(store),
    );
    store.closeJobs();
    assert.equal(store.row()?.from, "2026-12-28");
    store.shift("earlier");
    assert.equal(store.row(), null);
  });
});

describe("back from a job", () => {
  const ROW = {
    row: { from: "2026-12-21", to: "2026-12-27" },
    kind: null,
  } as const;
  const LATER = "2026-12-29T13:20:00.000Z";
  const keyOf = (n: number) => `${jobId(n)}:0`;
  type Moves = (query: string) => ReturnType<typeof movesOf>;
  /** Row 100 is opened, and Hum answers `then` once it is closed. */
  const returned = async (then: Moves, asOf = LATER, had = 150) => {
    let away = false;
    const phone = await opened({
      report: (query) =>
        ok(sent(reportOf(asked(query), away ? { asOf } : undefined))),
      moves: (query) => ok(away ? then(query) : movesOf(query, had)),
    });
    const { store } = phone;
    store.openJobs(ROW, drawnBy(store));
    await settle();
    store.leaveFor(keyOf(99));
    store.follow(false);
    away = true;
    phone.lists.length = 0;
    return phone;
  };
  const rows = ({ store }: Awaited<ReturnType<typeof returned>>) =>
    store.jobs()?.list?.rows.map(({ id, index }) => `${id}:${index}`) ?? [];

  for (const newer of [0, 1, 99, 100, 110, 350])
    it(`finds the row under ${newer} newer moves, across the pages`, async () => {
      const phone = await returned((query) =>
        movesOf(query, 150 + newer, newer),
      );
      phone.store.follow(true);
      await settle();
      assert.equal(rows(phone).indexOf(keyOf(99)), 99 + newer);
      assert.equal(phone.store.jobs()?.back, keyOf(99));
      assert.equal(
        phone.lists.length,
        Math.ceil((100 + newer) / 100),
        "no page after the one it is on",
      );
    });

  it("shows nothing of it when access ends partway", async () => {
    let away = false;
    const { store, lists } = await opened({
      report: (query) =>
        away && lists.length > 1
          ? refused("access_ended")
          : ok(
              sent(reportOf(asked(query), away ? { asOf: LATER } : undefined)),
            ),
      moves: (query) =>
        away && query.includes("cursor")
          ? refused("access_ended")
          : ok(movesOf(query, away ? 260 : 150, away ? 110 : 0)),
    });
    store.openJobs(ROW, drawnBy(store));
    await settle();
    store.leaveFor(keyOf(99));
    store.follow(false);
    away = true;
    store.follow(true);
    await settle();
    assert.equal(store.status(), "gone");
    assert.equal(store.jobs()?.list ?? null, null);
    const asks = lists.length;
    await settle();
    assert.equal(lists.length, asks, "the search is over");
  });

  it("stops where a row that has gone would sort, at the next one", async () => {
    const phone = await returned(
      (query) => {
        const page = movesOf(query, 560, 110);
        const moves = page.moves.filter(({ id }) => id !== jobId(99));
        return { ...page, moves };
      },
      LATER,
      450,
    );
    phone.store.follow(true);
    await settle();
    assert.equal(rows(phone).includes(keyOf(99)), false, "the old row went");
    assert.equal(phone.store.jobs()?.back, keyOf(100));
    assert.ok(phone.lists.length < 6, "without reading to the end");
  });

  it("ends at the last page, on the last row left", async () => {
    const phone = await returned((query) => ({
      ...movesOf(query, 150),
      moves: movesOf(query, 150).moves.slice(0, 40),
      next_cursor: null,
    }));
    phone.store.follow(true);
    await settle();
    assert.equal(rows(phone).length, 40);
    assert.equal(phone.store.jobs()?.back, keyOf(39));
    const none = await returned((query) => movesOf(query, 0));
    none.store.follow(true);
    await settle();
    assert.deepEqual([rows(none), none.store.jobs()?.back], [[], null]);
  });

  it("ends when a page brings no new cursor", async () => {
    const phone = await returned((query) => ({
      ...movesOf("from=2026-12-21&to=2026-12-27", 300, 200),
      next_cursor: "100",
      total: query.length,
    }));
    phone.store.follow(true);
    await settle();
    assert.equal(phone.lists.length, 2);
    assert.equal(phone.store.jobs()?.busy, false);
  });

  it("stops when another list is chosen, or the page is left", async () => {
    for (const stop of ["kind", "dates", "leave", "covered"] as const) {
      const held = later<ReturnType<typeof ok<ReturnType<typeof movesOf>>>>();
      let away = false;
      const { store, lists } = await opened({
        report: (query) =>
          ok(sent(reportOf(asked(query), away ? { asOf: LATER } : undefined))),
        moves: (query) =>
          !away
            ? ok(movesOf(query, 150))
            : query.includes("cursor")
              ? held.answer
              : ok(movesOf(query, 260, 110)),
      });
      store.openJobs(ROW, drawnBy(store));
      await settle();
      store.leaveFor(keyOf(99));
      store.follow(false);
      away = true;
      store.follow(true);
      await settle();
      const search = lists.at(-1);
      assert.match(search?.query ?? "", /cursor=100/, "it was looking");
      if (stop === "kind") store.chooseKind("finished", drawnBy(store));
      if (stop === "dates") store.shift("earlier");
      if (stop === "leave") store.leave();
      if (stop === "covered") store.follow(false);
      assert.equal(search?.signal.aborted, true, stop);
      const asks = lists.length;
      held.come(ok(movesOf(search?.query ?? "", 260, 110)));
      await settle();
      assert.ok(
        !lists.slice(asks).some(({ query }) => query.includes("cursor=200")),
        `${stop}: no more pages`,
      );
      if (stop === "kind") assert.equal(store.jobs()?.back, null);
    }
  });

  it("comes back every time, for the same job and for another", async () => {
    let newer = 0;
    const { store } = await opened({
      report: (query) =>
        ok(sent(reportOf(asked(query), newer ? { asOf: LATER } : undefined))),
      moves: (query) => ok(movesOf(query, 150 + newer, newer)),
    });
    store.openJobs(ROW, drawnBy(store));
    await settle();
    for (const row of [99, 99, 42, 99, 7]) {
      store.leaveFor(keyOf(row));
      store.follow(false);
      newer += 60;
      store.follow(true);
      await settle();
      const at = store
        .jobs()
        ?.list?.rows.findIndex(({ id }) => id === jobId(row));
      assert.deepEqual([store.jobs()?.back, at], [keyOf(row), row + newer]);
    }
  });

  it("comes back where the dates asked for end after today", async () => {
    const ahead = { from: "2026-11-30", to: "2027-01-08" };
    let newer = 0;
    const phone = phoneWork({
      // Hum answers for the days there have been.
      report: () =>
        ok(sent(reportOf(MONTH, newer ? { asOf: LATER } : undefined))),
      moves: (query) => ok(movesOf(query, 150 + newer, newer)),
    });
    const { store } = phone;
    store.follow(true);
    store.choose({ dates: ahead });
    await settle();
    assert.equal(store.answer()?.read.report?.to, TODAY, "cut to today");
    store.openJobs(ROW, drawnBy(store));
    await settle();
    for (const _ of [1, 2, 3]) {
      store.leaveFor(keyOf(99));
      store.follow(false);
      newer += 60;
      store.follow(true);
      await settle();
      assert.deepEqual(store.choice().dates, ahead, "as they were asked");
      const { back, list } = store.jobs() ?? {};
      assert.equal(back, keyOf(99));
      assert.equal(
        list?.rows.findIndex(({ id }) => id === jobId(99)),
        99 + newer,
      );
    }
  });

  it("keeps every row there was when nothing changed", async () => {
    const phone = await returned((query) => movesOf(query, 150), AS_OF);
    phone.store.follow(true);
    await settle();
    assert.equal(phone.store.jobs()?.back, keyOf(99));
    assert.equal(rows(phone)[99], keyOf(99));
  });
});

describe("before the records start", () => {
  const early = dated(MONTH, { recorded: "2026-12-20" });
  const none = dated(
    { from: "2026-11-01", to: "2026-11-10" },
    {
      recorded: "2026-12-20",
    },
  );

  it("a row says so in its text and its name, never 0 or No moves", () => {
    const row = periodRows(early.report, early.at).at(-1);
    assert.ok(row);
    for (const words of [row.split, row.figure, row.end, row.spoken]) {
      assert.match(words, /No record|Not known/);
      assert.doesNotMatch(words, /\b0\b|No moves/);
    }
    assert.equal(row.known, false);
  });

  it("the sum, its names and the chart's words say Not known", () => {
    const [start] = sumRows(early.report, early.at);
    assert.equal(start?.figure, "Not known");
    assert.match(start?.spoken ?? "", /Not known/);
    assert.match(chartText(early.report, early.at), /Not known/);
    assert.match(chartText(early.report, early.at), /No record, /);
    assert.doesNotMatch(chartText(none.report, none.at), /\b0\b/);
  });

  it("the chart draws no mark for it", () => {
    const plot = workPlot({
      read: none.read,
      report: none.report,
      row: null,
      width: 360,
      scale: 1,
      large: false,
      today: TODAY,
    });
    assert.deepEqual([plot.line, plot.came, plot.went], ["", "", ""]);
    assert.equal(plot.last, null);
    assert.deepEqual(plot.readings, []);
    assert.equal(plot.gap?.text, "No record");
  });

  it("the jobs' kinds stay, and say Not known", () => {
    const row = early.report.series.sizes.at(-1)?.buckets[0] ?? null;
    assert.equal(row?.new, null);
    assert.deepEqual(
      kindChoices(early.report, row, null, null).map(({ figure }) => figure),
      [null, "Not known", "Not known", "Not known", "Not known"],
    );
  });

  it("counts as the board does from the first recorded day, and no earlier", () => {
    const { report, at } = dated(MONTH, { recorded: "2026-12-03" });
    const { figures } = report;
    assert.equal(figures.opening, null);
    assert.equal(figures.returned, 2);
    const sum = sumRows(report, at).map(({ figure }) => figure);
    assert.deepEqual(sum, ["Not known", "45", "2", "33", "1", "28"]);
    assert.equal(
      workNote(report, at),
      "Opening balance isn’t known before Thu 3 Dec. Moves are counted from then: 81 moves by 55 jobs, 33 finishes by 32 jobs.",
    );
    assert.equal(
      workWhy(report, at)
        ?.map(({ text }) => text)
        .join(""),
      "Since Thu 3 Dec, 47 came in and 34 went out",
    );
    const rows = periodRows(report, at);
    assert.deepEqual(
      rows
        .filter(({ spoken }) => /known|No record/.test(spoken))
        .map(({ period, split, figure }) => [period, split, figure]),
      [
        [
          "3 to 6 Dec, from first record",
          "6 new, 6 finished, returned not known, cancelled not known",
          "15",
        ],
      ],
    );
  });

  it("one kind Hum can't count is named beside those it can", () => {
    const row = early.report.series.sizes.at(-1)?.buckets.at(-1);
    assert.ok(row);
    const words = splitText({ ...row, returned: null });
    assert.match(words, /new/);
    assert.match(words, /not known/);
    assert.equal(
      splitText({ ...row, new: 0, returned: 0, finished: 0, cancelled: 0 }),
      "No moves",
    );
  });
});

describe("the words on the chart", () => {
  const DIGIT = 8;
  const drawn = (
    { read, report }: ReturnType<typeof dated>,
    { width = 360, scale = 1, today = TODAY } = {},
  ) => {
    const plot = workPlot({
      read,
      report,
      row: null,
      width,
      scale,
      large: scale > 1.4,
      today,
    });
    const spots = [...plot.line.matchAll(/([ML])([\d.]+) ([\d.]+)/g)].map(
      ([, step, x, y]) => ({ step, x: Number(x), y: Number(y) }),
    );
    const room = (
      word: { text: string; left?: number; right?: number; top: number },
      letter: number,
      tall: number,
    ) => {
      const wide = word.text.length * letter * scale;
      const left = word.left ?? width - (word.right ?? 0) - wide;
      return { left, right: left + wide, top: word.top, foot: word.top + tall };
    };
    /** Whether the line, walked a quarter of a pixel at a time, enters it. */
    const onLine = (box: ReturnType<typeof room>) =>
      spots.some((to, n) => {
        const from = spots[n - 1];
        if (!from || to.step === "M") return false;
        const steps = Math.ceil((to.x - from.x) * 4) + 1;
        return Array.from({ length: steps + 1 }, (_, i) => i / steps).some(
          (part) => {
            const x = from.x + (to.x - from.x) * part;
            const y = from.y + (to.y - from.y) * part;
            return x > box.left && x < box.right && y > box.top && y < box.foot;
          },
        );
      });
    const figures = plot.readings.map((each) => room(each, DIGIT, 18 * scale));
    return { plot, spots, room, onLine, figures };
  };
  const sizes = [
    { width: 286, scale: 1 },
    { width: 326, scale: 1 },
    { width: 286, scale: 2 },
    { width: 378, scale: 2 },
  ];
  const choices = {
    "30 days": dated(MONTH),
    "this week": dated({ from: "2026-12-28", to: TODAY }),
    "a week that ended": dated({ from: "2026-12-14", to: "2026-12-20" }),
    "12 weeks": dated({ from: "2026-10-07", to: TODAY }),
    "a year": dated({ from: "2026-01-01", to: TODAY }),
    "an unknown opening": dated(MONTH, { recorded: "2026-12-03" }),
    "most of it unknown": dated(MONTH, { recorded: "2026-12-24" }),
  };
  for (const [name, choice] of Object.entries(choices))
    it(`print no word over the line: ${name}`, () => {
      for (const size of sizes) {
        const { plot, room, onLine, figures } = drawn(choice, size);
        for (const box of figures) assert.equal(onLine(box), false);
        if (plot.gap)
          assert.equal(onLine(room(plot.gap, 6.5, 17 * size.scale)), false);
        // The keys have rows of their own, clear of the plot and the bars.
        const tall = 18 * size.scale;
        const tallest = Math.min(...plot.guides);
        assert.ok(plot.keys.unfinished + tall <= tallest);
        assert.ok(plot.keys.came >= plot.zero);
        assert.ok(plot.keys.came + tall <= plot.middle - 36);
        assert.ok(plot.keys.went >= plot.middle + 36);
        const under = Math.min(...plot.labels.map(({ top }) => top));
        assert.ok(plot.keys.went + tall <= under);
      }
    });

  it("keep both ends where the board does, and move one off the line", () => {
    const texts = (choice: ReturnType<typeof dated>) =>
      drawn(choice).plot.readings.map(({ text }) => text);
    assert.deepEqual(texts(dated(MONTH)), ["18", "28"]);
    const steep = dated(MONTH);
    steep.report.series.opening = 2;
    assert.deepEqual(texts(steep), ["2", "28"]);
    const { figures, onLine } = drawn(steep);
    for (const box of figures) assert.equal(onLine(box), false);
  });

  it("put a figure under the line where it has no room above", () => {
    const falling = dated({ from: "2026-12-14", to: "2026-12-20" });
    const { series, figures } = falling.report;
    figures.opening = series.opening = 40;
    const closes = [40, 40, 40, 40, 40, 32, 16];
    for (const { size, buckets } of series.sizes)
      buckets.forEach((bucket, n) => {
        bucket.closing = (size === "day" ? closes[n] : closes.at(-1)) ?? 16;
      });
    figures.closing = 16;
    for (const size of sizes.slice(0, 2)) {
      const { plot, spots, figures: boxes, onLine } = drawn(falling, size);
      const ended = plot.readings.findIndex(({ text }) => text === "16");
      const [end, last] = [boxes[ended], spots.at(-1)];
      assert.ok(end && last, "it is there");
      assert.ok(end.top > last.y, "under its end of the line");
      assert.ok(end.foot <= plot.zero && !onLine(end));
      assert.ok(end.right <= last.x && end.left >= (spots[0]?.x ?? 0));
    }
  });

  it("each keep one name while the dates and filters change", () => {
    for (const size of sizes)
      for (const choice of Object.values(choices)) {
        const { plot } = drawn(choice, size);
        const axis = [...plot.scale, ...plot.labels];
        if (plot.gap) axis.push(plot.gap);
        for (const words of [axis, plot.readings]) {
          const ids = words.map(({ id }) => id);
          assert.equal(new Set(ids).size, ids.length, ids.join());
        }
      }
  });

  it("keep both figures on a narrow phone at the largest text", () => {
    for (const [name, choice] of Object.entries(choices)) {
      const { plot, figures, onLine } = drawn(choice, { width: 286, scale: 2 });
      const { opening, closing } = choice.report.figures;
      assert.deepEqual(
        plot.readings.map(({ text }) => text),
        [opening, closing].filter((each) => each !== null).map(String),
        name,
      );
      for (const box of figures) assert.equal(onLine(box), false, name);
    }
  });

  it("always end on the last date, with every other clear of it", () => {
    for (const [name, choice] of Object.entries(choices))
      for (const size of [...sizes, { width: 262, scale: 2 }]) {
        const { plot, room } = drawn(choice, size);
        const boxes = plot.labels.map((each) => ({
          ...room(each, 7.2, 17 * size.scale),
          ...each,
        }));
        const at = `${name} ${size.width} ×${size.scale}`;
        const last = boxes.at(-1);
        assert.equal(last?.id, "last", at);
        boxes.reduce((before, each) => {
          const from = size.width - (each.right ?? 0);
          const left = each.left ?? from - each.text.length * 7.2 * size.scale;
          const end =
            (before.left ?? 0) + before.text.length * 7.2 * size.scale;
          assert.ok(end < left, `${at}: ${before.text} | ${each.text}`);
          return each;
        });
      }
  });

  for (const [zone, day] of [
    ["America/Chicago", TODAY],
    ["Pacific/Auckland", TODAY],
  ] as const)
    for (const clock of ["00:05", "01:00", "03:59", "12:00"])
      it(`never swap sides today at ${clock} in ${zone}`, () => {
        const [hours = 0, minutes = 0] = clock.split(":").map(Number);
        const asOf = new Date(
          Date.parse(siteDayBoundary(day, zone)) +
            (hours * 60 + minutes) * 60_000,
        ).toISOString();
        for (const [opening, closing] of [
          [29, 34],
          [34, 29],
        ] as const)
          for (const size of sizes) {
            const today = dated({ from: day, to: day }, { asOf });
            today.read.time_zone = zone;
            const { series, figures } = today.report;
            figures.opening = series.opening = opening;
            figures.closing = closing;
            for (const { buckets } of series.sizes)
              for (const bucket of buckets) bucket.closing = closing;
            const { plot, spots, figures: boxes } = drawn(today, size);
            const [begun] = spots;
            const now = spots.at(-1);
            assert.ok(begun && now);
            plot.readings.forEach(({ text }, n) => {
              const box = boxes[n];
              assert.ok(box && box.left >= begun.x && box.right <= now.x + 0.1);
              assert.ok([opening, closing].map(String).includes(text));
            });
            if (plot.readings.length === 2) {
              assert.deepEqual(
                plot.readings.map(({ text }) => text),
                [String(opening), String(closing)],
              );
              assert.ok((boxes[0]?.right ?? 0) < (boxes[1]?.left ?? 0));
            }
            if (clock === "00:05") assert.equal(plot.readings.length, 0);
            if (clock === "12:00" && size.width === 326)
              assert.equal(plot.readings.length, 2);
          }
      });
});

describe("quiet days", () => {
  const plotOf = (read: ReturnType<typeof dated>) =>
    workPlot({
      read: read.read,
      report: read.report,
      row: null,
      width: 360,
      scale: 1,
      large: false,
      today: TODAY,
    });
  for (const [size, dates] of [
    ["day", MONTH],
    ["month", { from: "2026-01-01", to: "2026-11-30" }],
  ] as const)
    it(`change nothing beside ${size} bars`, () => {
      const plain = dated(dates);
      const [busy] = dated({ from: "2025-12-25", to: "2025-12-25" }).report
        .series.sizes;
      const crowd = (busy?.buckets ?? []).map((each) => ({
        ...each,
        new: 900,
        closing: 9_000,
      }));
      const report = {
        ...plain.report,
        series: {
          ...plain.report.series,
          quiet: { opening: 9_000, before: crowd, after: crowd },
        },
      };
      const quiet = { ...plain, report };
      assert.deepEqual(plotOf(quiet), plotOf(plain));
      assert.deepEqual(
        sumRows(report, plain.at),
        sumRows(plain.report, plain.at),
      );
      assert.deepEqual(
        periodRows(report, plain.at),
        periodRows(plain.report, plain.at),
      );
      assert.equal(
        chartText(report, plain.at),
        chartText(plain.report, plain.at),
      );
    });

  it("leave Earlier and Later as they are on month bars", async () => {
    const { store } = await opened();
    store.choose({ dates: { from: "2026-01-01", to: "2026-11-30" } });
    await settle();
    store.shift("earlier");
    await settle();
    assert.deepEqual(store.days(), { from: "2025-02-01", to: "2025-12-31" });
    assert.equal(store.current(), true);
    store.shift("later");
    await settle();
    assert.deepEqual(store.days(), { from: "2026-01-01", to: "2026-11-30" });
  });
});

describe("Right now", () => {
  const site = {
    placesUnder: (id: string) => new Set([id, `${id}-below`]),
    nameOf: (field: string, id: string) =>
      field === "asset" && id === "a1" ? "Case Sealer CS-3" : null,
  };
  const job = (id: string, over: object = {}) => ({
    id,
    code: id,
    title: id,
    status: "in_progress",
    finish_by: "2026-12-28T10:00:00Z",
    asset_id: "a1",
    location_id: null,
    priority: 2,
    lead_id: null,
    assignee_ids: [],
    crew_id: null,
    readiness: [],
    unplanned: false,
    ...over,
  });
  const listed = (orders: object[], target: ReturnType<typeof nowTarget>) => {
    assert.equal(target?.screen, "work");
    return workListOf(
      {
        orders,
        assets: [
          { id: "a1", name: "Case Sealer CS-3", location_id: "line-below" },
          { id: "a2", name: "Palletizer 1", location_id: "other" },
        ],
        places: [],
        holds: [],
        schedule: { shifts: [], crews: [], people: [] },
        timeZone: ZONE,
        personId: "me",
        guest: false,
      } as unknown as Parameters<typeof workListOf>[0],
      target.choice,
      Date.parse(AS_OF),
    ).rows.map(({ id }) => id);
  };
  const orders = [
    job("late here"),
    job("late elsewhere", { asset_id: "a2" }),
    job("due tomorrow", { finish_by: "2026-12-30T10:00:00Z" }),
    job("finished late", { status: "complete" }),
    job("on hold", {
      status: "on_hold",
      finish_by: "2026-12-30T10:00:00Z",
      asset_id: "a2",
    }),
  ];

  it("late opens only the overdue jobs the filters keep", () => {
    const filters = { ...NO_WORK_FILTERS, asset: "a1" };
    const target = nowTarget("overdue", filters, AS_OF, site);
    assert.deepEqual(listed(orders, target), ["late here"]);
    assert.equal(target?.screen, "work");
  });

  it("names each thing that narrows the list, and takes it away alone", () => {
    const filters = { ...NO_WORK_FILTERS, asset: "a1" };
    const target = nowTarget("overdue", filters, AS_OF, site);
    assert.equal(target.screen, "work");
    const show = (choice: ListChoice) => ({
      labels: activeFilters(choice).map(({ label }) => label),
      rows: listed(orders, { screen: "work", choice }).toSorted(),
    });
    const without = (choice: ListChoice, key: string) => {
      const chip = activeFilters(choice).find((each) => each.key === key);
      assert.ok(chip);
      return chip.without;
    };
    assert.deepEqual(show(target.choice), {
      labels: ["Late", "Asset: Case Sealer CS-3"],
      rows: ["late here"],
    });
    const anyStatus = without(target.choice, "counted");
    assert.deepEqual(show(anyStatus), {
      labels: ["Asset: Case Sealer CS-3"],
      rows: ["due tomorrow", "finished late", "late here"],
    });
    assert.deepEqual(show(without(target.choice, "asset")), {
      labels: ["Late"],
      rows: ["late elsewhere", "late here"],
    });
    const everything = {
      labels: [],
      rows: orders.map(({ id }) => id).toSorted(),
    };
    assert.deepEqual(show(without(anyStatus, "asset")), everything);
    assert.deepEqual(show(withoutFilters(target.choice)), everything);
  });

  it("knows an asset from a location of the same name", () => {
    const name = "Line 3 · Filler";
    const target = nowTarget(
      "overdue",
      { ...NO_WORK_FILTERS, asset: "a1", location: "other" },
      AS_OF,
      { ...site, nameOf: () => name },
    );
    assert.equal(target.screen, "work");
    const chips = activeFilters(target.choice);
    assert.deepEqual(
      chips.map(({ key, label }) => [key, label]),
      [
        ["counted", "Late"],
        ["asset", `Asset: ${name}`],
        ["location", `Location: ${name}`],
      ],
    );
    const left = (key: string) => {
      const chip = chips.find((each) => each.key === key);
      assert.ok(chip);
      return {
        fields: chip.without.scope.map(({ field }) => field),
        rows: listed(orders, { screen: "work", choice: chip.without }),
      };
    };
    assert.deepEqual(left("asset"), {
      fields: ["location"],
      rows: ["late elsewhere"],
    });
    assert.deepEqual(left("location"), {
      fields: ["asset"],
      rows: ["late here"],
    });
  });

  it("keeps Clear for a carried filter left on its own", () => {
    for (const field of ["asset", "location", "assignee"] as const) {
      const target = nowTarget(
        "overdue",
        { ...NO_WORK_FILTERS, [field]: "a1" },
        AS_OF,
        site,
      );
      assert.equal(target.screen, "work");
      const alone = { ...target.choice, counted: null };
      // What the list's count and the filter sheet's Clear each wait for.
      assert.equal(isNarrowed(alone), true);
      assert.equal(activeFilters(alone).length, 1);
      assert.deepEqual(withoutFilters(alone), startingChoice);
    }
  });

  it("leaves no filter without a chip, held on this phone or not", () => {
    const target = nowTarget(
      "awaiting_sign_off",
      { asset: "gone", location: "line", priority: "1", assignee: "p9" },
      AS_OF,
      site,
    );
    assert.equal(target.screen, "work");
    assert.deepEqual(
      activeFilters(target.choice).map(({ label }) => label),
      [
        "Asset: Not known",
        "Location: Not known",
        "Priority: Not known",
        "Assigned to: Not known",
        "Complete",
      ],
    );
  });

  it("counts late by the time Hum counted, not the phone's", () => {
    const before = nowTarget(
      "overdue",
      NO_WORK_FILTERS,
      "2026-12-28T09:59:00Z",
      site,
    );
    assert.deepEqual(listed(orders, before), []);
    assert.deepEqual(
      listed(orders, nowTarget("overdue", NO_WORK_FILTERS, AS_OF, site)),
      ["late elsewhere", "late here"],
    );
  });

  it("each other count opens what it counts", () => {
    const of = (
      what: Parameters<typeof nowTarget>[0],
      filters = NO_WORK_FILTERS,
    ) => listed(orders, nowTarget(what, filters, AS_OF, site)).toSorted();
    assert.deepEqual(of("unfinished"), [
      "due tomorrow",
      "late elsewhere",
      "late here",
      "on hold",
    ]);
    assert.deepEqual(of("on_hold"), ["on hold"]);
    assert.deepEqual(of("awaiting_sign_off"), ["finished late"]);
    assert.deepEqual(
      of("awaiting_sign_off", { ...NO_WORK_FILTERS, asset: "a2" }),
      [],
    );
    assert.deepEqual(of("overdue", { ...NO_WORK_FILTERS, location: "line" }), [
      "late here",
    ]);
    assert.deepEqual(of("overdue", { ...NO_WORK_FILTERS, priority: "1" }), []);
  });

  it("carries the filters to the backlog, and opens the whole week", () => {
    const filters = { ...NO_WORK_FILTERS, asset: "a1" };
    assert.deepEqual(nowTarget("backlog", filters, AS_OF, site), {
      screen: "backlog",
      filters,
    });
    assert.deepEqual(nowTarget("plan", NO_WORK_FILTERS, AS_OF, site), {
      screen: "week",
    });
    assert.deepEqual(nowTarget("plan", filters, AS_OF, site), {
      screen: "week",
    });
  });

  it("always says the plan opens the whole week, and shows it once filtered", () => {
    const plan = (filters: typeof NO_WORK_FILTERS) => {
      const row = nowRows(reportOf(MONTH).now, filters, ZONE).rows.at(-1);
      return [row?.label, row?.spoken];
    };
    const spoken = "This week’s plan · opens the whole week, 1 of 14 finished";
    assert.deepEqual(plan(NO_WORK_FILTERS), ["This week’s plan", spoken]);
    assert.deepEqual(plan({ ...NO_WORK_FILTERS, asset: "a1" }), [
      "This week’s plan · opens the whole week",
      spoken,
    ]);
  });

  it("is red only while something is late", () => {
    const late = (overdue: number) =>
      nowRows(
        reportOf(MONTH, { now: { overdue } }).now,
        NO_WORK_FILTERS,
        ZONE,
      ).rows.filter((row) => row.late).length;
    assert.deepEqual([late(13), late(0)], [1, 0]);
  });
});
