import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  type ImportMapping,
  type ImportPeopleChoice,
  type ImportProposalSheet,
  type ImportSplit,
  type ImportUpload,
  importFields,
  parseImportPreview,
  parseImportReport,
} from "@hum/session";
import { parseAuditPage } from "../../mobile/src/audit/types.ts";
import { asked, csv, startImportAi, workbook } from "./import-ai-harness.ts";
import { takingSuggestions } from "./import-answers.ts";

type Headers = Record<string, string>;
type Column = ImportMapping["columns"][number];
interface Source {
  sheet: string | null;
  header_row: number;
  mappings: ImportMapping[];
  split?: ImportSplit;
  people?: ImportPeopleChoice;
}
type Mapped = ImportUpload & { sources: Source[] };

const proposal = (target: string, ...values: string[]) => ({
  target,
  values,
  reason: "Its heading fits.",
});
const mapping = (
  kind: ImportMapping["kind"],
  identify: number | null,
  ...columns: Column[]
): ImportMapping => ({ kind, columns, identify });

/** The file with the mappings a person settled on for its one sheet. */
const mapped = (
  upload: ImportUpload,
  mappings: ImportMapping[],
  extra: Partial<Source> = {},
): Mapped => ({
  ...upload,
  sources: [{ sheet: null, header_row: 1, mappings, ...extra }],
});

const mixed = csv(
  "Vexa plant.csv",
  `Type,Name,Location,Make,Serial Number,Safety Notes
Location,Coil Bay,,,,
Location,Resin Annex,,,,
Asset,Coil pump,Coil Bay,Glintkiln,S-1,Lock out first
Equipment,Quench fan,Resin Annex,Glintkiln,S-2,
Asset,Tumbler,Coil Bay,Glintkiln,S-3,`,
);
const mixedReply = {
  proposals: [
    proposal("f1s1", "location", "asset"),
    proposal("f1s1c2", "location.name", "asset.name"),
    proposal("f1s1c3", "asset.location"),
    proposal("f1s1c4", "asset.model"),
    proposal("f1s1c5", "asset.serial_number"),
  ],
};
const split: ImportSplit = {
  column: 0,
  choices: [
    { value: "Location", kind: "location" },
    { value: "Asset", kind: "asset" },
    { value: "Equipment", kind: "asset" },
  ],
};
const places = mapping("location", 1, null, "name", null, null, null, null);
const machines = (...rest: Column[]) =>
  mapping("asset", 1, null, "name", ...rest);
const settled = mapped(
  mixed,
  [places, machines("location", "make", null, null)],
  { split },
);

const rooms = csv("rooms.csv", "Name,Area\nCoil Bay,North\nResin Annex,South");
const roomReply = {
  proposals: [
    proposal("f1s1", "location"),
    proposal("f1s1c1", "location.name"),
    proposal("f1s1c2", "location.parent"),
  ],
};
const roomsAsIs = mapped(rooms, [mapping("location", 0, "name", null)]);

