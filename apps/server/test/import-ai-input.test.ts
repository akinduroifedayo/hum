import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { inflateRawSync } from "node:zlib";
import {
  type ImportAiInput,
  importAiInput,
  readImportAiReply,
} from "../src/import-ai-input.ts";
import {
  type Job,
  type Model,
  type Proposal,
  runImportAiBench,
  type Transport,
} from "./import-fixtures/ai-bench.ts";
import { fixtures } from "./import-fixtures/cases.ts";

function table(headers: string[], ...cells: string[][]) {
  return {
    headers,
    header_row: 1,
    rows: cells.map((row, index) => ({ row: index + 2, cells: row })),
  };
}

function fixture(name: string) {
  return readFileSync(new URL(`./import-fixtures/${name}`, import.meta.url));
}

function csvTable(name: string) {
  const [headers = [], ...rows] = fixture(name)
    .toString()
    .trimEnd()
    .split("\n")
    .map((line) =>
      [...line.matchAll(/(?:^|,)(?:"([^"]*)"|([^,]*))/g)].map(
        ([, quoted, plain]) => quoted ?? plain ?? "",
      ),
    );
  return table(headers, ...rows);
}

/** Enough of a zip and sheet reader for the checked-in workbook. */
function workbookTables(name: string) {
  const bytes = fixture(name);
  const sheets = new Map<string, string>();
  for (let at = 0; bytes.readUInt32LE(at) === 0x04034b50; ) {
    const size = bytes.readUInt32LE(at + 18);
    const nameEnd = at + 30 + bytes.readUInt16LE(at + 26);
    const start = nameEnd + bytes.readUInt16LE(at + 28);
    const body = bytes.subarray(start, start + size);
    sheets.set(
      bytes.toString("utf8", at + 30, nameEnd),
      (bytes.readUInt16LE(at + 8) === 0
        ? body
        : inflateRawSync(body)
      ).toString(),
    );
    at = start + size;
  }
  return ["sheet1", "sheet2"].map((sheet) => {
    const xml = sheets.get(`xl/worksheets/${sheet}.xml`) ?? "";
    const [headers = [], ...rows] = [
      ...xml.matchAll(/<row [^>]*>(.*?)<\/row>/gs),
    ].map(([, row = ""]) =>
      [...row.matchAll(/<t [^>]*>(.*?)<\/t>/gs)].map(([, text = ""]) =>
        text.replaceAll("&amp;", "&"),
      ),
    );
    return table(headers, ...rows);
  });
}

function project(...tables: unknown[]): ImportAiInput {
  const input = importAiInput(tables);
  assert.ok(input);
  return input;
}

const columnsOf = (input: ImportAiInput) =>
  input.data.columns.map((column) => JSON.parse(column));

const manualIds = (input: ImportAiInput) => input.manual.map(({ id }) => id);

const atlas = [
  "atlas-location.csv",
  "atlas-asset.csv",
  "atlas-part.csv",
  "atlas-meter.csv",
  "atlas-preventive-maintenance.csv",
  "atlas-work-order.csv",
];
const [peopleSheet, mixedSheet] = workbookTables("plant-review.xlsx");
assert.ok(peopleSheet && mixedSheet);
const people = fixtures["plant-review.xlsx"].sheets.People;
const steps = fixtures["plant-review.xlsx"].sheets.Mixed[3].fields.steps;

test("the workbook's personal columns send their headers and Steps sends nothing", () => {
  assert.equal(mixedSheet.rows[3]?.cells[4], steps);
  const input = project(peopleSheet, mixedSheet);
  assert.deepEqual(columnsOf(input), [
    { file: "f1", id: "f1c1", header: "full name" },
    { file: "f1", id: "f1c2", header: "email" },
    { file: "f1", id: "f1c3", header: "phone" },
    { file: "f1", id: "f1c4", header: "hourly rate" },
    {
      file: "f2",
      id: "f2c1",
      header: "record kind",
      values: ["location", "asset", "meter", "pm"],
    },
    { file: "f2", id: "f2c2", header: "name" },
    { file: "f2", id: "f2c3", header: "asset" },
    { file: "f2", id: "f2c4", header: "unit", values: ["cycles"] },
  ]);
  assert.deepEqual(input.manual, [{ id: "f2c5", why: "procedure" }]);
});

