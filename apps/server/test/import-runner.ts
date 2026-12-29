import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  type ColumnRule,
  type ImportField,
  type ImportKind,
  type ImportMapping,
  type ImportPreview,
  type ImportReport,
  type ImportUndo,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
} from "@hum/session";
import { TextReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js";
import { isObject, refusalOf } from "./answers.ts";
import { takingSuggestions } from "./import-answers.ts";
import type { SyncHarness } from "./sync-harness.ts";

/** The guided import through its routes, as the web page drives it. */

type Heads = Readonly<Record<string, ImportField>>;
interface Mapped extends Pick<ImportMapping, "kind"> {
  heads: Heads;
  /** The identifying column, by its heading. */
  id?: string | null;
  meter_kind?: ImportMapping["meter_kind"];
  /** The order each date column is read in, by its heading. */
  dates?: Record<string, "day" | "month">;
  /** What each word of a column means in Hum, by its heading. */
  words?: Record<string, Record<string, string | null>>;
}
interface Table {
  headers: readonly string[];
  bytes: Uint8Array;
  name: string;
  sheet: string | null;
}

const quote = (cell: string) => `"${cell.replaceAll('"', '""')}"`;

/** Rows as a CSV file, every cell quoted so its bytes stay as they are. */
export const csv = (
  name: string,
  rows: readonly (readonly string[])[],
): Table => ({
  name,
  sheet: null,
  headers: rows[0] ?? [],
  bytes: Buffer.from(
    `${rows.map((r) => r.map(quote).join(",")).join("\r\n")}\r\n`,
  ),
});

const xml = (text: string) =>
  text.replace(
    /[&<>"\t\r\n]/g,
    (c) => `&#x${c.charCodeAt(0).toString(16).toUpperCase()};`,
  );

/** Rows as a workbook of one sheet, each cell its own inline text. */
export async function xlsx(
  name: string,
  rows: readonly (readonly string[])[],
): Promise<Table> {
  const zip = new ZipWriter(new Uint8ArrayWriter());
  const add = (path: string, body: string) =>
    zip.add(
      path,
      new TextReader(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${body}`,
      ),
    );
  const office = "http://schemas.openxmlformats.org";
  await add(
    "[Content_Types].xml",
    `<Types xmlns="${office}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
  );
  await add(
    "_rels/.rels",
    `<Relationships xmlns="${office}/package/2006/relationships"><Relationship Id="rId1" Type="${office}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  await add(
    "xl/workbook.xml",
    `<workbook xmlns="${office}/spreadsheetml/2006/main" xmlns:r="${office}/officeDocument/2006/relationships"><sheets><sheet name="Plans" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  );
  await add(
    "xl/_rels/workbook.xml.rels",
    `<Relationships xmlns="${office}/package/2006/relationships"><Relationship Id="rId1" Type="${office}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
  );
  const cells = rows.map(
    (row, r) =>
      `<row r="${r + 1}">${row
        .map(
          (cell, c) =>
            `<c r="${String.fromCharCode(65 + c)}${r + 1}" t="inlineStr"><is><t xml:space="preserve">${xml(cell)}</t></is></c>`,
        )
        .join("")}</row>`,
  );
  await add(
    "xl/worksheets/sheet1.xml",
    `<worksheet xmlns="${office}/spreadsheetml/2006/main"><sheetData>${cells.join("")}</sheetData></worksheet>`,
  );
  return {
    name,
    sheet: "Plans",
    headers: rows[0] ?? [],
    bytes: await zip.close(),
  };
}

/** One file of an import, each kind's columns matched by their headings. */
export function upload(table: Table, ...kinds: Mapped[]) {
  const at = (head: string) => {
    const index = table.headers.indexOf(head);
    assert.ok(index >= 0, `no column ${head}`);
    return index;
  };
  const person = kinds.some(({ kind }) => kind === "person");
  return {
    file_name: table.name,
    file: Buffer.from(table.bytes).toString("base64"),
    sources: [
      {
        sheet: table.sheet,
        header_row: 1,
        mappings: kinds.map(
          ({ kind, heads, id = "ID", meter_kind, dates = {}, words = {} }) => ({
            kind,
            columns: table.headers.map((head) => heads[head] ?? null),
            identify: id === null || kind === "person" ? null : at(id),
            ...(meter_kind !== undefined && { meter_kind }),
            rules: [
              ...Object.entries(dates).map(([head, order]) => ({
                column: at(head),
                order,
              })),
              ...Object.entries(words).map(([head, matches]) => ({
                column: at(head),
                matches: Object.entries(matches).map(([from, to]) => ({
                  from,
                  to,
                })),
              })),
            ] satisfies ColumnRule[],
          }),
        ),
        ...(person && { people: { confirmed: true, merges: [] } }),
      },
    ],
  };
}
export type Upload = ReturnType<typeof upload>;

/**
 * A sheet whose every row holds a place, a machine, a stock line, a meter and
 * a PM. Two machines share a meter name and a PM name. `part` is the column
 * that numbers the parts, if any.
 */
export const wideSheet = (
  part: "Old" | null,
  /** Whether every other kind is numbered too, as a refresh needs. */
  numbered = false,
  press = "Press",
) =>
  upload(
    csv("wide.csv", [
      // biome-ignore format: one line a row
      ["Old", "No", "Machine", "Count", "Cost", "Reads", "Per", "Place", "Spare", "Each", "Room", "Bin", "Dial", "Unit", "Job"],
      ...[
        ["P1", "N1", press, "8", "2.5", "90", "250"],
        ["P1", "N1", press, "8", "2.5", "90", "250"],
        ["P2", "N2", "Lathe", "3", "4", "10", "500"],
      ].map((row) => [
        ...row,
        // biome-ignore format: one line a row
        ...["Bay 2", "Coil seal", "each", "Main store", "A-01", "Strokes", "strokes", "Grease"],
      ]),
    ]),
    {
      kind: "location",
      heads: { Place: "name" },
      id: numbered ? "Place" : null,
    },
    {
      kind: "asset",
      heads: { Machine: "name", Place: "location" },
      id: numbered ? "No" : null,
    },
    {
      kind: "part",
      heads: {
        Spare: "name",
        Each: "stock_unit",
        Room: "storeroom",
        Bin: "bin",
        Count: "quantity",
        Cost: "unit_cost",
      },
      id: part,
    },
    {
      kind: "meter",
      heads: { Dial: "name", Unit: "unit", Reads: "latest_reading" },
      meter_kind: "counter",
      id: numbered ? "No" : null,
    },
    {
      kind: "pm",
      heads: {
        Job: "title",
        Per: "meter_interval",
        Reads: "last_done_reading",
      },
      id: numbered ? "No" : null,
    },
  );

export interface Answered {
  status: number;
  body: unknown;
}

export function importRunner(h: SyncHarness, token: string, siteId: string) {
  const root = `/api/sites/${siteId}/imports`;
  async function call(
    method: string,
    path: string,
    body?: unknown,
    who = token,
  ): Promise<Answered> {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: { ...h.bearer(who), "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    const json = res.headers.get("content-type")?.includes("json");
    const answer: unknown = json ? JSON.parse(text) : text;
    return { status: res.status, body: answer };
  }
  const ok = (answer: Answered, status = 200) => {
    assert.equal(answer.status, status, JSON.stringify(answer.body));
    return answer.body;
  };
  // An Admin who takes the system Hum suggests for each file.
  const suggested = takingSuggestions((body) =>
    call("POST", `${root}/preview`, body),
  );
  const preview = async (...files: Upload[]): Promise<ImportPreview> =>
    parseImportPreview(ok(await suggested.preview({ files })));
  const confirm = (
    files: Upload[],
    digest: string,
    id: string = randomUUID(),
    who = token,
  ) => call("POST", root, { ...suggested.sent({ files }), id, digest }, who);
  const undoPath = (id: string) => `${root}/${id}/undo`;
  const look = async (id: string): Promise<ImportUndo> =>
    parseImportUndo(ok(await call("GET", undoPath(id))));
  return {
    call,
    preview,
    confirm,
    /** Previews the files and imports exactly that. */
    async load(...files: Upload[]): Promise<ImportReport> {
      const { digest } = await preview(...files);
      return parseImportReport(ok(await confirm(files, digest), 201));
    },
    report: async (id: string): Promise<ImportReport> =>
      parseImportReport(ok(await call("GET", `${root}/${id}`))),
    look,
    undoWith: (id: string, digest: string) =>
      call("POST", undoPath(id), { digest }),
    async undo(id: string): Promise<ImportReport> {
      const seen = await look(id);
      assert.ok(seen.state === "ready", JSON.stringify(seen));
      return parseImportReport(
        ok(await call("POST", undoPath(id), { digest: seen.digest })),
      );
    },
  };
}
export type ImportRunner = ReturnType<typeof importRunner>;

/** The new preview an import refused as changed brings. */
export function changedPreview(answer: Answered): ImportPreview {
  assert.equal(answer.status, 409, JSON.stringify(answer.body));
  assert.equal(refusalOf(answer.body), "preview_changed");
  return parseImportPreview(isObject(answer.body) ? answer.body.preview : null);
}

/** The record of the only outcome of a kind that has no old number, or one record. */
export const onlyId = (report: ImportReport, kind: ImportKind) => {
  const found = report.outcomes.filter((o) => o.kind === kind);
  const id = found[0]?.record_id;
  assert.ok(found.length === 1 && id, `not one ${kind}`);
  return id;
};

/** Each outcome's record as Hum made it, by its old number. */
export const idIn = (
  report: ImportReport,
  source: string,
  kind?: ImportKind,
) => {
  const found = report.outcomes.find(
    (o) => o.source_id === source && (!kind || o.kind === kind),
  );
  assert.ok(found?.record_id, `${source} didn't come in`);
  return found.record_id;
};
