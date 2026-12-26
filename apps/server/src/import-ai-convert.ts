import {
  type ColumnRule,
  type ImportMapping,
  type ImportTable,
  importTokens,
  readImportMapping,
} from "@hum/session";
import { parentsBy } from "./import-ai-assets.ts";
import { columnId } from "./import-ai-input.ts";
import { type ImportPmDraft, pmDrafts } from "./import-ai-pms.ts";
import type { ImportDecision, ImportQuestion } from "./import-ai-proposals.ts";
import type { ImportReviewSheet } from "./import-ai-review.ts";

export interface ImportConversionRefusal {
  target: string;
  why:
    | "unknown"
    | "stale"
    | "altered"
    /** Two different decisions on one target. */
    | "contradicting"
    /** Reopen the review with the separator the person confirmed. */
    | "separator_not_applied"
    | "separator_unconfirmed"
    /** The importer has no field for it, or reads the cell as one value. */
    | "unsupported_by_importer"
    | "does_not_fit";
}

/** A row that must not come in as it is. */
export type ImportRowError = { sheet: string; row: number } & (
  | { why: "unclear_parent"; matches: number[] }
  | { why: "type_conflict"; types: string[] }
);

/** What the decisions give each row of a sheet. */
export interface ImportSheetRows {
  sheet: string;
  /** The importer has no field for a type or a derived parent yet. */
  types: { row: number; type: string }[];
  untyped: number[];
  parents: { row: number; parent: number }[];
  /** What a person confirmed splits a column's cells. Columns count from 0. */
  separators: { column: number; separator: string }[];
  pms: ImportPmDraft[];
  /** Questions with no answer. Their values error in the importer (Import rule 12). */
  undecided: { target: string; about: string; row_count: number }[];
}

export type ImportConvertedSheet = ImportSheetRows &
  (
    | {
        runs: "alone";
        /** For the importer to run. Null for a sheet with no mapping. */
        mapping: ImportMapping | null;
        types: [];
        parents: [];
      }
    | {
        runs: "with_rows";
        /** Only for an importer that also applies `types` and `parents`. */
        partial_mapping: ImportMapping | null;
      }
  );

export type ImportConversion =
  | {
      outcome: "converted";
      sheets: ImportConvertedSheet[];
      /** Each decision once, rejected ones too. */
      audit: ImportDecision[];
    }
  | {
      outcome: "row_errors";
      errors: ImportRowError[];
      /** What holds for the other rows. No mapping: it would bring in the rows in `errors` too. */
      rest: ImportSheetRows[];
      audit: ImportDecision[];
    }
  /** Nothing was converted. */
  | { outcome: "refused"; refusals: ImportConversionRefusal[] };

const optionOf = ({ decided }: ImportDecision) =>
  decided && "option" in decided ? decided.option : null;
const after = (field: string, option: string) => option.slice(field.length + 1);

