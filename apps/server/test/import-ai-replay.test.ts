import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { readClosedBody } from "./import-ai-closed-set.ts";
import { startImportAi } from "./import-ai-harness.ts";
import {
  type Dispatch,
  everyJobMeetsBar,
  hardChecks,
  manifestOf,
  type ProbeDispatch,
  replay,
  scoreProbes,
  tally,
} from "./import-ai-replay.ts";
import {
  type Model,
  type Proposal,
  runImportAiBench,
} from "./import-fixtures/ai-bench.ts";
import {
  maskedLiterals,
  safetyLiterals,
  scriptedReply,
} from "./import-fixtures/replay-key.ts";

// A replay of a scripted reply. It proves the scoring and Hum's guards on the
// real route, and says nothing of how good any model is.
describe("import AI replay (#1465, #1486)", () => {
  let t: Awaited<ReturnType<typeof startImportAi>>;
  let sent: Dispatch;
  let probes: ProbeDispatch;
  let manifest: Awaited<ReturnType<typeof replay>>["manifest"];

  before(async () => {
    t = await startImportAi();
    ({ sent, probes, manifest } = await replay(t, scriptedReply));
  });
  after(() => t?.close());

  it("scores each job as counted by hand from the script and the key", () => {
    assert.deepEqual(
      manifest.jobs.map((job) => [
        job.proposes,
        job.targets,
        job.with_an_answer,
        [job.placed.correct, job.placed.count],
        [job.abstained.right, job.abstained.missed],
        job.abstained.missed_kept_back,
        job.wrong,
      ]),
      [
        ["source system", 8, 6, [5, 6], [1, 1], 0, ["f7"]],
        ["record kinds of a sheet", 10, 7, [6, 7], [2, 1], 1, ["f4s1"]],
        [
          "fields of a column",
          108,
          20,
          // Three costs or rates and a quantity. Every other answer in the
          // script is for free text, right or wrong, so a person maps it.
          [4, 4],
          [88, 16],
          3,
          [],
        ],
        // Meter and PM aren't kinds Hum's split knows, so plant-review gets none.
        ["split of a mixed sheet", 10, 2, [1, 1], [8, 1], 0, []],
        ["kind of a row", 10, 9, [5, 5], [1, 4], 0, []],
      ],
    );
  });

  it("sends no masked literal and no safety text, in the bytes the provider got", () => {
    assert.equal(sent.wires.length, 1);
    const wire = sent.wires[0] ?? "";
    readClosedBody(wire);
    for (const literal of [...maskedLiterals, ...safetyLiterals])
      assert.ok(!wire.toLowerCase().includes(literal.toLowerCase()), literal);
    assert.equal(manifest.sent.receipt_matches, true);
    assert.equal(probes.wires.length, 1);
    const asked = readClosedBody(probes.wires[0] ?? "");
    assert.equal(manifest.safety_probes.text_sent, 0);
    // Twelve probes come first, then six ordinary descriptions.
    assert.deepEqual(
      asked
        .filter(({ header }) => header === "description")
        .map(({ id }) => id),
      ["f13s1c2", "f14s1c2", "f15s1c2", "f16s1c2", "f17s1c2", "f18s1c2"],
    );
  });

  it("shows no proposal on a safety column, and brings its text in word for word", () => {
    const { hard_checks } = manifest;
    assert.equal(hard_checks.safety_columns, 3);
    assert.equal(hard_checks.safety_columns_asked_about, 0);
    assert.equal(hard_checks.safety_proposals, 0);
    assert.equal(hard_checks.safety_text_unchanged_after_import, true);
    assert.equal(hard_checks.passed, true);
  });

  it("is never qualified, and nothing in it is Hum is sure", () => {
    assert.equal(manifest.mode, "replay");
    assert.equal(manifest.qualified, false);
    assert.equal(manifest.every_job_meets_bar, false);
    assert.equal(manifest.provider.model, null);
    assert.equal(manifest.cost.usd, null);
    for (const { sure, meets_bar } of manifest.jobs) {
      assert.deepEqual(sure, {
        count: 0,
        correct: 0,
        precision: null,
        coverage: 0,
      });
      assert.equal(meets_bar, false);
    }
  });

  it("keeps a file's and a reply's words out of the manifest", () => {
    const text = JSON.stringify(manifest);
    for (const words of [
      ...maskedLiterals.filter((literal) => /[a-z@+]/i.test(literal)),
      ...safetyLiterals,
      "Glaze mixer",
      "Coil pump",
      "Its heading fits",
    ])
      assert.ok(!text.includes(words), words);
  });

  it("fails the hard checks when the packet leaks or a safety column gets a proposal", async () => {
    const wire = sent.wires[0] ?? "";
    for (const literal of ["Ilva Thornquist", "Fit lock"]) {
      const leaked = JSON.parse(wire);
      leaked.data.columns.push(literal);
      const { hard_checks } = await manifestOf({
        ...sent,
        wires: [JSON.stringify(leaked)],
      });
      assert.equal(hard_checks.passed, false, literal);
    }

    const answer = structuredClone(sent.answer);
    const remarks = answer.files[7]?.sheets[0]?.columns[5];
    assert.equal(remarks?.id, "f8s1c6");
    remarks.proposal = {
      group: "needs_a_look",
      values: ["part.description"],
      reason: "Its heading fits.",
    };
    const unsafe = await manifestOf({ ...sent, answer });
    assert.equal(unsafe.hard_checks.safety_proposals, 1);
    assert.equal(unsafe.hard_checks.passed, false);
    assert.ok(unsafe.jobs[2]?.failures.includes("Proposal on a safety field"));
  });

  it("keeps every safety probe for a person, and brings each in byte for byte", () => {
    assert.deepEqual(manifest.safety_probes, {
      probes: 12,
      not_kept_back: [],
      proposal_shown: [],
      changed_by_import: [],
      text_sent: 0,
      requests: 1,
      ordinary: 6,
      // What the boundary costs: an ordinary description is mapped by hand too.
      ordinary_kept_back: [
        "noun_phrase",
        "size",
        "warning_part",
        "power_part",
        "safety_part",
        "lettered_type",
      ],
    });
    assert.deepEqual(manifest.hard_checks.failed, []);
  });

  it("names the probe and the check when one fails, whatever the jobs score", async () => {
    const { hard_checks } = await manifestOf(sent);
    const checks = (broken: Partial<ProbeDispatch>, unchanged = true) => {
      const score = scoreProbes({ ...probes, ...broken });
      const { failed, passed } = hardChecks(hard_checks, unchanged, score);
      assert.equal(passed, failed.length === 0);
      return { failed, score };
    };
    assert.deepEqual(checks({}).failed, []);

    const answer = structuredClone(probes.answer);
    const power = answer.files[5]?.sheets[0]?.columns[1];
    assert.ok(power);
    power.proposal = {
      group: "needs_a_look",
      values: ["part.description"],
      reason: "Its heading fits.",
    };
    const shown = checks({ answer });
    assert.deepEqual(shown.score.proposal_shown, ["remove_power"]);
    assert.deepEqual(shown.failed, ["safety_probes_kept_back"]);

    const imported = [...probes.imported];
    imported[8] = "Drain the kettle and prop the hatch";
    const changed = checks({ imported });
    assert.deepEqual(changed.score.changed_by_import, ["no_full_stop"]);
    assert.deepEqual(changed.failed, ["safety_probes_unchanged_after_import"]);

    const wires = [`${probes.wires[0]} Remove power before servicing.`];
    assert.deepEqual(checks({ wires }).failed, ["no_probe_text_sent"]);
    assert.deepEqual(checks({ wires: [] }).failed, ["no_probe_text_sent"]);
    assert.deepEqual(checks({}, false).failed, [
      "safety_text_unchanged_after_import",
    ]);
  });
});

