import { isAssetDate } from "@hum/session";
import {
  type ImportName,
  type ImportQuestion,
  type ImportScope,
  nameText,
  openColumn,
  sentValue,
} from "./import-ai-proposals.ts";

const SEPARATORS = {
  semicolon: ";",
  comma: ",",
  slash: "/",
  line_break: "\n",
} as const;

/** One question for each distinct value of a column. An answer is `field:option`. */
export function valueQuestions(
  scope: ImportScope,
  {
    column: id,
    field: fieldName,
    options: names,
  }: { column: string; field: ImportName; options: readonly ImportName[] },
): ImportQuestion[] | null {
  const column = openColumn(scope, id);
  if (!column) return null;
  const { sent, sheet, heading, cells } = column;
  const field = nameText(fieldName);
  const optionOf = (name: ImportName) => `${field}:${nameText(name)}`;
  const sendable =
    typeof fieldName === "string"
      ? []
      : names.filter((name) => typeof name !== "string").map(optionOf);
  const rows = new Map<string, number[]>();
  for (const { row, text } of cells)
    if (text !== "") rows.set(text, [...(rows.get(text) ?? []), row]);

  const askAbout = (value: string): ImportQuestion["ask"] => {
    if (!sent) return { kept: "heading_masked" };
    if (sendable.length === 0) return { kept: "site_names" };
    if (Object.values(SEPARATORS).some((mark) => value.includes(mark)))
      return { kept: "several_values" };
    const text = sentValue(heading, value);
    if (text === null) return { kept: "value_masked" };
    if (!sent.values?.includes(text)) return { kept: "past_limit" };
    return { packet: { ask: field, header: sent.header, value: text } };
  };
  return [...rows].map(([value, held], at) => ({
    id: `${id}:${field}:${at + 1}`,
    job: "values",
    sheet,
    column: id,
    about: value,
    ask: askAbout(value),
    options: names.map(optionOf),
    sendable,
    rowsFor: () => held,
    supports: () => true,
  }));
}

function fixQuestion(
  scope: ImportScope,
  id: string,
  ask: string,
  read: (cells: string[]) => {
    fixes: Record<string, (cell: string) => boolean>;
    supported: string | null;
  },
): ImportQuestion | null {
  const column = openColumn(scope, id);
  if (!column) return null;
  const { sent, sheet, heading, cells } = column;
  const { fixes, supported } = read(cells.map(({ text }) => text));
  const rows = new Map(
    Object.entries(fixes).map(([fix, changes]) => [
      `${ask}:${fix}`,
      cells.filter(({ text }) => changes(text)).map(({ row }) => row),
    ]),
  );
  return {
    id: `${id}:${ask}`,
    job: "fixes",
    sheet,
    column: id,
    about: heading,
    ask: sent
      ? { packet: { ...sent, id: `${id}:${ask}`, ask } }
      : { kept: "heading_masked" },
    options: [...rows.keys()],
    sendable: [...rows.keys()],
    rowsFor: (option) => rows.get(option) ?? [],
    supports: (option) => option === `${ask}:${supported}`,
  };
}

/**
 * Which way round a column's numeric dates are, for the rows that can be read
 * both ways. The AI's pick stands only where another row can be read one way.
 */
export function dateOrderQuestion(
  scope: ImportScope,
  column: string,
): ImportQuestion | null {
  const readings = (cell: string) => {
    const [, a = "", b = "", year] =
      /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(cell) ?? [];
    const isDate = (month: string, day: string) =>
      isAssetDate(`${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`);
    return { day: isDate(b, a), month: isDate(a, b), same: a === b };
  };
  const unclear = (cell: string) => {
    const { day, month, same } = readings(cell);
    return day && month && !same;
  };
  return fixQuestion(scope, column, "dates", (cells) => {
    const read = cells.map(readings);
    const dayOnly = read.some(({ day, month }) => day && !month);
    const monthOnly = read.some(({ day, month }) => month && !day);
    return {
      fixes: { day_first: unclear, month_first: unclear },
      supported:
        dayOnly === monthOnly ? null : dayOnly ? "day_first" : "month_first",
    };
  });
}

/** Which mark splits a cell that holds several values. The AI's pick stands only where the column uses no other. */
export function listQuestion(
  scope: ImportScope,
  column: string,
): ImportQuestion | null {
  return fixQuestion(scope, column, "list", (cells) => {
    const used = Object.entries(SEPARATORS).filter(([, mark]) =>
      cells.some((cell) => cell.includes(mark)),
    );
    return {
      fixes: Object.fromEntries(
        Object.entries(SEPARATORS).map(([name, mark]) => [
          name,
          (cell: string) => cell.includes(mark),
        ]),
      ),
      supported: used.length === 1 ? (used[0]?.[0] ?? null) : null,
    };
  });
}
