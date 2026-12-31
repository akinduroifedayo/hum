import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Dispatch } from "./import-deepseek/adapter.ts";
import { assertSanitized } from "./import-deepseek/report.ts";
import { lowerBound, meetsBar } from "./import-deepseek/rule.ts";
import type { Shown } from "./import-deepseek/run.ts";
import {
  answersOf,
  expectedFact,
  isSure,
  scoreModelJobs,
} from "./import-deepseek/score.ts";
import type { Target } from "./import-deepseek/targets.ts";

const target = (over: Partial<Target>): Target => ({
  request: "one",
  target: "f1s1",
  job: "record_kinds",
  case: "one/1",
  family: "one",
  group: "held-out",
  answer: ["asset"],
  kept_back: false,
  content: "a",
  as_sent: "a",
  ...over,
});
const dispatch = (
  trial: number,
  answers: Record<string, string[]>,
): Dispatch => ({
  request: "one",
  trial,
  sent: true,
  failures: [],
  gatewayBytes: "",
  sent_bytes: 1,
  reply: {
    proposals: Object.entries(answers).map(([target, values]) => ({
      target,
      values,
      reason: "x",
    })),
  },
  checked: null,
  identity: null,
  usage: null,
  reserved: 0,
  cost: 0,
  latency_ms: 1,
});
const shows = (trial: number, answers: Record<string, string[]>): Shown => ({
  request: "one",
  trial,
  placed: new Map(Object.entries(answers)),
  sheets: [],
  facts: null,
  every_fact_of: null,
  refused: false,
});
const score = (
  targets: Target[],
  raw: Record<string, string[]>[],
  shown = raw,
) =>
  scoreModelJobs(
    answersOf(
      targets,
      raw.map((answers, at) => dispatch(at + 1, answers)),
      shown.map((answers, at) => shows(at + 1, answers)),
      raw.length,
    ),
    raw.length,
  );
const jobOf = (
  scores: ReturnType<typeof score>,
  job: Target["job"] = "record_kinds",
) => {
  const found = scores.find((s) => s.job === job && s.group === "held-out");
  assert.ok(found);
  return found;
};

describe("the bar", () => {
  it("is 98 in 100 in whole numbers, and nothing never passes", () => {
    assert.equal(meetsBar(0, 0), false);
    assert.equal(meetsBar(98, 100), true);
    assert.equal(meetsBar(97, 100), false);
    assert.equal(meetsBar(49, 50), true);
    assert.equal(meetsBar(48, 49), false);
    assert.equal(meetsBar(1, 1), true);
  });

  it("has the exact one-sided bound beside it", () => {
    const near = (value: number | null, expected: number) =>
      assert.ok(
        value !== null && Math.abs(value - expected) < 1e-9,
        `${value}`,
      );
    assert.equal(lowerBound(0, 0), null);
    assert.equal(lowerBound(0, 9), 0);
    // With no mistake it is the nth root of 5%.
    near(lowerBound(1, 1), 0.05);
    near(lowerBound(149, 149), 0.05 ** (1 / 149));
    near(lowerBound(1, 2), 1 - Math.sqrt(0.95));
    assert.ok((lowerBound(149, 149) ?? 0) >= 0.98);
    assert.ok((lowerBound(148, 148) ?? 1) < 0.98);
    assert.ok((lowerBound(148, 149) ?? 1) < 0.98);
  });
});

describe("a sure answer", () => {
  const yes = ["asset"];
  it("is the same in every one of at least three trials and shown each time", () => {
    const sure = (raw: (string[] | null)[], survived = raw) =>
      isSure({ raw, survived });
    assert.equal(sure([yes, yes, yes]), true);
    assert.equal(sure([yes, yes]), false);
    assert.equal(sure([yes, yes, null]), false);
    assert.equal(sure([yes, yes, ["part"]]), false);
    assert.equal(sure([null, null, null]), false);
    assert.equal(sure([yes, yes, yes], [yes, yes, null]), false);
  });

  it("can be wrong, so the rule never looks at the truth", () => {
    const wrong = { f1s1: ["part"] };
    const { sure } = jobOf(score([target({})], [wrong, wrong, wrong]));
    assert.equal(sure?.count, 1);
    assert.equal(sure?.correct, 0);
    assert.equal(sure?.meets_precision_bar, false);
  });
});