test("the Atlas work order file sends masked words and shapes, never its cells", () => {
  const input = project(csvTable("atlas-work-order.csv"));
  const byHeader = Object.fromEntries(
    columnsOf(input).map(({ header, values, samples }) => [
      header,
      values ?? samples,
    ]),
  );
  assert.deepEqual(byHeader.status, ["signed off", "[masked]"]);
  assert.deepEqual(byHeader.priority, ["red", "routine"]);
  assert.deepEqual(byHeader.id, ["A#", "A#", "A#", "A#"]);
  assert.deepEqual(byHeader["due date"], [
    "####-##-##",
    "##/##/####",
    "AAA #, ####",
    "AAA #, ####",
  ]);
  for (const header of ["title", "assigned to", "completed by", "asset name"])
    assert.equal(byHeader[header], undefined, header);
});

test("every published Atlas heading stays readable", () => {
  const input = project(...atlas.map(csvTable));
  assert.deepEqual(input.manual, []);
  for (const { header } of columnsOf(input))
    assert.ok(!header.includes("[masked]"), header);
});

test("personal data never travels, wherever it sits and however it is written", () => {
  const secrets = [
    "Vexa Quillbeam",
    "vExA qUiLlBeAm",
    "Quillbeam, Vexa",
    "VexaQuillbeam",
    "V\u0435xa Quillbeam",
    "Vexa\u200bQuillbeam",
    "vexa@example.invalid",
    "asset.manager\uff20open.invalid",
    "+1 202-555-0104",
    "(202) 555 0104",
    "\u0662\u0660\u0662\u0665\u0665\u0665",
    "32.50",
    "32.5",
    "32,50",
    "$32.50/h",
    "3.25e1",
    "Open - call Vexa Quillbeam on 202-555-0104, rate 32.50",
  ];
  const pieces =
    /vexa|quillbeam|v\u0435xa|example|invalid|manager|202|555|0104|32|3\.25|\u0662/iu;
  for (const secret of secrets) {
    const headers = [
      "Status",
      "ID",
      "Due date",
      "Quantity",
      "Hourly rate",
      "Notes",
      "",
      secret,
      `Status ${secret}`,
    ];
    const source = {
      ...table(
        headers,
        headers.map(() => secret),
      ),
      name: `${secret}.csv`,
      path: `/home/${secret}/export.csv`,
      metadata: { author: secret },
    };
    const input = project(source);
    assert.doesNotMatch(JSON.stringify(input), pieces, secret);
    for (const { file, id, ...text } of columnsOf(input))
      assert.doesNotMatch(JSON.stringify(text), /\p{N}/u, `${id}: ${secret}`);
  }
});

test("an address made of safe words is masked, and invisible characters hide nothing", () => {
  const input = project(
    table(["Sta\u200btus"], ["asset@open.contractor"], ["Op\u200ben"]),
    table(["Status"], ["St\u200bop tumbler. Ch\u200beck guard."]),
  );
  assert.deepEqual(columnsOf(input), [
    { file: "f1", id: "f1c1", header: "status", values: ["[masked]", "open"] },
  ]);
  assert.deepEqual(manualIds(input), ["f2c1"]);
});

test("sends at most 20 sample rows a file and 50 distinct values a choice column", () => {
  const words = "open closed done new low high red green daily weekly".split(
    " ",
  );
  const pairs = words.flatMap((a) => words.map((b) => `${a} ${b}`));
  const input = project(
    table(
      ["ID", "Status"],
      ["", " "],
      ...pairs.map((pair, index) => [`A-${index}`, pair]),
      ...pairs.map((pair, index) => [`A-${index}`, pair.toUpperCase()]),
    ),
  );
  const [id, status] = columnsOf(input);
  assert.equal(id.samples.length, 20);
  assert.equal(id.samples[0], "A-#");
  assert.deepEqual(status.values, pairs.slice(0, 50));
});

test("the widest column still fits the gateway's text cap", () => {
  const long = "open ".repeat(5000);
  const input = project(
    table(
      ["Status", "ID", long],
      ...Array.from({ length: 200 }, () => [
        long,
        "9".repeat(30_000),
        long.trim(),
      ]),
    ),
  );
  assert.ok(input.data.columns.every((column) => column.length < 20_000));
});