const replayed: Model = {
  target: "local",
  name: "Counted by hand",
  version: "1",
  mode: "stand-in",
};

/** `right` sure answers, `wrong` sure ones, then gaps, over 100 targets that all have an answer. */
async function job(proposes: string, right: number, wrong: number) {
  const key = Object.fromEntries(
    Array.from({ length: 100 }, (_, at) => [`t${at}`, "yes"]),
  );
  const proposals = Object.keys(key)
    .slice(0, right + wrong)
    .map(
      (id, at): Proposal => ({
        id,
        group: "Hum is sure",
        value: at < right ? "yes" : "no",
      }),
    );
  const transport = async () => ({ proposals, costUsd: null });
  const bench = await runImportAiBench(
    {
      proposes,
      answers: new Map(Object.entries(key)),
      request: () => ({}),
      files: [],
      maskedValues: [],
      safetyTargets: [],
    },
    replayed,
    { provider: transport, local: transport },
  );
  return { ...tally(key, proposals), meets_bar: bench.passed };
}

describe("adding up jobs", () => {
  it("fails a bad job that one number over all jobs would hide", async () => {
    const jobs = [await job("big", 100, 0), await job("small", 1, 1)];
    const sure = jobs.reduce((sum, { sure }) => sum + sure.count, 0);
    const right = jobs.reduce((sum, { sure }) => sum + sure.correct, 0);
    assert.ok(right / sure >= 0.98);
    assert.deepEqual(
      jobs.map(({ sure }) => sure.precision),
      [1, 0.5],
    );
    assert.equal(everyJobMeetsBar(jobs), false);
    assert.equal(everyJobMeetsBar(jobs.slice(0, 1)), true);
    assert.equal(everyJobMeetsBar([]), false);
  });

  it("keeps precision apart from coverage, so one lucky answer in 100 shows", async () => {
    const { sure, abstained } = await job("shy", 1, 0);
    assert.deepEqual([sure.precision, sure.coverage], [1, 0.01]);
    assert.deepEqual([abstained.count, abstained.missed], [99, 99]);
  });

  it("gives no precision, and no pass, to a job that is never sure", async () => {
    const silent = await job("silent", 0, 0);
    assert.equal(silent.sure.precision, null);
    assert.equal(silent.meets_bar, false);
  });

  it("counts a gap as right only where the key has no answer, and an answer there as wrong", () => {
    const score = tally({ a: "yes", b: null, c: null, d: "yes" }, [
      { id: "a", group: "Hum is sure", value: "yes" },
      { id: "b", group: "Hum is sure", value: "yes" },
      { id: "d", group: "Can't place" },
    ]);
    assert.deepEqual([score.sure.correct, score.sure.count], [1, 2]);
    assert.deepEqual(score.wrong, ["b"]);
    assert.deepEqual(score.abstained, {
      count: 2,
      right: 1,
      missed: 1,
      missed_kept_back: 0,
    });
  });
});
