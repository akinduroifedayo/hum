import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { type ImportReport, parseImportReport } from "@hum/session";
import { act } from "react";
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
  undo_first: null,
};
const ready = (digest: string, removed: number, retired = 0) => ({
  state: "ready",
  digest,
  removed,
  kept: { retired, linked: 0, invited: 0, cancelled: 0 },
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
    settle,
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
  const refreshes = {
    restored: 1,
    edited: [{ ...asset(2, "North pump"), kind: "asset" }],
  };
  const refreshed = {
    ...REPORT,
    counts: { ...REPORT.counts, new: 0, refreshed: 2 },
  };

  it("distinguishes added files from existing ones on refresh and mixed imports", async () => {
    const page = draw(
      [[200, { ...ready("a", 0), attachments: 1, refreshes }]],
      refreshed,
    );
    await page.ask();
    assert.match(
      renderToStaticMarkup(page.dialog().body),
      /<p>1 photo or document this import added will be removed\. Files already on the records stay\.<\/p>/,
    );

    const mixed = draw(
      [[200, { ...ready("b", 1), attachments: 4, refreshes }]],
      { ...REPORT, counts: { ...REPORT.counts, new: 1, refreshed: 2 } },
    );
    await mixed.ask();
    assert.match(
      renderToStaticMarkup(mixed.dialog().body),
      /<p>4 photos and documents this import added will be removed\. Files already on the records stay\.<\/p>/,
    );
  });

  it("formats the added file count without a refresh note for new records", async () => {
    const page = draw([[200, { ...ready("a", 3), attachments: 1204 }]]);
    await page.ask();
    const body = renderToStaticMarkup(page.dialog().body);
    assert.match(
      body,
      /1,204 photos and documents this import added will be removed\./,
    );
    assert.doesNotMatch(body, /Files already on the records stay/);
  });

  it("omits both file sentences when a refresh added no files", async () => {
    const page = draw(
      [[200, { ...ready("a", 0), attachments: 0, refreshes }]],
      refreshed,
    );
    await page.ask();
    assert.doesNotMatch(
      renderToStaticMarkup(page.dialog().body),
      /photo|document|Files already on the records stay/,
    );
  });

  it("explains refreshes alone and alongside removals after a change", async () => {
    const page = draw([
      [200, { ...ready("a", 0), refreshes }],
      [
        409,
        {
          error: "undo_changed",
          undo: {
            ...ready("b", 1),
            refreshes: { restored: 2, edited: [] },
          },
        },
      ],
    ]);
    await page.ask();
    const body = () => renderToStaticMarkup(page.dialog().body);
    assert.match(body(), /1 refreshed record goes back to its old values/);
    assert.match(
      body(),
      /1 refreshed record stays as it is because it changed in Hum since/,
    );
    assert.match(body(), /AST-2.*North pump/);
    await page.confirm();
    assert.match(body(), /1 asset goes.*2 refreshed records go back/);
    assert.doesNotMatch(body(), /North pump/);
  });

  it("checks only on click and names an edited blocker without calling it new", async () => {
    const page = draw([[200, heldUpBy([asset(2, "North pump")])]], refreshed);
    page.tree();
    await page.settle();
    await page.ask();
    assert.equal(page.dialog().intro, "These records depend on the import.");
    assert.match(
      text(page.dialog().body),
      /1 asset On 1 imported assetAST-2North pumpNothing has changed/,
    );
    assert.equal(text(page.dialog().actions), "Close");
    assert.deepEqual(
      page.sent.map(([method]) => method),
      ["GET"],
    );
  });

  it("uses the report marker even before a later import, without a plan request", () => {
    for (const report of [REPORT, refreshed]) {
      const page = draw([], {
        ...report,
        before_restore: true,
        undo_first: { id: OTHER, number: 2 },
      });
      assert.equal(
        text(page.tree()),
        "Hum was restored from an export since Import 1, so this import can’t be undone.",
      );
      assert.deepEqual(page.sent, []);
    }
  });

  it("keeps a restored import's report link, and explains a restore found on asking", async () => {
    const batch = { ...REPORT, number: 7, before_restore: true };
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

    const page = draw([[200, { state: "unavailable", before_restore: true }]]);
    await page.ask();
    assert.match(text(page.tree()), /restored from an export since Import 1/);
    assert.ok(!elements(page.tree()).some((e) => e.type === "button"));
    assert.deepEqual(page.opened, []);
  });

  it("never infers a restore from an older unavailable response", async () => {
    const page = draw([[200, { state: "unavailable" }]], REPORT);
    await page.ask();
    assert.equal(text(page.tree()), "Import 1 can’t be undone");
  });

  it("replaces the confirmation if undo becomes unavailable", async () => {
    const page = draw([
      [200, { ...ready("a", 0), refreshes }],
      [
        409,
        {
          error: "undo_changed",
          undo: { state: "unavailable", before_restore: true },
        },
      ],
    ]);
    await page.ask();
    await page.confirm();
    assert.throws(() => page.dialog(), /no Modal/);
    assert.match(text(page.tree()), /restored from an export/);
    assert.doesNotMatch(text(page.tree()), /Undo Import/);
  });

  it("reports old values and later edits separately from hidden assets", async () => {
    const { ImportReportView } = await import(
      "../src/import/ImportReportView.tsx"
    );
    for (const kept of [[], [{ ...asset(3, "Press"), reason: "retired" }]]) {
      const page = mount(ImportReportView as Drawn["type"], {
        report: parseImportReport({
          ...refreshed,
          counts: { ...refreshed.counts, new: kept.length ? 2 : 0 },
          refreshes,
          kept,
          undone: { at: REPORT.created_at, by: REPORT.created_by },
        }),
        narrow: true,
        siteName: "Plant",
        when: () => "",
        heading: { current: null },
      });
      const html = renderToStaticMarkup(page.tree() as React.ReactNode);
      assert.doesNotMatch(html, /Everything it brought in/);
      assert.match(
        html,
        /1 refreshed record went back.*1 refreshed record stayed.*AST-2.*North pump/,
      );
      if (kept.length)
        assert.match(
          html,
          /Hum removed 1 record.*hidden from everyday lists.*Press.*Retired/,
        );
    }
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
          kept: { retired: 1, linked: 1, invited: 0, cancelled: 0 },
          by_kind: {
            asset: 2,
            location: 2,
            part: 0,
            person: 0,
            work_order: 0,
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

  it("a blocked undo speaks of assets and locations only when the import holds nothing else", async () => {
    const source = (kind: string, columns: (string | null)[]) => ({
      name: `${kind}.csv`,
      headers: ["Name", "Asset"],
      header_row: 1,
      mapping: { kind, identify: 0, columns },
    });
    for (const [other, columns, fix] of [
      ["location", ["name", null], /these assets and locations/],
      ["meter", ["name", "asset"], /what depends on these records/],
      ["pm", ["title", "asset"], /what depends on these records/],
    ] as const) {
      const page = draw([[200, BLOCKED]], {
        ...REPORT,
        sources: [source("asset", ["name", null]), source(other, [...columns])],
      });
      await page.ask();
      assert.match(text(page.dialog().body), fix, other);
    }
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

describe("the undo question counts only the kinds that go (#1484)", () => {
  // The answers for the refused files are what Hum gave on PostgreSQL: it
  // leaves out `meter` and `pm` when none go, even for the first file's kind.
  const none = { location: 0, asset: 0, part: 0, person: 0, kept_locations: 0 };
  const oneAsset = { ...none, asset: 1 };

  /** What the question says, with the component run by React itself. */
  async function question(kind: string, undo: object) {
    // After the screens: react-aria would take this small page for a browser.
    const client = await import("./client-root.ts");
    let tree: unknown;
    const props = {
      siteId: "site",
      siteName: "Plant",
      report: parseImportReport({ ...REPORT, kind }),
      api: createImportApi(async () => Response.json(undo)),
      online: true,
      onOpen: () => {},
      onLost: assert.fail,
      onDone: () => {},
    };
    const root = await client.mount(() => {
      tree = UndoImport(props);
      return null;
    });
    try {
      await act(async () => {
        button(tree, "Undo Import 1").props.onClick();
        await new Promise((then) => setTimeout(then, 5));
      });
      const body = renderToStaticMarkup(one(tree, "Modal").props.body);
      return [...body.matchAll(/<p>(.*?)<\/p>/g)].map(([, line]) => line);
    } finally {
      await act(async () => root.unmount());
    }
  }

  it("a refused PM file first, then one new asset: only the asset goes", async () => {
    assert.deepEqual(
      await question("pm", { ...ready("a", 1), by_kind: oneAsset }),
      ["1 asset goes, with any change made to it since."],
    );
  });

  it("a refused meter file first, then assets that go, go back and stay: no meter", async () => {
    assert.deepEqual(
      await question("meter", {
        ...ready("a", 1, 1),
        by_kind: oneAsset,
        refreshes: { restored: 1, edited: [] },
      }),
      [
        "1 asset goes, with any change made to it since.",
        "1 refreshed record goes back to its old values.",
        "1 Retired asset stays, so its history isn’t lost.",
        "Retired assets and the records kept with them are hidden from everyday lists.",
      ],
    );
  });

  it("still counts every kind that goes", async () => {
    assert.deepEqual(
      await question("pm", {
        ...ready("a", 6),
        by_kind: { ...oneAsset, meter: 2, pm: 3 },
      }),
      [
        "1 asset goes, with any change made to it since.",
        "2 meters go, with their first readings and any changes made to them since.",
        "3 PMs go, with their safety text and any changes made to them since.",
      ],
    );
  });

  it("an answer with no breakdown still counts the import's own kind", async () => {
    assert.deepEqual(await question("asset", ready("a", 2)), [
      "2 assets go, with any changes made to them since.",
    ]);
    assert.deepEqual(await question("pm", ready("a", 2)), [
      "2 PMs go, with their safety text and any changes made to them since.",
    ]);
  });
});
