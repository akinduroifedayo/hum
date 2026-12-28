import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  countImport,
  type ImportOutcome,
  type ImportPreview,
  type ImportReason,
  type ImportSet,
  parseImportReport,
} from "@hum/session";
import { renderToStaticMarkup } from "react-dom/server";
import { createImportApi } from "../src/import-api.ts";
import { importCopy, importReason } from "../src/import-copy.ts";
import {
  addKind,
  applySet,
  chooseBins,
  chooseColumn,
  chooseIdentifier,
  chooseUnit,
  chosenUnit,
  type Draft,
  draftOf,
  errorRows,
  leaveOutRest,
  requestOf,
  saveOffers,
  startMatching,
  stockQuestions,
} from "../src/import-model.ts";
import { noSupply } from "../src/import-supply.ts";
import {
  type Drawn,
  elements,
  mount,
  one,
  unmountAll,
} from "./drive-component.ts";

const { OpenImport } = await import("../src/import/OpenImport.tsx");
const { ImportReportView } = await import("../src/import/ImportReportView.tsx");

const BIN = "0d9ba9c0-51b6-4a44-9d8e-3c2f6b7a1482";
const HEADERS = ["Code", "Name", "Store", "Shelf", "On hand", "Cost"];
const item = (name: string) => ({
  upload: { file_name: name, file: "" },
  source: {
    name,
    sheet: null,
    rows: [
      HEADERS,
      ["P1", "Bearing", "Main", "A", "8", "2.50"],
      ["P2", "Belt", "", "", "4", "0"],
    ].map((cells, i) => ({ row: i + 1, cells })),
  },
});
/** A parts file with every column decided. */
function parts(name = "parts.csv"): Draft {
  const draft = draftOf(item(name), 1);
  assert.ok(draft.table);
  const fields = [
    [1, "name"],
    [2, "storeroom"],
    [3, "bin"],
    [4, "quantity"],
    [5, "unit_cost"],
  ] as const;
  const matching = fields.reduce(
    (m, [at, field]) => chooseColumn(m, at, field),
    chooseIdentifier(startMatching(draft.table, "part"), 0),
  );
  return { ...draft, matches: [leaveOutRest(matching)] };
}
const outcome = (
  row: number,
  reason: ImportReason | null,
  source = "parts.csv",
): ImportOutcome => ({
  kind: "part",
  origins: [{ source, row }],
  rows: [row],
  source_id: `P${row}`,
  name: `Part ${row}`,
  result: reason ? "error" : "new",
  reason,
  parent: null,
  location: null,
});
const previewOf = (
  outcomes: ImportOutcome[],
  asked?: ImportPreview["parts"],
): ImportPreview => ({
  missing: [],
  outcomes,
  counts: countImport(outcomes),
  digest: "d",
  ...(asked && { parts: asked }),
});
const place = (
  storeroom: string,
  bin: string,
  source = "parts.csv",
  target: { id: string } | "left_out" | null = null,
) => ({ storeroom, bin, source, records: 1, target });
const bins = [{ id: BIN, name: "A1", storeroom: "North" }];

