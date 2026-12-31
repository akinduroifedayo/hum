import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Dispatch } from "./import-deepseek/adapter.ts";
import type { Refusal } from "./import-deepseek/guard.ts";
import type { HumReading } from "./import-deepseek/packets.ts";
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
const READ: HumReading = { readable: true, unsupported: false, refused: [] };
const dispatch = (
  trial: number,
  answers: Record<string, string[]>,
  over: Partial<Dispatch> = {},
): Dispatch => ({
  request: "one",
  trial,
  sent: true,
  failures: [],
  gatewayBytes: "",
  sent_bytes: 1,
  said: {
    proposals: Object.entries(answers).map(([target, values]) => ({
      target,
      values,
      refused: null,
    })),
  },
  hum: READ,
  unsafe: { kept_by_hum: 0, dropped_by_hum: 0 },
  identity: null,
  usage: null,
  reserved: 0,
  cost: 0,
  latency_ms: 1,
  ...over,
});
const shows = (
  trial: number,
  answers: Record<string, string[]>,
  over: Partial<Shown> = {},
): Shown => ({
  request: "one",
  trial,
  placed: new Map(Object.entries(answers)),
  sheets: [],
  facts: null,
  every_fact_of: null,
  refused: false,
  unsupported: false,
  ...over,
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
        unsupported: 0,
        refused_by_hum: 0,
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

  /** One trial of one target, scored both ways. */
  const once = (over: Partial<Target>, said: Dispatch, shown: Shown) => {
    const scores = scoreModelJobs(
      answersOf([target(over)], [said], [shown], 1),
      1,
    );
    const { raw, survived } = jobOf(scores, over.job);
    const counts = (side: typeof raw) => {
      const { precision, coverage, ...count } = side.per_trial[0] ?? {};
      return Object.fromEntries(
        Object.entries(count).filter(([, value]) => value > 0),
      );
    };
    return { raw: counts(raw), survived: counts(survived) };
  };
  it("counts what Hum refused as neither an answer nor a gap", () => {
    for (const answer of [["asset"], null]) {
      const refused = (values: string[] | null, why: Refusal) =>
        once(
          { answer },
          dispatch(
            1,
            {},
            { said: { proposals: [{ target: "f1s1", values, refused: why }] } },
          ),
          shows(1, {}),
        );
      assert.deepEqual(refused(null, "malformed"), {
        raw: { refused_by_hum: 1 },
        survived: { refused_by_hum: 1 },
      });
      // It is still what the model said, right or wrong.
      assert.deepEqual(refused(["asset"], "out_of_kind"), {
        raw: { placed: 1, [answer ? "correct" : "wrong"]: 1 },
        survived: { refused_by_hum: 1 },
      });
    }
  });
  it("tells an unsupported question from a list Hum can't read, a wrong one and no answer", () => {
    const list = (facts: string[], hum: Partial<HumReading>, over = {}) =>
      once(
        { job: "ask_review", target: "one", answer: ["error", "new"] },
        dispatch(1, {}, { said: { facts }, hum: { ...READ, ...hum } }),
        shows(1, {}, { facts: [], ...over }),
      );
    assert.deepEqual(list([], { unsupported: true }, { unsupported: true }), {
      raw: { unsupported: 1 },
      survived: { unsupported: 1 },
    });
    assert.deepEqual(
      list(["error"], { readable: false }, { facts: null, refused: true }),
      { raw: { placed: 1, wrong: 1 }, survived: { refused_by_hum: 1 } },
    );
    assert.deepEqual(list(["error"], {}), {
      raw: { placed: 1, wrong: 1 },
      survived: { placed: 1, wrong: 1 },
    });
    assert.deepEqual(list(["new", "error"], {}), {
      raw: { placed: 1, correct: 1 },
      survived: { placed: 1, correct: 1 },
    });
    assert.deepEqual(
      once(
        { job: "ask_review", target: "one", answer: ["error", "new"] },
        dispatch(1, {}, { said: null, hum: null }),
        shows(1, {}),
      ),
      { raw: { abstained_missed: 1 }, survived: { abstained_missed: 1 } },
    );
  });

  it("counts sure answers by family too, as those of one share a request", () => {
    const targets = ["a", "b"].flatMap((family) =>
      ["f1s1", "f2s1"].map((name) =>
        target({
          family,
          request: family,
          target: name,
          content: family + name,
        }),
      ),
    );
    const trials = [1, 2, 3];
    const say = (request: string, f2s1: string) =>
      trials.map((trial) => ({
        trial,
        request,
        f1s1: ["asset"],
        f2s1: [f2s1],
      }));
    const all = [...say("a", "asset"), ...say("b", "part")];
    const { sure, sample } = jobOf(
      scoreModelJobs(
        answersOf(
          targets,
          all.map(({ trial, request, ...own }) =>
            dispatch(trial, own, { request }),
          ),
          all.map(({ trial, request, ...own }) =>
            shows(trial, own, { request }),
          ),
          trials.length,
        ),
        trials.length,
      ),
    );
    assert.deepEqual(
      [sure?.count, sure?.correct, sure?.families, sure?.families_correct],
      [4, 3, 2, 1],
    );
    assert.equal(sure?.lower_bound_95_by_family, lowerBound(1, 2));
    assert.equal(sure?.lower_bound_95_if_independent, lowerBound(3, 4));
    assert.deepEqual(
      [sample.targets, sample.families, sample.families_short_of_149],
      [4, 2, 147],
    );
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
