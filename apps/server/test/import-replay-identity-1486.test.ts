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

// #1486: an import records a decision only on a proposal the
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

describe("which proposals an import decided on (#1486)", () => {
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

  /** `slots` is the set's id for each file sent, as Hum's own page names them. */
  async function run(files: object[], proposals: string, slots?: unknown) {
    const answers = takingSuggestions((body) => post("/preview", body));
    const seen = await answers.preview({ files });
    assert.equal(seen.status, 200, JSON.stringify(seen.body));
    return post("", {
      ...answers.sent({ files }),
      id: randomUUID(),
      digest: parseImportPreview(seen.body).digest,
      proposals,
      ...(slots !== undefined && { proposal_files: slots }),
    });
  }

  /** What the import recorded, and that it left the answer as it was. */
  async function decided(files: object[], set: string, slots?: string[]) {
    const [kept, sent] = [await stored(set), t.requests.length];
    const { status, body } = await run(files, set, slots);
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

    describe("named by the page that sends them", () => {
      /** The two copies got different proposals, so a mix-up shows. */
      const each = [
        proposal("f1s1", "location", "part"),
        proposal("f1s1c3", "part.stock_unit"),
        proposal("f2s1", "part"),
        proposal("f3s1", "location"),
      ];
      const f1 = (kinds: string, split: string, field: string) => [
        ["f1s1", "kinds", kinds],
        ["f1s1", "split", split],
        ["f1s1c3", "field", field],
      ];
      const f2 = (kinds: string) => [["f2s1", "kinds", kinds]];
      const kept = f1("accepted", "accepted", "accepted");
      const dropped = f1("rejected", "rejected", "rejected");
      const cases: [string, object[], string[], unknown[]][] = [
        [
          "only the second, as proposed",
          [whole(second), yardAsIs],
          ["f2", "f3"],
          [...dropped, ...f2("accepted"), yardTaken],
        ],
        [
          "only the second, after the other file",
          [yardAsIs, whole(second)],
          ["f3", "f2"],
          [...dropped, ...f2("accepted"), yardTaken],
        ],
        [
          "only the second, changed",
          [byHand(second), yardAsIs],
          ["f2", "f3"],
          [...dropped, ...f2("edited"), yardTaken],
        ],
        [
          "only the first",
          [byHand(first), yardAsIs],
          ["f1", "f3"],
          [...kept, ...f2("rejected"), yardTaken],
        ],
        [
          "both, in order",
          [byHand(first), whole(second), yardAsIs],
          ["f1", "f2", "f3"],
          [...kept, ...f2("accepted"), yardTaken],
        ],
        [
          "all of them the other way round",
          [yardAsIs, whole(second), byHand(first)],
          ["f3", "f2", "f1"],
          [...kept, ...f2("accepted"), yardTaken],
        ],
        [
          "both, each with the other's proposals",
          [byHand(second), whole(first), yardAsIs],
          ["f2", "f1", "f3"],
          [...f1("edited", "rejected", "accepted"), ...f2("edited"), yardTaken],
        ],
        [
          "neither",
          [yardAsIs],
          ["f3"],
          [...dropped, ...f2("rejected"), yardTaken],
        ],
      ];
      for (const [name, files, slots, expected] of cases)
        it(`records each decision on its own copy, importing ${name}`, async () => {
          const { set } = await propose(each, first, second, yard);
          assert.deepEqual(brief(await decided(files, set, slots)), expected);
        });

      it("checks the heading row of the copy named, not of either", async () => {
        const { set } = await propose(each, first, second);
        const id = await legacy(set, (files) => {
          for (const sheet of files[1]?.sheets ?? []) sheet.header_row = 2;
        });
        const { status, body } = await run([whole(second)], id, ["f2"]);
        assert.deepEqual([status, body.error], [409, "proposals_mismatch"]);
        assert.deepEqual(
          brief(await decided([whole(second)], id, ["f1"])).map(
            ([target, about]) => `${target} ${about}`,
          ),
          ["f1s1 kinds", "f1s1 split", "f1s1c3 field", "f2s1 kinds"],
        );
      });

      it("refuses names that don't fit, and writes nothing", async () => {
        const { set } = await propose(each, first, second, yard);
        const files = [whole(second), yardAsIs];
        const refusals: [unknown, number, string][] = [
          // Another file's place, by its bytes, and places the set hasn't got.
          [["f3", "f2"], 409, "proposals_mismatch"],
          [["f2", "f1"], 409, "proposals_mismatch"],
          [["f2", "f4"], 409, "proposals_mismatch"],
          [["f2", "f99999999999999999999"], 409, "proposals_mismatch"],
          // Not one name for each file.
          [["f2"], 400, "bad_request"],
          [["f2", "f3", "f1"], 400, "bad_request"],
          [["f2", "f2"], 400, "bad_request"],
          [[], 400, "bad_request"],
          [["f2", null], 400, "bad_request"],
          [["f2", "f0"], 400, "bad_request"],
          [["f2", "f03"], 400, "bad_request"],
          [["f2", "f3s1"], 400, "bad_request"],
          [["f2", "south.csv"], 400, "bad_request"],
          ["f2", 400, "bad_request"],
          [null, 400, "bad_request"],
          [{ 0: "f2", 1: "f3" }, 400, "bad_request"],
        ];
        for (const [slots, status, error] of refusals) {
          const refused = await run(files, set, slots);
          assert.deepEqual(
            [refused.status, refused.body.error],
            [status, error],
            JSON.stringify(slots),
          );
        }
        const { rows } = await t.h.pool.query(
          `SELECT 1 FROM import_batch WHERE site_id = $1
           UNION ALL
           SELECT 1 FROM import_proposal_decision WHERE site_id = $1`,
          [site],
        );
        assert.equal(rows.length, 0);
      });
    });

    it("imports by hand as before, and names no file without a set", async () => {
      const answers = takingSuggestions((body) => post("/preview", body));
      const files = [byHand(second)];
      const seen = await answers.preview({ files });
      const request = {
        ...answers.sent({ files }),
        id: randomUUID(),
        digest: parseImportPreview(seen.body).digest,
      };
      const named = await post("", { ...request, proposal_files: ["f1"] });
      assert.deepEqual([named.status, named.body.error], [400, "bad_request"]);
      const { status, body } = await post("", request);
      assert.equal(status, 201, JSON.stringify(body));
      const { rows } = await t.h.pool.query(
        "SELECT 1 FROM import_proposal_decision WHERE batch_id = $1",
        [body.id],
      );
      assert.equal(rows.length, 0);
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
    const answer = [
      proposal("f1s1", "part"),
      proposal("f1s1c2", "part.stock_unit"),
      proposal("f2s1", "location"),
    ];
    const partsAsIs = {
      ...parts,
      sources: [source(null, [mapping("part", "name", "stock_unit")])],
    };
    for (const slots of [undefined, ["f2", "f1"]]) {
      site = await t.newSite();
      const { set } = await propose(answer, parts, yard);
      assert.deepEqual(
        brief(await decided([yardAsIs, partsAsIs], set, slots)),
        [
          ["f1s1", "kinds", "accepted"],
          ["f1s1c2", "field", "accepted"],
          ["f2s1", "kinds", "accepted"],
        ],
      );
    }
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
    for (const [name, files, outcomes, named] of how.flatMap(
      ([name, ...rest]) => [
        [name, ...rest, false] as const,
        [`${name} and each file named`, ...rest, true] as const,
      ],
    ))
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
        const slots = files.length > 0 ? ["f1"] : ["f2"];
        const rows = brief(await decided(extra, id, named ? slots : undefined));
        assert.deepEqual(
          rows.filter(([target]) => String(target).startsWith("f1s1")),
          all.map((shown, at) => [...shown.split(" "), outcomes[at]]),
        );
      });
  });

  it("audits the replayed split under today's column and kind words", async () => {
    const { files, set } = await propose(
      [proposal("f1s1", "location", "part")],
      csv("mixed.csv", text),
    );
    const id = await legacy(set, ([file]) => {
      const sheet = file?.sheets[0];
      assert.ok(sheet?.split);
      sheet.split.column = "f1s1c2";
      sheet.split.choices = [];
      delete sheet.split_found;
    });
    const { body } = await t.ask(site, files, id);
    const seen = body.files[0].sheets[0].split;
    assert.deepEqual({ column: seen.column, choices: seen.choices }, split);
    const rows = await decided(
      [
        {
          ...csv("mixed.csv", text),
          sources: [source(null, divided, { split })],
        },
      ],
      id,
    );
    const decision = rows.find((row) => row.about === "split");
    assert.equal(decision?.decision, "accepted");
    assert.deepEqual(decision.proposed, {
      column: "f1s1c1",
      choices: [
        { value: "location", kind: "location" },
        { value: "part", kind: "part" },
      ],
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
