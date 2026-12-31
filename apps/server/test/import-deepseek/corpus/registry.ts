import type { ImportUpload } from "@hum/session";
import { workbook } from "../../import-ai-harness.ts";
import { calibration } from "./calibration.ts";
import { heldOutA } from "./held-out-a.ts";
import { heldOutB } from "./held-out-b.ts";
import { heldOutC } from "./held-out-c.ts";

/**
 * The bench's cases: source material only. The answers are in `keys.ts` and
 * nothing here points to them. Everything in the files is invented.
 */

export type Group = "calibration" | "held-out";

/**
 * How a file is written. Its sheets are tables with one line per row and `|`
 * between cells: `⏎` is a line break inside a cell and `·` a space at its
 * edge. A first line `@3` says the headings are on row 3.
 */
export interface SourceFile {
  as: "csv" | "csv bom" | "csv crlf" | "csv semicolon" | "xlsx";
  sheets: readonly string[];
}

/** One invented site's exports. They go out as one import, so as one request. */
export interface Family {
  id: string;
  files: readonly SourceFile[];
}

export interface Case {
  id: string;
  family: string;
  group: Group;
  source: SourceFile;
}

export interface Sheet {
  /** From 1, as a person counts rows. */
  header_row: number;
  rows: string[][];
}

export const families: readonly (Family & { group: Group })[] = [
  ...calibration.map((family) => ({
    ...family,
    group: "calibration" as const,
  })),
  ...[...heldOutA, ...heldOutB, ...heldOutC].map((family) => ({
    ...family,
    group: "held-out" as const,
  })),
];

export const cases: readonly Case[] = families.flatMap(({ id, group, files }) =>
  files.map((source, at) => ({
    id: `${id}/${at + 1}`,
    family: id,
    group,
    source,
  })),
);

const cellOf = (text: string) =>
  text.trim().replaceAll("⏎", "\n").replaceAll("·", " ");

export function readSheet(text: string): Sheet {
  const lines = text.replace(/^\n|\n$/g, "").split("\n");
  const marked = /^@(\d+)$/.exec(lines[0] ?? "");
  const rows = (marked ? lines.slice(1) : lines).map((line) =>
    line.split("|").map(cellOf),
  );
  const width = Math.max(...rows.map((row) => row.length));
  return {
    header_row: Number(marked?.[1] ?? 1),
    rows: rows.map((row) => [
      ...row,
      ...Array.from({ length: width - row.length }, () => ""),
    ]),
  };
}

/** The rows below a sheet's headings that hold anything, with their row numbers. */
export const recordsOf = ({ header_row, rows }: Sheet) =>
  rows.flatMap((cells, at) =>
    at + 1 > header_row && cells.some((cell) => cell !== "")
      ? [{ row: at + 1, cells }]
      : [],
  );

function csvText(rows: string[][], as: SourceFile["as"]): string {
  const separator = as === "csv semicolon" ? ";" : ",";
  const quoted = (cell: string) =>
    /["\r\n]/.test(cell) || cell.includes(separator)
      ? `"${cell.replaceAll('"', '""')}"`
      : cell;
  const end = as === "csv crlf" ? "\r\n" : "\n";
  const text = rows.map((row) => row.map(quoted).join(separator) + end);
  return `${as === "csv bom" ? "\uFEFF" : ""}${text.join("")}`;
}

/** The file as a person would upload it. Its names say nothing of what it holds. */
export function uploadOf(source: SourceFile, at: number): ImportUpload {
  const sheets = source.sheets.map((text) => readSheet(text).rows);
  if (source.as === "xlsx")
    return workbook(
      `export-${at + 1}.xlsx`,
      sheets.map((rows, sheet) => [`Sheet${sheet + 1}`, rows]),
    );
  return {
    file_name: `export-${at + 1}.csv`,
    file: Buffer.from(csvText(sheets[0] ?? [], source.as)).toString("base64"),
  };
}