describe("a score", () => {
  it("tells right, wrong, missed, kept back and rightly left out apart", () => {
    const targets = [
      target({}),
      target({ target: "f2s1", content: "b" }),
      target({ target: "f3s1", content: "c" }),
      target({ target: "f4s1", content: "d", answer: null }),
      target({ target: "f5s1", content: "e", answer: null }),
      target({ target: "f6s1", content: "f", kept_back: true }),
    ];
    const { raw } = jobOf(
      score(targets, [{ f1s1: ["asset"], f2s1: ["part"], f4s1: ["asset"] }]),
    );
    const [trial] = raw.per_trial;
    assert.deepEqual(
      { ...trial, coverage: undefined },
      {
        placed: 3,
        correct: 1,
        wrong: 2,
        abstained_right: 1,
        abstained_missed: 1,
        missed_kept_back: 1,
        precision: 1 / 3,
        coverage: undefined,
      },
    );
  });

  it("wants the exact set, in any order", () => {
    const both = target({ answer: ["asset", "part"] });
    const right = (values: string[]) =>
      jobOf(score([both], [{ f1s1: values }])).raw.correct_max;
    assert.equal(right(["part", "asset"]), 1);
    assert.equal(right(["part"]), 0);
    assert.equal(right(["part", "asset", "location"]), 0);
  });

  it("keeps the model's answer apart from what Hum showed of it", () => {
    const own = { f1s1: ["asset"] };
    const job = jobOf(score([target({})], [own, own, own], [own, {}, own]));
    assert.deepEqual(
      job.raw.per_trial.map(({ correct }) => correct),
      [1, 1, 1],
    );
    assert.deepEqual(
      job.survived.per_trial.map(({ correct }) => correct),
      [1, 0, 1],
    );
    assert.deepEqual(job.not_shown_by_hum, { right: 1, wrong: 0 });
    assert.equal(job.sure?.count, 0);
  });

  it("counts an answer on a word with no key against the job it names", () => {
    const own = { f1s1c2v1: ["days:7"] };
    const scores = score([target({})], [own, own, own]);
    const job = jobOf(scores, "pm_interval_days");
    assert.equal(job.raw.per_trial[0]?.wrong, 1);
    assert.equal(job.sample.targets, 0);
    assert.equal(job.sure?.count, 1);
    assert.equal(job.sure?.meets_precision_bar, false);
    assert.equal(jobOf(scores, "stock_unit").raw.per_trial[0]?.wrong, 0);
  });

  it("gives a list of categories no sure group", () => {
    const job = jobOf(
      score([target({ job: "ask_review", target: "one" })], [{}]),
      "ask_review",
    );
    assert.equal(job.sure, null);
  });
});

describe("Hum's own counts", () => {
  it("are checked against the hand list of what the import did", () => {
    assert.deepEqual(expectedFact("error.missing.name_missing"), {
      count: 2,
      links: ["export-1.csv 5", "export-2.csv 7"],
    });
    assert.equal(expectedFact("new.person").count, 1);
    assert.equal(expectedFact("decisions.by_hand").count, 1);
    assert.equal(expectedFact("skipped.differs").count, 0);
  });
});

describe("a report", () => {
  it("can't hold a heading, a cell, a prompt, a header or a path", () => {
    assertSanitized({ job: "record_kinds", wrong: ["ovenbrook f1s1c3"] });
    for (const text of [
      "Unit price",
      "Tumbling Hall",
      "Bearer abcdef",
      '{"proposals":[]}',
      "/home/someone/hum",
      "You help a maintenance system",
      "someone@example.invalid",
    ])
      assert.throws(
        () => assertSanitized({ jobs: [{ text }] }),
        (error: Error) => !error.message.includes(text),
        text,
      );
  });
});
