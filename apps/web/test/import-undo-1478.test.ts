import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { type ImportReport, parseImportReport } from "@hum/session";
import { renderToStaticMarkup } from "react-dom/server";
import { createImportApi } from "../src/import-api.ts";
import { importReason } from "../src/import-copy.ts";
import {
  button,
  type Drawn,
  elements,
  mount,
  one,
  unmountAll,
} from "./drive-component.ts";

const { UndoImport } = await import("../src/import/UndoImport.tsx");

const ID = "0d9ba9c0-51b6-4a44-9d8e-3c2f6b7a1478";
const OTHER = "1d9ba9c0-51b6-4a44-9d8e-3c2f6b7a1478";
const REPORT = {
  id: ID,
  number: 1,
  kind: "asset",
  file_name: "assets.csv",
  created_at: "2026-12-20T09:00:00.000Z",
  created_by: "Ada Admin",
  counts: { new: 3, refreshed: 0, no_change: 0, skipped: 0, error: 0 },
  undone: null,
  headers: ["ID", "Name"],
  outcomes: [],
  missing: [],
  kept: [],
  restored: false,
  undo_first: null,
};
const ready = (digest: string, removed: number, retired = 0) => ({
  state: "ready",
  digest,
  removed,
  kept: { retired, linked: 0, invited: 0 },
});
const BLOCKED = {
  state: "blocked",
  dependents: [
    {
      kind: "work_order",
      count: 102,
      on: 9,
      records: [{ id: OTHER, code: "WO-1", name: "Replace the seal" }],
    },
  ],
};

const asset = (n: number, name: string, kept?: string) => ({
  id: OTHER.replace("1d", `${n}d`),
  code: `AST-${n}`,
  name,
  ...(kept && { kept }),
});
const heldUpBy = (records: object[], count = records.length) => ({
  state: "blocked",
  dependents: [{ kind: "asset", count, on: 1, records }],
});

function text(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return `${node}`;
  if (Array.isArray(node)) return node.map(text).join("");
  if (!node || typeof node !== "object" || !("props" in node)) return "";
  return text((node as Drawn).props.children);
}

function draw(answers: [number, unknown][], report: object = REPORT) {
  const sent: [string, unknown][] = [];
  const done: ImportReport[] = [];
  const opened: number[] = [];
  const lost: string[] = [];
  const page = mount(UndoImport as Drawn["type"], {
    siteId: "site",
    siteName: "Plant",
    report: parseImportReport(report),
    api: createImportApi(async (_, init) => {
      sent.push([init?.method ?? "GET", init?.body ?? null]);
      const [status, body] = answers.shift() ?? [500, {}];
      return Response.json(body, { status });
    }),
    online: true,
    onOpen: (batch: { number: number }) => opened.push(batch.number),
    onLost: (error: string) => lost.push(error),
    onDone: (undone: ImportReport) => done.push(undone),
  });
  const settle = () => new Promise((then) => setTimeout(then, 5));
  return {
    sent,
    done,
    opened,
    lost,
    tree: page.tree,
    dialog: () => one(page.tree(), "Modal").props,
    async ask() {
      button(page.tree(), "Undo Import 1").props.onClick();
      await settle();
    },
    async confirm() {
      one(page.tree(), "Modal").props.onSubmit({ preventDefault() {} });
      await settle();
    },
  };
}

