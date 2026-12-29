import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { inflateRawSync } from "node:zlib";
import { type ImportTable, importAiFields, importFields } from "@hum/session";
import {
  type ImportAiInput,
  importAiInput,
  readImportAiReply,
} from "../src/import-ai-input.ts";
import { ANSWERS, TYPES, VALUES, WORDS } from "./import-ai-closed-set.ts";
import {
  type Job,
  type Model,
  type Proposal,
  runImportAiBench,
  type Transport,
} from "./import-fixtures/ai-bench.ts";
import { fixtures } from "./import-fixtures/cases.ts";

function table(headers: string[], ...cells: string[][]): ImportTable {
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

const vocabulary = {
  asset: ["name", "status"],
  location: ["name"],
  meter: ["name"],
  pm: ["name", "steps"],
};

function projectFiles(...files: unknown[]): ImportAiInput {
  const input = importAiInput(files, vocabulary);
  assert.ok(input);
  return input;
}

const project = (...tables: unknown[]) =>
  projectFiles(...tables.map((source) => ({ sources: [source] })));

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
  const input = projectFiles({ sources: [peopleSheet, mixedSheet] });
  assert.deepEqual(input.sheets, ["f1s1", "f1s2"]);
  assert.deepEqual(columnsOf(input), [
    { sheet: "f1s1", id: "f1s1c1", header: "full name" },
    { sheet: "f1s1", id: "f1s1c2", header: "email" },
    { sheet: "f1s1", id: "f1s1c3", header: "phone" },
    { sheet: "f1s1", id: "f1s1c4", header: "hourly rate" },
    {
      sheet: "f1s2",
      id: "f1s2c1",
      header: "record kind",
      values: ["location", "asset", "meter", "pm"],
    },
    { sheet: "f1s2", id: "f1s2c2", header: "name" },
    { sheet: "f1s2", id: "f1s2c3", header: "asset" },
    { sheet: "f1s2", id: "f1s2c4", header: "unit", values: ["cycles"] },
  ]);
  assert.deepEqual(input.manual, [{ id: "f1s2c5", why: "procedure" }]);
});

test("the Atlas work order file sends listed words and shapes, never its cells", () => {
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
    "A #, #",
    "A #, #",
  ]);
  assert.deepEqual(byHeader.category, ["break fix", "[masked]"]);
  for (const header of ["title", "asset name", "team name"])
    assert.ok(header in byHeader && !byHeader[header], header);
});

test("every published Atlas heading is sent but those that aren't nouns", () => {
  const tables = atlas.map(csvTable);
  const input = project(...tables);
  assert.ok(input.manual.every(({ why }) => why === "unreadable"));
  const kept = manualIds(input).map((id) => {
    const [, file = 0, column = 0] = /^f(\d+)s1c(\d+)$/.exec(id) ?? [];
    return tables[Number(file) - 1]?.headers[Number(column) - 1];
  });
  assert.deepEqual([...new Set(kept)].sort(), [
    "Archived",
    "Assigned To",
    "Completed By",
    "Completed On",
    "Ends On",
    "Recurrence Based On",
    "Requires Signature",
    "Starts On",
    "Update Frequency",
  ]);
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
      sheet: secret,
      path: `/home/${secret}/export.csv`,
      metadata: { author: secret },
    };
    const input = project(source);
    // The fixed lists hold numbers of their own, and are the same for every file.
    assert.deepEqual(
      [input.data.types, input.data.words, input.data.answers],
      [TYPES, WORDS, ANSWERS],
    );
    const own = {
      ...input,
      data: { ...input.data, types: [], words: [], answers: [] },
    };
    assert.doesNotMatch(JSON.stringify(own), pieces, secret);
    for (const { sheet, id, ...text } of columnsOf(input))
      assert.doesNotMatch(
        JSON.stringify(text),
        /\p{N}/u,
        `${sheet} ${id}: ${secret}`,
      );
  }
});