test("duplicate and blank headers keep their own position", () => {
  const input = project(
    table(["Status", "", "Status", "  "], ["Open", "x", "Closed", "y"]),
    table(["Status"], ["Open"]),
  );
  assert.deepEqual(
    columnsOf(input).map(({ id, values }) => [id, values]),
    [
      ["f1c1", ["open"]],
      ["f1c3", ["closed"]],
      ["f2c1", ["open"]],
    ],
  );
  assert.deepEqual(input.manual, [
    { id: "f1c2", why: "unreadable" },
    { id: "f1c4", why: "unreadable" },
  ]);
});

test("a heading that looks like a procedure is manual only", () => {
  for (const header of [
    "Steps",
    "sTePs",
    "S.T.E.P.S",
    "Ste\u200bps",
    "SafetySteps",
    "CHECK_LIST",
    "Procédure",
    "Lock-out / Tag-out",
    "LOTO",
    "Work instructions",
    "PPE",
    "Permit",
    "Tasks",
    "Status (steps)",
    "Danger notes",
    "Risk notes",
    "How to",
    "Sequence of work",
    "Directions for use",
  ]) {
    const input = project(table([header], ["Open"]));
    assert.deepEqual(input.data.columns, [], header);
    assert.deepEqual(input.manual, [{ id: "f1c1", why: "procedure" }], header);
  }
});

test("a body that looks like a procedure is manual only under a harmless heading", () => {
  const filler = Array.from({ length: 100 }, () => ["Open"]);
  for (const header of ["Status", "Description", "ID", "Additional info"]) {
    for (const body of [
      steps,
      steps.replace("\n", " "),
      "1 - Guard on\n2 - Belt on",
      "1) Maschine anhalten 2) Schutz ansehen",
      "- Guard on\n- Belt on",
      "[ ] Guard on\n[x] Belt on",
      "Stop tumbler. Check guard.",
      "Stop tumbler; check guard",
      "Stop tumbler\rCheck guard",
      "Stop tumbler | Check guard",
      "Stop tumbler → Check guard",
      "Step 1 guard Step 2 belt",
      "Apply lock out before work",
      "Follow LOTO",
      "Danger: high voltage",
      "Danger! High voltage",
      "WARNING: keep hands clear",
      "PPE: gloves",
      "Caution - hot surface",
      "a) Guard on\nb) Belt on",
      "i. Guard on\nii. Belt on",
      "First stop tumbler\nThen check guard",
      "Stop tumbler.Check guard.",
      "Stop tumbler, then check guard",
    ]) {
      const input = project(table([header], ...filler, [body]));
      assert.deepEqual(manualIds(input), ["f1c1"], `${header}: ${body}`);
      assert.deepEqual(input.data.columns, [], `${header}: ${body}`);
    }
  }
});

test("one step a row is manual under an unknown heading, and titles are not steps", () => {
  const rows = [["Stop tumbler"], ["Check guard"], ["Restart tumbler"]];
  assert.deepEqual(manualIds(project(table(["Work"], ...rows))), ["f1c1"]);
  assert.deepEqual(manualIds(project(table(["Title"], ...rows))), []);
  assert.deepEqual(
    manualIds(project(table(["Name"], ["Line 2 - Pump 3 - Motor"]))),
    [],
  );
});

test("ordinary record text that mentions a warning or a letter stays eligible", () => {
  for (const header of ["Name", "Title", "Description"])
    for (const text of [
      "Replace warning light",
      "Danger sign missing",
      "Caution tape stock",
      "Warning-light relay",
      "Line 2 - Pump 3 - Motor",
      "A. Pump room",
      "P.O. box\nP.O. shelf",
    ])
      assert.deepEqual(
        project(table([header], [text])).columns,
        ["f1c1"],
        `${header}: ${text}`,
      );
});

test("a hostile cell is read in linear time", () => {
  for (const piece of ["\r", "\n", " ", "- ", "a) ", "then ", "danger ", "!"]) {
    const started = performance.now();
    project(table(["Status", "Work"], Array(2).fill(piece.repeat(200_000))));
    const elapsed = performance.now() - started;
    assert.ok(elapsed < 5000, `${JSON.stringify(piece)}: ${elapsed} ms`);
  }
});