describe("undoing an import from its report (#1478)", () => {
  afterEach(unmountAll);
  it("replaces Undo with a reason and keeps the past report link", async () => {
    const batch = { ...REPORT, number: 7, restored: true };
    const page = draw([], batch);
    assert.equal(
      text(page.tree()),
      "Hum was restored from an export since Import 7, so this import can't be undone.",
    );
    assert.ok(!elements(page.tree()).some((e) => e.type === "button"));
    const { ImportStart } = await import("../src/import/ImportStart.tsx");
    let opened = 0;
    const list = mount(ImportStart as Drawn["type"], {
      siteName: "Mill",
      past: { kind: "loaded", batches: [batch] },
      online: true,
      when: () => "today",
      onOpen: () => opened++,
    });
    assert.doesNotMatch(text(list.tree()), /Undo/);
    button(list.tree(), "Import 7").props.onClick();
    assert.equal(opened, 1);
  });
  for (const step of ["preview", "confirm"])
    it(`reopens a restored report at ${step}`, async () => {
      const undo = { state: "restored" };
      const page = draw(
        step === "preview"
          ? [[200, undo]]
          : [
              [200, ready("d", 1)],
              [409, { error: "undo_changed", undo }],
            ],
      );
      await page.ask();
      if (step === "confirm") await page.confirm();
      assert.deepEqual(page.opened, [1]);
      assert.deepEqual(page.done, []);
      assert.equal(page.sent.length, step === "confirm" ? 2 : 1);
      assert.throws(() => page.dialog());
    });

  it("counts files once across sheets and kinds in the undo question", async () => {
    const source = (name: string) => ({
      name,
      headers: ["Name"],
      header_row: 1,
      mapping: { kind: "asset", identify: 0, columns: ["name"] },
    });
    const sheets = [
      "plant.xlsx › Pumps",
      "plant.xlsx › Presses",
      "plant.xlsx › Pumps",
    ];
    for (const [names, intro] of [
      [sheets, "From plant.xlsx. Nobody is notified."],
      [
        [...sheets, "a.csv", "b.csv", "c.csv"],
        "From 4 files. Nobody is notified.",
      ],
    ] as const) {
      const page = draw([[200, ready("ok", 3)]], {
        ...REPORT,
        file_name: "plant.xlsx",
        sources: names.map(source),
      });
      await page.ask();
      assert.equal(page.dialog().intro, intro);
    }
  });

  it("counts the two kinds independently when undo keeps a location", async () => {
    const page = draw([
      [
        200,
        {
          ...ready("both", 4, 1),
          kept: { retired: 1, linked: 1, invited: 0 },
          by_kind: {
            asset: 2,
            location: 2,
            part: 0,
            person: 0,
            kept_locations: 1,
          },
        },
      ],
    ]);
    await page.ask();
    const message = text(page.dialog().body);
    assert.match(message, /2 assets go/);
    assert.match(message, /2 locations go/);
    assert.match(message, /1 location stays/);
  });

  it("says what goes and what stays, then undoes exactly that", async () => {
    const undone = {
      ...REPORT,
      undone: { at: "2026-12-21T09:00:00.000Z", by: "Ada Admin" },
    };
    const page = draw([
      [200, ready("d1", 2, 1)],
      [200, undone],
    ]);
    await page.ask();
    assert.equal(page.dialog().title, "Undo Import 1?");
    assert.equal(
      text(page.dialog().body),
      "2 assets go, with any changes made to them since." +
        "1 Retired asset stays, so its history isn’t lost." +
        "What stays is hidden from everyday lists.",
    );
    const [keep, undo] = page.dialog().actions.props.children;
    assert.equal(text(keep), "Keep it");
    assert.deepEqual(
      [undo.props.label, undo.props.destructive],
      ["Undo Import 1", true],
    );
    await page.confirm();
    assert.deepEqual(page.sent, [
      ["GET", null],
      ["POST", JSON.stringify({ digest: "d1" })],
    ]);
    assert.deepEqual(page.done, [parseImportReport(undone)]);
  });

  it("a site that changed meanwhile shows what undoing does now, and asks again", async () => {
    const page = draw([
      [200, ready("d1", 3)],
      [409, { error: "undo_changed", undo: ready("d2", 2, 1) }],
      [409, { error: "undo_changed", undo: BLOCKED }],
    ]);
    await page.ask();
    await page.confirm();
    assert.match(
      text(page.dialog().body),
      /Here is what undoing it does now\.2 assets go/,
    );
    await page.confirm();
    assert.deepEqual(page.sent.at(-1), [
      "POST",
      JSON.stringify({ digest: "d2" }),
    ]);
    assert.equal(page.dialog().title, "Import 1 can’t be undone");
    assert.deepEqual(page.done, []);
  });

  it("blocked, it lists what was made since and offers only Close", async () => {
    const page = draw([[200, BLOCKED]]);
    await page.ask();
    const { body, actions, onSubmit } = page.dialog();
    assert.equal(
      text(body),
      "102 work orders On 9 imported assetsWO-1Replace the sealAnd 101 more" +
        "Nothing has changed. To fix a mistake, open the asset and change it there, or retire it.",
    );
    assert.equal(text(actions), "Close");
    onSubmit({ preventDefault() {} });
    assert.throws(() => page.dialog(), /no Modal/);
    assert.equal(page.sent.length, 1);
  });

  it("lists assets an undone import kept last, as hidden, each with why", async () => {
    const page = draw([
      [
        200,
        heldUpBy(
          [
            asset(2, "Coil pump", "retired"),
            asset(3, "Coil press", "linked"),
            asset(4, "Crane"),
          ],
          5,
        ),
      ],
    ]);
    await page.ask();
    assert.equal(
      renderToStaticMarkup(page.dialog().body),
      '<div class="import-dialog"><ul class="import-dependents"><li><details>' +
        "<summary><strong>5 assets</strong> <span>On 1 imported asset</span></summary><ul>" +
        '<li><span class="import-file">AST-4</span>Crane</li>' +
        '<li>Still in Plant, hidden from everyday lists<ul class="import-kept">' +
        '<li><span class="import-file">AST-2</span><span class="import-list-name">Coil pump</span>' +
        '<span class="import-by">Retired</span></li>' +
        '<li><span class="import-file">AST-3</span><span class="import-list-name">Coil press</span>' +
        '<span class="import-by">A Retired asset sits under it</span></li></ul></li>' +
        "<li>And 2 more</li></ul></details></li></ul>" +
        "<p>Nothing has changed. To fix a mistake, open the asset and change it there, or retire it.</p></div>",
    );
    assert.equal(text(page.dialog().actions), "Close");
  });

  it("without one, the opened list is the plain list", async () => {
    const page = draw([
      [200, heldUpBy([asset(4, "Crane"), asset(5, "Hoist")], 3)],
    ]);
    await page.ask();
    assert.equal(
      renderToStaticMarkup(page.dialog().body),
      '<div class="import-dialog"><ul class="import-dependents"><li><details>' +
        "<summary><strong>3 assets</strong> <span>On 1 imported asset</span></summary><ul>" +
        '<li><span class="import-file">AST-4</span>Crane</li>' +
        '<li><span class="import-file">AST-5</span>Hoist</li>' +
        "<li>And 1 more</li></ul></details></li></ul>" +
        "<p>Nothing has changed. To fix a mistake, open the asset and change it there, or retire it.</p></div>",
    );
  });

  it("reads why a listed asset is hidden only as one of the reasons", async () => {
    for (const kept of ["gone", null, 1]) {
      const page = draw([
        [200, heldUpBy([{ ...asset(2, "Coil pump"), kept }])],
      ]);
      await page.ask();
      assert.throws(() => page.dialog(), /no Modal/);
      assert.equal(page.lost.length, 1);
    }
  });

  it("points at the import to undo first", () => {
    const page = draw([], { ...REPORT, undo_first: { id: OTHER, number: 2 } });
    assert.equal(button(page.tree(), "Undo Import 1").props.disabled, true);
    button(page.tree(), "Undo Import 2 first").props.onClick();
    assert.deepEqual(page.opened, [2]);
  });

  it("a later import made meanwhile opens the report again", async () => {
    const page = draw([
      [200, { state: "later", first: { id: OTHER, number: 2 } }],
    ]);
    await page.ask();
    assert.deepEqual(page.opened, [1]);
  });

  it("keeps the dialog and the same digest when no answer comes", async () => {
    const page = draw([
      [200, ready("d1", 3)],
      [500, {}],
      [200, REPORT],
    ]);
    await page.ask();
    await page.confirm();
    assert.match(text(page.dialog().body), /may or may not be undone/);
    await page.confirm();
    assert.deepEqual(page.sent[1], page.sent[2]);
    assert.equal(page.done.length, 1);
  });

  it("says why a kept record doesn't come in again", () => {
    assert.equal(
      importReason({ code: "kept_undone", value: "A-0002" }, "asset"),
      "Hum kept A-0002 when its import was undone, so it can’t come in again.",
    );
  });
});