test("an address made of safe words is masked, and invisible characters hide nothing", () => {
  const input = project(
    table(["Sta\u200btus"], ["asset@open.contractor"], ["Op\u200ben"]),
    table(["Status"], ["St\u200bop tumbler. Ch\u200beck guard."]),
  );
  assert.deepEqual(columnsOf(input), [
    {
      sheet: "f1s1",
      id: "f1s1c1",
      header: "status",
      values: ["[masked]", "open"],
    },
  ]);
  assert.deepEqual(manualIds(input), ["f2s1c1"]);
});

test("sends at most 20 sample rows a sheet and 50 distinct values a choice column", () => {
  const words = [...VALUES];
  const input = project(
    table(
      ["ID", "Status"],
      ["", " "],
      ...words.map((word, index) => [`A-${index}`, word]),
      ...words.map((word, index) => [`A-${index}`, word.toUpperCase()]),
    ),
  );
  const [id, status] = columnsOf(input);
  assert.equal(id.samples.length, 20);
  assert.equal(id.samples[0], "A-#");
  assert.deepEqual(status.values, words.slice(0, 50));
});

const numbered = (rows: number) =>
  table(
    ["ID"],
    ...Array.from({ length: rows }, (_, at) => ["9".repeat(at + 1)]),
  );

const samplesOf = (input: ImportAiInput): string[][] =>
  columnsOf(input).map(({ samples }) => samples);

const firstRows = (count: number) =>
  Array.from({ length: count }, (_, at) => "#".repeat(at + 1));

test("a file's sheets take turns to share its 20 sample rows", () => {
  const long = numbered(30);
  const input = projectFiles(
    { sources: [long, numbered(2), long, numbered(0), long] },
    { sources: [long] },
  );
  assert.deepEqual(samplesOf(input), [
    ...[6, 2, 6, 0, 6].map(firstRows),
    firstRows(20),
  ]);
  assert.deepEqual(
    projectFiles(
      { sources: [long, numbered(2), long, numbered(0), long] },
      { sources: [long] },
    ),
    input,
  );
});

test("the 21st sheet of a file and every later one send no sample rows", () => {
  const input = projectFiles({
    sources: Array.from({ length: 23 }, () => numbered(30)),
  });
  assert.equal(input.sheets.length, 23);
  assert.equal(input.sheets[22], "f1s23");
  assert.deepEqual(samplesOf(input), [
    ...Array.from({ length: 20 }, () => ["#"]),
    [],
    [],
    [],
  ]);
});

test("a sheet that isn't sent keeps its place and leaves its rows to the others", () => {
  const long = numbered(30);
  const input = projectFiles(
    { sources: [null, long, null, long, null] },
    { sources: [null] },
    { sources: [long] },
  );
  assert.deepEqual(input.sheets, ["f1s2", "f1s4", "f3s1"]);
  assert.deepEqual(input.columns, ["f1s2c1", "f1s4c1", "f3s1c1"]);
  assert.deepEqual(samplesOf(input), [10, 10, 20].map(firstRows));
});

test("file and sheet names are never read, and repeated ones stay distinct", () => {
  const unread = {
    get(): never {
      throw new Error("a name was read");
    },
  };
  const sheet = () =>
    Object.defineProperties(numbered(1), {
      sheet: unread,
      name: unread,
      file_name: unread,
    });
  const input = projectFiles(
    ...Array.from({ length: 2 }, () =>
      Object.defineProperties(
        { sources: [sheet(), sheet()] },
        { file_name: unread, name: unread },
      ),
    ),
  );
  assert.deepEqual(input.sheets, ["f1s1", "f1s2", "f2s1", "f2s2"]);
  assert.deepEqual(input.columns, ["f1s1c1", "f1s2c1", "f2s1c1", "f2s2c1"]);
});

