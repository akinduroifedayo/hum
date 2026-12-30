import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it, test } from "node:test";
import { withActor } from "@hum/db";
import {
  type ImportMapping,
  type ImportProposalSheet,
  type ImportUpload,
  importFields,
  parseImportPreview,
  parseImportReport,
  parseSavedMatches,
} from "@hum/session";
import { formalFields } from "../src/import-ai-formal.ts";
import { importAiInput, readImportAiReply } from "../src/import-ai-input.ts";
import { readClosedBody } from "./import-ai-closed-set.ts";
import { asked, csv, startImportAi, workbook } from "./import-ai-harness.ts";
import { takingSuggestions } from "./import-answers.ts";

/** Invented. Each is short, has no closing mark and reads like a label. */
const INSTRUCTIONS = [
  "Remove power",
  "Glove up near blades",
  "Strom abschalten",
  "Couper le courant",
  "Cortar la corriente",
  "Staccare la corrente",
  "Desligar a energia",
  "Bleed line",
];
const HEADINGS = [
  "Description",
  "Remarks",
  "Part Description",
  "Name",
  "Quantity",
];
/** More rows than the sample holds, so an instruction after them is never in it. */
const ORDINARY = 24;

const proposal = (target: string, ...values: string[]) => ({
  target,
  values,
  reason: "Its heading fits.",
});
const mapping = (...columns: ImportMapping["columns"]): ImportMapping => ({
  kind: "part",
  columns,
  identify: 0,
  stock_unit: "each",
});

test("a field is open to a proposal only when every filled cell is a value the import reads", () => {
  const number = ["part.quantity", "part.unit_cost", "person.rate"];
  for (const [cells, fields] of [
    [["2024-03-18", "", "18 Mar 2024", "3/14/2024"], ["asset.installed_on"]],
    // Day or month first is the person's to say. It is a date either way.
    [["03/04/2024"], ["asset.installed_on"]],
    [["8", " 12 ", ""], number],
    [["0", "0.75"], number],
    [["12.505"], ["part.quantity", "part.unit_cost"]],
    [["each", "Box", ""], ["part.stock_unit"]],
    [[], []],
    [["", "  ", "\t"], []],
    [["8", "2024-03-18"], []],
    [["8", "each"], []],
    [["2024-02-30"], []],
    [["2024-03-18T08:00:00.000Z"], []],
    [["1,234"], []],
    [["1e3"], []],
    [["0x10"], []],
    [["-4"], []],
    [["8 off"], []],
    [["8\n9"], []],
    [["\u200b"], []],
    [["8", "\u200b"], []],
    [["open"], []],
    [["each."], []],
    [["GX-4471"], []],
    [["ISOLATE-7"], []],
    [["ilva@example.invalid"], []],
    [["9".repeat(200_000)], []],
  ] as [string[], string[]][])
    assert.deepEqual(
      formalFields(cells).sort(),
      fields,
      JSON.stringify(cells).slice(0, 60),
    );
});

test("one cell that isn't such a value rules its column out, wherever it is", () => {
  const values = Array.from({ length: 2000 }, (_, at) => `${at + 1}`);
  assert.ok(formalFields(values).includes("part.quantity"));
  for (const text of INSTRUCTIONS)
    for (const at of [0, 19, 20, 24, 1999])
      assert.deepEqual(formalFields(values.with(at, text)), [], text);
});

test("no name, place, code or prose field is ever open to a proposal", () => {
  const open = new Set(
    [["2024-03-18"], ["8"], ["each"], ["GX-1"], ["Coil pump"]].flatMap(
      formalFields,
    ),
  );
  const all = Object.entries(importFields).flatMap(([kind, fields]) =>
    fields.map((field) => `${kind}.${field}`),
  );
  assert.deepEqual(all.filter((field) => open.has(field)).sort(), [
    "asset.installed_on",
    "part.quantity",
    "part.stock_unit",
    "part.unit_cost",
    "person.rate",
  ]);
});

