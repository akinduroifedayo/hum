import { type ImportFieldWord, importDate, isRate } from "@hum/session";
import { isListedUnit } from "./import-ai-outputs.ts";
import {
  parseOpeningQuantity,
  parseOpeningUnitCost,
} from "./opening-balances.ts";

/** Longer than any number, date or listed unit. */
const MAX_FORMAL_CHARS = 40;
/** The importer's own check also takes `1e3` and `0x10`, which a person should look at. */
const PLAIN_NUMBER = /^\d{1,20}(?:\.\d{1,6})?$/;

/**
 * The fields whose values Hum can check, each as the import itself reads it.
 * Any other field takes free text, where an instruction looks like a name.
 */
const FORMAL: Partial<Record<ImportFieldWord, (value: string) => boolean>> = {
  "asset.installed_on": (value) => {
    const read = importDate(value);
    // A date that could be day or month first is one. The person says which.
    return read.iso !== null || read.day != null;
  },
  "part.stock_unit": isListedUnit,
  // The import reads a zero as no opening stock.
  "part.quantity": (value) =>
    PLAIN_NUMBER.test(value) &&
    (Number(value) === 0 || parseOpeningQuantity(value).ok),
  "part.unit_cost": (value) =>
    PLAIN_NUMBER.test(value) && parseOpeningUnitCost(value).ok,
  "person.rate": isRate,
};

/**
 * The fields an AI proposal may name for a column, by its cells in every row
 * (Import rule 25). One filled cell that isn't such a value rules a field out,
 * and so does a column with no value. A person maps any other column.
 */
export function formalFields(cells: readonly string[]): string[] {
  const filled = cells.map((cell) => cell.trim()).filter((cell) => cell !== "");
  if (filled.length === 0) return [];
  return Object.entries(FORMAL).flatMap(([field, fits]) =>
    filled.every((cell) => cell.length <= MAX_FORMAL_CHARS && fits(cell))
      ? [field]
      : [],
  );
}

/** Whether every field a proposal names is one its column's cells bear out. */
export const isFormal = (
  fields: readonly string[],
  formal: readonly string[] = [],
): boolean =>
  fields.length > 0 && fields.every((field) => formal.includes(field));