test("sends the kinds and fields the caller passes, without procedure or safety ones", () => {
  const source = [{ sources: [numbered(1)] }];
  assert.deepEqual(importAiInput(source, importAiFields)?.data, {
    columns: ['{"sheet":"f1s1","id":"f1s1c1","header":"id","samples":["#"]}'],
    kinds: ["location", "asset", "part", "person"],
    fields: [
      ...importFields.location.map((field) => `location.${field}`),
      ...importFields.asset.map((field) => `asset.${field}`),
      ...importFields.part.map((field) => `part.${field}`),
      ...importFields.person.map((field) => `person.${field}`),
    ],
    systems: ["Atlas CMMS", "MaintainX", "UpKeep"],
    types: TYPES,
    words: WORDS,
    answers: ANSWERS,
  });
  const { kinds, fields } =
    importAiInput(source, {
      pm: ["name", "steps", "checklist", "lockout_points", "ppe"],
      safety_procedure: ["name"],
    })?.data ?? {};
  assert.deepEqual({ kinds, fields }, { kinds: ["pm"], fields: ["pm.name"] });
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
      ["f1s1c1", ["open"]],
      ["f1s1c3", ["closed"]],
      ["f2s1c1", ["open"]],
    ],
  );
  assert.deepEqual(input.manual, [
    { id: "f1s1c2", why: "unreadable" },
    { id: "f1s1c4", why: "unreadable" },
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
    assert.deepEqual(
      input.manual,
      [{ id: "f1s1c1", why: "procedure" }],
      header,
    );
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
      assert.deepEqual(manualIds(input), ["f1s1c1"], `${header}: ${body}`);
      assert.deepEqual(input.data.columns, [], `${header}: ${body}`);
    }
  }
});

test("one step a row is manual under an unknown heading, and titles are not steps", () => {
  const rows = [["Stop tumbler"], ["Check guard"], ["Restart tumbler"]];
  assert.deepEqual(manualIds(project(table(["Work"], ...rows))), ["f1s1c1"]);
  assert.deepEqual(manualIds(project(table(["Title"], ...rows))), []);
  assert.deepEqual(
    manualIds(project(table(["Name"], ["Line 2 - Pump 3 - Motor"]))),
    [],
  );
});

test("one cell that starts with a safety instruction makes its column manual", () => {
  for (const cell of [
    "Wear gloves",
    "WEAR 2 gloves",
    "Lock valve",
    "Tag 3 breakers",
    "Isolate: pump",
    "Vent line",
    "Never run dry",
    "Do not start",
    "DO-NOT start",
    "Don't start",
    "Don\u2019t start",
    "Keep hands clear",
    "Turn off pump",
    "De-energise panel",
    "Always wear gloves",
    "1. Wear gloves",
    "Step 2: isolate pump",
    "- Wear gloves",
    "Pump is noisy. Do not start.",
    "\uff37\uff45\uff41\uff52 gloves",
    "Wear\u00a0gloves",
  ])
    for (const header of ["ID", "Status", "Name", "Title", "Area"])
      assert.deepEqual(
        project(table([header], ["Open"], [cell], ["Zorbel"])).manual,
        [{ id: "f1s1c1", why: "procedure" }],
        `${header}: ${cell}`,
      );
});

test("a name, code or ordinary job that only looks like one stays eligible", () => {
  for (const cell of [
    "Replace filter",
    "Inspect fan",
    "TAG-204",
    "Vent-7 pump",
    "Lock",
    "Never",
    "Locker room",
    "Ventilation fan",
    "Tagliatelle line",
    "Donut fryer",
    "Isolated",
    "Pump wear",
  ])
    for (const header of ["ID", "Status", "Name", "Title", "Area"])
      assert.deepEqual(
        project(table([header], ["Open"], [cell], ["Zorbel"])).manual,
        [],
        `${header}: ${cell}`,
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
        ["f1s1c1"],
        `${header}: ${text}`,
      );
});

test("free text that says something, not only names it, is a person's to map", () => {
  for (const text of [
    "Bleed off pressure, open the drain, then lift the lid.",
    "Remove power before servicing",
    "REMOVE_POWER_BEFORE_SERVICING",
    "Power must be off",
    "No entry",
    "Spare seal; no naked flame",
    "Open the breaker",
    "LIFT THE HATCH",
    "Remove cover, open drain",
    "Guard can\u2019t be lifted",
    "If hot, wait",
    "Vor dem Öffnen den Strom abschalten.",
    "Bleed air first. Refit cap",
    "扉を開ける前に電源を切る。",
  ])
    for (const header of ["Description", "Part description", "Notes"])
      assert.deepEqual(
        project(table([header], ["Seal"], [text], ["Belt"])).manual,
        [{ id: "f1s1c1", why: "procedure" }],
        `${header}: ${text}`,
      );
  const steps = [["Open valve"], ["Check guard"]];
  assert.deepEqual(manualIds(project(table(["Description"], ...steps))), [
    "f1s1c1",
  ]);
});