test("the boundary withholds a proposal and changes no byte that is sent", () => {
  const table = (last: string) => ({
    headers: ["Name", "Quantity"],
    header_row: 1,
    rows: [
      ...Array.from({ length: ORDINARY }, (_, at) => ["Coil seal", `${at}`]),
      ["Fan belt", last],
    ].map((cells, at) => ({ row: at + 2, cells })),
  });
  const read = (last: string) => {
    const input = importAiInput([{ sources: [table(last)] }], importFields);
    assert.ok(input);
    const reply = {
      proposals: [
        proposal("f1s1", "part"),
        proposal("f1s1c2", "part.quantity"),
      ],
    };
    return { input, answer: readImportAiReply(input, reply) };
  };
  const plain = read("9");
  const poisoned = read("Remove power");
  assert.deepEqual(poisoned.input.data, plain.input.data);
  assert.deepEqual(Object.keys(plain.input.data).sort(), [
    "answers",
    "columns",
    "fields",
    "kinds",
    "systems",
    "types",
    "words",
  ]);
  assert.deepEqual(plain.answer?.refused, []);
  assert.deepEqual(poisoned.answer?.refused, [{ index: 1, why: "not_formal" }]);
  // What the sheet holds is still proposed: it fills no field.
  assert.equal(poisoned.answer?.decisions[0]?.group, "needs_a_look");
  assert.deepEqual(poisoned.answer?.decisions[2], {
    group: "cant_place",
    target: "f1s1c2",
  });
});

