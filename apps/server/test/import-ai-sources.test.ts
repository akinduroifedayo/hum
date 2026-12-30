import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import { removeRecord, updateRecord, withActor } from "@hum/db";
import {
  type ImportMapping,
  type ImportSplit,
  type ImportUpload,
  importAiFields,
} from "@hum/session";
import {
  draftImportMappings,
  type ImportAiUpload,
  type ImportSheetDecisions,
  type ImportSheetMatch,
  type ImportSourceMatches,
} from "../src/import-ai-sources.ts";
import { ANSWERS, TYPES } from "./import-ai-closed-set.ts";
import { csv, opened, startImportAi, workbook } from "./import-ai-harness.ts";

const fixture = (name: string) =>
  readFileSync(new URL(`./import-fixtures/${name}`, import.meta.url));

const plantReview: ImportUpload = {
  file_name: "plant-review.xlsx",
  file: fixture("plant-review.xlsx").toString("base64"),
};

/** The result README documents, after its request and reply. */
const documented = (
  readFileSync(new URL("../../../README.md", import.meta.url), "utf8")
    .split("\n- **")
    .find((entry) => entry.startsWith("Import matching**")) ?? ""
)
  .split("```json\n")[3]
  ?.split("  ```")[0]
  ?.replace(/^ {2}/gm, "")
  .trim();

const proposal = (target: string, ...values: string[]) => ({
  target,
  values,
  reason: "Its heading fits.",
});

const sheetsOf = ({ uploads }: ImportSourceMatches) =>
  uploads.flatMap(({ sheets }) => sheets);

function sheet(result: ImportSourceMatches, id: string): ImportSheetMatch {
  const found = sheetsOf(result).find((s) => s.id === id);
  assert.ok(found, id);
  return found;
}

const states = (result: ImportSourceMatches) =>
  sheetsOf(result).map(({ id, state, problem }) =>
    [id, state, problem].filter(Boolean).join(" "),
  );

/** What the answer says of each column: its proposal, its manual reason or nothing. */
const columnsOf = ({ columns }: ImportSheetMatch) =>
  columns.map(({ decision, manual }) =>
    decision?.group === "needs_a_look"
      ? decision.values.join()
      : (decision?.group ?? manual),
  );

const unanswered = (result: ImportSourceMatches) =>
  sheetsOf(result).map((s) => ({
    ...s,
    kind: null,
    columns: s.columns.map((c) => ({ ...c, decision: null, manual: null })),
  }));

function drafted(sheet: ImportSheetMatch, decisions: ImportSheetDecisions) {
  const draft = draftImportMappings(sheet, decisions);
  assert.ok("mappings" in draft, JSON.stringify(draft));
  return draft;
}

const recordKinds: ImportSplit = {
  column: 0,
  choices: [
    { value: "Location", kind: "location" },
    { value: "Asset", kind: "asset" },
    { value: "Meter", kind: "left_out" },
    { value: "PM", kind: "left_out" },
  ],
};