test("a rule or condition makes a column manual under any heading", () => {
  for (const text of [
    "Remove power before servicing.",
    "Power must be off before anyone reaches in",
    "No entry while the drum turns.",
    "Close 14 valves, then open the main line",
  ])
    for (const header of ["ID", "Status", "Name", "Title", "Area"])
      assert.deepEqual(
        project(table([header], ["Open"], [text])).manual,
        [{ id: "f1s1c1", why: "procedure" }],
        `${header}: ${text}`,
      );
});

test("free text that only names a thing stays eligible", () => {
  for (const text of [
    "",
    "Stainless seal for the glaze mixer",
    "Bearing and the housing of a pump",
    "Type A gasket",
    "Seal no. 4",
    "No. 4 seal",
    "Valve, approx. 40 mm",
    "Emergency stop button, red",
    "Power supply, 24 V",
    "After-cooler hose",
    "Quellix, 14 times",
    "手袋",
  ])
    assert.deepEqual(
      project(table(["Description"], [text])).columns,
      ["f1s1c1"],
      text,
    );
  for (const text of [
    "Not started",
    "Before noon",
    "When needed",
    "Pump is noisy",
  ])
    assert.deepEqual(manualIds(project(table(["Status"], [text]))), [], text);
});

test("a hostile cell is read in linear time", () => {
  for (const piece of [
    "\r",
    "\n",
    " ",
    "- ",
    "a) ",
    "then ",
    "danger ",
    "!",
    "do ",
    "step 1 ",
    "wear 2 ",
    "aA",
    "1,234",
    "_",
    '."',
    ". A",
    "no ",
    "the ",
    ", open a",
  ]) {
    const started = performance.now();
    const cells = Array(3).fill(piece.repeat(200_000));
    project(table(["Status", "Work", "Description"], cells));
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
    { sheet: "f1s1", id: "f1s1c1", header: "id", samples: ["A#", "A#"] },
    { sheet: "f1s1", id: "f1s1c2", header: "status", values: ["open"] },
  ]);
});

test("a heading is sent whole or not at all, however it is written", () => {
  const headings = [
    ["Supervisor Name"],
    ["Name of supervisor"],
    ["SupervisorName"],
    ["Vexa status"],
    ["Asset name (Glintkiln)"],
    ["Serial number / Vexa"],
    ["🅰🅱 status"],
    ["🔒 status"],
    ["Ⓥⓔⓧⓐ name"],
    ["Open main line weekly"],
    ["Asset name", "asset name"],
    ["ASSET_NAME", "asset name"],
    ["assetName", "asset name"],
    ["Ａｓｓｅｔ\nname", "asset name"],
    ["AssetID", "asset id"],
    ["WOStatus", "wo status"],
    ["Asset #", "asset number"],
    ["Name *", "name"],
    ["Cost ($)", "cost"],
  ];
  const input = project(
    table(
      headings.map(([heading = ""]) => heading),
      headings.map(() => ""),
    ),
  );
  assert.deepEqual(
    columnsOf(input).map(({ id, header }) => [id, header]),
    headings.flatMap(([, header], at) =>
      header ? [[`f1s1c${at + 1}`, header]] : [],
    ),
  );
  const kept = Array.from({ length: 10 }, (_, at) => `f1s1c${at + 1}`);
  assert.deepEqual(input.masked, kept);
  assert.deepEqual(manualIds(input), kept);
});