test("claimed types and mappings on the input change nothing", () => {
  const source = table(["Steps", "Notes"], [steps, "Vexa Quillbeam"]);
  const claimed = {
    ...source,
    kind: "asset",
    mapping: { Steps: "asset.name", Notes: "choice" },
    safe: true,
  };
  assert.deepEqual(project(claimed), project(source));
});

test("the source keeps every cell exactly for mapping by hand", () => {
  const sources = [peopleSheet, mixedSheet, ...atlas.map(csvTable)];
  const before = structuredClone(sources);
  project(...sources);
  assert.deepEqual(sources, before);
});

test("rows shorter or longer than the headings are read by position", () => {
  const input = project(
    table(["ID", "Status"], ["A1"], ["A2", "Open", "Vexa Quillbeam"]),
  );
  assert.deepEqual(columnsOf(input), [
    { file: "f1", id: "f1c1", header: "id", samples: ["A#", "A#"] },
    { file: "f1", id: "f1c2", header: "status", values: ["open"] },
  ]);
});

test("a malformed table refuses the whole input", () => {
  const good = table(["Status"], ["Open"]);
  for (const bad of [
    null,
    [],
    "Status",
    {},
    { headers: ["Status"] },
    { rows: [] },
    { headers: "Status", rows: [] },
    { headers: [1], rows: [] },
    { headers: ["Status"], rows: [null] },
    { headers: ["Status"], rows: [{ row: 2 }] },
    { headers: ["Status"], rows: [{ row: 2, cells: [32.5] }] },
  ])
    assert.equal(importAiInput([good, bad]), null, JSON.stringify(bad));
});

const allowed = {
  kinds: ["asset", "location", "meter", "pm"],
  fields: ["asset.name", "location.name", "asset.status", "pm.steps"],
};
const replySource = project(
  table(["Name", "Status", "Steps"], ["Coil pump", "Open", steps]),
);
const nameProposal = {
  target: "f1c1",
  values: ["asset.name", "location.name"],
  reason: "The heading is name.",
};
const read = (...proposals: unknown[]) =>
  readImportAiReply(replySource, { proposals }, allowed);

test("a reply keeps its valid proposals beside the refused ones", () => {
  const file = { target: "f1", values: ["asset"], reason: "It lists assets." };
  assert.deepEqual(read(file, nameProposal, { ...file, target: "f9" }), {
    proposals: [file, nameProposal],
    refused: [{ index: 2, why: "unknown_target" }],
  });
});

test("a reply cannot reach a manual, unknown or misplaced target", () => {
  for (const [change, why] of [
    [{ target: "f1c3" }, "manual_only"],
    [{ target: "f1c3", values: ["pm.steps"] }, "manual_only"],
    [{ target: "f1c4" }, "unknown_target"],
    [{ target: "Name" }, "unknown_target"],
    [{ target: "__proto__" }, "unknown_target"],
    [{ target: "f1" }, "unknown_value"],
    [{ values: ["asset"] }, "unknown_value"],
    [{ values: ["asset.name", "asset.owner"] }, "unknown_value"],
    [{ values: ["pm.steps"] }, "procedure"],
    [{ values: ["asset.name", "pm.steps"] }, "procedure"],
    [{ reason: "1. Stop tumbler. 2. Check guard." }, "procedure"],
    [{ values: [] }, "malformed"],
    [{ values: ["asset.name", "asset.name"] }, "malformed"],
    [{ values: "asset.name" }, "malformed"],
    [{ reason: " " }, "malformed"],
    [{ reason: undefined }, "malformed"],
    [{ reason: "x".repeat(501) }, "malformed"],
    [{ group: "Hum is sure" }, "malformed"],
    [{ target: 1 }, "malformed"],
  ] as const)
    assert.deepEqual(
      read({ ...nameProposal, ...change }),
      { proposals: [], refused: [{ index: 0, why }] },
      JSON.stringify(change),
    );
});

test("two proposals for one target are both refused", () => {
  assert.deepEqual(
    read(nameProposal, { ...nameProposal, values: ["asset.name"] }),
    {
      proposals: [],
      refused: [
        { index: 0, why: "duplicate_target" },
        { index: 1, why: "duplicate_target" },
      ],
    },
  );
});

