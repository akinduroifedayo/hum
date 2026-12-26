import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FirstWeek, FirstWeekStep } from "@hum/session";
import {
  buttonOf,
  countText,
  type FirstWeekView,
  firstWeekView,
} from "../src/first-week/model.ts";
import type { FirstWeekState } from "../src/first-week/store.ts";
import { allDone, by, TZ, week } from "./first-week-samples-1517.ts";

const NOW = Date.parse("2026-12-30T20:00:00.000Z");
const read = (
  list: FirstWeek,
  change: Partial<FirstWeekState> = {},
): FirstWeekView => {
  const view = firstWeekView(
    {
      list,
      readAt: Date.parse("2026-12-30T13:50:00.000Z"),
      online: true,
      failed: false,
      lastCount: null,
      onHome: true,
      ...change,
    },
    TZ,
    NOW,
  );
  assert.ok(view);
  return view;
};
const factOf = (list: FirstWeek, step: FirstWeekStep) =>
  read(list).rows.find((row) => row.step === step)?.fact;

describe("what the first week list says (#1517)", () => {
  it("says what is there for steps not done", () => {
    assert.deepEqual(
      read(
        week({
          data: { counts: { assets: 0, parts: 0 } },
        }),
      ).rows.map(({ title, fact }) => [title, fact]),
      [
        [
          "Bring in your data",
          "Nothing here yet. Import from the system you use now, or add your first assets by hand.",
        ],
        ["Print QR labels", "Anyone can scan one to report a problem"],
        ["Invite your people", "Only you so far"],
        [
          "Review and switch on your PMs",
          "12 came in switched off, so none has raised work yet",
        ],
        ["Close a work order from a phone", "3 are complete, ready to close"],
        [
          "Look at your first report",
          "There’s something to read once work is closed",
        ],
      ],
    );
    assert.equal(
      factOf(week({ people: { counts: { others: 38 } } }), "people"),
      "38 came in with the import, none invited yet",
    );
    assert.equal(
      factOf(week({ pms: { counts: { pms: 0, imported_off: 0 } } }), "pms"),
      "No PMs yet",
    );
    assert.equal(
      factOf(
        week({ close: { counts: { work_orders: 0, complete: 0 } } }),
        "close",
      ),
      "No work orders yet",
    );
    assert.equal(
      factOf(week({ report: { counts: { closed_this_week: 9 } } }), "report"),
      "9 work orders closed this week, so there is something to read",
    );
  });

  it("says what was done, by whom and when, on the site's days", () => {
    const list = week({
      ...allDone,
      report: {
        done: by("2026-12-31T02:00:00.000Z", "Ana Ruiz", "Work closed by week"),
      },
    });
    const facts = read(list).rows.map(({ fact }) => fact);
    assert.deepEqual(facts, [
      "412 assets and 1,304 parts are in Hum. The first asset was added on Mon 21 Dec.",
      "60 of 412 assets have a label",
      "14 invited, 9 have joined",
      "12 of 12 are on",
      "WO-1041, by Sam Kim today",
      "Work closed by week, today",
    ]);
  });

  it("shows a tick with words that need no date, name or record", () => {
    const nothing = { at: null, by_name: null, record: null };
    const steps = Object.fromEntries(
      Object.entries(allDone).map(([step, change]) => [
        step,
        { ...(change as object), done: nothing },
      ]),
    );
    const { rows, count } = read(week(steps));
    assert.equal(count, "6 of 6 done");
    for (const row of rows) assert.equal(row.state, "done");
    assert.deepEqual(
      rows.map(({ fact }) => fact),
      [
        "412 assets and 1,304 parts are in Hum",
        "60 of 412 assets have a label",
        "14 invited, 9 have joined",
        "12 of 12 are on",
        "Closed in the phone app",
        "You opened a report",
      ],
    );
  });

  it("names the next step, the skipped ones and the count aloud", () => {
    const view = read(
      week({
        data: { done: by("2026-12-21T15:00:00.000Z") },
        labels: { skipped: true },
      }),
    );
    assert.equal(view.count, "1 of 6 done, 1 skipped");
    assert.equal(view.next?.step, "people");
    assert.equal(
      view.rows[1]?.fact,
      "Skipped. Anyone can scan one to report a problem",
    );
    assert.equal(
      view.rows[1]?.spoken,
      "Step 2 of 6, Print QR labels, skipped. Anyone can scan one to report a problem",
    );
    assert.equal(
      view.rows[2]?.spoken,
      "Step 3 of 6, Invite your people, not done, next. Only you so far",
    );
  });

  it("keeps the last count while a step isn't known", () => {
    const view = read(week({ data: "unknown" }), {
      lastCount: { done: 2, skipped: 1 },
    });
    assert.equal(view.count, "2 of 6 done, 1 skipped");
    assert.equal(view.rows[0]?.fact, "The count didn’t load");
    assert.equal(view.next, null);
    assert.equal(read(week({ data: "unknown" })).count, null);
  });

  it("says since when it has had no signal", () => {
    const view = read(week(), { online: false });
    assert.equal(view.count, "0 of 6 done, as of 07:50");
    assert.equal(view.notice?.title, "No signal since 07:50");
    const old = read(week(), {
      online: false,
      readAt: Date.parse("2026-12-29T13:50:00.000Z"),
    });
    assert.equal(old.count, "0 of 6 done, as of Tue 29 Dec, 07:50");
  });

  it("says a list online didn't load, with a way to try again", () => {
    const view = read(week(), { failed: true });
    assert.equal(view.notice?.title, "Your first week didn’t load");
    assert.equal(view.notice?.retry, true);
  });

  it("knows a finished list from one with only skipped steps left", () => {
    assert.equal(read(week(allDone)).end, "finished");
    assert.equal(
      read(week({ ...allDone, labels: { skipped: true } })).end,
      "only-skipped",
    );
    assert.equal(read(week()).end, null);
  });

  it("names each step's button", () => {
    const list = week();
    assert.deepEqual(
      list.steps.map((step) => buttonOf(step)),
      [
        "Add an asset",
        "Print labels",
        "Invite people",
        "Review 12 PMs",
        "Open the 3",
        "Open Reports",
      ],
    );
    const empty = week({
      pms: { counts: { pms: 0, imported_off: 0 } },
      close: { counts: { complete: 0 } },
    });
    assert.equal(buttonOf(empty.steps[3]), "Add a PM");
    assert.equal(buttonOf(empty.steps[4]), "Open work orders");
  });

  it("counts skips only when there are some", () => {
    assert.equal(countText({ done: 3, skipped: 0 }), "3 of 6 done");
  });
});
