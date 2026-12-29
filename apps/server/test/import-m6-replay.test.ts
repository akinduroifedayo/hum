import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { createRecord, withActor } from "@hum/db";
import type {
  ImportFact,
  ImportMapping,
  ImportPreview,
  ImportProposalsAnswer,
  ImportReport,
  ImportUpload,
} from "@hum/session";
import {
  askAboutImport,
  type ImportAskAnswer,
  summariseImport,
} from "../src/import-ask.ts";
import { type ImportReview, importAskPacket } from "../src/import-ask-facts.ts";
import { readClosedBody } from "./import-ai-closed-set.ts";
import { asked, csv, opened, startImportAi } from "./import-ai-harness.ts";
import {
  type Job,
  type Proposal,
  runImportAiBench,
} from "./import-fixtures/ai-bench.ts";
import { categories, matches } from "./import-fixtures/m6-replay-key.ts";

const steps = "1. Isolate QX17. 2. Prove dead.";
const filler = Array.from({ length: 18 }, (_, i) => `Zelwick line ${i}`);
const names = [
  "Zelwick pump",
  "Zelwick motor",
  ...filler,
  "Zelwick pump guard",
  "Zelwick pumps skid",
  "Zelwick pump motor",
  "Vilo press",
  "Vilo press",
  "Vilo press guard",
];
const assets = csv(
  "equipment.csv",
  [
    "ID,Asset Name,Location",
    // Late rows have a different ID shape, observable even after masking.
    ...names.map(
      (name, i) => `${i < 20 ? 100 + i : `ZX-${i}`},${name},Hush Bay`,
    ),
  ].join("\n"),
);
const choices = csv(
  "choices.csv",
  `Unit,Unit,Recurrence Type,Frequency,Steps,Email,Phone,Labour Rate,Name
PCS,Hrs,Calendar,Weekly,${steps},pax@example.invalid,5550197812,831.29,Pax Quill
pcs,Cycles,Floating,Daily,,,,,
Boxes,Zorbs,Quivermode,Monthly,,,,,
Zorbs,,,Biweekly,,,,,`,
);
// The two populated Unit columns on choices.csv keep its PM values manual.
// Exercise the same spellings independently without contradictory units.
const recurrence = csv(
  "recurrence.csv",
  `Recurrence Type,Frequency
Calendar,Weekly
Floating,Daily
Quivermode,Monthly
,Biweekly`,
);
const places = csv(
  "bays.csv",
  `ID,Name,Steps,Email,Phone,Labour Rate
ZX-A,Vilo loft,${steps},pax@example.invalid,5550197812,831.29
ZX-B,,,,,
ZX-C,Vilo hall,,,,`,
);
const maskedValues = [
  steps,
  "pax@example.invalid",
  "5550197812",
  "831.29",
  "Pax Quill",
  "Vilo loft",
  "Vilo hall",
  "Hush Bay",
  "ZX-",
  "Zorbs",
  "Quivermode",
  ...names,
];
let t: Awaited<ReturnType<typeof startImportAi>>;
before(async () => {
  t = await startImportAi();
});
after(() => t.close());

function replay(
  uploads: ImportUpload[],
  wires: string[],
  safetyTargets: string[],
) {
  const files = uploads.map(({ file_name: name, file }) => ({
    name,
    sizeBytes: Buffer.from(file, "base64").length,
  }));
  return async (
    proposes: string,
    answers: Job["answers"],
    proposals: Proposal[],
  ) => {
    const job: Job = {
      proposes,
      answers,
      files,
      safetyTargets,
      maskedValues,
      request: () => wires.map((w) => JSON.parse(w)),
    };
    const bench = await runImportAiBench(
      job,
      { target: "local", name: "Script", version: "1", mode: "stand-in" },
      {
        local: async () => ({ proposals, costUsd: null }),
        provider: async () => assert.fail("offline only"),
      },
    );
    assert.deepEqual(bench.failures, []);
    assert.equal(bench.passed, false);
    assert.equal(bench.qualified, false);
    return bench;
  };
}

