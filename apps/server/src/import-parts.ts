import type { ImportOrigin, ImportReason, ImportTable } from "@hum/session";
import {
  parseOpeningQuantity,
  parseOpeningUnitCost,
} from "./opening-balances.ts";
import { decimalUnits, extendedCost } from "./part-movement-ledger.ts";

const partFields = [
  "name",
  "description",
  "manufacturer",
  "manufacturer_part_number",
  "stock_unit",
  "storeroom",
  "bin",
  "quantity",
  "unit_cost",
] as const;
export type PartField = (typeof partFields)[number];

export interface PartMapping {
  /** One for each column of the file: the part field it fills, or null when it is left out. */
  columns: (PartField | null)[];
  /** The column that identifies each part, or null for none. */
  identify: number | null;
}

export interface PartSource {
  /** The file, and its sheet. Empty when the import names no source. */
  name: string;
  table: ImportTable;
  mapping: PartMapping;
}

export interface SiteBin {
  id: string;
  name: string;
  storeroom_id: string;
  storeroom_name: string;
}

/** What the site holds that a parts import depends on. */
export interface PartSite {
  /** Live bins in live storerooms. */
  bins: readonly SiteBin[];
  /**
   * Source IDs already in use here. Only an earlier import says which part an
   * ID means: an opening entry could be booked under any reference.
   */
  taken: readonly {
    source_id: string;
    part_id: string;
    origin: "import" | "opening";
  }[];
}

/** A storeroom and bin as the file writes them, blanks included. */
export interface PlaceWords {
  storeroom: string;
  bin: string;
}

export interface Place {
  storeroom_id: string;
  bin_id: string;
}

export type PlaceChoice = Place | "leave_out";

export interface PartDecisions {
  /** What the Admin chose for a group of place words, by `placeKey`. */
  places: ReadonlyMap<string, PlaceChoice>;
  /** The stock unit for rows that give none. */
  stock_unit: string | null;
}

export type PlaceProblem =
  | "blank"
  | "storeroom_missing"
  | "bin_missing"
  | "no_match"
  | "ambiguous"
  | "choice_refused";

type PlaceState =
  | { state: "placed"; place: Place }
  | { state: "left_out" }
  | { state: "undecided"; problem: PlaceProblem };

/** Rows with the same place words, which one decision settles. */
export type PlaceGroup = PlaceState & {
  words: PlaceWords;
  /**
   * The outcomes with opening stock to put here. It counts rows held for
   * another reason too, since leaving the group out leaves them out.
   */
  outcomes: number[];
};

/** A decision a row waits for. */
export type PartNeed =
  | { code: "cant_place"; problem: PlaceProblem }
  | { code: "stock_unit"; problem: "missing" | "choice_refused" };

export type PartReason =
  | Extract<
      ImportReason,
      {
        code:
          | "source_id_missing"
          | "rows_differ"
          | "extra_cells"
          | "name_missing";
      }
    >
  | { code: "source_id_ambiguous"; part_ids: string[] }
  /** Only an opening entry uses the ID, for this part, which may not be the one the file means. */
  | { code: "source_id_booked"; part_id: string }
  | { code: "too_long"; field: PartField | "source_id" }
  | { code: "invalid_quantity" | "invalid_cost"; value: string }
  | { code: "missing_cost" }
  | { code: "balance_out_of_range" };

/** One part of the files and what an import does with it. */
export type PartOutcome = {
  /** The spreadsheet rows that describe it. */
  rows: number[];
  origins?: ImportOrigin[];
  source_id: string | null;
  name: string;
} & (
  | { result: "new" }
  | { result: "undecided"; needs: PartNeed[] }
  | { result: "left_out" }
  /** An earlier import made this part under its ID, so an import of new parts leaves it alone. */
  | { result: "already_here"; part_id: string }
  | { result: "error"; reason: PartReason }
);

export interface OpeningStock extends Place {
  quantity: number;
  unit_cost: number;
}

/** A part to create. */
export interface PlannedPart {
  /** Its place in the plan's outcomes. */
  outcome: number;
  source_id: string | null;
  name: string;
  description: string | null;
  manufacturer: string | null;
  manufacturer_part_number: string | null;
  stock_unit: string;
  stock: OpeningStock | null;
}

export interface PartPlan {
  outcomes: PartOutcome[];
  places: PlaceGroup[];
  records: PlannedPart[];
}

