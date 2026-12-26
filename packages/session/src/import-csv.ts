/** One spreadsheet row of a file. Rows count from 1, blank lines included, as a spreadsheet shows them. */
export interface ImportFileRow {
  row: number;
  cells: string[];
}

/** A file as read, before anything is matched to a Hum field. */
export interface ImportTable {
  headers: string[];
  header_row: number;
  /** The rows under the header that hold anything. */
  rows: ImportFileRow[];
}

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
/**
 * Each new record is numbered by reading every one at its site, so time grows
 * with the square of the file: 2,000 take about 5 seconds, 5,000 took 26.
 */
export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_COLUMNS = 200;
export const IMPORT_HEADER_ROWS = 10;

export type ImportFileProblem =
  | {
      problem:
        | "empty"
        | "no_rows"
        | "excel"
        | "xls"
        | "workbook"
        | "sheet"
        | "workbook_limit"
        | "no_header"
        | "mixed_rows"
        | "duplicate_file"
        | "not_text"
        | "too_large"
        | "too_many_rows"
        | "too_many_columns";
    }
  | { problem: "bad_quote"; row: number };

const startsWith = (bytes: Uint8Array, signature: readonly number[]) =>
  signature.every((byte, i) => bytes[i] === byte);

function decode(bytes: Uint8Array): string | null {
  const encoding = startsWith(bytes, [0xff, 0xfe])
    ? "utf-16le"
    : startsWith(bytes, [0xfe, 0xff])
      ? "utf-16be"
      : "utf-8";
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    return text.includes("\0") ? null : text;
  } catch {
    return null;
  }
}

/** The separator the header uses most, outside quotes. A tie is a comma. */
function separatorOf(text: string, titles: boolean): string {
  const counts = new Map([
    [",", 0],
    [";", 0],
    ["\t", 0],
  ]);
  let quoted = false;
  let seen = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (quoted) continue;
    else if ((char === "\n" || char === "\r") && seen) {
      if (!titles || [...counts.values()].some(Boolean)) break;
    } else if (counts.has(char)) counts.set(char, (counts.get(char) ?? 0) + 1);
    if (char.trim() !== "") seen = true;
  }
  return [...counts].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
}

/** Splits text into spreadsheet rows, or names the row whose quotes don't close. */
function split(
  text: string,
  separator: string,
): ImportFileRow[] | ImportFileProblem {
  const rows: ImportFileRow[] = [];
  let row = 1;
  let filled = 0;
  let cells: string[] = [];
  let at = 0;
  while (at < text.length) {
    let cell = "";
    if (text[at] === '"') {
      at++;
      for (;;) {
        const close = text.indexOf('"', at);
        if (close === -1) return { problem: "bad_quote", row };
        cell += text.slice(at, close);
        at = close + 1;
        if (text[at] !== '"') break;
        cell += '"';
        at++;
      }
      const next = text[at];
      if (
        next !== undefined &&
        next !== separator &&
        next !== "\n" &&
        next !== "\r"
      )
        return { problem: "bad_quote", row };
    } else {
      const from = at;
      while (
        at < text.length &&
        text[at] !== separator &&
        text[at] !== "\n" &&
        text[at] !== "\r"
      )
        at++;
      cell = text.slice(from, at);
    }
    cells.push(cell);
    if (text[at] === separator) {
      at++;
      if (at < text.length) continue;
      cells.push("");
    }
    if (cells.some((c) => c.trim() !== "")) {
      if (++filled > MAX_IMPORT_ROWS + IMPORT_HEADER_ROWS)
        return { problem: "too_many_rows" };
      if (cells.length > MAX_IMPORT_COLUMNS) {
        while (cells.at(-1)?.trim() === "") cells.pop();
        if (cells.length > MAX_IMPORT_COLUMNS)
          return { problem: "too_many_columns" };
      }
      rows.push({ row, cells });
    }
    cells = [];
    row++;
    at += text[at] === "\r" && text[at + 1] === "\n" ? 2 : 1;
  }
  return rows;
}

/** Reads a CSV file's bytes. Keep the original numbers of all nonempty rows. */
export function readImportRows(
  bytes: Uint8Array,
  titles = true,
): ImportFileRow[] | ImportFileProblem {
  if (bytes.length > MAX_IMPORT_BYTES) return { problem: "too_large" };
  if (
    startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) ||
    startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])
  )
    return { problem: "excel" };
  const text = decode(bytes);
  if (text === null) return { problem: "not_text" };
  return split(text, separatorOf(text, titles));
}

export function readImportCsv(
  bytes: Uint8Array,
): ImportTable | ImportFileProblem {
  const rows = readImportRows(bytes, false);
  if ("problem" in rows) return rows;
  return importTable(rows, rows[0]?.row ?? 1);
}

export function importTable(
  rows: ImportFileRow[],
  headerRow: number,
): ImportTable | ImportFileProblem {
  const header = rows.find((r) => r.row === headerRow);
  const records = rows.filter((r) => r.row > headerRow);
  if (records.length > MAX_IMPORT_ROWS) return { problem: "too_many_rows" };
  if (!header) return { problem: "empty" };
  if (records.length === 0) return { problem: "no_rows" };
  return {
    headers: header.cells.map((cell) => cell.trim()),
    header_row: header.row,
    rows: records,
  };
}

export interface ImportSource {
  problem?: "sheet" | "too_many_rows" | "too_many_columns";
  name: string;
  sheet: string | null;
  rows: ImportFileRow[];
}

export function suggestedHeader(rows: ImportFileRow[]): number | null {
  const [first, next] = rows;
  if (
    !first ||
    !next ||
    first.row > IMPORT_HEADER_ROWS ||
    first.cells.length < 2 ||
    next.cells.length !== first.cells.length
  )
    return null;
  const labels = first.cells.map((c) => c.trim().toLowerCase());
  return labels.every((c) => /\p{L}/u.test(c)) &&
    new Set(labels).size === labels.length
    ? first.row
    : null;
}

/** A sheet with a row-kind marker needs a value split before mapping by column. */
export function needsRowSplit(table: ImportTable) {
  const column = table.headers.findIndex(
    (h) => h.toLowerCase() === "record kind",
  );
  if (column < 0) return false;
  const kinds = new Set(
    table.rows
      .map((r) => r.cells[column]?.trim().toLowerCase())
      .filter(Boolean),
  );
  return (
    kinds.size > 1 || [...kinds].some((k) => k !== "location" && k !== "asset")
  );
}