describe("what an import made of its proposals (#1486)", () => {
  let t: Awaited<ReturnType<typeof startImportAi>>;
  let site: string;
  let ada: Headers;

  const imports = (at = site) => `/api/sites/${at}/imports`;

  /** Asks about these files and returns the id of the proposals. */
  async function propose(reply: object, ...uploads: ImportUpload[]) {
    t.reply(reply);
    const { body } = await t.ask(
      site,
      await Promise.all(uploads.map((upload) => asked(upload))),
    );
    assert.equal(body.outcome, "proposals", JSON.stringify(body));
    return body as {
      proposals: string;
      files: { sheets: ImportProposalSheet[] }[];
    };
  }

  /** Files this site had to be told the source of, as they were sent again. */
  const { preview, sent } = takingSuggestions((body) => {
    const { at, ...send } = body;
    return t.call("POST", `${imports(String(at))}/preview`, send, ada);
  });
  const told = (files: Mapped[]) => sent({ files }).files;

  async function digestOf(files: Mapped[], at = site): Promise<string> {
    const res = await preview({ at, files });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseImportPreview(res.body).digest;
  }

  async function run(files: Mapped[], extra: object = {}) {
    const digest = await digestOf(files);
    return t.call("POST", imports(), {
      files: told(files),
      id: randomUUID(),
      digest,
      ...extra,
    });
  }

  async function made(files: Mapped[], proposals: string): Promise<string> {
    const res = await run(files, { proposals });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return parseImportReport(res.body).id;
  }

  const rowsOf = async (batch: string) =>
    (
      await t.h.pool.query(
        "SELECT * FROM import_proposal_decision WHERE batch_id = $1 ORDER BY sync_seq",
        [batch],
      )
    ).rows;
  const decided = async (batch: string) =>
    (await rowsOf(batch)).map((d) => [
      d.target,
      d.about,
      d.heading,
      d.decision,
      d.used,
      d.row_count,
    ]);
  const written = async () =>
    (
      await t.h.pool.query(`SELECT
        (SELECT count(*) FROM import_proposal_decision)::int AS decisions,
        (SELECT count(*) FROM import_batch)::int AS batches,
        (SELECT count(*) FROM location)::int AS locations,
        (SELECT count(*) FROM audit_entry)::int AS audit`)
    ).rows[0];

  before(async () => {
    t = await startImportAi();
    ada = t.h.bearer((await t.h.signIn(t.h.admin)).token);
  });
  after(() => t.close());
  beforeEach(async () => {
    site = await t.newSite();
  });

  it("records each proposal as accepted, edited or rejected with the rows it applies to after the split", async () => {
    const { proposals, files } = await propose(mixedReply, mixed);
    assert.equal(files[0]?.sheets[0]?.split?.column, 0);
    const batch = await made([settled], proposals);
    const both = ["asset", "location"];
    assert.deepEqual(await decided(batch), [
      ["f1s1", "kinds", null, "accepted", both, 5],
      [
        "f1s1",
        "split",
        null,
        "accepted",
        {
          column: "f1s1c1",
          choices: [
            { kind: "asset", value: "asset" },
            { kind: "asset", value: "equipment" },
            { kind: "location", value: "location" },
          ],
        },
        5,
      ],
      [
        "f1s1c2",
        "field",
        "name",
        "accepted",
        ["asset.name", "location.name"],
        5,
      ],
      ["f1s1c3", "field", "location", "accepted", ["asset.location"], 3],
      ["f1s1c4", "field", "make", "edited", ["asset.make"], 3],
      ["f1s1c5", "field", "serial number", "rejected", null, 3],
    ]);
    const [first] = await rowsOf(batch);
    assert.deepEqual(
      [first.site_id, first.set_id, first.created_by, first.proposed],
      [site, proposals, t.sam, both],
    );
  });

  it("counts one kind's rows, every row without a split, and a sheet left out", async () => {
    const { proposals } = await propose(mixedReply, mixed);
    // Only the places come in: the split's other rows are left out.
    const batch = await made(
      [
        mapped(mixed, [places], {
          split: {
            ...split,
            choices: split.choices.map((c) =>
              c.kind === "asset" ? { ...c, kind: "left_out" } : c,
            ),
          },
        }),
      ],
      proposals,
    );
    assert.deepEqual(
      (await decided(batch)).map(([target, about, , decision, used, rows]) => [
        `${target} ${about}`,
        decision,
        about === "split" ? used.choices[0].kind : used,
        rows,
      ]),
      [
        ["f1s1 kinds", "edited", ["location"], 2],
        ["f1s1 split", "edited", "left_out", 5],
        ["f1s1c2 field", "edited", ["location.name"], 2],
        ["f1s1c3 field", "rejected", null, 5],
        ["f1s1c4 field", "rejected", null, 5],
        ["f1s1c5 field", "rejected", null, 5],
      ],
    );

    // A row that holds an asset beside its location is read once for each.
    site = await t.newSite();
    const pairs = csv(
      "pairs.csv",
      "Name,Location\nCoil pump,Coil Bay\nQuench fan,Resin Annex",
    );
    const two = await propose(
      {
        proposals: [
          proposal("f1s1", "location", "asset"),
          proposal("f1s1c1", "asset.name"),
          proposal("f1s1c2", "location.name", "asset.location"),
        ],
      },
      pairs,
    );
    const pair = await made(
      [
        mapped(pairs, [
          mapping("location", 1, null, "name"),
          mapping("asset", 0, "name", "location"),
        ]),
      ],
      two.proposals,
    );
    assert.deepEqual(
      (await decided(pair)).map(([target, , , decision, , rows]) => [
        target,
        decision,
        rows,
      ]),
      [
        ["f1s1", "accepted", 2],
        ["f1s1c1", "accepted", 2],
        ["f1s1c2", "accepted", 2],
      ],
    );
    const kinds = await t.h.pool.query(
      `SELECT (SELECT count(*)::int FROM asset WHERE site_id = $1) AS assets,
              (SELECT count(*)::int FROM location WHERE site_id = $1) AS places`,
      [site],
    );
    assert.deepEqual(kinds.rows, [{ assets: 2, places: 2 }]);

    site = await t.newSite();
    const book = workbook("book.xlsx", [
      ["Vexa rooms", [["Name"], ["Coil Bay"]]],
      ["Vexa list", [["Name"], ["x"], ["y"], ["z"]]],
    ]);
    const sheets = await propose(
      {
        proposals: [
          proposal("f1s1", "location"),
          proposal("f1s1c1", "location.name"),
          proposal("f1s2", "asset"),
          proposal("f1s2c1", "asset.name"),
        ],
      },
      book,
    );
    const place = { sheet: "Vexa rooms", header_row: 1 };
    const left = await made(
      [
        {
          ...book,
          sources: [{ ...place, mappings: [mapping("location", 0, "name")] }],
        },
      ],
      sheets.proposals,
    );
    assert.deepEqual(
      (await decided(left)).map(([target, , , decision, , rows]) => [
        target,
        decision,
        rows,
      ]),
      [
        ["f1s1", "accepted", 1],
        ["f1s1c1", "accepted", 1],
        ["f1s2", "rejected", 3],
        ["f1s2c1", "rejected", 3],
      ],
    );
  });

  it("shows each decision in the site's audit trail, in words, by the person", async () => {
    const { proposals } = await propose(mixedReply, mixed);
    const batch = await made([settled], proposals);
    const number = (
      await t.h.pool.query("SELECT number FROM import_batch WHERE id = $1", [
        batch,
      ])
    ).rows[0].number;
    const trail = await t.call("GET", `/api/sites/${site}/audit`);
    assert.equal(trail.status, 200);
    const entries = parseAuditPage(trail.body).entries.filter(({ action }) =>
      action.startsWith("Import proposal"),
    );
    assert.deepEqual(entries.map(({ action }) => action).sort(), [
      "Import proposal accepted · Column “location”",
      "Import proposal accepted · Column “name”",
      "Import proposal accepted · Kind of record",
      "Import proposal accepted · Row split",
      "Import proposal edited · Column “make”",
      "Import proposal rejected · Column “serial number”",
    ]);
    for (const entry of entries) {
      assert.deepEqual(
        [entry.actorName, entry.actorRole, entry.kind, entry.source],
        ["Sam Sample", "Admin", "Settings", "Person"],
      );
    }
    const fields = (action: string) =>
      entries
        .find((e) => e.action.endsWith(action))
        ?.fields.map(({ name, before, after }) => [name, before, after]);
    const tail = (place: string, rows: string) => [
      ["In the files", null, place],
      ["Rows", null, rows],
      ["Import", null, `Import ${number}`],
    ];
    assert.deepEqual(fields("“make”"), [
      ["Hum field", "Assets: Model", "Assets: Make"],
      ...tail("File 1, sheet 1, column 4", "3"),
    ]);
    assert.deepEqual(fields("“serial number”"), [
      ["Hum field", "Assets: Serial number", "Not used"],
      ...tail("File 1, sheet 1, column 5", "3"),
    ]);
    assert.deepEqual(fields("“name”"), [
      ["Hum field", null, "Assets: Name, Locations: Name"],
      ...tail("File 1, sheet 1, column 2", "5"),
    ]);
    assert.deepEqual(fields("Row split"), [
      [
        "Row split",
        null,
        "File 1, sheet 1, column 1 · asset: Assets · equipment: Assets · location: Locations",
      ],
      ...tail("File 1, sheet 1", "5"),
    ]);
  });

  it("names every kind and field an import can take, as the person accepted it", async () => {
    const kinds: Record<
      string,
      [
        upload: ImportUpload,
        kind: ImportMapping["kind"],
        fields: string[],
        words: string[],
      ]
    > = {
      Parts: [
        csv(
          "parts.csv",
          "Part name,Description,Manufacturer,Part number,Unit,Storeroom,Location,Quantity,Unit cost\nCoil seal,Ring,Glintkiln,GK-1,each,,,,",
        ),
        "part",
        [...importFields.part],
        [
          "Name",
          "Description",
          "Manufacturer",
          "Manufacturer part number",
          "Stock unit",
          "Storeroom",
          "Bin",
          "Opening quantity",
          "Unit cost",
        ],
      ],
      People: [
        csv(
          "people.csv",
          "Full name,Email,Hourly rate\nWren Sample,wren.sample@example.test,31.50",
        ),
        "person",
        [...importFields.person],
        ["Name", "Email", "Hourly rate"],
      ],
      Locations: [
        csv("places.csv", "Location name,Notes\nCoil Bay,bay.jpg"),
        "location",
        ["name", "attachments"],
        ["Name", "Photos and documents"],
      ],
    };
    for (const [name, [upload, kind, fields, words]] of Object.entries(kinds)) {
      const { proposals } = await propose(
        {
          proposals: [
            proposal("f1s1", kind),
            ...fields.map((f, i) => proposal(`f1s1c${i + 1}`, `${kind}.${f}`)),
          ],
        },
        upload,
      );
      const batch = await made(
        [
          mapped(
            upload,
            [mapping(kind, null, ...(fields as Column[]))],
            kind === "person"
              ? { people: { confirmed: true, merges: [] } }
              : {},
          ),
        ],
        proposals,
      );
      const stored = await decided(batch);
      assert.deepEqual(
        stored.map(([, , , decision, used]) => [decision, used]),
        [
          ["accepted", [kind]],
          ...fields.map((f) => ["accepted", [`${kind}.${f}`]]),
        ],
      );
      const trail = await t.call("GET", `/api/sites/${site}/audit`);
      const shown = parseAuditPage(trail.body)
        .entries.filter(({ action }) => action.startsWith("Import proposal"))
        .slice(0, stored.length)
        .map(({ fields: [first] }) => [first?.before, first?.after]);
      assert.deepEqual(
        shown.sort(),
        [[null, name], ...words.map((w) => [null, `${name}: ${w}`])].sort(),
      );
    }
  });

  it("says Left out only for what was left out", async () => {
    const { proposals } = await propose(mixedReply, mixed);
    const choices = split.choices.map((c) =>
      c.value === "Equipment" ? { ...c, kind: "left_out" as const } : c,
    );
    await made(
      [
        mapped(mixed, [places, machines("location", "make", null, null)], {
          split: { ...split, choices },
        }),
      ],
      proposals,
    );
    const trail = await t.call("GET", `/api/sites/${site}/audit`);
    const at = "File 1, sheet 1, column 1 · asset: Assets · equipment: ";
    const row = parseAuditPage(trail.body).entries.find(
      ({ action }) => action === "Import proposal edited · Row split",
    );
    assert.deepEqual(
      [row?.fields[0]?.before, row?.fields[0]?.after],
      [
        `${at}Assets · location: Locations`,
        `${at}Left out · location: Locations`,
      ],
    );
  });

  it("writes no decision when the import is sent again, at once or later", async () => {
    const { proposals } = await propose(roomReply, rooms);
    const id = randomUUID();
    const digest = await digestOf([roomsAsIs]);
    const body = { files: [roomsAsIs], id, digest, proposals };
    const answers = await Promise.all(
      Array.from({ length: 4 }, () => t.call("POST", imports(), body)),
    );
    answers.push(await t.call("POST", imports(), body));
    for (const { status, body } of answers) {
      assert.ok(status === 200 || status === 201, JSON.stringify(body));
      assert.equal(body.id, id);
    }
    assert.deepEqual(
      (await decided(id)).map(([target, , , decision]) => [target, decision]),
      [
        ["f1s1", "accepted"],
        ["f1s1c1", "accepted"],
        ["f1s1c2", "rejected"],
      ],
    );
  });

  it("records only the winner's decisions when two Admins race with different edits", async () => {
    const { proposals } = await propose(roomReply, rooms);
    const areas = csv("areas.csv", "Name\nNorth\nSouth");
    const first = await run([mapped(areas, [mapping("location", 0, "name")])]);
    assert.equal(first.status, 201);
    const edits = [
      roomsAsIs,
      mapped(rooms, [mapping("location", 0, "name", "parent")]),
    ];
    const digests = await Promise.all(edits.map((edit) => digestOf([edit])));
    const before = await written();
    const answers = await Promise.all(
      edits.map((edit, at) =>
        t.call(
          "POST",
          imports(),
          {
            files: told([edit]),
            id: randomUUID(),
            digest: digests[at],
            proposals,
          },
          at ? ada : t.headers,
        ),
      ),
    );
    const won = answers.filter(({ status }) => status === 201);
    const lost = answers.filter(({ status }) => status !== 201);
    assert.equal(won.length, 1, JSON.stringify(answers));
    assert.deepEqual(
      lost.map(({ status, body }) => [status, body.error]),
      [[409, "preview_changed"]],
    );
    const winner = answers.findIndex(({ status }) => status === 201);
    const rows = await rowsOf(won[0]?.body.id);
    assert.deepEqual(
      rows.map(({ target, decision, created_by }) => [
        target,
        decision,
        created_by,
      ]),
      [
        ["f1s1", "accepted"],
        ["f1s1c1", "accepted"],
        ["f1s1c2", winner ? "accepted" : "rejected"],
      ].map((row) => [...row, winner ? t.h.admin : t.sam]),
    );
    assert.equal((await written()).decisions, before.decisions + 3);
  });

  it("refuses proposals about another file, sheet, heading row or site with nothing written", async () => {
    const book = workbook("book.xlsx", [
      ["Rooms", [["Name"], ["Coil Bay"], ["Resin Annex"]]],
      ["More", [["Name"], ["Yard"]]],
    ]);
    const reply = { proposals: [proposal("f1s1", "location")] };
    const set = await propose(reply, book);
    const inBook = (sheet: string, header_row = 1): Mapped => ({
      ...book,
      sources: [
        { sheet, header_row, mappings: [mapping("location", 0, "name")] },
      ],
    });
    const foreign = set.proposals;
    const here = site;
    site = await t.newSite();
    const elsewhere = await propose(roomReply, rooms);
    const there = site;
    site = here;

    const cases: [string, Mapped[], unknown, number, string][] = [
      ["unknown", [inBook("Rooms")], randomUUID(), 409, "proposals_mismatch"],
      [
        "another site's",
        [roomsAsIs],
        elsewhere.proposals,
        409,
        "proposals_mismatch",
      ],
      ["another file's", [roomsAsIs], foreign, 409, "proposals_mismatch"],
      [
        "beside a file nobody asked about",
        [inBook("Rooms"), roomsAsIs],
        foreign,
        409,
        "proposals_mismatch",
      ],
      [
        "another heading row",
        [inBook("Rooms", 2)],
        foreign,
        409,
        "proposals_mismatch",
      ],
      ["not an id", [inBook("Rooms")], "latest", 400, "bad_request"],
      ["null", [inBook("Rooms")], null, 400, "bad_request"],
      [
        "with the outcome stated",
        [inBook("Rooms")],
        { id: foreign, decisions: [] },
        400,
        "bad_request",
      ],
    ];
    const before = await written();
    for (const [name, files, proposals, status, error] of cases) {
      const res = await run(files, { proposals });
      assert.deepEqual([res.status, res.body.error], [status, error], name);
      assert.deepEqual(await written(), before, name);
    }
    // Refused for another reason, with proposals that do fit.
    const stale = await t.call("POST", imports(), {
      files: [inBook("Rooms")],
      id: randomUUID(),
      digest: "0".repeat(64),
      proposals: foreign,
    });
    assert.deepEqual(
      [stale.status, stale.body.error],
      [409, "preview_changed"],
    );
    const stated = await run([inBook("Rooms")], {
      proposals: foreign,
      decisions: [{ target: "f1s1", decision: "accepted" }],
    });
    assert.equal(stated.status, 400);
    const preview = await t.call("POST", `${imports()}/preview`, {
      files: [inBook("Rooms")],
      proposals: foreign,
    });
    assert.equal(preview.status, 400, "only an import takes proposals");
    assert.deepEqual(await written(), before);
    assert.notEqual(there, here);

    const batch = await made([inBook("Rooms")], foreign);
    assert.deepEqual(
      (await decided(batch)).map(([target, , , decision, , rows]) => [
        target,
        decision,
        rows,
      ]),
      [["f1s1", "accepted", 2]],
    );
    // A batch with nothing new is refused, and so are its decisions.
    const after = await written();
    const again = await run([inBook("Rooms")], { proposals: foreign });
    assert.deepEqual([again.status, again.body.error], [409, "nothing_new"]);
    assert.deepEqual(await written(), after);
  });

  it("keeps the decisions of an import that is undone", async () => {
    const { proposals } = await propose(roomReply, rooms);
    const batch = await made([roomsAsIs], proposals);
    const before = await rowsOf(batch);
    const seen = await t.call("GET", `${imports()}/${batch}/undo`);
    assert.equal(seen.status, 200, JSON.stringify(seen.body));
    const undone = await t.call("POST", `${imports()}/${batch}/undo`, {
      digest: seen.body.digest,
    });
    assert.ok(undone.status < 300, JSON.stringify(undone.body));
    assert.deepEqual(await rowsOf(batch), before);
    const trail = await t.call("GET", `/api/sites/${site}/audit`);
    assert.equal(
      parseAuditPage(trail.body).entries.filter(({ action }) =>
        action.startsWith("Import proposal"),
      ).length,
      3,
    );
    // The same proposals fit the same files again, with decisions of their own.
    const later = await made([roomsAsIs], proposals);
    assert.equal((await rowsOf(later)).length, 3);
  });

  it("imports without proposals as before, and records no decision", async () => {
    const before = await written();
    const res = await run([roomsAsIs]);
    assert.equal(res.status, 201);
    const now = await written();
    assert.equal(now.decisions, before.decisions);
    // One entry for the import and one for each location, as before.
    assert.equal(now.audit, before.audit + 3);
  });

  it("records what the person did with a set after import matching is switched off", async () => {
    const { proposals } = await propose(roomReply, rooms);
    await t.ai.setFeature(t.sam, site, "import_matching", false);
    const batch = await made([roomsAsIs], proposals);
    assert.deepEqual(await decided(batch), [
      ["f1s1", "kinds", null, "accepted", ["location"], 2],
      ["f1s1c1", "field", "name", "accepted", ["location.name"], 2],
      ["f1s1c2", "field", "area", "rejected", null, 2],
    ]);
  });

  it("keeps the reason of each proposal in its set alone, and no cell, file name, sheet name or unsent heading anywhere new", async () => {
    const planted = {
      cell: "Brindow",
      heading: "Quillbeam",
      sheet: "Zorbelsheet",
      file: "Glintfile",
      reason: "Marrowquill",
      safety: "Vexalock",
    };
    const logged: string[] = [];
    const real = { ...console };
    const stdout = process.stdout.write;
    const levels = ["log", "info", "warn", "error", "debug"] as const;
    for (const level of levels)
      console[level] = (...args) => {
        logged.push(args.map(String).join(" "));
      };
    try {
      const book = workbook(`${planted.file}.xlsx`, [
        [
          planted.sheet,
          [
            [`Name`, planted.heading, "Status", "ID", "Steps"],
            ...["Coil Bay", "Resin Annex"].map((name) => [
              name,
              planted.cell,
              planted.cell,
              planted.cell,
              `1. ${planted.safety}. 2. Check.`,
            ]),
          ],
        ],
      ]);
      const { proposals, files } = await propose(
        {
          proposals: [
            { ...proposal("f1", "UpKeep"), reason: planted.reason },
            { ...proposal("f1s1", "location"), reason: planted.reason },
            { ...proposal("f1s1c1", "location.name"), reason: planted.reason },
            { ...proposal("f1s1c4", planted.cell), reason: "Grubblewick" },
          ],
        },
        book,
      );
      assert.equal(files.length, 1);
      const batch = await made(
        [
          {
            ...book,
            sources: [
              {
                sheet: planted.sheet,
                header_row: 1,
                mappings: [
                  mapping("location", 0, "name", null, null, null, null),
                ],
              },
            ],
          },
        ],
        proposals,
      );
      const { reason, ...unsent } = planted;
      const never = new RegExp(
        ["Grubblewick", ...Object.values(unsent)].join("|"),
        "i",
      );
      const words = new RegExp(`${never.source}|${reason}`, "i");
      const set = await t.h.pool.query(
        "SELECT * FROM import_proposal_set WHERE id = $1",
        [proposals],
      );
      const [row] = set.rows;
      assert.doesNotMatch(JSON.stringify(set.rows), never);
      assert.doesNotMatch(JSON.stringify(await rowsOf(batch)), words);
      assert.deepEqual(row.files, [
        {
          sha256: createHash("sha256")
            .update(Buffer.from(book.file, "base64"))
            .digest("hex"),
          system: { name: "UpKeep", reason },
          sheets: [
            {
              id: "f1s1",
              header_row: 1,
              rows: 2,
              kinds: { values: ["location"], reason },
              split: null,
              columns: [
                {
                  id: "f1s1c1",
                  heading: "name",
                  fields: { values: ["location.name"], reason },
                },
                { id: "f1s1c3", heading: "status", fields: null },
                { id: "f1s1c4", heading: "id", fields: null },
              ],
            },
          ],
        },
      ]);
      assert.deepEqual(
        [row.site_id, row.created_by, row.profile_id, row.profile_label],
        [site, t.sam, "plant-model", "Plant model server"],
      );
      assert.equal(
        row.sent_digest,
        createHash("sha256")
          .update(t.requests[0] ?? "")
          .digest("hex"),
      );
      assert.doesNotMatch(t.requests.join(), words);

      const audit = await t.h.pool.query(
        "SELECT * FROM audit_entry WHERE table_name <> 'import_batch' ORDER BY id DESC LIMIT 20",
      );
      assert.ok(
        audit.rows.some((e) => e.table_name === "import_proposal_decision"),
      );
      // Entries of the records themselves name the file, as they did before.
      const mine = audit.rows.map(({ source_name, ...entry }) => entry);
      assert.doesNotMatch(JSON.stringify(mine), words);
      const trail = await t.call("GET", `/api/sites/${site}/audit`);
      const shown = parseAuditPage(trail.body).entries.filter(({ action }) =>
        action.startsWith("Import proposal"),
      );
      assert.equal(shown.length, 2);
      assert.doesNotMatch(JSON.stringify(shown), words);
      assert.doesNotMatch(logged.join("\n"), words);
    } finally {
      Object.assign(console, real);
      assert.equal(process.stdout.write, stdout);
    }
  });

  it("keeps no cell of a column the person split the rows by instead", async () => {
    const upload = csv(
      "yard.csv",
      "Type,Name,Location,Group\nLocation,Coil Bay,,Brindow\nAsset,Coil pump,Coil Bay,Vexalock",
    );
    const { proposals, files } = await propose(
      {
        proposals: [
          proposal("f1s1", "location", "asset"),
          proposal("f1s1c2", "location.name", "asset.name"),
        ],
      },
      upload,
    );
    assert.equal(files[0]?.sheets[0]?.split?.column, 0);
    const batch = await made(
      [
        mapped(
          upload,
          [
            mapping("location", 1, null, "name", null, null),
            mapping("asset", 1, null, "name", "location", null),
          ],
          {
            split: {
              column: 3,
              choices: [
                { value: "Brindow", kind: "location" },
                { value: "Vexalock", kind: "asset" },
              ],
            },
          },
        ),
      ],
      proposals,
    );
    const rows = await rowsOf(batch);
    const chosen = rows.find(({ about }) => about === "split");
    assert.deepEqual(
      [chosen?.decision, chosen?.used],
      ["edited", { column: "f1s1c4", choices: [] }],
    );
    const { rows: audit } = await t.h.pool.query(
      "SELECT * FROM audit_entry WHERE table_name = 'import_proposal_decision'",
    );
    assert.doesNotMatch(JSON.stringify([rows, audit]), /brindow|vexalock/i);
  });

  it("neither proposes nor changes safety text, which no import field takes", async () => {
    const steps = "1. Lock out   E-7.\r\n2.\tTest dead — “twice”. ";
    const upload = workbook("safety.xlsx", [
      [
        "Assets",
        [
          ["Name", "Safety Procedure"],
          ["Coil pump", steps],
        ],
      ],
    ]);
    const { proposals, files } = await propose(
      { proposals: [proposal("f1s1c2", "asset.make")] },
      upload,
    );
    assert.deepEqual(
      files[0]?.sheets[0]?.columns.map(({ proposal, manual }) => [
        proposal,
        manual,
      ]),
      [
        [{ group: "cant_place" }, null],
        [null, "procedure"],
      ],
    );
    assert.doesNotMatch(t.requests.join(), /lock|test dead|safety/i);
    const read = await t.call("POST", `${imports()}/read`, upload);
    assert.equal(read.status, 200);
    assert.equal(read.body.sources[0].rows[1].cells[1], steps);
    // The row can't come in without a location, so the report holds its cells.
    const sent: Mapped[] = [
      {
        ...upload,
        sources: [
          {
            sheet: "Assets",
            header_row: 1,
            mappings: [mapping("asset", 0, "name", null)],
          },
        ],
      },
      roomsAsIs,
    ];
    const both = await propose({ proposals: [] }, upload, rooms);
    assert.notEqual(both.proposals, proposals);
    const batch = await made(sent, both.proposals);
    const kept = await t.h.pool.query(
      "SELECT cells FROM import_batch_row WHERE batch_id = $1 AND cells IS NOT NULL",
      [batch],
    );
    assert.deepEqual(
      kept.rows.map(({ cells }) => cells),
      [[["Coil pump", steps]]],
    );
    assert.deepEqual(await rowsOf(batch), []);
  });
});
