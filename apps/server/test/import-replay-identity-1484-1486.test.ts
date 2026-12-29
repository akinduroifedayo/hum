import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { withActor } from "@hum/db";
import {
  type ImportMapping,
  type ImportProposalSheet,
  type ImportUpload,
  importTable,
  parseImportPreview,
} from "@hum/session";
import {
  importDecisions,
  type StoredFile,
  type StoredSheet,
} from "../src/import-decisions.ts";
import { readSources } from "../src/import-sources.ts";
import { asked, csv, startImportAi, workbook } from "./import-ai-harness.ts";
import { takingSuggestions } from "./import-answers.ts";

// #1484 beside #1486: an import records a decision only on a proposal the
// screen shows, and only for the file it was about. All names are invented.

const proposal = (target: string, ...values: string[]) => ({
  target,
  values,
  reason: `Its heading fits ${target}.`,
});
const mapping = (
  kind: ImportMapping["kind"],
  ...columns: ImportMapping["columns"]
): ImportMapping => ({ kind, columns, identify: columns.indexOf("name") });
const source = (
  sheet: string | null,
  mappings: ImportMapping[],
  extra: object = {},
) => ({ sheet, header_row: 1, mappings, ...extra });

/** Two places and parts, told apart by a column. */
const list = [
  ["Type", "Name", "Unit"],
  ["Location", "Bay 7", ""],
  ["Part", "Coil seal", "each"],
];
const text = list.map((row) => row.join(",")).join("\r\n");
const split = {
  column: 0,
  choices: [
    { value: "Location", kind: "location" },
    { value: "Part", kind: "part" },
  ],
};
const divided = [
  mapping("location", null, "name", null),
  mapping("part", null, "name", "stock_unit"),
];
const yard = csv("yard.csv", "Name\r\nYard 3\r\n");
const yardAsIs = {
  ...yard,
  sources: [source(null, [mapping("location", "name")])],
};
const yardTaken = ["f3s1", "kinds", "accepted"];

