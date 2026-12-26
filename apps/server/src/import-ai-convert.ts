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

export interface ImportConvertedSheet {
  sheet: string;
  /** For the importer to run. Null for a sheet with no mapping. */
  mapping: ImportMapping | null;
  /** The importer has no field for a type or a derived parent yet. */
  types: { row: number; type: string }[];
  untyped: number[];
  parents: { row: number; parent: number }[];
  pms: ImportPmDraft[];
  /** Questions with no answer. Their values error in the importer (Import rule 12). */
  undecided: { target: string; about: string; row_count: number }[];
}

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
      /** What holds for the other rows. */
      rest: ImportConvertedSheet[];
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
  converted: ImportConvertedSheet;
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
  if (dates && !pm) {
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
  const placed: ImportConvertedSheet["types"] = [];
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
    converted: {
      sheet,
      mapping: fitted ?? null,
      types: placed,
      untyped: types
        ? table.rows.map(({ row }) => row).filter((row) => !typed.has(row))
        : [],
      parents: linked,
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