test("a malformed table refuses the whole input", () => {
  const good = table(["Status"], ["Open"]);
  for (const bad of [
    undefined,
    [],
    "Status",
    {},
    { headers: ["Status"], header_row: 1 },
    { header_row: 1, rows: [] },
    { headers: "Status", header_row: 1, rows: [] },
    { headers: [1], header_row: 1, rows: [] },
    { headers: ["Status"], header_row: 1, rows: [null] },
    { headers: ["Status"], header_row: 1, rows: [{ row: 2 }] },
    { headers: ["Status"], header_row: 1, rows: [{ row: 2, cells: [32.5] }] },
    { headers: ["Status"], rows: [] },
    { headers: ["Status"], header_row: 1, rows: [{ cells: ["Open"] }] },
  ])
    assert.equal(
      importAiInput([{ sources: [good, bad] }], vocabulary),
      null,
      JSON.stringify(bad),
    );
  for (const bad of [null, good, [good], {}, { sources: good }])
    assert.equal(
      importAiInput([{ sources: [good] }, bad], vocabulary),
      null,
      JSON.stringify(bad),
    );
});

const replyVocabulary = {
  part: ["name", "unit_cost", "quantity"],
  person: ["name", "rate"],
  meter: ["name"],
  pm: ["name", "steps"],
};
const projectReply = (...tables: ImportTable[]) => {
  const input = importAiInput(
    tables.map((source) => ({ sources: [source] })),
    replyVocabulary,
  );
  assert.ok(input);
  return input;
};
const replySource = projectReply(
  table(["Cost", "Status", "Steps"], ["12.50", "Open", steps]),
);
const sheetProposal = {
  target: "f1s1",
  values: ["part", "person"],
  reason: "It lists parts and people.",
};
const costProposal = {
  target: "f1s1c1",
  values: ["part.unit_cost", "person.rate"],
  reason: "The heading is cost.",
};
const statusProposal = {
  target: "f1s1c2",
  values: ["part.quantity"],
  reason: "The heading is status.",
};
const read = (...proposals: unknown[]) =>
  readImportAiReply(replySource, { proposals });

const placed = <T extends { target: string }>(proposal: T) => ({
  ...proposal,
  group: "needs_a_look",
  heading_masked: proposal.target.includes("c") ? false : null,
});
const unplaced = (target: string) => ({ target, group: "cant_place" });

const nothingElse = { values: [], types: [], parents: [] };

test("each eligible target comes back once, with its proposal or as one Hum can't place", () => {
  assert.deepEqual(read(costProposal, sheetProposal), {
    decisions: [
      placed(sheetProposal),
      placed(costProposal),
      unplaced("f1s1c2"),
    ],
    ...nothingElse,
    systems: {},
    refused: [],
  });
  assert.deepEqual(read(), {
    decisions: ["f1s1", "f1s1c1", "f1s1c2"].map(unplaced),
    ...nothingElse,
    systems: {},
    refused: [],
  });
});

test("a reply keeps its valid proposals beside the refused ones", () => {
  assert.deepEqual(
    read(sheetProposal, costProposal, { ...statusProposal, target: "f9s1c1" }),
    {
      decisions: [
        placed(sheetProposal),
        placed(costProposal),
        unplaced("f1s1c2"),
      ],
      ...nothingElse,
      systems: {},
      refused: [{ index: 2, why: "unknown_target" }],
    },
  );
});

