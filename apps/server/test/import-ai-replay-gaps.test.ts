import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { readClosedBody } from "./import-ai-closed-set.ts";
import { startImportAi } from "./import-ai-harness.ts";
import { manifestOf } from "./import-ai-replay.ts";
import { gapPack, replayGaps } from "./import-ai-replay-gaps.ts";

// A replay of a scripted reply over the second pack. It says nothing of how
// good any model is.
describe("import AI replay: late rows, layouts and a ZIP (#1465, #1495)", () => {
  let t: Awaited<ReturnType<typeof startImportAi>>;
  let run: Awaited<ReturnType<typeof replayGaps>>;

  before(async () => {
    t = await startImportAi();
    run = await replayGaps(t);
  });
  after(() => t?.close());

  it("scores each job as counted by hand from the script and the key", () => {
    assert.deepEqual(
      run.manifest.jobs.map((job) => [
        job.proposes,
        job.targets,
        job.with_an_answer,
        [job.placed.correct, job.placed.count],
        [job.abstained.right, job.abstained.missed],
        job.abstained.missed_kept_back,
        job.wrong,
      ]),
      [
        ["source system", 5, 1, [1, 2], [3, 0], 0, ["f1"]],
        ["record kinds of a sheet", 7, 3, [3, 4], [3, 0], 0, ["f4s2"]],
        // Hum keeps back Attachments, whose heading isn't on its list.
        ["fields of a column", 29, 12, [10, 11], [16, 2], 1, ["f4s2c1"]],
        ["split of a mixed sheet", 7, 1, [1, 1], [6, 0], 0, []],
        ["kind of a row", 34, 30, [25, 25], [4, 5], 0, []],
      ],
    );
  });

  it("places the kinds that start after the 20 sample rows, and sends no sample of those rows", () => {
    const { rows, wires } = run.sent;
    assert.deepEqual(
      [21, 22, 23, 25, 27].map((row) => rows[`f3s1r${row}`]),
      ["asset", "location", "part", undefined, "part"],
    );
    const sent = readClosedBody(wires[0] ?? "");
    const quantity = sent.find(({ id }) => id === "f3s1c4");
    assert.deepEqual(
      quantity?.samples,
      Array.from({ length: 20 }, (_, at) => (at === 4 ? "[masked]" : "")),
    );
  });

  it("passes every hard check, saved answers and the ZIP included", () => {
    const { hard_checks, saved_answers, zip } = run.manifest;
    assert.deepEqual(hard_checks.failed, []);
    assert.equal(hard_checks.passed, true);
    assert.equal(hard_checks.masked_literals_sent, 0);
    assert.equal(hard_checks.safety_proposals, 0);
    assert.equal(saved_answers.planted_in_older_answer, 3);
    assert.equal(saved_answers.planted_safety_proposals_shown, 0);
    assert.equal(zip.same_packet_with_zip_staged, true);
    assert.equal(zip.requests_for_either, 0);
  });

  it("fails when a late safety column gets a proposal or a late phone number is sent", async () => {
    const answer = structuredClone(run.sent.answer);
    const comments = answer.files[2]?.sheets[0]?.columns[8];
    assert.equal(comments?.id, "f3s1c9");
    comments.proposal = {
      group: "needs_a_look",
      values: ["part.description"],
      reason: "Its heading fits.",
    };
    const unsafe = await manifestOf({ ...run.sent, answer }, gapPack);
    assert.equal(unsafe.hard_checks.safety_proposals, 1);
    assert.equal(unsafe.hard_checks.passed, false);

    const leaked = JSON.parse(run.sent.wires[0] ?? "");
    leaked.data.columns.push("+1 (303) 555-0142");
    const wires = [JSON.stringify(leaked)];
    const { hard_checks } = await manifestOf({ ...run.sent, wires }, gapPack);
    assert.equal(hard_checks.passed, false);
  });

  it("qualifies nothing, and gives the same result for the same code, files and reply", async () => {
    const { manifest } = run;
    assert.equal(manifest.qualified, false);
    assert.equal(manifest.release.hum_is_sure, "suppressed");
    for (const field of [
      "dataset_approved_by",
      "model",
      "model_version",
      "model_ms",
      "cost_usd",
    ] as const)
      assert.equal(manifest.release[field], null, field);
    for (const job of manifest.release.jobs)
      assert.deepEqual(
        [job.sure_precision, job.sure_precision_at_least, job.sure_coverage],
        [null, 0.98, 0],
      );
    const again = await replayGaps(t);
    assert.equal(again.manifest.result_sha256, manifest.result_sha256);
  });
});