/** One sheet, from decisions already checked against its questions. */
export function convertSheet(
  { id: sheet, mapping, values = [], types, pm }: ImportReviewSheet,
  table: ImportTable,
  questions: readonly ImportQuestion[],
  decisions: readonly ImportDecision[],
): {
  mapping: ImportMapping | null;
  rows: ImportSheetRows;
  errors: ImportRowError[];
  refusals: ImportConversionRefusal[];
} {
  const columnOf = new Map(questions.map(({ id, column }) => [id, column]));
  const live = decisions.filter(({ decided }) => decided !== null);
  const refusals: ImportConversionRefusal[] = [];
  const refuse = (
    refused: readonly ImportDecision[],
    why: ImportConversionRefusal["why"],
  ) => refusals.push(...refused.map(({ target }) => ({ target, why })));
  const typing = live.filter(({ job }) => job === "asset_types");
  const rules: ColumnRule[] = [];
  const ruled: ImportDecision[] = [];
  const separators: ImportSheetRows["separators"] = [];

  for (const { column, field, cells: as } of values) {
    const id = columnId(sheet, column);
    const mine = live.filter(
      ({ target, job }) => job === "values" && columnOf.get(target) === id,
    );
    if (as?.multiple) {
      const split = live.find(({ target }) => target === `${id}:list`);
      const separator = split && after("list", optionOf(split) ?? "");
      if (split && separator !== as.separator) {
        refuse([split], "separator_not_applied");
        continue;
      }
      if (separator) separators.push({ column, separator });
      if (!split && mine.length > 0) {
        refuse(mine, "separator_unconfirmed");
        continue;
      }
      const splits = table.rows.some(({ cells }) => {
        const text = (cells[column] ?? "").trim();
        const tokens = importTokens(text, as);
        return text !== "" && (tokens?.length !== 1 || tokens[0] !== text);
      });
      if (splits && mine.length > 0) {
        refuse(mine, "unsupported_by_importer");
        continue;
      }
    }
    if (field === "asset.type") {
      refuse(
        mine.filter((decision) => optionOf(decision) === null),
        "unsupported_by_importer",
      );
      typing.push(...mine);
    } else if (!mapping?.columns[column])
      refuse(mine, "unsupported_by_importer");
    else {
      ruled.push(...mine);
      // Kept with no match too: without a rule the importer takes the raw value.
      rules.push({
        column,
        matches: mine.map((decision) => {
          const option = optionOf(decision);
          return {
            from: decision.about,
            to: option === null ? null : after(field, option),
          };
        }),
      });
    }
  }

  const installed = mapping?.columns.indexOf("installed_on") ?? -1;
  const dates = live.find(
    ({ target }) => target === `${columnId(sheet, installed)}:dates`,
  );
  if (dates) {
    ruled.push(dates);
    rules.push({
      column: installed,
      order: optionOf(dates) === "dates:day" ? "day" : "month",
    });
  }
  const fitted =
    mapping &&
    readImportMapping(
      { ...mapping, ...(rules.length > 0 && { rules }) },
      table.headers.length,
    );
  if (mapping && !fitted) refuse(ruled, "does_not_fit");

  const errors: ImportRowError[] = [];
  const typed = new Map<number, Set<string>>();
  for (const decision of typing) {
    const type = after("asset.type", optionOf(decision) ?? "");
    for (const row of decision.rows)
      typed.set(row, new Set([...(typed.get(row) ?? []), type]));
  }
  const placed: ImportSheetRows["types"] = [];
  for (const [row, names] of typed) {
    const [type, ...others] = names;
    if (type !== undefined && others.length === 0) placed.push({ row, type });
    else errors.push({ sheet, row, why: "type_conflict", types: [...names] });
  }

  const parent = live.find(({ job }) => job === "hierarchy");
  const { linked, unclear } =
    mapping && parent
      ? parentsBy(table, mapping, optionOf(parent) ?? "")
      : { linked: [], unclear: [] };
  for (const { row, matches } of unclear)
    errors.push({ sheet, row, why: "unclear_parent", matches });

  const answered = new Set(live.map(({ target }) => target));
  return {
    refusals,
    errors,
    mapping: fitted ?? null,
    rows: {
      sheet,
      types: placed,
      untyped: types
        ? table.rows.map(({ row }) => row).filter((row) => !typed.has(row))
        : [],
      parents: linked,
      separators,
      pms: pm ? pmDrafts(sheet, table, pm, live) : [],
      undecided: questions
        .filter(({ id, rows }) => rows.length > 0 && !answered.has(id))
        .map(({ id, about, rows }) => ({
          target: id,
          about,
          row_count: rows.length,
        })),
    },
  };
}

/** Names the mapping by whether it does all that was decided. */
export const convertedSheet = (
  mapping: ImportMapping | null,
  rows: ImportSheetRows,
): ImportConvertedSheet =>
  rows.types.length + rows.parents.length > 0
    ? { ...rows, runs: "with_rows", partial_mapping: mapping }
    : { ...rows, runs: "alone", mapping, types: [], parents: [] };
