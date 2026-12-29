import { isAssetDate } from "./asset-types.ts";
import type { ImportTable } from "./import-csv.ts";

export type DateOrder = "day" | "month";
/** Where a cell that names several people or files splits. */
export const separators = [";", ",", "/", "\n", "none"] as const;
export type Separator = (typeof separators)[number];
export interface ValueMatch {
  from: string;
  /** null leaves the entire record out. */
  to: string | null;
}
export type ColumnRule =
  | { column: number; matches: ValueMatch[] }
  | { column: number; order: DateOrder | null }
  /** How a cell that names several people or files is split. */
  | { column: number; separator: Separator };

/** Whether a cell might name several people, which only the Admin can say. */
export const maySplit = (cell: string) => /[;,/\n]/.test(cell.trim());

const months =
  // i18n-ignore: English month names accepted in source files.
  "January February March April May June July August September October November December"
    .toLowerCase()
    .split(" ");
function date(year: string, month: string, day: string) {
  const iso = [year, month.padStart(2, "0"), day.padStart(2, "0")].join("-");
  return isAssetDate(iso) ? iso : null;
}

/** Parse only known spellings. Never let Date roll an impossible day into next month. */
export function importDate(value: string, order?: DateOrder | null) {
  const yearFirst = /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/.exec(value);
  if (yearFirst)
    return {
      format: `year${yearFirst[2]}`,
      iso: date(yearFirst[1] ?? "", yearFirst[3] ?? "", yearFirst[4] ?? ""),
    };
  const numeric = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4})$/.exec(value);
  if (numeric) {
    const [, a = "", sep, b = "", year = ""] = numeric;
    const day = date(year, b, a),
      month = date(year, a, b);
    if (day && month && day !== month)
      return {
        format: `both${sep}`,
        day,
        month,
        iso: order === "day" ? day : order === "month" ? month : null,
      };
    return {
      format: (day ? "day" : month ? "month" : "invalid") + sep,
      iso: day ?? month,
      only:
        day && !month
          ? ("day" as const)
          : month && !day
            ? ("month" as const)
            : null,
    };
  }
  const named =
    /^(?:(\d{1,2})[ -])?([a-z]+)(?: (\d{1,2}))?,?[ -](\d{4})$/i.exec(value);
  if (named && Boolean(named[1]) !== Boolean(named[3])) {
    const name = named[2]?.toLowerCase();
    const month =
      months.findIndex((m) => m === name || m.slice(0, 3) === name) + 1;
    return {
      format: named[1] ? "day_named" : "named_day",
      iso: date(named[4] ?? "", String(month), named[1] ?? named[3] ?? ""),
    };
  }
  return { format: "invalid", iso: null };
}

export type CellField =
  | { multiple: false }
  | { multiple: true; separator: Separator | null };
export function importTokens(cell: string, field: CellField): string[] | null {
  if (!cell.trim()) return [];
  if (field.multiple && field.separator === null) return null;
  const parts =
    field.multiple && field.separator && field.separator !== "none"
      ? cell.split(field.separator)
      : [cell];
  return [...new Set(parts.map((part) => part.trim()).filter(Boolean))];
}

/** A web address the old system holds. Hum never fetches one. */
export const isFileLink = (name: string) =>
  /^(?:[a-z][a-z\d+.-]*:\/\/|www\.)/i.test(name.trim());

/** The files a cell names, each once. An address is never cut at its slashes. */
export function attachmentNames(cell: string, separator: Separator): string[] {
  if (separator !== "/")
    return importTokens(cell, { multiple: true, separator }) ?? [];
  const links =
    cell.match(/(?:[a-z][a-z\d+.-]*:\/\/|(?<![^\s/])www\.)\S+/gi) ?? [];
  const rest = links.reduce((text, link) => text.replace(link, "/"), cell);
  return [
    ...new Set([...links, ...rest.split("/").map((part) => part.trim())]),
  ].filter(Boolean);
}

/** Whether a cell could name several files, so the Admin says how to split it. */
export function mayHoldSeveral(cell: string): boolean {
  if (/[;,\n]/.test(cell)) return true;
  return cell.includes("/") && (!isFileLink(cell) || /\s/.test(cell.trim()));
}

/** Count each record once even when a row or a token repeats. */
export function columnExamples(
  table: ImportTable,
  column: number,
  identify: number | null | undefined,
  field: CellField = { multiple: false },
  dates = false,
) {
  const groups = new Map<
    string,
    { value: string; ids: Set<string | number> }
  >();
  for (const { row, cells } of table.rows) {
    const id = identify == null ? row : cells[identify]?.trim() || row;
    const tokens = importTokens(cells[column] ?? "", field);
    if (!tokens) return null;
    for (const value of tokens) {
      const parsed = dates ? importDate(value) : null;
      const key = parsed
        ? parsed.iso || parsed.day
          ? parsed.format
          : "invalid"
        : value;
      const group = groups.get(key) ?? {
        value,
        ids: new Set<string | number>(),
      };
      group.ids.add(id);
      groups.set(key, group);
    }
  }
  return Array.from(groups.values(), ({ value, ids }) => ({
    value,
    count: ids.size,
  }));
}

export function mapCell(
  cell: string,
  field: CellField,
  matches: ReadonlyMap<string, string | null>,
  allowed?: ReadonlySet<string>,
) {
  const tokens = importTokens(cell, field);
  if (!tokens || (cell.trim() && !tokens.length)) return { error: cell };
  const values = new Set<string>();
  let error: string | undefined;
  for (const token of tokens) {
    const target = matches.get(token);
    if (target === null) return { leftOut: token };
    if (!target || (allowed && !allowed.has(target))) error ??= token;
    else values.add(target);
  }
  return error ? { error } : { values: [...values] };
}

export function dateHints(
  table: ImportTable,
  column: number,
  identify: number | null | undefined,
) {
  const hints = new Map<
    DateOrder,
    { value: string; ids: Set<string | number> }
  >();
  for (const { row, cells } of table.rows) {
    const value = cells[column]?.trim();
    if (!value) continue;
    const { only } = importDate(value);
    if (!only) continue;
    const hint = hints.get(only) ?? { value, ids: new Set<string | number>() };
    hint.ids.add(identify == null ? row : cells[identify]?.trim() || row);
    hints.set(only, hint);
  }
  return Array.from(hints, ([order, { value, ids }]) => ({
    order,
    value,
    count: ids.size,
  }));
}
