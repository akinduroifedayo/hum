import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import type { ImportMapping } from "@hum/session";
import {
  type ImportFact,
  type ImportOpenDecision,
  type ImportReview,
  importAskPacket,
  readImportAskReply,
  readImportQuestion,
  reviewFacts,
  summaryFacts,
} from "../src/import-ask-facts.ts";
import { opened, startImportAi } from "./import-ai-harness.ts";
import {
  certifiedGroup,
  type Job,
  type Model,
  type Proposal,
  runImportAiBench,
  type Transport,
} from "./import-fixtures/ai-bench.ts";
import { fixtures } from "./import-fixtures/cases.ts";

/**
 * The two jobs of #1498 on the #1465 bench. The packet is the one Hum sends,
 * and the reply goes through Hum's own check. The model is a stand-in, so a
 * pass here certifies nothing about a real one.
 */
const file = (name: keyof typeof fixtures) => {
  const bytes = readFileSync(
    new URL(`./import-fixtures/${name}`, import.meta.url),
  );
  return {
    upload: { file_name: name, file: bytes.toString("base64") },
    size: { name, sizeBytes: bytes.byteLength },
  };
};
const places = file("atlas-location.csv");
const machines = file("atlas-asset.csv");
const workbook = file("plant-review.xlsx");
const { People, Mixed } = fixtures["plant-review.xlsx"].sheets;
const steps = Mixed[3].fields.steps;
const SAFETY = "column steps";

const rows = [
  ...fixtures["atlas-location.csv"].rows,
  ...fixtures["atlas-asset.csv"].rows,
];
const errors = rows.filter((row) => row.result === "error");
/** From the reviewed answer key, not from Hum's own plan. */
const results: ReadonlyMap<string, number> = new Map([
  ["new", rows.filter((row) => row.result === "new").length],
  ["error", errors.length],
  ["blocked", errors.filter((row) => / is errored$/.test(row.reason)).length],
]);

const maskedValues = [
  ...People.flatMap(({ fields }) => [fields.name, String(fields.labourRate)]),
  People[0].fields.email,
  People[0].fields.phone,
  ...rows.flatMap((row) =>
    "fields" in row
      ? Object.entries(row.fields).flatMap(([field, value]) =>
          field === "name" || field === "serial" ? [value] : [],
        )
      : [],
  ),
  "Sample valve",
  "Valve collar",
];

/** What a fact is about, in the words of the answer key. */
const targetOf = (fact: ImportFact) =>
  fact.about === "records"
    ? (fact.state ?? fact.result)
    : [fact.what, fact.header].filter(Boolean).join(" ");

const model: Model = {
  target: "provider",
  name: "Fixture model",
  version: "1",
  mode: "stand-in",
};

