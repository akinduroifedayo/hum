import {
  type CellField,
  dateHints,
  type ImportTable,
  importDate,
  importTokens,
} from "@hum/session";
import {
  type ImportQuestionDraft,
  type ImportScopeColumn,
  openScope,
} from "./import-ai-proposals.ts";

const SEPARATORS = [";", ",", "/", "\n"] as const;

/** A choice value as the AI would get it, or null when it lost a word. */
function sentValue(heading: string, value: string): string | null {
  const scope = openScope([
    {
      sources: [
        {
          headers: [heading],
          header_row: 1,
          rows: [{ row: 2, cells: [value] }],
        },
      ],
    },
  ]);
  const text = scope?.sent.get("f1s1c1")?.values?.[0];
  return text && !text.includes("[masked]") ? text : null;
}

/**
 * One question for each distinct value of a column, in the file's own case and
 * spacing, since the importer matches it exactly. A cell that may hold several
 * gives none until its separator is known.
 */
export function valueQuestions(
  { id, sent, heading, cells }: ImportScopeColumn,
  field: string,
  optionsFor: (value: string) => readonly string[],
  as: CellField = { multiple: false },
): ImportQuestionDraft[] {
  const rows = new Map<string, number[]>();
  for (const { row, text } of cells)
    for (const value of importTokens(text, as) ?? [])
      rows.set(value, [...(rows.get(value) ?? []), row]);

  const askAbout = (value: string): ImportQuestionDraft["ask"] => {
    if (!sent) return { kept: "heading_masked" };
    if (!as.multiple && SEPARATORS.some((mark) => value.includes(mark)))
      return { kept: "several_values" };
    const text = sentValue(heading, value);
    if (text === null) return { kept: "value_masked" };
    if (!sent.values?.includes(text)) return { kept: "not_sent" };
    return { packet: { ask: field, header: sent.header, value: text } };
  };
  return [...rows].map(([value, held], at) => ({
    id: `${id}:${field}:${at + 1}`,
    job: "values",
    column: id,
    about: value,
    ask: askAbout(value),
    options: optionsFor(value).map((option) => ({
      value: `${field}:${option}`,
      rows: held,
    })),
    rows: held,
  }));
}

function fixQuestion(
  { id, sent, heading }: ImportScopeColumn,
  ask: string,
  options: { value: string; rows: number[] }[],
  supported: string | null | undefined,
): ImportQuestionDraft {
  return {
    id: `${id}:${ask}`,
    job: "fixes",
    column: id,
    about: heading,
    ask: sent ? { packet: { ...sent, ask } } : { kept: "heading_masked" },
    options: options.map(({ value, rows }) => ({
      value: `${ask}:${value}`,
      rows,
    })),
    rows: [...new Set(options.flatMap(({ rows }) => rows))],
    supports: (option) => option === `${ask}:${supported}`,
  };
}

/**
 * Which way round a column's numeric dates are, for the rows that can be read
 * both ways. The AI's pick stands only where another row can be read one way.
 */
export function dateOrderQuestion(
  table: ImportTable,
  at: number,
  column: ImportScopeColumn,
): ImportQuestionDraft {
  const rows = column.cells
    .filter(({ text }) => importDate(text).format.startsWith("both"))
    .map(({ row }) => row);
  const hints = dateHints(table, at, null);
  return fixQuestion(
    column,
    "dates",
    ["day", "month"].map((value) => ({ value, rows })),
    hints.length === 1 ? hints[0]?.order : null,
  );
}

/** Which mark splits a cell that holds several values. The AI's pick stands only where the column uses no other. */
export function separatorQuestion(
  column: ImportScopeColumn,
): ImportQuestionDraft {
  const rowsWith = (marks: readonly string[]) =>
    column.cells
      .filter(({ text }) => marks.some((mark) => text.includes(mark)))
      .map(({ row }) => row);
  const used = SEPARATORS.filter((mark) => rowsWith([mark]).length > 0);
  return fixQuestion(
    column,
    "list",
    [
      ...SEPARATORS.map((mark) => ({ value: mark, rows: rowsWith([mark]) })),
      { value: "none", rows: rowsWith(SEPARATORS) },
    ],
    used.length === 1 ? used[0] : null,
  );
}
