import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inLocale, untranslatedWords } from "@hum/i18n";
import {
  type FirstWeekStep,
  firstWeekProgress,
  type OwnReport,
  ownReports,
} from "@hum/session";
import {
  countText,
  factText,
  newlyDone,
  panelEnd,
  stepAction,
  stepLabel,
  stepTitle,
} from "../src/home/first-week-model.ts";
import { filledButton } from "../src/home/home-model.ts";
import { DONE, firstWeek } from "./first-week-sample.ts";

const AT = { timeZone: "UTC", now: new Date("2026-12-30T12:00:00Z") };
const six = [
  "data",
  "labels",
  "people",
  "pms",
  "close",
  "report",
] as const satisfies readonly FirstWeekStep[];

type Change = Parameters<typeof firstWeek>[0];
function stepOf(step: FirstWeekStep, change: Change) {
  const found = firstWeek(change).steps.find((each) => each.step === step);
  assert.ok(found?.known);
  return found;
}
const fact = (step: FirstWeekStep, change: Change = {}) =>
  factText(stepOf(step, change), AT);

describe("Your first week, its words (#1493)", () => {
  it("counts what is done, and what is skipped only when something is", () => {
    const counted = (change: Change) => {
      const { done, skipped } = firstWeekProgress(firstWeek(change).steps);
      return done === null || skipped === null
        ? null
        : countText({ done, skipped });
    };
    assert.equal(counted({ done: ["data", "pms"] }), "2 of 6 done");
    assert.equal(
      counted({ done: ["data", "pms"], skipped: ["labels"] }),
      "2 of 6 done, 1 skipped",
    );
    assert.equal(counted({ unknown: ["pms"] }), null);
  });

  it("says what is there before a step is done", () => {
    assert.equal(
      fact("data"),
      "Nothing here yet. Import from the system you use now, or add your first assets by hand.",
    );
    assert.equal(fact("labels"), "Anyone can scan one to report a problem");
    assert.equal(fact("people"), "Only you so far");
    assert.equal(
      fact("people", { counts: { people: { others: 38 } } }),
      "38 others are here, none invited yet",
    );
    assert.equal(fact("pms"), "No PMs yet");
    assert.equal(
      fact("pms", { counts: { pms: { pms: 12, imported_off: 12 } } }),
      "12 came in switched off, so none has raised work yet",
    );
    assert.equal(
      fact("pms", { counts: { pms: { pms: 3 } } }),
      "3 are switched off, so none has raised work yet",
    );
    assert.equal(fact("close"), "No work orders yet");
    assert.equal(
      fact("close", { counts: { close: { work_orders: 9, complete: 3 } } }),
      "3 are complete, ready to close",
    );
    assert.equal(
      fact("close", { counts: { close: { work_orders: 1, complete: 1 } } }),
      "1 is complete, ready to close",
    );
    // Closing on the web isn't the step, and the fact says so.
    assert.equal(
      fact("close", { counts: { close: { work_orders: 2, closed: 2 } } }),
      "2 closed so far, none from a phone",
    );
    assert.equal(
      fact("close", { counts: { close: { work_orders: 2 } } }),
      "None is ready to close yet",
    );
    assert.equal(
      fact("report"),
      "There’s something to read once work is closed",
    );
    assert.equal(
      fact("report", { counts: { report: { closed_this_week: 9 } } }),
      "9 work orders closed this week, so there is something to read",
    );
  });

  it("says what was done, and by whom, once a step is done", () => {
    const done = six;
    assert.equal(
      fact("data", {
        done,
        counts: { data: { assets: 412, parts: 1304, imports: 1 } },
      }),
      "412 assets and 1,304 parts, the first on Mon 21 Dec",
    );
    assert.equal(
      fact("data", { done, counts: { data: { assets: 1 } } }),
      "1 asset, the first on Mon 21 Dec",
    );
    // An import of locations alone, or everything since removed.
    assert.equal(fact("data", { done }), "Done on Mon 21 Dec");
    assert.equal(
      fact("labels", {
        done,
        counts: { labels: { assets: 412, labelled: 60 } },
      }),
      "60 of 412 assets have a label",
    );
    assert.equal(
      fact("people", { done, counts: { people: { invited: 14, joined: 9 } } }),
      "14 invited, 9 have joined",
    );
    assert.equal(
      fact("people", { done, counts: { people: { invited: 2, joined: 1 } } }),
      "2 invited, 1 has joined",
    );
    assert.equal(
      fact("pms", { done, counts: { pms: { pms: 12, on: 12 } } }),
      "12 of 12 are on",
    );
    assert.equal(
      fact("close", {
        done,
        by: { close: { record: "WO-1041", at: "2026-12-30T08:00:00Z" } },
      }),
      "WO-1041, by Sam Kim today",
    );
    assert.equal(
      fact("close", { done, by: { close: { record: "WO-1041" } } }),
      "WO-1041, by Sam Kim on Mon 21 Dec",
    );
    assert.equal(
      fact("report", {
        done,
        by: {
          report: { record: "Work closed by week", at: AT.now.toISOString() },
        },
      }),
      "Work closed by week, today",
    );
    // An open that didn't say which of Hum's own reports it was.
    assert.equal(fact("report", { done }), "Opened on Mon 21 Dec");
  });

  it("names Hum's own report by its key, as its page is called", () => {
    const opened = (own_report: OwnReport, at = AT.now.toISOString()) =>
      fact("report", { done: six, by: { report: { own_report, at } } });
    assert.deepEqual(
      ownReports.map((report) => opened(report)),
      ["Reports overview, today", "PM compliance, today", "Backlog, today"],
    );
    assert.equal(opened("backlog", DONE.at ?? ""), "Backlog, Mon 21 Dec");
  });

  it("says what came in by import and when, and never of what was made by hand", () => {
    const now = AT.now.toISOString();
    const at = DONE.at ?? "";
    const came = (
      assets: number,
      locations: number,
      first_at = at,
      last_at = at,
    ) =>
      fact("data", {
        done: six,
        counts: {
          data: {
            assets: 500,
            parts: 1304,
            imports: 2,
            imported: { assets, locations, first_at, last_at },
          },
        },
      });
    assert.equal(came(412, 0), "412 assets came in on Mon 21 Dec");
    assert.equal(came(1, 0, now, now), "1 asset came in today");
    assert.equal(came(0, 15), "15 locations came in on Mon 21 Dec");
    assert.equal(
      came(412, 1),
      "412 assets and 1 location came in on Mon 21 Dec",
    );
    assert.equal(
      came(412, 15, at, now),
      "412 assets and 15 locations came in by import, the last today",
    );
    assert.equal(
      came(412, 15, "2026-12-18T09:00:00.000Z"),
      "412 assets and 15 locations came in by import, the last on Mon 21 Dec",
    );
  });

  it("still says a step is done when its record can't be read any more", () => {
    const none = { at: null, by_name: null, record: null };
    const by = { data: none, close: none, report: none };
    for (const step of ["data", "close", "report"] as const)
      assert.equal(fact(step, { done: six, by }), "Done");
  });

  it("puts Skipped before a skipped step's fact", () => {
    assert.equal(
      fact("labels", { skipped: ["labels"] }),
      "Skipped. Anyone can scan one to report a problem",
    );
  });

  it("names each step's place, state and whether it is next", () => {
    assert.equal(
      stepLabel("pms", "to_do", true),
      "Step 4 of 6, Review and switch on your PMs, not done, next",
    );
    assert.equal(
      stepLabel("data", "done", false),
      "Step 1 of 6, Bring in your data, done",
    );
    assert.equal(
      stepLabel("labels", "skipped", false),
      "Step 2 of 6, Print QR labels, skipped",
    );
    assert.equal(
      stepLabel("close", "unknown", false),
      "Step 5 of 6, Close a work order from a phone, not counted",
    );
  });

  it("takes each step's button from what is there", () => {
    const action = (step: FirstWeekStep, change: Change = {}) =>
      stepAction(stepOf(step, change));
    assert.deepEqual(action("data"), { label: "Import", go: "import" });
    assert.deepEqual(action("labels"), { label: "Print labels", go: "labels" });
    assert.deepEqual(action("people"), {
      label: "Invite people",
      go: "invite",
    });
    assert.deepEqual(action("pms"), { label: "Add a PM", go: "new_pm" });
    assert.deepEqual(action("pms", { counts: { pms: { pms: 12, on: 0 } } }), {
      label: "Review 12 PMs",
      go: "pms",
    });
    assert.deepEqual(action("close"), {
      label: "Open work orders",
      go: "orders",
    });
    assert.deepEqual(
      action("close", { counts: { close: { work_orders: 9, complete: 3 } } }),
      { label: "Open the 3", go: "complete_orders" },
    );
    assert.deepEqual(action("report"), {
      label: "Open Reports",
      go: "reports",
    });
  });

  it("ends the list only when nothing is left to do", () => {
    const end = (change: Change) =>
      panelEnd(firstWeekProgress(firstWeek(change).steps));
    assert.equal(end({ done: six }), "finished");
    assert.equal(end({ done: six.slice(1), skipped: ["data"] }), "skipped");
    assert.equal(end({ done: six.slice(1) }), null);
    assert.equal(end({ done: six.slice(1), unknown: ["data"] }), null);
  });

  it("notices a step that turned done, and nothing else", () => {
    const before = firstWeek({ done: ["data"], unknown: ["people"] });
    assert.deepEqual(newlyDone(before, before), []);
    assert.deepEqual(newlyDone(before, firstWeek({ done: ["data", "pms"] })), [
      "pms",
    ]);
    // Not known before, so not seen to turn.
    assert.deepEqual(
      newlyDone(before, firstWeek({ done: ["data", "people"] })),
      [],
    );
  });

  it("reads every word from the catalog", () => {
    inLocale("pseudo", () => {
      for (const step of six)
        for (const change of [{}, { done: six }, { skipped: six }])
          assert.deepEqual(
            untranslatedWords(
              fact(step, change).replace(/Sam Kim|Mon 21 Dec/g, ""),
            ),
            [],
          );
      assert.deepEqual(untranslatedWords(stepTitle("pms")), []);
    });
  });
});

describe("Home's one filled button with the first week (#1493)", () => {
  it("is the first the page has, and none after one it can't tell about yet", () => {
    const none = { timer: false, review: false, first_week: true };
    for (const [has, filled] of [
      [none, "first_week"],
      [{ ...none, first_week: false }, null],
      [{ ...none, timer: true }, "timer"],
      [{ ...none, review: true }, "review"],
      [{ ...none, timer: true, review: true }, "timer"],
      [{ ...none, timer: null }, null],
      [{ ...none, timer: null, review: true }, null],
      [{ ...none, review: null }, null],
      [{ ...none, timer: true, review: null }, "timer"],
    ] as const) {
      assert.equal(filledButton(has, false), filled, JSON.stringify(has));
      assert.equal(filledButton(has, true), null);
    }
  });
});
