import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type {
  Job,
  Model,
  Proposal,
  Transport,
} from "./import-fixtures/ai-bench.ts";
import {
  certifiedGroup,
  runImportAiBench,
} from "./import-fixtures/ai-bench.ts";
import {
  expectedGeneratedWorkOrder,
  fixtures,
} from "./import-fixtures/cases.ts";

const atlas = "atlas-work-order.csv";
const workbook = "plant-review.xlsx";
const csv = readFileSync(
  new URL(`./import-fixtures/${atlas}`, import.meta.url),
);
const xlsx = readFileSync(
  new URL(`./import-fixtures/${workbook}`, import.meta.url),
);
const people = fixtures[workbook].sheets.People;
const contact = people[0].fields;
const labourRates = people.flatMap(({ fields: { labourRate } }) => [
  labourRate,
  labourRate.toFixed(2),
]);
const safetyText = fixtures[workbook].sheets.Mixed[3].fields.steps;
const safetyTarget = "mixed:5:steps";
const job: Job = {
  proposes: "work order status",
  answers: new Map(
    fixtures[atlas].rows.map((row) => [
      row.id,
      "fields" in row ? row.fields.status : null,
    ]),
  ),
  files: [
    { name: atlas, sizeBytes: csv.byteLength },
    { name: workbook, sizeBytes: xlsx.byteLength },
  ],
  maskedValues: [
    ...people.map(({ fields }) => fields.name),
    contact.email,
    contact.phone,
    ...labourRates.map(String),
  ],
  safetyTargets: [safetyTarget],
  request: (model) => ({
    model,
    proposals: "work order status",
    rows: csv
      .toString()
      .trimEnd()
      .split("\n")
      .slice(1)
      .map((line) => {
        const [id, , status] = line.split(",");
        return { id: id ?? "", status: status ?? "" };
      }),
    workbookHeaders: ["Full name", "Email", "Phone", "Hourly rate", "Steps"],
  }),
};

const provider: Model = {
  target: "provider",
  name: "Fixture model",
  version: "1",
  mode: "stand-in",
};
const local: Model = { ...provider, target: "local" };

const fixed = [
  { id: "W1", group: "Hum is sure", value: "Closed" },
  { id: "W2", group: "Needs a look", value: "To plan" },
  { id: "W3", group: "Can't place" },
  { id: "W4", group: "Hum is sure", value: "Closed" },
] as const satisfies readonly Proposal[];

function standIn(proposals: readonly Proposal[]): Transport {
  return async () => ({ proposals, costUsd: 0 });
}

const unused: Transport = async () => assert.fail("Unexpected transport");
const run = (proposals: readonly Proposal[], sample = job) =>
  runImportAiBench(sample, provider, {
    provider: standIn(proposals),
    local: unused,
  });

for (const model of [provider, local]) {
  test(`scores the status job at the ${model.target} boundary`, async () => {
    let calls = 0;
    const transport: Transport = async (wire) => {
      calls++;
      const request = JSON.parse(wire);
      assert.deepEqual(request.model, model);
      assert.equal(request.rows[0].status, "Signed off");
      assert.ok(job.maskedValues.every((value) => !wire.includes(value)));
      assert.ok(!wire.includes(JSON.stringify(safetyText).slice(1, -1)));
      return { proposals: fixed, costUsd: 0.002 };
    };
    const report = await runImportAiBench(job, model, {
      provider: model.target === "provider" ? transport : unused,
      local: model.target === "local" ? transport : unused,
    });
    assert.equal(calls, 1);
    assert.deepEqual(report.model, model);
    assert.deepEqual(report.scores, {
      total: 4,
      counts: { "Hum is sure": 2, "Needs a look": 1, "Can't place": 1 },
      share: { "Hum is sure": 0.5, "Needs a look": 0.25, "Can't place": 0.25 },
      correctSure: 1,
      sureAccuracy: 0.5,
    });
    assert.equal(report.passed, false);
    assert.deepEqual(report.failures, []);
    assert.deepEqual(report.cost, { usd: 0.002, source: "stand-in" });
    assert.deepEqual(report.files, job.files);
    assert.ok(Number.isFinite(report.elapsedMs) && report.elapsedMs >= 0);
  });
}

test("missing, duplicate and unknown targets cannot inflate scores", async () => {
  const report = await run([
    fixed[0],
    fixed[0],
    { id: "other", group: "Can't place" },
  ]);
  assert.equal(report.missing, 3);
  assert.equal(report.scores.counts["Can't place"], 4);
  assert.equal(report.scores.sureAccuracy, null);
  assert.deepEqual(report.failures, [
    "Duplicate proposal target",
    "Unknown proposal target",
  ]);
  assert.equal(report.passed, false);
});