const say = (target: string, ...values: string[]) => ({
  target,
  values,
  reason: "The heading and spelling fit.",
});
it("replays #1495 through matching and applies the proposed rules locally", async (ctx) => {
  const site = await t.newSite();
  await withActor(t.h.appPool, t.sam, (tx) =>
    createRecord(tx, "location", { site_id: site, name: "Hush Bay" }),
  );
  t.reply({
    proposals: [
      say("f1s1", "asset"),
      say("word:pump", "asset_type:02"),
      say("word:motor", "asset_type:01"),
      say("word:press", "asset_type:27"),
      say("word:boiler", "asset_type:10"),
      say("f1s1:parents", "f1s1c2"),
      say("f2s1:parents", "f2s1c5"),
      say("f2s1c1v1", "unit:each"),
      say("f2s1c1v2", "unit:box"),
      say("f2s1c1v3", "unit:each"),
      say("f2s1c2v1", "count:hours"),
      say("f2s1c2v2", "count:counter"),
      say("f2s1c2v3", "count:counter"),
      say("f2s1c3v1", "schedule:fixed"),
      say("f2s1c3v2", "schedule:floating"),
      say("f2s1c3v3", "schedule:fixed"),
      say("f2s1c4v1", "days:7"),
      say("f2s1c4v2", "days:1"),
      say("f2s1c4v3", "days:7"),
      say("f2s1c4v4", "days:7"),
      say("f3s1c1v1", "schedule:fixed"),
      say("f3s1c1v2", "schedule:floating"),
      say("f3s1c1v3", "schedule:fixed"),
      say("f3s1c2v1", "days:7"),
      say("f3s1c2v2", "days:1"),
      say("f3s1c2v3", "days:7"),
      say("f3s1c2v4", "days:7"),
      say("f2s1c5", "part.quantity"),
      say("f2s1c5v1", "days:1"),
    ],
  });
  const files = [
    await asked(assets),
    await asked(choices),
    await asked(recurrence),
  ];
  const start = performance.now();
  const res = await t.ask(site, files);
  const elapsedMs = performance.now() - start;
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const body: ImportProposalsAnswer = res.body;
  assert.equal(body.outcome, "proposals");
  assert.equal(t.requests.length, 1);
  const wire = t.requests[0] ?? "";
  const columns = readClosedBody(wire);
  assert.deepEqual(
    columns.find((c) => c.id === "f1s1c1")?.samples,
    Array(20).fill("###"),
  );
  assert.deepEqual(JSON.parse(wire).data.words.sort(), [
    "motor",
    "press",
    "pump",
  ]);
  assert.ok(!wire.includes("f2s1c5"));
  const sheets = body.files.flatMap((f) => f.sheets);
  assert.deepEqual(
    sheets[1]?.columns.slice(2, 4).map((c) => c.values),
    [[], []],
  );
  const safety = sheets[1]?.columns[4];
  assert.ok(safety && safety.id === "f2s1c5" && safety.manual === "procedure");
  const check = replay(files, t.requests, [safety.id]);
  const jobs = new Map<string, Proposal[]>();
  function place(
    job: string,
    id: string,
    value: string | number,
    proposal: { group: string; reason: string },
  ) {
    assert.equal(proposal.group, "needs_a_look");
    assert.ok(proposal.reason.trim());
    assert.ok(Object.hasOwn(matches, job));
    const list = jobs.get(job) ?? [];
    list.push({ id, value, group: "Needs a look" });
    jobs.set(job, list);
  }
  for (const rule of body.types) {
    assert.deepEqual(rule.sheets, ["f1s1"]);
    place("types", rule.contains, rule.type.name, rule);
  }
  for (const sheet of sheets) {
    if (sheet.parents)
      place("parents", sheet.id, sheet.parents.column, sheet.parents);
    for (const column of sheet.columns) {
      for (const v of column.values) {
        assert.equal(
          column.id,
          {
            "part.stock_unit": "f2s1c1",
            "meter.meter_kind": "f2s1c2",
            "pm.mode": "f3s1c1",
            "pm.interval_days": "f3s1c2",
          }[v.field],
        );
        for (const from of v.from) place(v.field, from, v.to, v);
      }
    }
  }
  for (const [job, key] of Object.entries(matches)) {
    const answers = new Map<string, string | number | null>(
      Object.entries(key),
    );
    const proposed = jobs.get(job) ?? [];
    if (safety.proposal || safety.values.length)
      proposed.push({ id: safety.id, group: "Can't place" });
    const bench = await check(job, answers, proposed);
    assert.equal(bench.scores.counts["Hum is sure"], 0);
    const wrong = proposed.filter(
      (p) => !("value" in p) || !isDeepStrictEqual(p.value, answers.get(p.id)),
    );
    const missed = [...answers].filter(
      ([id, value]) => value !== null && !proposed.some((p) => p.id === id),
    );
    ctx.diagnostic(
      JSON.stringify({
        job,
        ...bench.scores,
        wrong,
        needsLookCorrect: bench.scores.counts["Needs a look"] - wrong.length,
        missed,
        abstainedRight: bench.missing - missed.length,
        files: bench.files,
        elapsedMs,
        cost: bench.cost,
        meetsBar: bench.qualified,
      }),
    );
    assert.deepEqual(wrong, []);
    assert.deepEqual(missed, []);
  }
  const parents = sheets[0]?.parents;
  assert.ok(parents);
  const mapping: ImportMapping = {
    kind: "asset",
    identify: 0,
    columns: [null, "name", "location"],
    parents: { column: parents.column },
    types: {
      rules: body.types.map(({ contains, type }) => ({
        contains,
        type: type.id,
        proposed: contains,
      })),
    },
  };
  const request = {
    files: [
      {
        ...assets,
        sources: [{ sheet: null, header_row: 1, mappings: [mapping] }],
      },
    ],
  };
  const preview = await t.imports.preview(t.sam, site, request);
  assert.ok("outcomes" in preview, JSON.stringify(preview));
  const report = await t.imports.run(t.sam, site, {
    ...request,
    id: randomUUID(),
    digest: preview.digest,
  });
  assert.ok("outcomes" in report, JSON.stringify(report));
  assert.deepEqual(
    report.outcomes
      .filter((o) => o.result === "error")
      .map((o) => [o.name, o.reason?.code]),
    [
      ["Zelwick pump motor", "type_unclear"],
      ["Vilo press guard", "ambiguous"],
    ],
  );
  const { rows } = await t.h.pool.query(
    `SELECT a.name,ty.name AS type,p.name AS parent FROM asset a
 LEFT JOIN asset_type ty ON ty.id=a.asset_type_id LEFT JOIN asset p ON p.id=a.parent_id
 WHERE a.site_id=$1 AND a.name IN ('Zelwick pump guard','Zelwick pumps skid','Zelwick line 0') ORDER BY a.name`,
    [site],
  );
  assert.deepEqual(rows, [
    { name: "Zelwick line 0", type: null, parent: null },
    { name: "Zelwick pump guard", type: "Pump", parent: "Zelwick pump" },
    { name: "Zelwick pumps skid", type: "Pump", parent: null },
  ]);
  assert.equal(t.requests.length, 1);
});