type Values = Partial<Record<PartField, string>>;

interface FileRecord {
  rows: number[];
  origins: ImportOrigin[];
  source_id: string | null;
  values: Values;
  /** A problem with the row as a whole, found before its fields are read. */
  problem: PartReason | null;
}

// The limits `createPart` keeps, and the opening entry's limit on its source ID.
const MAX_LENGTH = {
  name: 200,
  description: 2000,
  manufacturer: 200,
  manufacturer_part_number: 120,
  stock_unit: 60,
} as const satisfies Partial<Record<PartField, number>>;
const MAX_SOURCE_ID = 200;
/** A cost book's value is numeric(16,4), so one row past this can never book. */
const STOCK_VALUE_LIMIT = 10n ** 16n;

export const placeKey = ({ storeroom, bin }: PlaceWords): string =>
  JSON.stringify([storeroom, bin]);

function recordsOf(sources: readonly PartSource[]): FileRecord[] {
  const records: FileRecord[] = [];
  const identified = new Map<string, { record: FileRecord; key: string }>();
  for (const { name, table, mapping } of sources)
    for (const { row, cells } of table.rows) {
      const cell = (index: number) => (cells[index] ?? "").trim();
      const values: Values = {};
      mapping.columns.forEach((field, index) => {
        if (field && cell(index) !== "") values[field] = cell(index);
      });
      const source_id =
        mapping.identify === null ? null : cell(mapping.identify) || null;
      const extra = cells
        .slice(table.headers.length)
        .some((c) => c.trim() !== "");
      const key = JSON.stringify([partFields.map((f) => values[f]), extra]);
      const earlier =
        source_id === null ? undefined : identified.get(source_id);
      if (earlier) {
        const { record } = earlier;
        record.rows.push(row);
        if (name) record.origins.push({ source: name, row });
        if (earlier.key !== key)
          record.problem = {
            code: "rows_differ",
            rows: record.rows,
            ...(name ? { origins: record.origins } : {}),
          };
        continue;
      }
      const record: FileRecord = {
        rows: [row],
        origins: name ? [{ source: name, row }] : [],
        source_id,
        values,
        problem: extra
          ? { code: "extra_cells" }
          : mapping.identify !== null && source_id === null
            ? { code: "source_id_missing" }
            : null,
      };
      records.push(record);
      if (source_id !== null) identified.set(source_id, { record, key });
    }
  return records;
}

/** Settles one group of place words. Only an exact match or the Admin's own choice places it. */
function settlePlace(
  words: PlaceWords,
  bins: readonly SiteBin[],
  choice: PlaceChoice | undefined,
): PlaceState {
  if (choice === "leave_out") return { state: "left_out" };
  const undecided = (problem: PlaceProblem) =>
    ({ state: "undecided", problem }) as const;
  const found = bins.filter((bin) =>
    choice
      ? bin.id === choice.bin_id && bin.storeroom_id === choice.storeroom_id
      : bin.name === words.bin && bin.storeroom_name === words.storeroom,
  );
  const [bin] = found;
  if (bin && found.length === 1)
    return {
      state: "placed",
      place: { storeroom_id: bin.storeroom_id, bin_id: bin.id },
    };
  if (choice) return undecided("choice_refused");
  if (!words.storeroom)
    return undecided(words.bin ? "storeroom_missing" : "blank");
  if (!words.bin) return undecided("bin_missing");
  return undecided(found.length ? "ambiguous" : "no_match");
}

type StockAmount = Pick<OpeningStock, "quantity" | "unit_cost">;

/** A row's opening stock, null when it has none, or why Hum can't book it. */
function readStock({
  quantity,
  unit_cost,
}: Values): { amount: StockAmount | null } | { reason: PartReason } {
  const cost = parseOpeningUnitCost(unit_cost);
  if (!cost.ok && cost.reason === "invalid_cost")
    return { reason: { code: cost.reason, value: unit_cost ?? "" } };
  if (quantity === undefined || Number(quantity) === 0) return { amount: null };
  const stock = parseOpeningQuantity(quantity);
  if (!stock.ok) return { reason: { code: stock.reason, value: quantity } };
  if (!cost.ok) return { reason: { code: "missing_cost" } };
  const value = extendedCost(
    decimalUnits(stock.value.toFixed(3), 3),
    decimalUnits(cost.value.toFixed(4), 4),
  );
  if (value >= STOCK_VALUE_LIMIT)
    return { reason: { code: "balance_out_of_range" } };
  return { amount: { quantity: stock.value, unit_cost: cost.value } };
}