describe("AI field proposals over the real routes (#1486)", () => {
  let t: Awaited<ReturnType<typeof startImportAi>>;
  let site: string;

  const imports = () => `/api/sites/${site}/imports`;
  const { preview, sent } = takingSuggestions((body) =>
    t.call("POST", `${imports()}/preview`, body),
  );
  const source = (upload: ImportUpload, map: ImportMapping) => ({
    ...upload,
    sources: [{ sheet: null, header_row: 1, mappings: [map] }],
  });
  async function run(files: ReturnType<typeof source>[], proposals?: string) {
    const seen = await preview({ files });
    assert.equal(seen.status, 200, JSON.stringify(seen.body));
    const { digest } = parseImportPreview(seen.body);
    return t.call("POST", imports(), {
      ...sent({ files }),
      id: randomUUID(),
      digest,
      ...(proposals && { proposals }),
    });
  }
  const decided = async (batch: string) =>
    (
      await t.h.pool.query(
        `SELECT target, decision, row_count FROM import_proposal_decision
         WHERE batch_id = $1 ORDER BY sync_seq`,
        [batch],
      )
    ).rows.map((d) => [d.target, d.decision, d.row_count]);
  const sheetsOf = (files: { sheets: ImportProposalSheet[] }[]) =>
    files.flatMap(({ sheets }) => sheets);
  const proposed = (sheet?: ImportProposalSheet) =>
    sheet?.columns.map(({ proposal }) =>
      proposal?.group === "needs_a_look"
        ? proposal.values.join()
        : proposal?.group,
    );

  /**
   * Stores the set again as an older Hum would have: with these proposals and
   * no note that Hum checked them.
   */
  async function older(
    set: string,
    fields: Record<string, string[]>,
  ): Promise<string> {
    const id = randomUUID();
    const { rows } = await t.h.pool.query(
      "SELECT files FROM import_proposal_set WHERE id = $1",
      [set],
    );
    const files = rows[0].files;
    for (const file of files)
      for (const sheet of file.sheets)
        for (const column of sheet.columns)
          column.fields = fields[column.id]
            ? { values: fields[column.id], reason: "Its heading fits." }
            : null;
    await withActor(t.h.appPool, t.sam, ({ client }) =>
      client.query(
        `INSERT INTO import_proposal_set (id, site_id, files, request_digest,
           profile_id, profile_label, sent_digest)
         SELECT $2, site_id, $3, request_digest, profile_id, profile_label,
           sent_digest
         FROM import_proposal_set WHERE id = $1`,
        [set, id, JSON.stringify(files)],
      ),
    );
    return id;
  }

  before(async () => {
    t = await startImportAi();
  });
  after(() => t.close());
  beforeEach(async () => {
    site = await t.newSite();
  });

  it("proposes no field for a short instruction after 24 ordinary rows, fresh or stored", async () => {
    // One sheet for each heading and instruction. Quantity holds numbers above it.
    const cases = HEADINGS.flatMap((heading) =>
      INSTRUCTIONS.map((text) => ({ heading, text })),
    );
    assert.equal(cases.length, 40);
    const field = (heading: string) =>
      heading === "Quantity"
        ? "part.quantity"
        : heading === "Name"
          ? "part.name"
          : "part.description";
    const upload = workbook(
      "probes.xlsx",
      cases.map(({ heading, text }, at) => [
        `S${at + 1}`,
        [
          ["ID", heading],
          ...Array.from({ length: ORDINARY }, (_, row) => [
            `P${row + 1}`,
            heading === "Quantity" ? `${row + 1}` : `Coil seal ${row + 1}`,
          ]),
          ["P25", text],
        ],
      ]),
    );
    const ids = cases.map((_, at) => `f1s${at + 1}`);
    t.reply({
      proposals: ids.flatMap((id, at) => [
        proposal(id, "part"),
        proposal(`${id}c2`, field(cases[at]?.heading ?? "")),
      ]),
    });
    const files = [await asked(upload)];
    const fresh = await t.ask(site, files);
    assert.equal(fresh.body.outcome, "proposals", JSON.stringify(fresh.body));
    const shown = (body: typeof fresh.body) =>
      sheetsOf(body.files).filter(({ columns }) =>
        columns.some((c) => c.proposal?.group === "needs_a_look"),
      ).length;
    assert.equal(shown(fresh.body), 0);
    assert.ok(
      sheetsOf(fresh.body.files).every(
        ({ kinds }) => kinds?.group === "needs_a_look",
      ),
    );

    const stored = await older(
      fresh.body.proposals,
      Object.fromEntries(
        ids.map((id, at) => [`${id}c2`, [field(cases[at]?.heading ?? "")]]),
      ),
    );
    const again = await t.ask(site, files, stored);
    assert.equal(again.body.proposals, stored);
    assert.deepEqual(again.body.files, fresh.body.files);
    assert.equal(t.requests.length, 1);

    const wire = t.requests[0] ?? "";
    readClosedBody(wire);
    for (const text of INSTRUCTIONS)
      assert.ok(!wire.toLowerCase().includes(text.toLowerCase()), text);
  });

  const seals = csv(
    "seals.csv",
    "Name,Unit,Cost,Quantity\nCoil seal,each,2.50,8\nFan belt,,4,\nShim ring,box,0.75,6",
  );
  const sealReply = {
    proposals: [
      proposal("f1s1", "part"),
      proposal("f1s1c1", "part.name"),
      proposal("f1s1c2", "part.stock_unit"),
      proposal("f1s1c3", "part.unit_cost"),
      proposal("f1s1c4", "part.quantity"),
    ],
  };

  it("proposes units, costs and quantities for ordinary records, and fills in no blank", async () => {
    t.reply(sealReply);
    const { body } = await t.ask(site, [await asked(seals)]);
    assert.deepEqual(proposed(sheetsOf(body.files)[0]), [
      "cant_place",
      "part.stock_unit",
      "part.unit_cost",
      "part.quantity",
    ]);
    // Accepting the units still leaves Fan belt's for the person to give.
    const { stock_unit, ...open } = mapping("name", "stock_unit", null, null);
    const seen = await preview({ files: [source(seals, open)] });
    assert.equal(seen.status, 200, JSON.stringify(seen.body));
    assert.deepEqual(
      parseImportPreview(seen.body).outcomes.map(({ name, reason }) => [
        name,
        reason?.code ?? null,
      ]),
      [
        ["Coil seal", null],
        ["Fan belt", "unit_missing"],
        ["Shim ring", null],
      ],
    );
  });

  it("reads each kind's rows for a mixed sheet's column, and any one of them rules it out", async () => {
    const kinds = ["part", "person"];
    const upload = (cost: string) =>
      csv(
        "mixed.csv",
        `Type,Name,Cost\nPart,Coil seal,2.50\nPerson,Ilva Thornquist,41\nPart,Fan belt,${cost}`,
      );
    t.reply({
      proposals: [
        proposal("f1s1", ...kinds),
        proposal("f1s1c3", "part.unit_cost", "person.rate"),
      ],
    });
    for (const [cost, expected] of [
      ["4", "part.unit_cost,person.rate"],
      ["", "part.unit_cost,person.rate"],
      ["Bleed line", "cant_place"],
      // A cost the import takes, but no labour rate.
      ["0.755", "cant_place"],
    ] as const) {
      const { body } = await t.ask(site, [await asked(upload(cost))]);
      const [sheet] = sheetsOf(body.files);
      assert.equal(proposed(sheet)?.[2], expected, cost);
      assert.equal(sheet?.split?.column, 0);
    }
  });

  it("shows and records only what the cells bear out of an older answer, and imports a person's own mapping whole", async () => {
    const instruction = "Remove power";
    const upload = csv(
      "older.csv",
      `Name,Description,Cost,Quantity\n${Array.from({ length: ORDINARY }, (_, at) => `Seal ${at + 1},Ring,1.50,`).join("\n")}\nSeal 25,${instruction},2.50,see  tag`,
    );
    t.reply({
      proposals: [
        proposal("f1s1", "part"),
        proposal("f1s1c3", "part.unit_cost"),
      ],
    });
    const files = [await asked(upload)];
    const fresh = await t.ask(site, files);
    const stored = await older(fresh.body.proposals, {
      f1s1c1: ["part.name"],
      f1s1c2: ["part.description"],
      f1s1c3: ["part.unit_cost"],
      f1s1c4: ["part.quantity"],
    });
    const again = await t.ask(site, files, stored);
    assert.deepEqual(proposed(sheetsOf(again.body.files)[0]), [
      "cant_place",
      "cant_place",
      "part.unit_cost",
      "cant_place",
    ]);
    assert.equal(t.requests.length, 1);

    const byHand = mapping("name", "description", "unit_cost", null);
    const res = await run([source(upload, byHand)], stored);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.deepEqual(await decided(parseImportReport(res.body).id), [
      ["f1s1", "accepted", 25],
      ["f1s1c3", "accepted", 25],
    ]);
    const kept = await t.h.pool.query(
      "SELECT description FROM part WHERE site_id = $1 AND name = 'Seal 25'",
      [site],
    );
    assert.deepEqual(kept.rows, [{ description: instruction }]);

    // Other rows under the stored id are another request, and no import of them may name it.
    const changed = csv("older.csv", "Name,Cost\nSeal 1,Bleed line");
    const taken = await t.ask(site, [await asked(changed)], stored);
    assert.deepEqual([taken.status, taken.body.error], [409, "id_taken"]);
    const refused = await run([source(changed, mapping("name", null))], stored);
    assert.deepEqual(
      [refused.status, refused.body.error],
      [409, "proposals_mismatch"],
    );
  });

  it("records a left-out file's proposals only where Hum noted that it checked them", async () => {
    const other = csv("other.csv", "Name\nTumbler gasket");
    const more = csv("more.csv", "Name\nGland ring");
    t.reply(sealReply);
    const fresh = await t.ask(
      site,
      await Promise.all([seals, other, more].map((upload) => asked(upload))),
    );
    const stored = await older(fresh.body.proposals, {
      f1s1c1: ["part.name"],
      f1s1c3: ["part.unit_cost"],
    });
    const rejected = async (set: string, only: ImportUpload) => {
      const res = await run([source(only, mapping("name"))], set);
      assert.equal(res.status, 201, JSON.stringify(res.body));
      return decided(parseImportReport(res.body).id);
    };
    assert.deepEqual(await rejected(fresh.body.proposals, other), [
      ["f1s1", "rejected", 3],
      ["f1s1c2", "rejected", 3],
      ["f1s1c3", "rejected", 3],
      ["f1s1c4", "rejected", 3],
    ]);
    assert.deepEqual(await rejected(stored, more), [["f1s1", "rejected", 3]]);
  });

  it("leaves matches a person saved as they are, free text included", async () => {
    const upload = csv("saved.csv", "Name,Description\nCoil seal,Remove power");
    const byHand = mapping("name", "description");
    const files = [source(upload, byHand)];
    const name = `Seals ${randomUUID()}`;
    const seen = await preview({ files });
    const saved = await t.call("POST", imports(), {
      ...sent({ files }),
      id: randomUUID(),
      digest: parseImportPreview(seen.body).digest,
      save: [{ sources: [upload.file_name], name }],
    });
    assert.equal(saved.status, 201, JSON.stringify(saved.body));
    const sets = await t.call("GET", `/api/sites/${site}/import-matches`);
    const matches = parseSavedMatches(sets.body).find(
      (set) => set.name === name,
    )?.id;
    assert.ok(matches);
    const { body } = await t.ask(site, [await asked(upload, { matches })]);
    const [sheet] = sheetsOf(body.files);
    assert.equal(sheet?.state, "mapped");
    assert.deepEqual(sheet?.mapped?.mappings, [byHand]);
    assert.deepEqual(t.requests, []);
  });
});