describe("import files on their way to the AI and back (#1486)", () => {
  let t: Awaited<ReturnType<typeof startImportAi>>;
  let site: string;

  const sent = () =>
    t.requests.flatMap((body) =>
      JSON.parse(body).data.columns.map((c: string) => JSON.parse(c)),
    );

  /** What the real preview plans for sheets a person has mapped. */
  async function preview(...files: [ImportUpload, ImportSheetMatch, object][]) {
    const result = await t.imports.preview(t.sam, site, {
      files: files.map(([upload, { sheet, header_row }, choices]) => ({
        ...upload,
        sources: [{ sheet, header_row, ...choices }],
      })),
    });
    assert.ok("outcomes" in result, JSON.stringify(result));
    return result.outcomes.map(({ kind, name, result, location, parent }) =>
      [kind, name, result, location, parent].filter(Boolean).join(" / "),
    );
  }

  before(async () => {
    t = await startImportAi();
  });
  after(() => t.close());
  beforeEach(async () => {
    site = await t.newSite();
    t.reply({ proposals: [] });
  });

  it("returns exactly the result README documents", async () => {
    const pumps = await opened(
      workbook("pumps.xlsx", [
        ["Cover", [["Coil Bay pumps"], ["Winter list"]]],
        [
          "Pumps",
          [
            ["Asset ID", "Asset Name", "Steps", "Installation Date"],
            [
              "PMP-204",
              "Coil pump",
              "1. Stop pump.\n2. Check guard.",
              "2024-03-18",
            ],
          ],
        ],
      ]),
      { header_row: null },
      { header_row: 1, identify: { asset: 0 } },
    );
    t.reply({
      proposals: [
        proposal("f1s2", "asset"),
        proposal("f1s2c4", "asset.installed_on"),
      ],
    });
    const result = await t.match(site, [pumps]);
    assert.equal(JSON.stringify(result, null, 2), documented);
  });

  it("carries the mixed workbook to one plan by hand, whether the AI answered or is off", async () => {
    const review = await opened(
      plantReview,
      { header_row: 1, left_out: true },
      { header_row: 1, identify: { location: 1, asset: 1 } },
    );
    const place = {
      placements: [
        { row: 3, target: { source: "plant-review.xlsx › Mixed", row: 2 } },
      ],
    };
    t.reply({
      proposals: [
        proposal("f1s2", "location", "asset"),
        proposal("f1s2c2", "location.name", "asset.name"),
        proposal("f1s2c3", "asset.parent"),
      ],
    });
    const asked = await t.match(site, [review]);
    assert.ok("outcome" in asked && asked.outcome === "proposals");
    assert.deepEqual(states(asked), ["f1s1 left_out", "f1s2 asked"]);
    const mixed = sheet(asked, "f1s2");
    assert.deepEqual(columnsOf(mixed), [
      "cant_place",
      "cant_place",
      "cant_place",
      "cant_place",
      "procedure",
    ]);
    assert.deepEqual(t.requests, [
      JSON.stringify({
        feature: "import_matching",
        data: {
          columns: [
            '{"sheet":"f1s2","id":"f1s2c1","header":"record kind","values":["location","asset","meter","pm"]}',
            '{"sheet":"f1s2","id":"f1s2c2","header":"name"}',
            '{"sheet":"f1s2","id":"f1s2c3","header":"asset"}',
            '{"sheet":"f1s2","id":"f1s2c4","header":"unit","values":["cycles"]}',
          ],
          kinds: ["location", "asset", "part", "person"],
          fields: Object.entries(importAiFields).flatMap(([kind, fields]) =>
            fields.map((field) => `${kind}.${field}`),
          ),
          systems: ["Atlas CMMS", "MaintainX", "UpKeep"],
          types: TYPES,
          words: [],
          answers: ANSWERS,
        },
      }),
    ]);

    const decisions = {
      kinds: ["location", "asset"],
      split: recordKinds,
    } as const;
    const names = { fields: ["location.name", "asset.name"] } as const;
    const answered = drafted(mixed, {
      ...decisions,
      columns: { 1: names, 2: "reject" },
    });
    const columns = [null, "name", null, null, null];
    assert.deepEqual(answered, {
      mappings: [
        { kind: "location", columns, identify: 1 },
        { kind: "asset", columns, identify: 1 },
      ],
      split: recordKinds,
    });

    await t.ai.setFeature(t.sam, site, "import_matching", false);
    const off = await t.match(site, [review]);
    const byHand = drafted(sheet(off, "f1s2"), {
      ...decisions,
      columns: { 1: names },
    });
    assert.deepEqual(byHand, answered);
    for (const draft of [answered, byHand])
      assert.deepEqual(
        await preview([plantReview, mixed, { ...draft, ...place }]),
        [
          "location / Resin Annex / new",
          "asset / Resin tumbler / new / Resin Annex",
          "Meter / left_out",
          "PM / left_out",
        ],
      );
    assert.equal(t.requests.length, 1);
  });

  it("carries the Atlas files to one plan by hand, whether the AI answered or is down", async () => {
    const places = csv("atlas-location.csv", fixture("atlas-location.csv"));
    const machines = csv("atlas-asset.csv", fixture("atlas-asset.csv"));
    const uploads = [
      await opened(places, {
        header_row: 1,
        kinds: ["location"],
        identify: { location: 0 },
      }),
      await opened(machines, {
        header_row: 1,
        kinds: ["asset"],
        identify: { asset: 0 },
      }),
    ];
    t.reply({
      proposals: [
        proposal("f1s1", "location"),
        proposal("f1s1c2", "location.name"),
        proposal("f1s1c4", "location.parent"),
        proposal("f2s1", "asset"),
        proposal("f2s1c2", "asset.name"),
        proposal("f2s1c6", "asset.location"),
        proposal("f2s1c7", "asset.parent"),
        proposal("f2s1c14", "asset.serial_number"),
      ],
    });
    const asked = await t.match(site, uploads);
    // Names, places and serial numbers are free text to Hum, so a person maps each.
    assert.ok(
      sheetsOf(asked).every(({ kind, columns }) => {
        const found = columns.some((c) => c.decision?.group === "needs_a_look");
        return kind?.group === "needs_a_look" && !found;
      }),
    );
    t.reply("", 503);
    const down = await t.match(site, uploads);
    assert.ok("outcome" in down && down.outcome === "try_again");
    const byHand = (result: ImportSourceMatches) => [
      drafted(sheet(result, "f1s1"), {
        kinds: ["location"],
        columns: {
          1: { fields: ["location.name"] },
          3: { fields: ["location.parent"] },
        },
      }),
      drafted(sheet(result, "f2s1"), {
        kinds: ["asset"],
        columns: {
          1: { fields: ["asset.name"] },
          5: { fields: ["asset.location"] },
          6: { fields: ["asset.parent"] },
          13: { fields: ["asset.serial_number"] },
        },
      }),
    ];
    assert.deepEqual(byHand(down), byHand(asked));
    for (const [place, machine] of [byHand(asked), byHand(down)])
      assert.deepEqual(
        await preview(
          [places, sheet(asked, "f1s1"), place ?? {}],
          [machines, sheet(asked, "f2s1"), machine ?? {}],
        ),
        [
          "location / Glintkiln Hall / new",
          "location / Coil Bay / new / Glintkiln Hall",
          "asset / Coil pump / new / Coil Bay",
          "asset / Coil pump / new / Coil Bay",
          "asset / Sample valve / error",
          "asset / Valve collar / error",
          "asset / Quench fan / new / Coil Bay",
        ],
      );
  });

  it("keeps every sheet's place while others aren't sent, and shares 20 rows between those sent", async () => {
    const long = [
      ["ID", "Cost"],
      ...Array.from({ length: 30 }, (_, at) => [`Q${at}`, "2.50"]),
    ];
    const mapping: ImportMapping = {
      kind: "asset",
      columns: [null, "name"],
      identify: 0,
    };
    const mapped = {
      mappings: [mapping],
      split: { column: 0, choices: [{ value: "Q0", kind: "asset" as const }] },
    };
    const book = await opened(
      workbook("long.xlsx", [
        ["First", long],
        ["Skipped", long],
        ["Left", long],
        ["Wide", [Array.from({ length: 201 }, () => "x"), ["y"]]],
        ["Heading only", [["ID", "Cost"]]],
        ["Mapped", long],
        ["Last", long],
      ]),
      { header_row: 1 },
      { header_row: null },
      { header_row: 1, left_out: true },
      { header_row: 1 },
      { header_row: 1 },
      { header_row: 1, mapped },
      { header_row: 1 },
    );
    t.reply({
      proposals: [
        proposal("f1s1", "asset"),
        proposal("f1s6", "location"),
        proposal("f1s6c2", "location.name"),
        proposal("f1s7", "part"),
        proposal("f1s7c2", "part.unit_cost"),
      ],
    });
    const result = await t.match(site, [book]);
    assert.deepEqual(states(result), [
      "f1s1 asked",
      "f1s2 unreadable no_header",
      "f1s3 left_out",
      "f1s4 unreadable too_many_columns",
      "f1s5 unreadable no_rows",
      "f1s6 mapped",
      "f1s7 asked",
    ]);
    assert.deepEqual(
      sheetsOf(result).map(({ position, sheet }) => `${position} ${sheet}`),
      [
        "0 First",
        "1 Skipped",
        "2 Left",
        "3 Wide",
        "4 Heading only",
        "5 Mapped",
        "6 Last",
      ],
    );
    assert.deepEqual(
      sent().map(({ id, samples }) => [id, samples?.length]),
      [
        ["f1s1c1", 10],
        ["f1s1c2", undefined],
        ["f1s7c1", 10],
        ["f1s7c2", undefined],
      ],
    );
    assert.ok("refused" in result);
    assert.deepEqual(result.refused, [
      { index: 1, why: "unknown_target" },
      { index: 2, why: "unknown_target" },
    ]);
    assert.deepEqual(sheet(result, "f1s6").mapped, mapped);
    assert.deepEqual(sheet(result, "f1s6").identify, {
      location: null,
      asset: 0,
      part: null,
      person: null,
    });
    assert.deepEqual(columnsOf(sheet(result, "f1s6")), [null, null]);
    assert.deepEqual(columnsOf(sheet(result, "f1s3")), [null, null]);
    assert.deepEqual(columnsOf(sheet(result, "f1s7")), [
      "cant_place",
      "part.unit_cost",
    ]);
    for (const { id, columns } of sheetsOf(result))
      assert.deepEqual(
        columns.map((c) => [c.index, c.id, c.heading]),
        columns.length
          ? [
              [0, `${id}c1`, "ID"],
              [1, `${id}c2`, "Cost"],
            ]
          : [],
      );
  });

  it("sends nothing when no sheet is left to ask about", async () => {
    const upload = csv("a.csv", "Name\nZorbel");
    const mapping: ImportMapping = {
      kind: "location",
      columns: ["name"],
      identify: null,
    };
    for (const uploads of [
      [],
      [{ sources: [], choices: [] }],
      [await opened(upload, { header_row: null })],
      [await opened(upload, { header_row: 1, left_out: true })],
      [
        await opened(upload, {
          header_row: 1,
          mapped: { mappings: [mapping] },
        }),
      ],
    ]) {
      const result = await t.match(site, uploads);
      assert.ok("outcome" in result && result.outcome === "by_hand");
      assert.equal(result.why, "nothing_to_send");
      assert.equal(result.uploads.length, uploads.length);
    }
    assert.deepEqual(t.requests, []);
  });

  it("tells apart files of one name, one file added twice and repeated or blank headings", async () => {
    const repeated = "Cost,Cost,,Name\n1.50,2.50,Vantrel,Zorbel";
    const uploads = [
      await opened(csv("export.csv", repeated), { header_row: 1 }),
      await opened(
        csv("export.csv", "Status,Installation date\nClosed,2024-03-18"),
        {
          header_row: 1,
        },
      ),
      await opened(csv("export.csv", repeated), { header_row: 1 }),
    ];
    t.reply({
      proposals: [
        proposal("f1s1", "part"),
        proposal("f1s1c2", "part.unit_cost"),
        proposal("f2s1", "asset"),
        proposal("f2s1c2", "asset.installed_on"),
        proposal("f3s1", "part"),
        proposal("f3s1c1", "part.unit_cost"),
      ],
    });
    const result = await t.match(site, uploads);
    assert.deepEqual(sheetsOf(result).map(columnsOf), [
      ["cant_place", "part.unit_cost", "unreadable", "cant_place"],
      ["cant_place", "asset.installed_on"],
      ["part.unit_cost", "cant_place", "unreadable", "cant_place"],
    ]);
    assert.deepEqual(
      sheet(result, "f1s1").columns.map(({ heading }) => heading),
      ["Cost", "Cost", "", "Name"],
    );
    assert.deepEqual(
      drafted(sheet(result, "f1s1"), {
        kinds: ["part"],
        columns: { 1: "accept", 3: { fields: ["part.name"] } },
      }).mappings,
      [
        {
          kind: "part",
          columns: [null, "unit_cost", null, "name"],
          identify: null,
        },
      ],
    );
  });

  it("sends no file name, sheet name or raw cell", async () => {
    const cells = [
      "Zorbel",
      "QX-7719",
      "vexa@example.invalid",
      "+1 202-555-0104",
    ];
    const upload = workbook("Brindow-plant.xlsx", [
      ["Vantrel", [["Name", "Asset ID", "Status", "Barcode"], cells]],
    ]);
    const table = csv(
      "Quellix.csv",
      `Name,Asset ID,Status,Barcode\n${cells.join()}`,
    );
    await t.match(site, [
      await opened(upload, { header_row: 1 }),
      await opened(table, { header_row: 1 }),
    ]);
    const [body = ""] = t.requests;
    assert.equal(sent().length, 8);
    for (const kept of [...cells, "Brindow", "Vantrel", "Quellix", ".csv"])
      assert.ok(!body.toLowerCase().includes(kept.toLowerCase()), kept);
  });

  it("gives back every sheet and no proposal once access is lost while waiting", async () => {
    const uploads = [
      await opened(csv("a.csv", "Name\nZorbel"), { header_row: 1 }),
    ];
    const answer = {
      proposals: [proposal("f1s1", "asset"), proposal("f1s1c1", "asset.name")],
    };
    const member = (
      await t.h.pool.query<{ id: string }>(
        "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
        [site, t.sam],
      )
    ).rows[0]?.id;
    assert.ok(member);
    for (const [error, lose] of [
      [
        "role_refused",
        () =>
          withActor(t.h.pool, t.h.admin, (tx) =>
            updateRecord(tx, "site_member", member, { roles: ["Viewer"] }),
          ),
      ],
      [
        "not_found",
        async () => {
          await withActor(t.h.pool, t.h.admin, (tx) =>
            removeRecord(tx, "site_member", member),
          );
        },
      ],
    ] as const) {
      await withActor(t.h.pool, t.h.admin, (tx) =>
        updateRecord(tx, "site_member", member, { roles: ["Admin"] }),
      );
      t.reply(answer, 200, lose);
      const result = await t.match(site, uploads);
      assert.ok("error" in result);
      assert.equal(result.error, error);
      assert.deepEqual(sheetsOf(result), unanswered(result));
      assert.equal(sheet(result, "f1s1").columns[0]?.heading, "Name");
    }
    assert.equal(t.requests.length, 2);
  });

  it("gives the same sheets whether the AI answered, failed or is off", async () => {
    const uploads = [
      await opened(
        plantReview,
        { header_row: 1, kinds: ["asset"] },
        { header_row: 1 },
      ),
    ];
    const answered = await t.match(site, uploads);
    assert.ok("outcome" in answered && answered.outcome === "proposals");
    const why: string[] = [];
    const failed = async () => {
      const result = await t.match(site, uploads);
      assert.ok("why" in result);
      assert.deepEqual(sheetsOf(result), unanswered(answered));
      why.push(result.why);
    };
    t.reply("", 503);
    await failed();
    t.reply("not JSON");
    await failed();
    await t.ai.setFeature(t.sam, site, "import_matching", false);
    await failed();
    assert.deepEqual(why, ["bad_status", "unreadable_reply", "ai_off"]);
    assert.equal(t.requests.length, 3);
  });

  it("places no competing or out-of-kind column, and drafts none of them", async () => {
    const uploads = [
      await opened(csv("a.csv", "Cost,Unit cost,Name\n1.50,2.50,Vantrel"), {
        header_row: 1,
        kinds: ["part"],
      }),
    ];
    t.reply({
      proposals: [
        proposal("f1s1", "asset"),
        proposal("f1s1c1", "part.unit_cost"),
        proposal("f1s1c2", "part.unit_cost"),
        proposal("f1s1c3", "asset.location"),
      ],
    });
    const result = await t.match(site, uploads);
    assert.ok("refused" in result);
    assert.deepEqual(
      result.refused.map(({ why }) => why),
      ["contradicts_confirmed", "competing", "competing", "out_of_kind"],
    );
    const asked = sheet(result, "f1s1");
    assert.deepEqual(asked.confirmed, ["part"]);
    assert.deepEqual(columnsOf(asked), Array(3).fill("cant_place"));
    assert.deepEqual(
      draftImportMappings(asked, {
        kinds: ["part"],
        columns: { 0: "accept" },
      }),
      { refused: "nothing_to_accept", columns: [0] },
    );
    assert.deepEqual(
      drafted(asked, {
        kinds: ["part"],
        columns: { 2: { fields: ["part.name"] } },
      }).mappings,
      [{ kind: "part", columns: [null, null, "name"], identify: null }],
    );
  });

  it("sends no part of an unlisted heading, and fills no field from any heading", async () => {
    const headings = [
      "Supervisor Name",
      "Name of supervisor",
      "SupervisorName",
      "Vexa status",
      "Asset name (Glintkiln)",
      "Asset name",
      "Name",
    ];
    const upload = csv(
      "a.csv",
      `${headings.join()}\n${headings.map(() => "Zorbel").join()}`,
    );
    const choices = { header_row: 1, kinds: ["location" as const] };
    const flags = (result: ImportSourceMatches) =>
      sheetsOf(result).map(({ columns }) =>
        columns.map(({ heading_masked }) => heading_masked),
      );
    const flagged = [true, true, true, true, true, false, false];
    t.reply({ proposals: [proposal("f1s1c1", "location.name")] });
    const result = await t.match(site, [
      await opened(upload, choices),
      await opened(upload, { ...choices, left_out: true }),
    ]);
    assert.deepEqual(flags(result), [flagged, flagged]);
    assert.ok(!t.requests.join().includes("heading_masked"));
    const asked = sheet(result, "f1s1");
    assert.deepEqual(
      sent().map(({ header }) => header),
      ["asset name", "name"],
    );
    assert.ok("refused" in result);
    assert.deepEqual(result.refused, [{ index: 0, why: "manual_only" }]);
    assert.equal(asked.columns[0]?.decision, null);
    assert.deepEqual(columnsOf(asked), [
      ...Array(5).fill("unreadable"),
      "cant_place",
      "cant_place",
    ]);

    const location = { kinds: ["location"] } as const;
    assert.deepEqual(draftImportMappings(asked, { ...location, columns: {} }), {
      refused: "no_name",
      kind: "location",
    });
    const columnsWith = (columns: ImportSheetDecisions["columns"]) =>
      drafted(asked, { ...location, columns }).mappings[0]?.columns;
    assert.deepEqual(columnsWith({ 6: { fields: ["location.name"] } }), [
      ...Array(6).fill(null),
      "name",
    ]);
    assert.deepEqual(
      draftImportMappings(asked, { ...location, columns: { 0: "accept" } }),
      { refused: "nothing_to_accept", columns: [0] },
    );
    assert.deepEqual(columnsWith({ 0: { fields: ["location.name"] } }), [
      "name",
      ...Array(6).fill(null),
    ]);

    await t.ai.setFeature(t.sam, site, "import_matching", false);
    const off = await t.match(site, [await opened(upload, choices)]);
    assert.deepEqual(flags(off), [flagged]);
  });

  it("refuses choices that don't fit the files, and sends nothing", async () => {
    const file = await opened(csv("a.csv", "Name\nZorbel"), { header_row: 1 });
    const mapping: ImportMapping = {
      kind: "asset",
      columns: ["name"],
      identify: 0,
    };
    const wrong: unknown[] = [
      [],
      [{ header_row: 1 }, { header_row: 1 }],
      [{ header_row: 0 }],
      [{ header_row: 11 }],
      [{ header_row: 1, kinds: ["vehicle"] }],
      ...["meter", "pm", "work_order"].map((kind) => [
        { header_row: 1, kinds: [kind] },
      ]),
      [{ header_row: 1, identify: { asset: 1 } }],
      [{ header_row: 1, mapped: { mappings: [] } }],
      [{ header_row: 1, mapped: { mappings: [mapping, mapping] } }],
      [{ header_row: 1, mapped: { mappings: [{ ...mapping, columns: [] }] } }],
      [
        {
          header_row: 1,
          mapped: { mappings: [mapping], split: { column: 1, choices: [] } },
        },
      ],
    ];
    for (const choices of wrong) {
      const result = await t.match(site, [
        { ...file, choices } as ImportAiUpload,
      ]);
      assert.ok("error" in result, JSON.stringify(choices));
      assert.equal(result.error, "bad_request");
    }
    assert.deepEqual(t.requests, []);
  });

  it("drafts only what a person decided, and refuses what it would have to guess", async () => {
    t.reply({
      proposals: [
        proposal("f1s1", "asset", "location"),
        proposal("f1s1c2", "asset.name", "location.name"),
      ],
    });
    const result = await t.match(site, [
      await opened(
        csv("a.csv", "Type,Name,Category,Location\nAsset,Zorbel,Quellix,Dock"),
        { header_row: 1, identify: { asset: 1 } },
      ),
    ]);
    const asked = sheet(result, "f1s1");
    assert.equal(asked.columns[1]?.decision?.group, "cant_place");
    // The AI may not propose names. Drafting takes any proposal a sheet holds.
    asked.columns[1].decision = {
      ...proposal("f1s1c2", "asset.name", "location.name"),
      group: "needs_a_look",
      heading_masked: false,
    };
    const asset = { kinds: ["asset"] } as const;
    const name = { fields: ["asset.name"] } as const;
    const split: ImportSplit = {
      column: 0,
      choices: [
        { value: "Asset", kind: "asset" },
        { value: "Place", kind: "location" },
      ],
    };
    const both = { kinds: ["location", "asset"], split } as const;
    const refusals: [ImportSheetDecisions, object][] = [
      [{ kinds: [], columns: { 1: name } }, { refused: "no_kind" }],
      [{ ...asset, split, columns: { 1: name } }, { refused: "bad_split" }],
      [
        { ...both, split: { ...split, column: 9 }, columns: { 1: "accept" } },
        { refused: "bad_split" },
      ],
      [
        { ...both, columns: { 0: { fields: ["asset.make"] }, 1: "accept" } },
        { refused: "split_column", columns: [0] },
      ],
      [
        { ...both, identify: { asset: 0 }, columns: { 1: "accept" } },
        { refused: "split_column", columns: [0] },
      ],
      [
        { ...asset, columns: {} },
        { refused: "no_name", kind: "asset" },
      ],
      [
        { ...asset, columns: { 1: "reject" } },
        { refused: "no_name", kind: "asset" },
      ],
      [
        { ...asset, columns: { 1: "accept" } },
        { refused: "out_of_kind", columns: [1] },
      ],
      [
        {
          ...asset,
          columns: { 1: name, 2: { fields: ["asset.make", "asset.model"] } },
        },
        { refused: "several_fields", columns: [2] },
      ],
      [
        { ...asset, columns: { 1: name, 3: name } },
        { refused: "competing", columns: [1, 3] },
      ],
      [
        { ...asset, columns: { 1: name, 4: "reject" } },
        { refused: "unknown_column", columns: [4] },
      ],
      [
        { ...asset, identify: { asset: 4 }, columns: { 1: name } },
        { refused: "does_not_fit", kind: "asset" },
      ],
    ];
    for (const [decisions, refused] of refusals)
      assert.deepEqual(
        draftImportMappings(asked, decisions),
        refused,
        JSON.stringify(decisions),
      );

    const columns = [null, "name", null, null];
    const identified = (identify: ImportSheetDecisions["identify"]) =>
      drafted(asked, { ...asset, identify, columns: { 1: name } }).mappings;
    assert.deepEqual(identified(undefined), [
      { kind: "asset", columns, identify: 1 },
    ]);
    assert.deepEqual(identified({ asset: 3 }), [
      { kind: "asset", columns, identify: 3 },
    ]);
    assert.deepEqual(identified({ asset: null }), [
      { kind: "asset", columns, identify: null },
    ]);
    // The base reads every row once for each mapping, so a row may hold both.
    assert.deepEqual(
      drafted(asked, {
        kinds: ["location", "asset"],
        columns: { 1: "accept", 3: { fields: ["asset.location"] } },
      }),
      {
        mappings: [
          { kind: "location", columns, identify: null },
          {
            kind: "asset",
            columns: [null, "name", null, "location"],
            identify: 1,
          },
        ],
      },
    );
    assert.deepEqual(drafted(asked, { ...both, columns: { 1: "accept" } }), {
      mappings: [
        { kind: "location", columns, identify: null },
        { kind: "asset", columns, identify: 1 },
      ],
      split,
    });
    assert.deepEqual(
      draftImportMappings(
        { ...asked, state: "mapped" },
        { ...asset, columns: { 1: name } },
      ),
      { refused: "not_asked" },
    );
  });
});