function fieldProblem({ source_id, values }: FileRecord): PartReason | null {
  if (source_id !== null && source_id.length > MAX_SOURCE_ID)
    return { code: "too_long", field: "source_id" };
  if (!values.name) return { code: "name_missing" };
  for (const field of Object.keys(MAX_LENGTH) as (keyof typeof MAX_LENGTH)[])
    if ((values[field] ?? "").length > MAX_LENGTH[field])
      return { code: "too_long", field };
  return null;
}

/**
 * Works out what importing parts and their opening stock would do at one site,
 * and changes nothing. What nobody decided stays undecided: no bin and no
 * stock unit is ever guessed.
 */
export function planPartImport(
  sources: readonly PartSource[],
  site: PartSite,
  decisions: PartDecisions,
): PartPlan {
  const taken = new Map<string, { parts: Set<string>; imported: boolean }>();
  for (const { source_id, part_id, origin } of site.taken) {
    const use = taken.get(source_id) ?? { parts: new Set(), imported: false };
    use.parts.add(part_id);
    use.imported ||= origin === "import";
    taken.set(source_id, use);
  }
  const chosenUnit = decisions.stock_unit?.trim();
  const unitChoice =
    chosenUnit && chosenUnit.length <= MAX_LENGTH.stock_unit
      ? chosenUnit
      : null;
  const places = new Map<string, PlaceGroup>();
  const records: PlannedPart[] = [];

  function placeOf(values: Values, outcome: number): PlaceGroup {
    const words = { storeroom: values.storeroom ?? "", bin: values.bin ?? "" };
    const key = placeKey(words);
    const group = places.get(key) ?? {
      words,
      outcomes: [],
      ...settlePlace(words, site.bins, decisions.places.get(key)),
    };
    group.outcomes.push(outcome);
    places.set(key, group);
    return group;
  }

  function settle(record: FileRecord, outcome: number) {
    const { source_id, values } = record;
    const failed = (reason: PartReason) =>
      ({ result: "error", reason }) as const;
    if (record.problem) return failed(record.problem);
    const use = source_id === null ? undefined : taken.get(source_id);
    const [part_id, ...others] = use?.parts ?? [];
    if (part_id !== undefined) {
      if (others.length)
        return failed({
          code: "source_id_ambiguous",
          part_ids: [part_id, ...others],
        });
      return use?.imported
        ? ({ result: "already_here", part_id } as const)
        : failed({ code: "source_id_booked", part_id });
    }

    const place =
      values.quantity !== undefined && parseOpeningQuantity(values.quantity).ok
        ? placeOf(values, outcome)
        : null;
    if (place?.state === "left_out") return { result: "left_out" } as const;
    const problem = fieldProblem(record);
    if (problem) return failed(problem);
    const stock = readStock(values);
    if ("reason" in stock) return failed(stock.reason);

    const needs: PartNeed[] = [];
    if (place?.state === "undecided")
      needs.push({ code: "cant_place", problem: place.problem });
    const stock_unit = values.stock_unit ?? unitChoice;
    if (stock_unit === null)
      needs.push({
        code: "stock_unit",
        problem: decisions.stock_unit === null ? "missing" : "choice_refused",
      });
    if (needs.length || stock_unit === null)
      return { result: "undecided", needs } as const;

    const details = {
      outcome,
      source_id,
      name: values.name ?? "",
      description: values.description ?? null,
      manufacturer: values.manufacturer ?? null,
      manufacturer_part_number: values.manufacturer_part_number ?? null,
      stock_unit,
    };
    if (!stock.amount) records.push({ ...details, stock: null });
    else if (place?.state === "placed")
      records.push({ ...details, stock: { ...place.place, ...stock.amount } });
    else throw new Error("opening stock planned without a place");
    return { result: "new" } as const;
  }

  const outcomes = recordsOf(sources).map(
    (record, index): PartOutcome => ({
      rows: record.rows,
      ...(record.origins.length ? { origins: record.origins } : {}),
      source_id: record.source_id,
      name: record.values.name ?? "",
      ...settle(record, index),
    }),
  );
  return { outcomes, places: [...places.values()], records };
}
