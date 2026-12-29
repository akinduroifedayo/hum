import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  countImport,
  type ImportKind,
  type ImportMissing,
  type ImportOutcome,
  type ImportPreview,
  type ImportReason,
} from "@hum/session";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createImportApi } from "../src/import-api.ts";
import { importCopy, importReason } from "../src/import-copy.ts";
import { cellText, startMatching } from "../src/import-model.ts";
import { noSupply } from "../src/import-supply.ts";
import {
  button,
  type Drawn,
  elements,
  mount,
  nameOf,
  one,
  unmountAll,
} from "./drive-component.ts";

const { OpenImport } = await import("../src/import/OpenImport.tsx");
const { ImportReportView } = await import("../src/import/ImportReportView.tsx");
const { ImportCountsTable, ImportFilters } = await import(
  "../src/import/ImportParts.tsx"
);

afterEach(unmountAll);

const FILE = "machines.csv";
const id = (n: number) => `${n}d9ba9c0-51b6-4a44-9d8e-3c2f6b7a1497`;
const REFRESHED: ImportReason = {
  code: "refreshed",
  revived: false,
  differences: [
    { field: "make", hum: "Vantor", file: "Quillon" },
    { field: "model", hum: null, file: "Q7" },
  ],
};
const EDITED: ImportReason = {
  code: "edited",
  by: "person",
  name: "Priya Nair",
  at: "2026-12-20T09:00:00.000Z",
  differences: [{ field: "make", hum: "Priya’s make", file: "Quillon" }],
};
const row = (
  at: number,
  result: ImportOutcome["result"],
  name: string,
  reason: ImportReason | null = null,
  kind: ImportKind = "asset",
  source = FILE,
): ImportOutcome => ({
  kind,
  origins: [{ source, row: at }],
  rows: [at],
  source_id: `M${at}`,
  name,
  result,
  reason,
  parent: null,
  location: null,
});
const gone = (
  n: number,
  name: string,
  more: Partial<ImportMissing> = {},
): ImportMissing => ({
  kind: "asset",
  id: id(n),
  code: `AST-${n}`,
  name,
  source_id: `OLD-${n}`,
  hidden: false,
  ...more,
});
const previewOf = (
  outcomes: ImportOutcome[],
  missing: ImportMissing[] = [],
): ImportPreview => ({
  outcomes,
  counts: countImport(outcomes),
  missing,
  digest: "digest",
});

const HEADERS = ["ID", "Name", "Make"];
const text = (tree: unknown) =>
  renderToStaticMarkup(tree as ReactElement)
    .replace(/<[^>]*>/g, " ")
    .replaceAll("&#x27;", "'")
    .replace(/\s+/g, " ");

/** Where things stand, on the first tab. */
const stateOf = (tree: unknown) =>
  text(
    elements(tree).find(({ props }) => props.className === "import-state"),
  ).trim();

/** The review with every column answered by saved matches, once Hum has checked. */
async function review(
  preview: ImportPreview,
  { narrow = false, files = [FILE], kind = "asset" as ImportKind } = {},
) {
  const sent: { path: string; body: Record<string, unknown> }[] = [];
  const api = createImportApi(async (input, init) => {
    const body = JSON.parse(String(init?.body));
    sent.push({ path: String(input), body });
    return Response.json(
      String(input).endsWith("/preview")
        ? preview
        : {
            ...REPORT,
            counts: preview.counts,
            outcomes: preview.outcomes.map((o) => ({
              ...o,
              record_id: null,
              code: null,
              cells: null,
            })),
            missing: preview.missing,
          },
    );
  });
  const done: unknown[] = [];
  const page = mount(OpenImport as Drawn["type"], {
    siteId: "site",
    siteName: "Plant",
    supplied: noSupply,
    sets: [
      {
        id: "1",
        name: "Machines",
        updated_at: "",
        headers: HEADERS,
        mappings: [{ kind, columns: [null, "name", "make"], identify: 0 }],
      },
    ],
    open: {
      issues: [],
      items: files.map((name) => ({
        upload: { file_name: name, file: "" },
        source: {
          name,
          sheet: null,
          rows: [
            { row: 1, cells: HEADERS },
            { row: 2, cells: ["M2", "Press", "Quillon"] },
            { row: 3, cells: ["M3", "Kiln", "Quillon"] },
          ],
        },
      })),
    },
    api,
    online: true,
    compact: false,
    narrow,
    heading: { current: null },
    onDone: (...args: unknown[]) => done.push(args),
    onAnother: () => {},
    onLost: () => {},
  });
  page.tree();
  await new Promise((settled) => setTimeout(settled));
  return { page, sent, done };
}

