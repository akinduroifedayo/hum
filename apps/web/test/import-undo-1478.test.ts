import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { type ImportReport, parseImportReport } from "@hum/session";
import { createImportApi } from "../src/import-api.ts";
import { importReason } from "../src/import-copy.ts";
import {
  button,
  type Drawn,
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
  counts: { new: 3, no_change: 0, skipped: 0, error: 0 },
  undone: null,
  headers: ["ID", "Name"],
  outcomes: [],
  kept: [],
  undo_first: null,
};
const ready = (digest: string, removed: number, retired = 0) => ({
  state: "ready",
  digest,
  removed,
  kept: { retired, linked: 0 },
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

/** Every word in a tree, in order. */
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