describe("which proposals an import decided on (#1484, #1486)", () => {
  let t: Awaited<ReturnType<typeof startImportAi>>;
  let site: string;

  const post = (path: string, body: unknown) =>
    t.call("POST", `/api/sites/${site}/imports${path}`, body);
  const stored = async (id: string) =>
    (
      await t.h.pool.query("SELECT * FROM import_proposal_set WHERE id = $1", [
        id,
      ])
    ).rows[0] as { files: StoredFile[] };

  /** Keeps an answer again under a new id, as another Hum might have stored it. */
  async function legacy(
    set: string,
    change: (files: StoredFile[]) => void,
  ): Promise<string> {
    const { files } = await stored(set);
    change(files);
    const id = randomUUID();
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

  async function propose(proposals: object[], ...uploads: ImportUpload[]) {
    t.reply({ proposals });
    const files = await Promise.all(uploads.map((upload) => asked(upload)));
    const { body } = await t.ask(site, files);
    assert.equal(body.outcome, "proposals", JSON.stringify(body));
    return { files, set: body.proposals as string };
  }

  async function run(files: object[], proposals: string) {
    const answers = takingSuggestions((body) => post("/preview", body));
    const seen = await answers.preview({ files });
    assert.equal(seen.status, 200, JSON.stringify(seen.body));
    return post("", {
      ...answers.sent({ files }),
      id: randomUUID(),
      digest: parseImportPreview(seen.body).digest,
      proposals,
    });
  }

  /** What the import recorded, and that it left the answer as it was. */
  async function decided(files: object[], set: string) {
    const [kept, sent] = [await stored(set), t.requests.length];
    const { status, body } = await run(files, set);
    assert.equal(status, 201, JSON.stringify(body));
    assert.deepEqual(await stored(set), kept);
    assert.equal(t.requests.length, sent);
    const { rows } = await t.h.pool.query(
      `SELECT target, about, decision, proposed FROM import_proposal_decision
       WHERE batch_id = $1 ORDER BY sync_seq`,
      [body.id],
    );
    return rows;
  }
  const brief = (rows: Awaited<ReturnType<typeof decided>>) =>
    rows.map((row) => [row.target, row.about, row.decision]);

  /** Every proposal the screen shows when the same answer is asked for again. */
  async function shown(
    files: Awaited<ReturnType<typeof propose>>["files"],
    set: string,
  ): Promise<string[]> {
    const { body } = await t.ask(site, files, set);
    assert.equal(body.outcome, "proposals", JSON.stringify(body));
    return body.files.flatMap(({ sheets }: { sheets: ImportProposalSheet[] }) =>
      sheets.flatMap((sheet) => [
        ...(sheet.kinds?.group === "needs_a_look" ? [`${sheet.id} kinds`] : []),
        ...(sheet.split ? [`${sheet.id} split`] : []),
        ...sheet.columns.flatMap(({ id, proposal }) =>
          proposal?.group === "needs_a_look" ? [`${id} field`] : [],
        ),
      ]),
    );
  }

  before(async () => {
    t = await startImportAi();
  });
  after(() => t.close());
  beforeEach(async () => {
    site = await t.newSite();
  });

  describe("two uploads with the same bytes", () => {
    const first = csv("north.csv", text);
    const second = csv("south.csv", text);
    const byHand = (upload: ImportUpload) => ({
      ...upload,
      sources: [source(null, divided, { split })],
    });
    const whole = (upload: ImportUpload) => ({
      ...upload,
      sources: [source(null, [mapping("part", null, "name", "stock_unit")])],
    });
    /** Hum shows the first one's kinds, split and unit, and nothing of the second. */
    const onlyFirst = [
      proposal("f1s1", "location", "part"),
      proposal("f1s1c3", "part.stock_unit"),
      proposal("f3s1", "location"),
    ];
    const ofFirst = ["f1s1 kinds", "f1s1 split", "f1s1c3 field"];

    const imports: [string, object[], unknown[]][] = [
      ["the second", [byHand(second)], []],
      ["the first", [byHand(first)], []],
      ["both, in order", [byHand(first), whole(second)], []],
      ["both, the other way round", [whole(second), byHand(first)], []],
      [
        "neither",
        [],
        ofFirst.map((shown) => [...shown.split(" "), "rejected"]),
      ],
    ];
    for (const age of ["new", "older"])
      for (const [name, files, expected] of imports)
        it(`takes no decision for the other's, ${age} answer, importing ${name}`, async () => {
          const { files: about, set } = await propose(
            onlyFirst,
            first,
            second,
            yard,
          );
          const id =
            age === "new"
              ? set
              : await legacy(set, ([file]) => {
                  for (const sheet of file?.sheets ?? [])
                    delete sheet.split_found;
                });
          assert.deepEqual(await shown(about, id), [...ofFirst, "f3s1 kinds"]);
          assert.deepEqual(brief(await decided([...files, yardAsIs], id)), [
            // An older answer can't say its split was shown once the file is gone.
            ...expected.filter(
              (row) => age === "new" || (row as string[])[1] !== "split",
            ),
            yardTaken,
          ]);
        });

    it("still checks the heading row, and doesn't tell two apart by it", async () => {
      const { set } = await propose(onlyFirst, first, second);
      const id = await legacy(set, (files) => {
        for (const sheet of files[1]?.sheets ?? []) sheet.header_row = 2;
      });
      const at = (header_row: number) => [
        {
          ...second,
          sources: [
            source(null, [mapping("part", null, "name", null)], {
              header_row,
            }),
          ].map((s) => ({
            ...s,
            mappings: s.mappings.map((m) => ({ ...m, stock_unit: "each" })),
          })),
        },
      ];
      assert.deepEqual(brief(await decided(at(2), id)), []);
      const refused = await run(at(2), set);
      assert.deepEqual(
        [refused.status, refused.body.error],
        [409, "proposals_mismatch"],
      );
    });

    it("refuses a third copy nobody asked about", async () => {
      const { set } = await propose(onlyFirst, first, second);
      const { status, body } = await run(
        [first, second, csv("west.csv", text)].map(whole),
        set,
      );
      assert.deepEqual([status, body.error], [409, "proposals_mismatch"]);
    });

    it("keeps a workbook's copies apart from its sheets left out", async () => {
      const book = (name: string) =>
        workbook(name, [
          ["List", list],
          ["Rooms", [["Name"], ["Bay 9"]]],
        ]);
      const [one, two] = [book("one.xlsx"), book("two.xlsx")];
      const { files, set } = await propose(
        [
          proposal("f1s1", "location", "part"),
          proposal("f1s2", "location"),
          proposal("f2s2", "part"),
          proposal("f3s1", "location"),
        ],
        one,
        two,
        yard,
      );
      assert.deepEqual(await shown(files, set), [
        "f1s1 kinds",
        "f1s1 split",
        "f1s2 kinds",
        "f2s2 kinds",
        "f3s1 kinds",
      ]);
      const rooms = source("Rooms", [mapping("location", "name")]);
      assert.deepEqual(
        brief(await decided([{ ...two, sources: [rooms] }, yardAsIs], set)),
        [yardTaken],
      );
    });
  });

  it("matches files of different bytes in any order", async () => {
    const parts = csv("parts.csv", "Name,Unit\r\nFan belt,each\r\n");
    const { set } = await propose(
      [
        proposal("f1s1", "part"),
        proposal("f1s1c2", "part.stock_unit"),
        proposal("f2s1", "location"),
      ],
      parts,
      yard,
    );
    const partsAsIs = {
      ...parts,
      sources: [source(null, [mapping("part", "name", "stock_unit")])],
    };
    assert.deepEqual(brief(await decided([yardAsIs, partsAsIs], set)), [
      ["f1s1", "kinds", "accepted"],
      ["f1s1c2", "field", "accepted"],
      ["f2s1", "kinds", "accepted"],
    ]);
  });

  describe("a kept proposal the screen no longer shows", () => {
    const stores = [
      ["Name", "Zorbal tally", "Quantity", "Unit", "Unit Cost"],
      ["Fan belt", "8", "4", "each", "2.5"],
      ["Coil seal", "3", "6", "each", "4"],
    ];
    const book = workbook("book.xlsx", [
      ["Stores", stores],
      ["Yard", [["Name"], ["Yard 3"]]],
    ]);
    const yardSheet = source("Yard", [mapping("location", "name")]);
    const answer = [
      proposal("f1s1", "part"),
      proposal("f1s1c3", "part.quantity"),
      proposal("f1s1c5", "part.unit_cost"),
      proposal("f1s2", "location"),
      proposal("f2s1", "location"),
    ];
    /** From a Hum that listed the heading this one masks. */
    const listed = (sheet: StoredSheet | undefined) =>
      sheet?.columns.push({
        id: "f1s1c2",
        heading: "zorbal tally",
        fields: {
          values: ["part.quantity"],
          reason: "It counts parts.",
          formal: true,
        },
      });
    const all = ["f1s1 kinds", "f1s1c3 field", "f1s1c5 field"];
    const how: [string, object[], (keyof typeof verdicts)[]][] = [
      [
        "its sheet left out",
        [{ ...book, sources: [yardSheet] }],
        ["rejected", "rejected", "rejected"],
      ],
      ["its whole file left out", [], ["rejected", "rejected", "rejected"]],
      [
        "that column taken by hand",
        [
          {
            ...book,
            sources: [
              {
                ...source("Stores", [
                  mapping("part", "name", "quantity", null, "stock_unit", null),
                ]),
              },
              yardSheet,
            ],
          },
        ],
        ["accepted", "rejected", "rejected"],
      ],
      [
        "a column edited and one taken as shown",
        [
          {
            ...book,
            sources: [
              source("Stores", [
                mapping(
                  "part",
                  "name",
                  null,
                  "manufacturer_part_number",
                  "stock_unit",
                  "unit_cost",
                ),
              ]),
              yardSheet,
            ],
          },
        ],
        ["accepted", "edited", "accepted"],
      ],
    ];
    const verdicts = { accepted: 1, edited: 1, rejected: 1 };
    for (const [name, files, outcomes] of how)
      it(`is not recorded, with ${name}`, async () => {
        await withActor(t.h.appPool, t.sam, ({ client }) =>
          client.query(
            "INSERT INTO storeroom (site_id, name) VALUES ($1, 'Main store')",
            [site],
          ),
        );
        const { files: about, set } = await propose(answer, book, yard);
        const id = await legacy(set, ([file]) => listed(file?.sheets[0]));
        assert.deepEqual(await shown(about, id), [
          ...all,
          "f1s2 kinds",
          "f2s1 kinds",
        ]);
        const extra =
          files.length > 0
            ? files
            : [{ ...yard, sources: [source(null, yardSheet.mappings)] }];
        const rows = brief(await decided(extra, id));
        assert.deepEqual(
          rows.filter(([target]) => String(target).startsWith("f1s1")),
          all.map((shown, at) => [...shown.split(" "), outcomes[at]]),
        );
      });
  });

  it("records nothing of a sheet that can't be read any more", async () => {
    const upload = workbook("book.xlsx", [
      ["List", list],
      ["Yard", [["Name"], ["Yard 3"]]],
    ]);
    const read = await readSources(upload);
    assert.ok("sources" in read);
    const [left, taken] = read.sources;
    assert.ok(left && taken);
    const table = importTable(taken.rows, 1);
    assert.ok("rows" in table);
    const sheet = (id: string, kind: "part" | "location"): StoredSheet => ({
      id,
      header_row: 1,
      rows: 1,
      kinds: { values: [kind], reason: "Its headings fit." },
      split: null,
      columns: [],
    });
    const files: StoredFile[] = [
      {
        sha256: "a",
        system: null,
        sheets: [sheet("f1s1", "part"), sheet("f1s2", "location")],
      },
    ];
    const chosen = {
      ...table,
      upload: 0,
      position: 1,
      mappings: yardAsIs.sources[0]?.mappings ?? [],
      split: null,
      groups: null,
    };
    const cases: [typeof left, string[]][] = [
      [left, ["f1s1", "f1s2"]],
      [{ ...left, problem: "sheet", rows: [] }, ["f1s2"]],
    ];
    for (const [source, expected] of cases)
      assert.deepEqual(
        importDecisions(files, {
          hashes: ["a"],
          chosen: [chosen],
          unchosen: [{ upload: 0, position: 0, source }],
        })?.map(({ target }) => target),
        expected,
      );
  });
});