const REPORT = {
  id: id(9),
  number: 2,
  kind: "asset",
  file_name: FILE,
  created_at: "2026-12-26T09:00:00.000Z",
  created_by: "Ada Admin",
  undone: null,
  headers: HEADERS,
  kept: [],
  undo_first: null,
};
const openReport = (
  { outcomes, missing, counts }: ImportPreview,
  { narrow = false, sources }: { narrow?: boolean; sources?: object[] } = {},
) =>
  mount(ImportReportView as Drawn["type"], {
    report: {
      ...REPORT,
      ...(sources && { sources }),
      counts,
      missing,
      outcomes: outcomes.map((o, i) => ({
        ...o,
        record_id: id(i),
        code: `AST-9${i}`,
        cells: null,
      })),
    },
    siteName: "Plant",
    when: () => "today",
    undo: "Undo Import 2",
    compact: false,
    narrow,
    heading: { current: null },
    onNext: () => {},
  });
const ASSET_SOURCE = {
  name: FILE,
  header_row: 1,
  headers: HEADERS,
  mapping: { kind: "asset", columns: [null, "name", "make"], identify: 0 },
};

describe("an import that only refreshes (#1497)", () => {
  const preview = previewOf([
    row(2, "refreshed", "Press", REFRESHED),
    row(3, "no_change", "Kiln"),
  ]);

  it("can be confirmed with nothing new, and says what it does", async () => {
    const { page, sent, done } = await review(preview);
    assert.equal(stateOf(page.tree()), "1 asset will be refreshed.");
    const go = button(page.tree(), "Import 1 asset");
    assert.equal(go.props.disabled, false);
    go.props.onClick();
    const dialog = one(page.tree(), "Modal");
    assert.equal(dialog.props.title, "Import 1 asset into Plant?");
    const body = text(dialog.props.body);
    assert.match(body, /1 asset will be refreshed\./);
    assert.match(body, /1 record is already in Hum and isn’t changed\./);
    assert.doesNotMatch(body, /new/);
    await dialog.props.onSubmit({ preventDefault() {} });
    const run = sent.at(-1);
    assert.equal(run?.path, "/api/sites/site/imports");
    assert.equal(run?.body.digest, "digest");
    assert.equal(done.length, 1);
  });

  it("counts new and refreshed records together, and names each", async () => {
    const { page } = await review(
      previewOf([
        row(2, "refreshed", "Press", REFRESHED),
        row(3, "new", "Kiln"),
        row(4, "new", "Belt"),
      ]),
    );
    assert.equal(
      stateOf(page.tree()),
      "2 new assets come in. 1 asset will be refreshed.",
    );
    button(page.tree(), "Import 3 assets").props.onClick();
    const { title, body } = one(page.tree(), "Modal").props;
    assert.equal(title, "Import 3 assets into Plant?");
    assert.match(
      text(body),
      /2 new assets come in\. 1 asset will be refreshed\./,
      "the dialog lists both",
    );
  });

  it("keeps the words of an import that only brings in new records", async () => {
    const { page } = await review(previewOf([row(2, "new", "Press")]));
    button(page.tree(), "Import 1 asset").props.onClick();
    const { title, body } = one(page.tree(), "Modal").props;
    assert.equal(title, "Import 1 asset into Plant?");
    assert.doesNotMatch(text(body), /refreshed/);
  });

  it("stays shut when the file would change nothing, and says so", async () => {
    const { page } = await review(
      previewOf([
        row(2, "skipped", "Press", EDITED),
        row(3, "no_change", "Kiln"),
      ]),
    );
    assert.match(
      text(one(page.tree(), "Tabs")),
      /Nothing in this file is new or refreshed\./,
    );
    assert.equal(
      elements(page.tree()).some(
        ({ type, props }) =>
          type === "button" && /^Import/.test(String(props.children)),
      ),
      false,
    );
    assert.equal(
      button(page.tree(), "Choose other files").props.className,
      "hum-btn hum-btn--primary",
    );
  });

  it("names two kinds as records", async () => {
    assert.equal(
      importCopy.importAction(undefined, countImport(preview.outcomes)),
      "Import 1 record",
    );
    assert.equal(
      importCopy.stateReady(undefined, countImport(preview.outcomes)),
      "1 record will be refreshed.",
    );
    assert.equal(
      importCopy.stateReady("asset", {
        ...countImport([]),
        new: 1,
        refreshed: 1200,
      }),
      "1 new asset comes in. 1,200 assets will be refreshed.",
    );
  });

  it("says in the toast what was refreshed", () => {
    const { counts } = previewOf([
      row(2, "refreshed", "Press", REFRESHED),
      row(3, "new", "Kiln"),
    ]);
    assert.equal(
      importCopy.doneToast("asset", 2, { ...counts, new: 0 }, "Plant"),
      "Import 2 is done: 1 refreshed",
    );
    assert.equal(
      importCopy.doneToast("asset", 2, counts, "Plant"),
      "Import 2 is done: 1 new and 1 refreshed",
    );
    assert.equal(
      importCopy.doneToast("asset", 2, { ...counts, refreshed: 0 }, "Plant"),
      "1 asset imported into Plant",
    );
  });
});

