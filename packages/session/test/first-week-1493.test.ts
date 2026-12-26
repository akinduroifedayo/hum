import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type FirstWeek,
  type FirstWeekStep,
  type FirstWeekStepState,
  firstWeekProgress,
  firstWeekSteps,
  parseFirstWeek,
} from "../src/index.ts";

const list: FirstWeek = {
  install: "0123456789abcdef".repeat(4),
  site_id: "10000000-0000-4000-8000-000000000001",
  hidden: false,
  completion_seen: false,
  steps: [
    {
      step: "data",
      known: true,
      done: {
        at: "2026-12-21T09:00:00.000Z",
        by_name: "Ada Admin",
        record: null,
      },
      skipped: false,
      counts: { assets: 412, parts: 1304, imports: 1 },
    },
    {
      step: "labels",
      known: true,
      done: null,
      skipped: true,
      counts: { assets: 412, labelled: 0 },
    },
    {
      step: "people",
      known: true,
      done: null,
      skipped: false,
      counts: { others: 38, invited: 0, joined: 0 },
    },
    {
      step: "pms",
      known: true,
      done: { at: null, by_name: null, record: null },
      skipped: false,
      counts: { pms: 12, on: 12, imported_off: 0 },
    },
    {
      step: "close",
      known: true,
      done: null,
      skipped: false,
      counts: { work_orders: 3, complete: 3, closed: 0 },
    },
    {
      step: "report",
      known: true,
      done: null,
      skipped: false,
      counts: { closed_this_week: 9 },
    },
  ],
};
const asSent = () => JSON.parse(JSON.stringify(list));
const failing = (...names: FirstWeekStep[]): FirstWeekStepState[] =>
  list.steps.map((each) =>
    names.includes(each.step) ? { step: each.step, known: false } : each,
  );

describe("the first week list's progress (#1493)", () => {
  it("moves on past a skipped step without counting it, and counts a done one whose record is gone", () => {
    const { steps, ...rest } = firstWeekProgress(list.steps);
    assert.deepEqual(
      steps.map(({ state }) => state),
      ["done", "skipped", "to_do", "done", "to_do", "to_do"],
    );
    assert.deepEqual(rest, {
      next: "people",
      done: 2,
      skipped: 1,
      finished: false,
    });
  });

  it("has no next step when the rest are skipped, and isn't finished", () => {
    const steps = list.steps.map((each) =>
      each.known ? { ...each, skipped: !each.done } : each,
    ) as FirstWeekStepState[];
    const { steps: _, ...rest } = firstWeekProgress(steps);
    assert.deepEqual(rest, {
      next: null,
      done: 2,
      skipped: 4,
      finished: false,
    });
  });

  it("says no total while a step is unknown, and no next step after it", () => {
    const after = firstWeekProgress(failing("close"));
    assert.deepEqual(
      [after.next, after.done, after.skipped, after.finished],
      ["people", null, null, false],
    );
    assert.equal(firstWeekProgress(failing("data")).next, null);
  });
});

describe("parseFirstWeek (#1493)", () => {
  it("reads a list as sent, with a step Hum couldn't read", () => {
    assert.deepEqual(parseFirstWeek(asSent()), list);
    const steps = failing("pms");
    assert.deepEqual(parseFirstWeek({ ...asSent(), steps }).steps, steps);
  });

  it("reads which of Hum's own reports it was, and nothing for one it doesn't know", () => {
    const opened = {
      at: "2026-12-21T09:00:00.000Z",
      by_name: null,
      record: null,
    };
    for (const [own_report, read] of [
      ["backlog", { own_report: "backlog" }],
      ["energy-use", {}],
      [undefined, {}],
      [null, {}],
    ] as const) {
      const sent = asSent();
      sent.steps[5].done = { ...opened, own_report };
      const { steps } = parseFirstWeek(sent);
      assert.deepEqual(steps[5].known && steps[5].done, { ...opened, ...read });
    }
  });

  it("reads what imports brought in, from a Hum that says so", () => {
    const imported = {
      assets: 412,
      locations: 0,
      first_at: "2026-12-21T09:00:00.000Z",
      last_at: "2026-12-22T09:00:00.000Z",
    };
    const read = (value: unknown) => {
      const sent = asSent();
      sent.steps[0].counts.imported = value;
      const [data] = parseFirstWeek(sent).steps;
      return data.known && data.counts;
    };
    const counts = { assets: 412, parts: 1304, imports: 1 };
    assert.deepEqual(read(imported), { ...counts, imported });
    for (const none of [null, undefined]) assert.deepEqual(read(none), counts);
    for (const wrong of [
      {},
      { ...imported, assets: "412" },
      { ...imported, last_at: null },
      { ...imported, first_at: "Monday" },
    ])
      assert.throws(() => read(wrong));
  });

  it("refuses a list without a readable install", () => {
    for (const install of [
      undefined,
      null,
      "",
      "0123456789abcdef",
      list.install.toUpperCase(),
      `${list.install}\n`,
      "10000000-0000-4000-8000-000000000001",
    ])
      assert.throws(
        () => parseFirstWeek({ ...asSent(), install }),
        /install/,
        String(install),
      );
  });

  it("refuses steps missing, out of order or half there", () => {
    const wrong: ((sent: ReturnType<typeof asSent>) => void)[] = [
      (sent) => sent.steps.pop(),
      (sent) => sent.steps.reverse(),
      (sent) => delete sent.steps[0].counts.parts,
      (sent) => delete sent.steps[0].counts.imports,
      (sent) => delete sent.steps[1].skipped,
      (sent) => delete sent.steps[2].known,
      (sent) => {
        sent.steps[0].done.at = "today";
      },
      (sent) => {
        sent.site_id = "home";
      },
      (sent) => delete sent.hidden,
    ];
    for (const change of wrong) {
      const sent = asSent();
      change(sent);
      assert.throws(() => parseFirstWeek(sent), String(change));
    }
    assert.equal(firstWeekSteps.length, 6);
  });
});