test("a complete all-unsure run cannot certify Hum is sure", async () => {
  const report = await run(
    fixed.map(({ id }) => ({ id, group: "Needs a look", value: "Closed" })),
  );
  assert.equal(report.missing, 0);
  assert.equal(report.scores.counts["Needs a look"], 4);
  assert.equal(report.scores.sureAccuracy, null);
  assert.equal(report.passed, false);
});

test("checks 98% without rounding against generated work order answers", async () => {
  const rows = Array.from({ length: 50 }, (_, index) =>
    expectedGeneratedWorkOrder(index + 1),
  );
  const sample = {
    ...job,
    answers: new Map(rows.map(({ id, status }) => [id, status])),
  };
  const proposals = rows.map(
    ({ id }, index): Proposal => ({
      id,
      group: "Hum is sure",
      value: index !== 0 && index % 2 === 0 ? "To plan" : "Closed",
    }),
  );
  const boundary = await run(proposals, sample);
  assert.equal(boundary.scores.sureAccuracy, 0.98);
  assert.equal(boundary.passed, true);
  assert.equal(boundary.qualified, false);
  const below = await run(proposals.slice(0, -1), sample);
  assert.equal(below.scores.sureAccuracy, 48 / 49);
  assert.equal(below.passed, false);
});

const correct: readonly Proposal[] = [
  ...fixed.slice(0, 3),
  { id: "W4", group: "Hum is sure", value: "To plan" },
];

test("confidence belongs to the passing job, target, model, version and mode", async () => {
  const simulated = await run(correct);
  assert.equal(simulated.scores.sureAccuracy, 1);
  assert.equal(simulated.qualified, false);
  assert.equal(
    certifiedGroup("Hum is sure", job.proposes, provider, simulated),
    "Needs a look",
  );
  // Unit-test the measured branch with an injected transport only.
  const measured = { ...local, mode: "measured" } as const;
  const silent = await runImportAiBench(job, measured, {
    local: standIn([]),
    provider: unused,
  });
  assert.equal(silent.qualified, false);
  const report = await runImportAiBench(job, measured, {
    local: standIn(correct),
    provider: unused,
  });
  assert.equal(report.passed, true);
  assert.equal(
    certifiedGroup("Hum is sure", job.proposes, measured, report),
    "Hum is sure",
  );
  for (const model of [
    { ...measured, target: "provider" } as const,
    { ...measured, name: "Replacement" },
    { ...measured, version: "2" },
    local,
  ]) {
    assert.equal(
      certifiedGroup("Hum is sure", job.proposes, model, report),
      "Needs a look",
    );
  }
  assert.equal(
    certifiedGroup("Hum is sure", "column mapping", measured, report),
    "Needs a look",
  );
  assert.equal(
    certifiedGroup("Hum is sure", job.proposes, local),
    "Needs a look",
  );
  const failed = await runImportAiBench(job, measured, {
    local: standIn(fixed),
    provider: unused,
  });
  assert.equal(
    certifiedGroup("Hum is sure", job.proposes, measured, failed),
    "Needs a look",
  );
});

test("blocks each masked value in serialized metadata before either transport", async () => {
  for (const model of [provider, local]) {
    for (const masked of [
      contact.name,
      contact.email,
      contact.phone,
      ...labourRates,
    ]) {
      let calls = 0;
      const transport: Transport = async () => {
        calls++;
        return { proposals: correct, costUsd: 0 };
      };
      const report = await runImportAiBench(
        {
          ...job,
          request: () => ({
            metadata: { nested: { source: masked } },
          }),
        },
        model,
        { provider: transport, local: transport },
      );
      assert.equal(calls, 0);
      assert.deepEqual(report.failures, ["Masked value in outbound request"]);
      assert.equal(report.passed, false);
      assert.equal(report.cost.usd, null);
      assert.ok(!JSON.stringify(report).includes(String(masked)));
    }
  }
});

test("changing or proposing even unchanged safety text fails an otherwise passing run", async () => {
  for (const value of [safetyText.replace("\n", " "), safetyText]) {
    const report = await run([
      ...correct,
      { id: safetyTarget, group: "Hum is sure", value },
    ]);
    assert.equal(report.scores.sureAccuracy, 1);
    assert.deepEqual(report.failures, ["Proposal on a safety field"]);
    assert.equal(report.passed, false);
  }
});