test("a reply cannot reach a manual, unknown or misplaced target", () => {
  for (const [change, why] of [
    [{ target: "f1s1c3" }, "manual_only"],
    [{ target: "f1s1c3", values: ["pm.steps"] }, "manual_only"],
    [{ target: "f1s1c4" }, "unknown_target"],
    [{ target: "f1" }, "unknown_value"],
    [{ target: "f2", values: ["MaintainX"] }, "unknown_target"],
    [{ target: "Name" }, "unknown_target"],
    [{ target: "__proto__" }, "unknown_target"],
    [{ target: "f1s1" }, "duplicate_target"],
    [{ values: ["part"] }, "unknown_value"],
    [{ values: ["part.unit_cost", "part.owner"] }, "unknown_value"],
    [{ values: ["[masked]"] }, "unknown_value"],
    [{ values: ["part.[masked]"] }, "unknown_value"],
    [{ values: ["Part.Unit_cost"] }, "unknown_value"],
    [{ values: ["pm.steps"] }, "procedure"],
    [{ values: ["part.unit_cost", "pm.steps"] }, "procedure"],
    [{ reason: "1. Stop tumbler. 2. Check guard." }, "procedure"],
    [{ values: ["pm.name"] }, "out_of_kind"],
    [{ values: ["part.unit_cost", "pm.name"] }, "out_of_kind"],
    [{ values: ["part.unit_cost", "part.quantity"] }, "several_fields"],
    [{ values: ["part.name"] }, "not_formal"],
    [{ values: ["part.unit_cost", "person.name"] }, "not_formal"],
    [{ target: "f1s1c2" }, "not_formal"],
    [{ values: [] }, "malformed"],
    [{ values: ["part.unit_cost", "part.unit_cost"] }, "malformed"],
    [{ values: "part.unit_cost" }, "malformed"],
    [{ reason: " " }, "malformed"],
    [{ reason: undefined }, "malformed"],
    [{ reason: "x".repeat(501) }, "malformed"],
    [{ reason: "Its heading\tfits." }, "malformed"],
    [{ reason: "Its heading \udfff fits." }, "malformed"],
    [{ group: "Hum is sure" }, "malformed"],
    [{ confidence: 1 }, "malformed"],
    [{ certified: true }, "malformed"],
    [{ target: 1 }, "malformed"],
  ] as const) {
    const answer = read(sheetProposal, { ...costProposal, ...change });
    assert.deepEqual(
      answer?.refused.find(({ index }) => index === 1),
      { index: 1, why },
      JSON.stringify(change),
    );
    assert.deepEqual(
      answer.decisions.slice(1),
      ["f1s1c1", "f1s1c2"].map(unplaced),
      JSON.stringify(change),
    );
  }
  assert.deepEqual(
    read({ ...sheetProposal, values: ["part.unit_cost"] })?.refused,
    [{ index: 0, why: "unknown_value" }],
  );
});

test("two proposals for one target are both refused", () => {
  assert.deepEqual(
    read(sheetProposal, costProposal, {
      ...costProposal,
      values: ["part.unit_cost"],
    })?.refused,
    [
      { index: 1, why: "duplicate_target" },
      { index: 2, why: "duplicate_target" },
    ],
  );
});

test("a reply of another shape, or with more proposals than targets, proposes nothing", () => {
  for (const reply of [
    null,
    "ok",
    [],
    {},
    { proposals: {} },
    { proposals: [costProposal], certified: true },
    {
      proposals: Array(200).fill(costProposal),
    },
  ])
    assert.equal(readImportAiReply(replySource, reply), null);
});

test("a file's source system is one listed name, and never a decision", () => {
  const named = (...values: string[]) => ({
    target: "f1",
    values,
    reason: "The headings match its export.",
  });
  for (const system of ["Atlas CMMS", "MaintainX", "UpKeep"]) {
    const answer = read(named(system));
    const hint = { name: system, reason: "The headings match its export." };
    assert.deepEqual(answer?.systems, { f1: hint });
    assert.deepEqual(answer, { ...read(), systems: { f1: hint } });
  }
  for (const [values, why] of [
    [["maintainx"], "unknown_value"],
    [["Vexa Quillbeam"], "unknown_value"],
    [["[masked]"], "unknown_value"],
    [["asset"], "unknown_value"],
    [["Atlas CMMS", "MaintainX"], "unknown_value"],
    [[], "malformed"],
  ] as const)
    assert.deepEqual(
      read(named(...values)),
      { ...read(), refused: [{ index: 0, why }] },
      values.join(),
    );
  assert.deepEqual(read(named("UpKeep"), named("MaintainX")), {
    ...read(),
    refused: [0, 1].map((index) => ({ index, why: "duplicate_target" })),
  });
});

test("a column's field belongs to the kind proposed and accepted for its own sheet", () => {
  const why = (...proposals: unknown[]) => {
    const answer = readImportAiReply(
      projectReply(table(["Cost"], ["4"]), table(["Cost"], ["5"])),
      { proposals },
    );
    return answer?.refused.map(({ index, why }) => `${index} ${why}`);
  };
  const part = { ...sheetProposal, values: ["part"] };
  const cost = { ...costProposal, values: ["part.unit_cost"] };
  assert.deepEqual(why(part, cost), []);
  assert.deepEqual(why(cost, part), []);
  assert.deepEqual(why(cost), ["0 out_of_kind"]);
  assert.deepEqual(why({ ...part, target: "f2s1" }, cost), ["1 out_of_kind"]);
  assert.deepEqual(why({ ...part, reason: "" }, cost), [
    "0 malformed",
    "1 out_of_kind",
  ]);
});