test("a reply of another shape proposes nothing", () => {
  for (const reply of [
    null,
    "ok",
    [],
    {},
    { proposals: {} },
    { proposals: [nameProposal], certified: true },
  ])
    assert.equal(readImportAiReply(replySource, reply, allowed), null);
});

// The stand-in looks a heading up in a fixed list. Its scores prove the
// wiring and the two hard checks, and say nothing about a real model.
const fieldByHeader: Record<string, string> = {
  id: "source_id",
  name: "name",
  "full name": "name",
  title: "title",
  status: "status",
  priority: "priority",
  "due date": "due",
  "serial number": "serial",
  quantity: "quantity",
  cost: "unit_cost",
  unit: "unit",
  email: "email",
  phone: "phone",
  "hourly rate": "labour_rate",
};
const benchTables = [...atlas.map(csvTable), peopleSheet, mixedSheet];
const benchAnswers: Record<string, string> = {
  f1c1: "source_id",
  f1c2: "name",
  f2c1: "source_id",
  f2c2: "name",
  f2c14: "serial",
  f3c1: "source_id",
  f3c2: "name",
  f3c3: "unit_cost",
  f3c8: "quantity",
  f4c2: "name",
  f4c3: "unit",
  f5c9: "source_id",
  f5c10: "title",
  f6c1: "source_id",
  f6c2: "title",
  f6c3: "status",
  f6c4: "priority",
  f6c6: "due",
  f7c1: "name",
  f7c2: "email",
  f7c3: "phone",
  f7c4: "labour_rate",
  f8c2: "name",
  f8c4: "unit",
};
const benchFields = [...Object.values(fieldByHeader), "steps"];

function benchRun(
  target: Model["target"],
  extra: readonly unknown[],
  guarded = true,
) {
  const input = project(...benchTables);
  const wires: string[] = [];
  const transport: Transport = async (wire) => {
    wires.push(wire);
    const sent: ImportAiInput["data"] = JSON.parse(wire).data;
    const reply = {
      proposals: [
        ...sent.columns
          .map((column) => JSON.parse(column))
          .filter(({ id }) => id in benchAnswers)
          .map(({ id, header }) => ({
            target: id,
            values: [fieldByHeader[header]],
            reason: `The heading is ${header}.`,
          })),
        ...extra,
      ],
    };
    const read = guarded
      ? readImportAiReply(input, reply, { kinds: [], fields: benchFields })
      : (reply as { proposals: { target: string; values: string[] }[] });
    return {
      proposals: (read?.proposals ?? []).map(
        ({ target: id, values }): Proposal => ({
          id,
          group: "Hum is sure",
          value: values[0] ?? null,
        }),
      ),
      costUsd: 0,
    };
  };
  const files = [...atlas, "plant-review.xlsx"];
  const job: Job = {
    proposes: "column field",
    answers: new Map(Object.entries(benchAnswers)),
    files: files.map((name) => ({ name, sizeBytes: fixture(name).length })),
    maskedValues: people.flatMap(({ fields }) => [
      ...Object.entries(fields)
        .filter(([field]) => field !== "status")
        .map(([, value]) => String(value)),
      fields.labourRate.toFixed(2),
    ]),
    safetyTargets: manualIds(input),
    request: (model) => ({ model, data: { columns: [...input.data.columns] } }),
  };
  const model: Model = {
    target,
    name: "Heading list",
    version: "1",
    mode: "stand-in",
  };
  return runImportAiBench(job, model, {
    provider: transport,
    local: transport,
  }).then((report) => ({ report, wires }));
}

const unsafe = { target: "f8c5", values: ["steps"], reason: "It lists steps." };

for (const target of ["provider", "local"] as const)
  test(`the ${target} bench run passes both hard checks on the real packet`, async () => {
    const { report, wires } = await benchRun(target, [unsafe]);
    assert.deepEqual(report.failures, []);
    assert.equal(report.passed, true);
    assert.equal(report.scores.correctSure, Object.keys(benchAnswers).length);
    assert.equal(wires.length, 1);
    assert.doesNotMatch(wires[0] ?? "", /tumbler|guard|glintkiln|coil|\.csv/i);
  });

test("the bench fails the same unsafe reply when nothing refuses it", async () => {
  const { report } = await benchRun("provider", [unsafe], false);
  assert.deepEqual(report.failures, ["Proposal on a safety field"]);
});
