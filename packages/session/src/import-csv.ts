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

export type ImportFileProblem =
  | {
      problem:
        | "empty"
        | "no_rows"
        | "excel"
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

/**
 * The separator the header uses most, outside quotes. A tie is a comma. As in
 * `split`, a quote opens only at the start of a cell.
 */
function separatorOf(text: string): string {
  const counts = new Map([
    [",", 0],
    [";", 0],
    ["\t", 0],
  ]);
  let quoted = false;
  let start = true;
  let seen = false;
  for (let at = 0; at < text.length; at++) {
    const char = text.charAt(at);
    if (quoted) {
      if (char !== '"') continue;
      if (text[at + 1] === '"') at++;
      else quoted = false;
      continue;
    }
    if (start && char === '"') {
      quoted = true;
      start = false;
      seen = true;
      continue;
    }
    const newline = char === "\n" || char === "\r";
    if (newline && seen) break;
    const count = counts.get(char);
    if (count !== undefined) counts.set(char, count + 1);
    start = newline || count !== undefined;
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
      if (++filled > MAX_IMPORT_ROWS + 1) return { problem: "too_many_rows" };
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

/** Reads a CSV file's bytes. The first row that holds anything is the column names. */
export function readImportCsv(
  bytes: Uint8Array,
): ImportTable | ImportFileProblem {
  if (bytes.length > MAX_IMPORT_BYTES) return { problem: "too_large" };
  if (
    startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) ||
    startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])
  )
    return { problem: "excel" };
  const text = decode(bytes);
  if (text === null) return { problem: "not_text" };
  const rows = split(text, separatorOf(text));
  if ("problem" in rows) return rows;
  const [header, ...records] = rows;
  if (!header) return { problem: "empty" };
  if (records.length === 0) return { problem: "no_rows" };
  return {
    headers: header.cells.map((cell) => cell.trim()),
    header_row: header.row,
    rows: records,
  };
}