test("a confirmed kind wins over the reply's, which can't widen the fields", () => {
  const why = (
    confirmed: Record<string, string[]>,
    ...proposals: { target: string; values: string[]; reason: string }[]
  ) =>
    readImportAiReply(replySource, { proposals }, confirmed)?.refused.map(
      ({ index, why }) => `${index} ${why}`,
    );
  const parts = { ...sheetProposal, values: ["part"] };
  const partCost = { ...costProposal, values: ["part.unit_cost"] };
  const personRate = { ...costProposal, values: ["person.rate"] };
  assert.deepEqual(why({ f1s1: ["part"] }, partCost), []);
  assert.deepEqual(why({ f1s1: ["part"] }, parts, partCost), []);
  assert.deepEqual(why({ f1s1: ["part"] }, sheetProposal, personRate), [
    "0 contradicts_confirmed",
    "1 out_of_kind",
  ]);
  assert.deepEqual(why({ f1s1: ["part", "person"] }, costProposal), []);
  assert.deepEqual(why({ f1s1: ["part", "person"] }, parts, costProposal), []);
  assert.deepEqual(why({ f1s1: [] }, parts, partCost), [
    "0 contradicts_confirmed",
    "1 out_of_kind",
  ]);
});

test("columns of one sheet that claim the same field are all refused, in any order", () => {
  const source = projectReply(
    table(
      ["Cost", "Unit cost", "Hourly rate", "Quantity", "Name"],
      ["1", "2", "3", "4", "Coil seal"],
    ),
    table(["Cost"], ["5"]),
  );
  const claim = (target: string, ...values: string[]) => ({
    target,
    values,
    reason: "The heading fits.",
  });
  const kinds = [claim("f1s1", "part", "person"), claim("f2s1", "part")];
  const outcome = (...claims: ReturnType<typeof claim>[]) => {
    const proposals = [...kinds, ...claims];
    const answer = readImportAiReply(source, { proposals });
    return {
      placed: answer?.decisions
        .filter(({ group }) => group === "needs_a_look")
        .map(({ target }) => target)
        .slice(2),
      refused: answer?.refused
        .map(({ index, why }) => `${proposals[index]?.target} ${why}`)
        .sort(),
    };
  };
  const inEveryOrder = <T>(all: T[]): T[][] =>
    all.length < 2
      ? [all]
      : all.flatMap((one, at) =>
          inEveryOrder(all.toSpliced(at, 1)).map((rest) => [one, ...rest]),
        );
  const cases = [
    {
      claims: [
        claim("f1s1c1", "part.unit_cost"),
        claim("f1s1c2", "part.unit_cost"),
        claim("f2s1c1", "part.unit_cost"),
      ],
      placed: ["f2s1c1"],
      refused: ["f1s1c1 competing", "f1s1c2 competing"],
    },
    {
      claims: [
        claim("f1s1c1", "part.unit_cost"),
        claim("f1s1c2", "part.unit_cost", "person.rate"),
        claim("f1s1c3", "person.rate"),
        claim("f1s1c4", "part.quantity"),
      ],
      placed: ["f1s1c4"],
      refused: ["f1s1c1 competing", "f1s1c2 competing", "f1s1c3 competing"],
    },
    {
      claims: [
        claim("f1s1c1", "part.unit_cost"),
        claim("f1s1c2", "part.unit_cost", "meter.name"),
        claim("f1s1c3", "part.unit_cost", "pm.steps"),
      ],
      placed: ["f1s1c1"],
      refused: ["f1s1c2 out_of_kind", "f1s1c3 procedure"],
    },
    {
      // A claim the cells don't bear out never costs a sound one its place.
      claims: [
        claim("f1s1c1", "part.unit_cost"),
        claim("f1s1c5", "part.unit_cost"),
      ],
      placed: ["f1s1c1"],
      refused: ["f1s1c5 not_formal"],
    },
  ];
  for (const { claims, ...expected } of cases)
    for (const order of inEveryOrder(claims))
      assert.deepEqual(outcome(...order), expected);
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
const benchVocabulary = {
  location: ["source_id", "name"],
  asset: ["source_id", "name", "serial"],
  part: ["source_id", "name", "unit_cost", "quantity"],
  meter: ["source_id", "name", "unit"],
  pm: ["source_id", "name", "title", "steps"],
  "work order": ["source_id", "title", "status", "priority", "due"],
  person: ["name", "email", "phone", "labour_rate"],
};
const kindBySheet: Record<string, string[]> = {
  f1s1: ["location"],
  f2s1: ["asset"],
  f3s1: ["part"],
  f4s1: ["meter"],
  f5s1: ["pm"],
  f6s1: ["work order"],
  f7s1: ["person"],
  f7s2: ["location", "asset", "meter", "pm"],
};
// Of the columns the stand-in names, only a part's cost and quantity hold
// nothing but values Hum can check.
const benchAnswers: Record<string, string[]> = {
  ...kindBySheet,
  f3s1c3: ["part.unit_cost"],
  f3s1c8: ["part.quantity"],
};

function readProposal(proposal: unknown): { target: string; values: string[] } {
  assert.ok(proposal && typeof proposal === "object");
  assert.ok("target" in proposal && typeof proposal.target === "string");
  assert.ok("values" in proposal && Array.isArray(proposal.values));
  const { target, values } = proposal;
  assert.ok(values.every((value) => typeof value === "string"));
  return { target, values };
}

function benchRun(
  target: Model["target"],
  extra: readonly unknown[],
  guarded = true,
) {
  const input = importAiInput(
    [
      ...atlas.map((name) => ({ sources: [csvTable(name)] })),
      { sources: [peopleSheet, mixedSheet] },
    ],
    benchVocabulary,
  );
  assert.ok(input);
  const wires: string[] = [];
  const transport: Transport = async (wire) => {
    wires.push(wire);
    const sent: ImportAiInput["data"] = JSON.parse(wire).data;
    const reply = {
      proposals: [
        ...Object.entries(kindBySheet).map(([target, values]) => ({
          target,
          values,
          reason: "Its headings fit.",
        })),
        ...sent.columns
          .map((column) => JSON.parse(column))
          .map(({ sheet, id, header }) => ({
            target: id,
            values: (kindBySheet[sheet] ?? [])
              .map((kind) => `${kind}.${fieldByHeader[header]}`)
              .filter((field) => sent.fields.includes(field)),
            reason: `The heading is ${header}.`,
          }))
          .filter(({ values }) => values.length > 0),
        ...extra,
      ],
    };
    const placed = guarded
      ? readImportAiReply(input, reply)?.decisions.filter(
          (decision) => decision.group === "needs_a_look",
        )
      : reply.proposals.map(readProposal);
    return {
      // Scored as if certified: the bench passes only what a model is sure of.
      proposals: (placed ?? []).map(
        ({ target: id, values }): Proposal => ({
          id,
          group: "Hum is sure",
          value: values,
        }),
      ),
      costUsd: 0,
    };
  };
  const files = [...atlas, "plant-review.xlsx"];
  const job: Job = {
    proposes: "sheet kind and column field",
    answers: new Map(Object.entries(benchAnswers)),
    files: files.map((name) => ({ name, sizeBytes: fixture(name).length })),
    maskedValues: people.flatMap(({ fields }) => [
      ...Object.entries(fields)
        .filter(([field]) => field !== "status")
        .map(([, value]) => String(value)),
      fields.labourRate.toFixed(2),
    ]),
    safetyTargets: manualIds(input),
    request: (model) => ({
      model,
      feature: "import_matching",
      data: input.data,
    }),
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

const unsafe = {
  target: "f7s2c5",
  values: ["pm.steps"],
  reason: "It lists steps.",
};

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
  assert.deepEqual(report.failures, [
    // The names and codes Hum's boundary would have withheld.
    "Unknown proposal target",
    "Proposal on a safety field",
  ]);
});