describe("why a record stays or changes", () => {
  it("shows Hum’s value and the file’s side by side for one edited in Hum", () => {
    assert.equal(
      importReason(EDITED, "asset"),
      "Priya Nair edited it in Hum, so Hum’s stays: Make is Priya’s make in Hum and Quillon in the file.",
    );
  });

  it("says what a refresh changes in words that hold before and after it", () => {
    assert.equal(
      importReason(REFRESHED, "asset"),
      "The file changes Make from Vantor to Quillon and Model from blank to Q7.",
    );
    assert.equal(
      importReason({ ...REFRESHED, revived: true }, "asset"),
      "It comes back into everyday lists. An undone import had kept it. The file changes Make from Vantor to Quillon and Model from blank to Q7.",
    );
  });

  it("tells a skipped record apart from an unchanged one in the dialog", async () => {
    const { page } = await review(
      previewOf(
        [
          row(2, "new", "Press"),
          row(3, "skipped", "Kiln", EDITED),
          row(4, "no_change", "Belt"),
        ],
        [gone(1, "Old crusher")],
      ),
    );
    button(page.tree(), "Import 1 asset").props.onClick();
    const body = text(one(page.tree(), "Modal").props.body);
    assert.match(body, /1 record is already in Hum and isn’t changed\./);
    assert.match(body, /1 record edited in Hum stays as it is\./);
    assert.match(body, /1 record is only in Hum\. It’s left alone\./);
  });

  it("says why under No change, and keeps the whole reason to read", async () => {
    const { page } = await review(
      previewOf([
        row(2, "no_change", "Press"),
        row(3, "skipped", "Kiln", EDITED),
      ]),
    );
    one(page.tree(), "SheetFoot").props.onFilter("no_change");
    assert.match(
      text(one(page.tree(), "RecordGrid")),
      /Hum already has the same values\./,
    );
    one(page.tree(), "SheetFoot").props.onFilter("skipped");
    const grid = renderToStaticMarkup(
      one(page.tree(), "RecordGrid") as unknown as ReactElement,
    );
    assert.match(grid, /title="Priya Nair edited it in Hum[^"]*in the file\."/);
  });

  it("shows what Hum will save for a refreshed record", () => {
    const table = {
      header_row: 1,
      headers: ["Area", "Name"],
      rows: [{ row: 2, cells: ["ln-3", "Press"] }],
    };
    const matching = {
      ...startMatching(table, "asset"),
      columns: ["location", "name"] as const,
    };
    const line = (result: ImportOutcome["result"]) => ({
      row: 2,
      cells: ["ln-3", "Press"],
      outcome: { ...row(2, result, "Press"), location: "Line 3" },
      first: true,
    });
    assert.deepEqual(cellText(line("refreshed"), matching, 0), {
      file: "ln-3",
      hum: "Line 3",
    });
    assert.deepEqual(cellText(line("skipped"), matching, 0), {
      file: "ln-3",
      hum: null,
    });
  });
});