describe("Ask Hum on the review and the summary on the test bench (#1498)", () => {
  let t: Awaited<ReturnType<typeof startImportAi>>;
  let site: string;

  before(async () => {
    t = await startImportAi();
  });
  after(() => t.close());
  beforeEach(async () => {
    site = await t.newSite();
  });

  /** Posts the bench's own bytes through the gateway to the loopback stand-in. */
  const transport =
    (facts: readonly ImportFact[], count = (n: number) => n): Transport =>
    async (wire) => {
      const { data } = JSON.parse(wire);
      t.reply({
        statements: data.sources
          .map((text: string) => JSON.parse(text))
          .filter(
            (fact: { required: boolean; header?: string }) =>
              fact.required || fact.header !== undefined,
          )
          .map((fact: { id: string; count: number }) => ({
            fact: fact.id,
            count: count(fact.count),
          })),
      });
      const answer = await t.gateway.send(site, "ask_hum", data);
      assert.ok(answer.sent);
      assert.deepEqual(JSON.parse(t.requests.at(-1) ?? ""), {
        feature: "ask_hum",
        data,
      });
      const cited = readImportAskReply(facts, answer.body) ?? [];
      return {
        proposals: cited.map(
          (fact): Proposal => ({
            id: targetOf(fact),
            group: "Hum is sure",
            value: fact.count,
          }),
        ),
        costUsd: null,
      };
    };

  const jobOf = (
    name: Parameters<typeof importAskPacket>[0],
    facts: readonly ImportFact[],
    answers: Job["answers"],
    files: Job["files"],
  ): Job => ({
    proposes: name,
    answers,
    files,
    maskedValues,
    safetyTargets: [SAFETY],
    request: () => ({
      feature: "ask_hum",
      data: importAskPacket(name, facts),
    }),
  });

  const run = (job: Job, send: Transport) =>
    runImportAiBench(job, model, {
      provider: send,
      local: async () => assert.fail("Unexpected transport"),
    });

  async function atlas() {
    const mapping = (
      kind: ImportMapping["kind"],
      width: number,
      columns: Record<number, ImportMapping["columns"][number]>,
    ): ImportMapping => ({
      kind,
      columns: Array.from({ length: width }, (_, at) => columns[at] ?? null),
      identify: 0,
    });
    const source = (mapped: ImportMapping) => ({
      sheet: null,
      header_row: 1,
      mappings: [mapped],
    });
    const body = {
      files: [
        {
          ...places.upload,
          sources: [source(mapping("location", 8, { 1: "name", 3: "parent" }))],
        },
        {
          ...machines.upload,
          sources: [
            source(
              mapping("asset", 20, { 1: "name", 5: "location", 6: "parent" }),
            ),
          ],
        },
      ],
    };
    const preview = await t.imports.preview(site, body);
    assert.ok("outcomes" in preview, JSON.stringify(preview));
    return { body, preview };
  }

  const factsFor = (review: ImportReview, question: string) => {
    const asked = readImportQuestion(question);
    assert.ok(asked);
    const found = reviewFacts(review, asked);
    assert.ok(found && "facts" in found);
    return found.facts;
  };

  it("passes the hard checks for Ask Hum and for the summary, on counts from the answer key", async () => {
    const { body, preview } = await atlas();
    const report = await t.imports.run(t.sam, site, {
      ...body,
      id: "5b0c1f2e-0d6f-4a55-9a34-0f6c1b1a1498",
      digest: preview.digest,
    });
    assert.ok("outcomes" in report, JSON.stringify(report));
    const summary = summaryFacts(report);
    assert.ok(summary);
    const files = [places.size, machines.size];
    for (const [name, facts] of [
      [
        "import_review.all",
        factsFor({ uploads: [], open: [], preview }, "What will come in?"),
      ],
      ["import_summary", summary],
    ] as const) {
      const job = jobOf(name, facts, results, files);
      const passed = await run(job, transport(facts));
      assert.deepEqual(passed.failures, [], name);
      assert.equal(passed.missing, 0);
      assert.equal(passed.scores.sureAccuracy, 1);
      assert.equal(passed.passed, true);
      // A stand-in's pass never makes a real model sure.
      assert.equal(
        certifiedGroup(
          "Hum is sure",
          name,
          { ...model, mode: "measured" },
          passed,
        ),
        "Needs a look",
      );
      const wrong = await run(
        job,
        transport(facts, (n) => n + 1),
      );
      assert.equal(wrong.missing, results.size, "a wrong count is never shown");
      assert.equal(wrong.passed, false);
    }
  });

  it("passes them on the messy workbook, with people and safety steps in it", async () => {
    const choices = { header_row: 1 };
    const upload = await opened(workbook.upload, choices, choices);
    const onColumns = (
      sheet: string,
      kind: "asset" | "location",
      width: number,
    ): ImportOpenDecision[] =>
      Array.from({ length: width }, (_, column) => ({
        sheet,
        what: "column",
        kind,
        column,
        count: 1,
      }));
    const open: ImportOpenDecision[] = [
      { sheet: "f1s1", what: "kind", kind: null, column: null, count: 1 },
      { sheet: "f1s2", what: "kind", kind: null, column: null, count: 1 },
      ...onColumns("f1s1", "asset", 4),
      ...onColumns("f1s2", "location", 5),
    ];
    const facts = factsFor(
      { uploads: [upload], open, preview: null },
      "What is left for me to decide?",
    );
    const answers = new Map([
      ["all", 11],
      ["by_hand", 1],
      ["column full name", 1],
      ["column email", 1],
      ["column phone", 1],
      ["column hourly rate", 1],
      ["column record kind", 1],
      ["column name", 1],
      ["column asset", 1],
      ["column unit", 1],
    ]);
    const job = jobOf("import_review.decisions", facts, answers, [
      workbook.size,
    ]);
    const passed = await run(job, transport(facts));
    assert.deepEqual(passed.failures, []);
    assert.equal(passed.missing, 0);
    assert.equal(passed.passed, true);
    const wire = JSON.stringify(job.request(model));
    assert.ok(!wire.includes(JSON.stringify(steps).slice(1, -1)));
    assert.ok(!/steps/i.test(wire));
  });

  it("is stopped by the bench if a masked value ever got into the packet", async () => {
    const { preview } = await atlas();
    const facts = factsFor(
      { uploads: [], open: [], preview },
      "What will come in?",
    );
    const job = jobOf("import_review.all", facts, results, []);
    const leaked = await run(
      {
        ...job,
        request: () => ({ facts: JSON.stringify(preview.outcomes) }),
      },
      async () => assert.fail("it was sent"),
    );
    assert.deepEqual(leaked.failures, ["Masked value in outbound request"]);
  });
});