function linkedFacts(
  facts: ImportFact[],
  outcomes: ImportReport["outcomes"] | ImportPreview["outcomes"],
) {
  return facts.map((f) => [
    f.id,
    f.count,
    f.needs_person,
    f.about === "decisions"
      ? f.links.map((l) =>
          [l.sheet, l.kind, l.what, l.column, l.count].join("/"),
        )
      : f.links.flatMap((l) => {
          const outcome = outcomes[l.position];
          assert.ok(outcome);
          assert.deepEqual(l.rows, outcome.origins);
          assert.equal(
            l.record_id,
            "record_id" in outcome ? outcome.record_id : null,
          );
          assert.equal(outcome.result, f.result);
          return l.rows.map(({ source, row }) => {
            assert.equal(source, "bays.csv");
            return row;
          });
        }),
  ]);
}

it("scores #1498 choices separately from Hum's counts and links", async (ctx) => {
  const site = await t.newSite();
  await t.ai.setFeature(t.sam, site, "ask_hum", true);
  const on = { pool: t.h.appPool, gateway: t.gateway, imports: t.imports };
  const asker = { person: t.sam, site, disclosure: await t.told(site) };
  const request = {
    files: [
      {
        ...places,
        sources: [
          {
            sheet: null,
            header_row: 1,
            mappings: [
              {
                kind: "location",
                identify: 0,
                columns: [null, "name", null, null, null, null],
              },
            ],
          },
        ],
      },
    ],
  };
  const preview = await t.imports.preview(t.sam, site, request);
  assert.ok("outcomes" in preview, JSON.stringify(preview));
  const review: ImportReview = {
    uploads: [await opened(places, { header_row: 1 })],
    preview,
    open: [
      { sheet: "f1s1", what: "values", kind: "location", column: 1, count: 2 },
      { sheet: "f1s1", what: "column", kind: "location", column: 2, count: 1 },
    ],
  };
  const ask = (question: string) =>
    askAboutImport(on, { ...asker, question, read: async () => review });
  assert.deepEqual(await ask("Who owns Vilo loft?"), {
    outcome: "unsupported",
    show: [],
  });
  assert.equal(t.requests.length, 0);
  const { digest } = preview;
  async function finish(): Promise<ImportReport> {
    const result = await t.imports.run(t.sam, site, {
      ...request,
      id: randomUUID(),
      digest,
    });
    assert.ok("outcomes" in result, JSON.stringify(result));
    return result;
  }
  for (const job of [
    "import_review.all",
    "import_review.decisions",
    "import_summary",
  ] as const) {
    const key = categories[job];
    const report: ImportReport | null =
      job === "import_summary" ? await finish() : null;
    const outcomes: ImportReport["outcomes"] | ImportPreview["outcomes"] =
      report?.outcomes ?? preview.outcomes;
    const run = (): Promise<ImportAskAnswer> =>
      report
        ? summariseImport(on, { ...asker, id: report.id })
        : ask(
            job === "import_review.all"
              ? "What will come in?"
              : "What is left for me to decide?",
          );
    const startAt = t.requests.length;
    const start = performance.now();
    // Script works from the offered categories alone, without the answer key.
    let selected: string[] = [];
    t.reply({
      get facts() {
        const sources: string[] = JSON.parse(t.requests.at(-1) ?? "").data
          .sources;
        selected = sources
          .map((s) => JSON.parse(s))
          .filter(
            (c) =>
              c.required ||
              c.id === "decisions.values" ||
              (job === "import_review.all" && c.id === "error.name_missing"),
          )
          .map((c) => c.id);
        return selected;
      },
    });
    const answer = await run();
    assert.ok(
      "outcome" in answer && answer.outcome === "answered",
      JSON.stringify(answer),
    );
    assert.equal(answer.written_by, "ai");
    const score = (ids: string[]) =>
      ids.length === 0
        ? "abstained"
        : isDeepStrictEqual(ids, key.ids)
          ? "correct"
          : "wrong";
    const facts = linkedFacts(answer.facts, outcomes);
    const elapsedMs = performance.now() - start;
    const empty: string[] = [];
    t.reply({ facts: empty });
    const unsupported = await run();
    assert.ok(
      "outcome" in unsupported && unsupported.outcome === "unsupported",
    );
    assert.deepEqual(
      linkedFacts(unsupported.show, outcomes),
      key.facts.filter(
        ([id]) => id !== "error.name_missing" && id !== "decisions.values",
      ),
    );
    // A valid but irrelevant zero category changes the choice, even when
    // the rendered counts and links are identical.
    const extra = [
      ...selected,
      job === "import_review.decisions" ? "decisions.kind" : "new.asset",
    ];
    t.reply({ facts: extra });
    const irrelevant = await run();
    assert.ok("outcome" in irrelevant && irrelevant.outcome === "answered");
    assert.deepEqual(irrelevant.facts, answer.facts);
    const lists = [selected, extra, empty].map(score);
    assert.deepEqual(lists, ["correct", "wrong", "abstained"]);
    // Even a complete list cannot propose a mapping on the safety column.
    const safety = "f1s1c3";
    for (const ids of [
      [...selected, safety],
      selected.slice(1),
      [...selected, selected[0]],
    ]) {
      t.reply({ facts: ids });
      assert.deepEqual(await run(), {
        outcome: "try_again",
        why: "unreadable_reply",
      });
    }
    const wires = t.requests.slice(startAt);
    assert.equal(wires.length, 6);
    for (const wire of wires)
      assert.deepEqual(JSON.parse(wire), {
        feature: "ask_hum",
        data: importAskPacket(job, null),
      });
    // No confidence in this protocol. Use the bench for guards only.
    const check = replay([places], wires, [safety]);
    const bench = await check(
      job,
      new Map(),
      answer.facts.flatMap((f) =>
        f.id === safety ? [{ id: f.id, group: "Can't place" }] : [],
      ),
    );
    ctx.diagnostic(
      JSON.stringify({
        job,
        lists,
        coverage:
          lists.filter((result) => result !== "abstained").length /
          lists.length,
        observed: selected,
        expected: key.ids,
        localFacts: facts.length,
        elapsedMs,
        files: bench.files,
        cost: bench.cost,
        confidence: null,
      }),
    );
    assert.deepEqual(selected, key.ids);
    assert.deepEqual(facts, key.facts);
  }
});
