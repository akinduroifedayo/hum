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
 * Provisional, set by speed and not a product limit. Each new record is
 * numbered by reading every one at its site, so time grows with the square of
 * the file: 2,000 take about 5 seconds, 5,000 took 26.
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

/** Rows read under the header to find the separator. */
const SAMPLE_ROWS = 50;

interface Row {
  cells: string[];
  /** A quote stands inside a cell that didn't open with one. */
  stray: boolean;
  /** Where the next row starts. */
  next: number;
}

const isBlank = (cells: readonly string[]) =>
  cells.every((cell) => cell.trim() === "");

/** Reads the row that starts at `at`; null when its quotes can't be read. */
function readRow(text: string, at: number, separator: string): Row | null {
  const cells: string[] = [];
  let stray = false;
  for (;;) {
    let cell = "";
    if (text[at] === '"') {
      at++;
      for (;;) {
        const close = text.indexOf('"', at);
        if (close === -1) return null;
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
        return null;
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
      stray ||= cell.includes('"');
    }
    cells.push(cell);
    if (text[at] !== separator) break;
    at++;
  }
  at += text[at] === "\r" && text[at + 1] === "\n" ? 2 : 1;
  return { cells, stray, next: at };
}

/**
 * How well a separator fits, the strongest sign first: rows as wide as the
 * header with no stray quote, rows it divides at all, names that don't start
 * with a space, as after one in prose, and the number of names. When it
 * doesn't divide the header, all 0 if it divides a blank row above, or null.
 * Below 0 when the header's quotes can't be read, so the file is still refused.
 */
function fitOf(
  text: string,
  separator: string,
  titles: boolean,
): number[] | null {
  let header: string[] | null = null;
  let spacer = false;
  let line = 0;
  let rows = 0;
  let even = 0;
  let divided = 0;
  for (let at = 0; at < text.length && rows < SAMPLE_ROWS; ) {
    const row = readRow(text, at, separator);
    if (!row) {
      if (!header) return [-1, 0, 0, 0];
      rows++;
      break;
    }
    at = row.next;
    line++;
    if (isBlank(row.cells)) {
      spacer ||= row.cells.length > 1;
      continue;
    }
    if (!header) {
      if (titles && line < IMPORT_HEADER_ROWS && row.cells.length === 1)
        continue;
      header = row.cells;
      if (header.length === 1) break;
      continue;
    }
    rows++;
    if (row.cells.length > 1) divided++;
    if (row.cells.length === header.length && !row.stray) even++;
  }
  if (!header || header.length === 1) return spacer ? [0, 0, 0, 0] : null;
  const spaced = header.slice(1).filter((name) => name.startsWith(" ")).length;
  return [even / (rows || 1), divided / (rows || 1), -spaced, header.length];
}

/** The separator that fits the header and the first rows best. A tie is a comma. */
function separatorOf(text: string, titles: boolean): string {
  let best = ",";
  let most: number[] | null = null;
  for (const separator of [",", ";", "\t"]) {
    const fit = fitOf(text, separator, titles);
    if (!fit) continue;
    const sign = most ? fit.findIndex((n, i) => n !== most?.[i]) : 0;
    if (most && (sign === -1 || (fit[sign] ?? 0) < (most[sign] ?? 0))) continue;
    best = separator;
    most = fit;
  }
  return best;
}

/** Splits text into spreadsheet rows, or names the row whose quotes don't close. */
function split(
  text: string,
  separator: string,
): ImportFileRow[] | ImportFileProblem {
  const rows: ImportFileRow[] = [];
  let filled = 0;
  for (let at = 0, row = 1; at < text.length; row++) {
    const read = readRow(text, at, separator);
    if (!read) return { problem: "bad_quote", row };
    at = read.next;
    const { cells } = read;
    if (isBlank(cells)) continue;
    if (++filled > MAX_IMPORT_ROWS + IMPORT_HEADER_ROWS)
      return { problem: "too_many_rows" };
    if (cells.length > MAX_IMPORT_COLUMNS) {
      while (cells.at(-1)?.trim() === "") cells.pop();
      if (cells.length > MAX_IMPORT_COLUMNS)
        return { problem: "too_many_columns" };
    }
    rows.push({ row, cells });
  }
  return rows;
}

/** Preserve original row numbers across blank lines. */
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

/**
 * Whether these rows may hold more records than one import takes. The first row
 * names the columns and every other is a record, unless what is above the names
 * is plainly a title. Otherwise a person could only get under the limit by
 * choosing a lower row, and the records above it would be lost.
 */
export function mayExceedImportRows(rows: ImportFileRow[]): boolean {
  if (rows.length - 1 <= MAX_IMPORT_ROWS) return false;
  // A title is one cell on its own, so the names are in the first row with two.
  const at = rows.findIndex(
    ({ cells }) => cells.filter((cell) => cell.trim() !== "").length > 1,
  );
  const header = rows[at];
  const records = rows.slice(at + 1);
  return (
    !header ||
    records.length > MAX_IMPORT_ROWS ||
    !namesColumns(header, records)
  );
}

/**
 * Whether a row plainly names the columns under it, and isn't a record itself.
 * It has a name for every column in use, no name comes back as a value under
 * it, and it has words where a column's values have numbers.
 */
function namesColumns(header: ImportFileRow, records: ImportFileRow[]) {
  const width = Math.max(...records.map(({ cells }) => cells.length));
  let used = 0;
  let numbered = 0;
  for (let column = 0; column < width; column++) {
    const values = records
      .map(({ cells }) => cells[column]?.trim() ?? "")
      .filter((value) => value !== "");
    if (values.length * 2 < records.length) continue;
    used++;
    const name = header.cells[column]?.trim() ?? "";
    if (!name || values.includes(name)) return false;
    if (values.filter((v) => /\d/.test(v)).length * 10 < values.length * 9)
      continue;
    if (/\d/.test(name)) return false;
    numbered++;
  }
  return used > 1 && numbered > 0;
}