describe("parts in the guided import (#1482)", () => {
  afterEach(unmountAll);

  it("asks one question for the unit and one for each group of bin words", () => {
    const drafts = [parts("a.csv"), parts("b.csv")];
    const asked = previewOf(
      [
        outcome(2, null, "a.csv"),
        outcome(2, { code: "unit_missing" }, "b.csv"),
        outcome(3, { code: "unit_missing" }, "b.csv"),
      ],
      {
        places: [
          place("Main", "A", "b.csv"),
          place("", "", "b.csv"),
          place("Main", "B", "a.csv", "left_out"),
        ],
        bins,
        no_unit: 2,
      },
    );
    assert.deepEqual(
      stockQuestions(drafts, asked).map(({ d, ...q }) => [d.source.name, q]),
      [
        ["b.csv", { kind: "part", target: "unit", values: 1 }],
        ["b.csv", { kind: "part", target: "bin", values: 2 }],
      ],
    );
    assert.deepEqual(stockQuestions(drafts, null), []);
    assert.deepEqual(stockQuestions(drafts, previewOf([])), []);
  });

  it("sends the unit with every parts mapping and a bin with the file that has its words", () => {
    const answers = [
      {
        source: "b.csv",
        storeroom: "Main",
        bin: "A",
        target: { id: BIN },
      },
      {
        source: "a.csv",
        storeroom: "",
        bin: "",
        target: "left_out" as const,
      },
    ];
    const drafts = chooseBins(
      chooseUnit([parts("a.csv"), parts("b.csv")], "each"),
      answers,
    );
    const sent = requestOf(drafts)?.files.flatMap((f) => f.sources);
    assert.deepEqual(
      sent?.map((s) => [s.bins, s.mappings[0]?.stock_unit]),
      [
        [[{ storeroom: "", bin: "", target: "left_out" }], "each"],
        [[{ storeroom: "Main", bin: "A", target: { id: BIN } }], "each"],
      ],
    );
    assert.equal(chosenUnit(drafts), "each");
    assert.equal(chosenUnit(chooseUnit(drafts, null)), null);
    assert.equal(chosenUnit([...drafts, parts("c.csv")]), undefined);
  });

  it("gives an asset file no unit", () => {
    const draft = parts();
    assert.ok(draft.table);
    const [asset] = chooseUnit(
      [{ ...draft, matches: [startMatching(draft.table, "asset")] }],
      "each",
    );
    assert.ok(asset?.matches[0] && !("stock_unit" in asset.matches[0]));
  });

  it("offers to save a unit, and never a bin choice or a match of bin words", () => {
    const [draft] = chooseBins(
      [parts()],
      [
        {
          source: "parts.csv",
          storeroom: "Main",
          bin: "A",
          target: { id: BIN },
        },
      ],
    );
    assert.ok(draft?.table);
    const [offer] = saveOffers([draft]);
    assert.ok(offer);
    const saved = {
      id: BIN,
      name: "Parts",
      version: 1,
      updated_at: "2026-12-26T00:00:00.000Z",
      headers: HEADERS,
      mappings: requestOf([draft])?.files[0]?.sources[0]?.mappings ?? [],
    };
    const reused = applySet(draft, saved);
    assert.equal(reused.bins, undefined);
    const back = applySet({ ...reused, bins: draft.bins }, null);
    assert.equal(back.bins, undefined);
    assert.deepEqual(back.matches, draft.matches);
    assert.deepEqual(saveOffers([reused]), []);
    const [matching] = reused.matches;
    assert.ok(matching);
    const matched = {
      ...reused,
      matches: [
        {
          ...matching,
          rules: [{ column: 3, matches: [{ from: "A", to: "A1" }] }],
        },
      ],
    };
    assert.deepEqual(saveOffers([matched]), []);
    assert.equal(saveOffers(chooseUnit([reused], "each")).length, 1);
  });

  it("adds parts to a sheet of assets with only the open columns to decide", () => {
    const draft = parts();
    assert.ok(draft.table);
    const added = addKind(
      { ...draft, matches: [startMatching(draft.table, "asset")] },
      "part",
    );
    assert.deepEqual(
      added.map((m) => m.kind),
      ["asset", "part"],
    );
  });

  it("says why each part can't come in, with the limit of its own field", () => {
    const said = (reason: ImportReason) => importReason(reason, "part");
    assert.equal(
      said({ code: "too_long", field: "description" }),
      "Description is longer than 2,000 characters.",
    );
    assert.equal(
      importReason({ code: "too_long", field: "name" }, "asset"),
      "Name is longer than 200 characters.",
    );
    assert.equal(
      said({ code: "bin_unplaced", storeroom: "Main", bin: "" }),
      "No bin chosen for storeroom “Main”, bin “blank”.",
    );
    assert.match(
      said({
        code: "source_id_booked",
        matches: [{ by: "code", value: "PRT-0007" }],
      }),
      /PRT-0007.*Correct the number in the file/,
    );
    const csv = errorRows(
      "part",
      HEADERS,
      [
        {
          outcome: outcome(4, { code: "missing_cost" }),
          cells: [["P3", "Seal", "", "", "2", ""]],
        },
      ],
      [{ name: "parts.csv", headers: HEADERS }],
    );
    assert.match(csv, /parts\.csv.*Parts.*4.*If it cost nothing, write 0.*P3/);
  });

  it("holds Import until the unit and bins are chosen, then sends the choices", async () => {
    const sent: ImportSet[] = [];
    const api = createImportApi(async (_, init) => {
      const set = JSON.parse(String(init?.body)) as ImportSet;
      sent.push(set);
      const source = set.files[0]?.sources[0];
      const unit = source?.mappings[0]?.stock_unit;
      const target = source?.bins?.[0]?.target ?? null;
      const left: ImportReason | null = !unit
        ? { code: "unit_missing" }
        : target
          ? null
          : { code: "bin_unplaced", storeroom: "Main", bin: "A" };
      return Response.json(
        previewOf([outcome(2, left), outcome(3, null)], {
          places: [place("Main", "A", "parts.csv", target)],
          bins,
          no_unit: 2,
        }),
      );
    });
    const draft = parts();
    const mapping = requestOf([draft])?.files[0]?.sources[0]?.mappings;
    const page = mount(OpenImport as Drawn["type"], {
      siteId: "site",
      siteName: "Plant",
      supplied: noSupply,
      sets: [
        {
          id: BIN,
          name: "Parts",
          updated_at: "2026-12-26T00:00:00.000Z",
          headers: HEADERS,
          mappings: mapping,
        },
      ],
      open: { issues: [], items: [item("parts.csv")] },
      api,
      online: true,
      compact: true,
      narrow: true,
      heading: { current: null },
    });
    const settle = async () => {
      page.tree();
      await new Promise((done) => setTimeout(done, 5));
    };
    const labelled = (label: string) =>
      elements(page.tree()).find(
        ({ props }) =>
          props.children === label ||
          (Array.isArray(props.children) && props.children.includes(label)),
      );
    const whole = () =>
      elements(page.tree())
        .find(({ props }) => props["aria-label"] === "Show")
        ?.props.onChange({ target: { value: "whole" } });
    await settle();
    whole();

    assert.ok(labelled("2 decisions left"));
    assert.equal(labelled("Import 1 part"), undefined);
    labelled("Decide the first one")?.props.onClick();
    const unit = one(page.tree(), "UnitQuestion").props;
    assert.equal(unit.count, 2);
    assert.equal(unit.chosen, undefined);
    unit.onConfirm("each");
    await settle();

    assert.ok(labelled("1 decision left"));
    labelled("Decide the first one")?.props.onClick();
    const bin = one(page.tree(), "BinQuestion").props;
    assert.deepEqual(
      bin.parts.places.map((p: { target: unknown }) => p.target),
      [null],
    );
    bin.onConfirm([
      {
        source: "parts.csv",
        storeroom: "Main",
        bin: "A",
        target: { id: BIN },
      },
    ]);
    await settle();
    assert.equal(labelled("Import 2 parts")?.props.disabled, false);
    const source = sent.at(-1)?.files[0]?.sources[0];
    assert.equal(source?.mappings[0]?.stock_unit, "each");
    assert.deepEqual(source?.bins, [
      { storeroom: "Main", bin: "A", target: { id: BIN } },
    ]);
  });

  it("chooses no bin for the Admin, even when the site has one, and says when it has none", async () => {
    const { BinQuestion } = await import("../src/import/ImportParts.tsx");
    const ask = (list: typeof bins) =>
      BinQuestion({
        siteName: "Plant",
        parts: { places: [place("Main", "A")], bins: list, no_unit: 0 },
        onClose() {},
        onConfirm() {},
      });
    const [row] = ask(bins).props.rows;
    assert.deepEqual(row.options, [{ label: "North · A1", value: BIN }]);
    assert.equal(row.chosen, "");
    assert.match(
      renderToStaticMarkup(ask(bins)),
      /<button(?=[^>]*type="submit")[^>]*disabled/,
    );
    assert.deepEqual(ask([]).props.rows[0].options, []);
    assert.match(renderToStaticMarkup(ask([])), /Plant has no bins yet/);
  });

  it("links a part's code in the report, until an undo removed it", () => {
    const opened: string[] = [];
    const draw = (undone: object | null, narrow: boolean) => {
      const part = { ...outcome(2, null), record_id: BIN, code: "PRT-0001" };
      const page = mount(ImportReportView as Drawn["type"], {
        report: parseImportReport({
          id: BIN,
          number: 1,
          kind: "part",
          file_name: "parts.csv",
          created_at: "2026-12-26T09:00:00.000Z",
          created_by: "Ada Admin",
          counts: countImport([part]),
          undone,
          headers: HEADERS,
          sources: null,
          outcomes: [{ ...part, cells: null }],
          kept: [],
          undo_first: null,
        }),
        siteName: "Plant",
        when: String,
        undo: null,
        compact: false,
        narrow,
        heading: { current: null },
        onNext() {},
        onOpenPart: (id: string) => opened.push(id),
      });
      const tree = page.tree();
      if (narrow) {
        const { outcomes, code } = one(tree, "RecordList").props;
        return code(outcomes[0]);
      }
      const columns: { key: string; cell: (at: number) => unknown }[] = one(
        tree,
        "RecordGrid",
      ).props.columns;
      assert.ok(!columns.some(({ key }) => key === "parent"));
      return columns.find(({ key }) => key === "code")?.cell(0);
    };
    for (const narrow of [false, true]) {
      const link = draw(null, narrow) as Drawn;
      assert.equal(link.props.children, "PRT-0001");
      link.props.onClick();
      assert.equal(
        draw({ at: "2026-12-26T10:00:00.000Z", by: "Ada Admin" }, narrow),
        null,
      );
    }
    assert.deepEqual(opened, [BIN, BIN]);
  });

  it("says parts go with their opening stock, and names what holds them", () => {
    assert.match(importCopy.undoGoes("part", 2), /with their opening stock/);
    assert.deepEqual(
      importCopy.dependents("part", {
        kind: "part_count",
        count: 1,
        on: 1,
        records: [],
      }),
      { made: "1 stock count", on: "On 1 imported part" },
    );
  });
});