describe("Not in this file", () => {
  const preview = previewOf(
    [row(2, "refreshed", "Press", REFRESHED)],
    [
      gone(1, "Old crusher"),
      gone(2, "Kept fan", { hidden: true }),
      gone(3, "Old yard", { kind: "location" }),
    ],
  );
  const listed = /OLD-1 .*Old crusher .*AST-1 .*OLD-2 .*Kept fan .*AST-2/;

  it("stands apart from the filters and never adds to All", () => {
    const filters = elements(
      mount(ImportFilters as Drawn["type"], {
        counts: preview.counts,
        missing: 2,
        filter: "all",
        onFilter: () => {},
        narrow: false,
      }).tree(),
    );
    const said = filters
      .filter((e) => e.type === "button")
      .map((e) => text(e).trim());
    assert.deepEqual(said, [
      "All 1",
      "Refreshed 1",
      "Errors 0",
      "Not in this file 2",
    ]);
    const line = filters.findIndex(
      ({ props }) => props.className === "import-filter-line",
    );
    assert.equal(line, filters.length - 3, "the line is right before it");
    const none = mount(ImportFilters as Drawn["type"], {
      counts: preview.counts,
      missing: 0,
      filter: "all",
      onFilter: () => {},
      narrow: true,
    });
    assert.doesNotMatch(text(none.tree()), /Not in this file/);
  });

  it("opens from its count with Hum’s own values and says they’re left alone", async () => {
    const { page } = await review(preview);
    one(page.tree(), "ImportCountsTable").props.onOpen("missing", "asset");
    const grid = text(one(page.tree(), "RecordGrid"));
    assert.match(grid, listed);
    assert.match(grid, /It’s only in Hum, and it’s left alone\./);
    assert.match(
      grid,
      /An undone import kept it, out of everyday lists\. It’s left alone\./,
    );
    assert.doesNotMatch(grid, /Press|Old yard/);
    const foot = text(one(page.tree(), "SheetFoot"));
    assert.match(foot, /Not in this file 2/);
    assert.match(foot, /2 records shown/);
    assert.match(foot, /All 1/);
  });

  it("lists them once for a kind that several files hold", async () => {
    const other = "more.csv";
    const { page } = await review(
      previewOf(
        [
          row(2, "refreshed", "Press", REFRESHED),
          row(2, "new", "Kiln", null, "asset", other),
        ],
        [gone(1, "Old crusher")],
      ),
      { files: [FILE, other] },
    );
    const table = one(page.tree(), "ImportCountsTable");
    assert.match(text(table), /Not in this file/);
    table.props.onOpen("new", "asset");
    assert.match(text(one(page.tree(), "RecordGrid")), /Kiln|M2/);
    for (const file of [FILE, other]) {
      const files = elements(page.tree()).find(
        ({ props }) => props["aria-label"] === "File or sheet",
      );
      files?.props.onChange({ target: { value: file } });
      one(page.tree(), "SheetFoot").props.onFilter("missing");
      assert.match(text(one(page.tree(), "RecordGrid")), /Old crusher/);
    }
  });

  it("is a column of its own in the counts, zeros too, with each kind’s count a button", () => {
    const opened: unknown[] = [];
    const groups = (["location", "asset"] as const).map((kind) => ({
      kind,
      file: FILE,
      counts: countImport(preview.outcomes.filter((o) => o.kind === kind)),
    }));
    for (const narrow of [false, true]) {
      const nodes = elements(
        mount(ImportCountsTable as Drawn["type"], {
          narrow,
          groups,
          outcomes: preview.outcomes,
          missing: preview.missing,
          total: preview.counts,
          onOpen: (...args: unknown[]) => opened.push(args),
        }).tree(),
      );
      const heads = nodes.filter((e) => e.type === (narrow ? "dt" : "th"));
      assert.ok(heads.some((e) => e.props.children === "Not in this file"));
      const counts = nodes.filter(
        ({ type, props }) =>
          type === "button" &&
          /^Not in this file/.test(props["aria-label"] ?? ""),
      );
      assert.deepEqual(
        counts.map((e) => e.props["aria-label"]),
        ["Not in this file: 1. Show them", "Not in this file: 2. Show them"],
      );
      for (const count of counts) count.props.onClick();
    }
    assert.deepEqual(opened.slice(0, 2), [
      ["missing", "location"],
      ["missing", "asset"],
    ]);
    const unchecked = mount(ImportCountsTable as Drawn["type"], {
      narrow: false,
      groups: [{ kind: "asset", file: FILE, counts: null, left: 1 }],
      total: null,
      onOpen: () => {},
    });
    assert.doesNotMatch(text(unchecked.tree()), /undefined|NaN/);
  });

  it("lists them under one another where there is no room for the sheet", async () => {
    const { page } = await review(preview, { narrow: true });
    elements(page.tree())
      .find(({ props }) => props["aria-label"] === "Show")
      ?.props.onChange({ target: { value: "whole" } });
    one(page.tree(), "ImportCountsTable").props.onOpen("missing", "asset");
    const list = text(one(page.tree(), "MissingList"));
    assert.match(list, /Old crusher/);
    assert.match(list, /OLD-1/);
    assert.match(list, /AST-1/);
    assert.match(list, /It’s only in Hum, and it’s left alone\./);
  });

  it("puts Undo with the result before the scrolling counts", () => {
    for (const narrow of [false, true]) {
      const page = openReport(preview, { narrow });
      const actions = elements(page.tree()).find(
        ({ props }) => props.className === "import-actions",
      );
      assert.match(text(actions), /Import 2 is done.*Undo Import 2/);
    }
  });

  it("is still there when the import’s report is opened again", () => {
    for (const sources of [undefined, [ASSET_SOURCE]]) {
      const page = openReport(preview, { sources });
      const table = one(page.tree(), "ImportCountsTable");
      assert.match(text(table), /Not in this file/);
      table.props.onOpen("missing", "asset");
      assert.match(text(one(page.tree(), "RecordGrid")), listed);
      assert.match(text(one(page.tree(), "SheetFoot")), /2 records shown/);
      one(page.tree(), "SheetFoot").props.onFilter("refreshed");
      assert.match(
        text(one(page.tree(), "RecordGrid")),
        /The file changes Make from Vantor to Quillon/,
      );
    }
    const narrow = openReport(preview, { narrow: true });
    one(narrow.tree(), "ImportCountsTable").props.onOpen("missing", "asset");
    assert.match(text(one(narrow.tree(), "MissingList")), /Old crusher/);
    assert.equal(
      elements(narrow.tree()).some((e) => nameOf(e) === "RecordList"),
      false,
    );
  });
});
