import {
  type BinWords,
  binKey,
  type ImportBinChoice,
  type ImportDifference,
  type ImportField,
  type ImportOutcome,
  type ImportPlace,
  type ImportReason,
  MAX_NAMEPLATE_LENGTH,
  partTextLimits,
} from "@hum/session";
import type { FileRecord, SiteRecord, Values } from "./import-plan.ts";
import {
  parseOpeningQuantity,
  parseOpeningUnitCost,
} from "./opening-balances.ts";
import { decimalUnits, extendedCost } from "./part-movement-ledger.ts";

interface PartDetails {
  name: string;
  description: string | null;
  manufacturer: string | null;
  manufacturer_part_number: string | null;
  stock_unit: string;
}

export interface SitePart
  extends PartDetails,
    Pick<SiteRecord, "lists" | "systems" | "matched" | "batch" | "edited"> {
  id: string;
  code: string;
  /** The old numbers it came in under. */
  source_ids: readonly string[];
}

/** What the site holds that parts depend on. */
export interface PartSite {
  parts: readonly SitePart[];
  /** Live bins in live storerooms. */
  bins: readonly { id: string; name: string; storeroom: string }[];
  /** Old numbers an opening balance used, which a person can type for any part. */
  booked: readonly {
    source_id: string;
    id: string;
    code: string;
    imported?: boolean;
  }[];
}

/** A part to write, with its opening stock. */
export interface PlannedPart extends PartDetails {
  outcome: number;
  source_id: string | null;
  stock: { bin_id: string; quantity: number; unit_cost: number } | null;
}

export type BinChoices = ReadonlyMap<string, ImportBinChoice["target"]>;

export interface PartsPlan {
  outcomes: ImportOutcome[];
  existing: (string | null)[];
  parts: PlannedPart[];
  places: ImportPlace[];
  no_unit: number;
}

const detailFields = [
  "name",
  "description",
  "manufacturer",
  "manufacturer_part_number",
  "stock_unit",
] as const satisfies readonly ImportField[];

/** A cost book's value is numeric(16,4), so one row past this can never book. */
const STOCK_VALUE_LIMIT = 10n ** 16n;

export function partProblem(values: Values): ImportReason | null {
  if (!values.name) return { code: "name_missing" };
  for (const field of detailFields)
    if ((values[field] ?? "").length > partTextLimits[field])
      return { code: "too_long", field };
  return null;
}

type StockAmount = { quantity: number; unit_cost: number };

/** A row's opening stock, null when it has none, or why Hum can't book it. */
function readStock({
  quantity,
  unit_cost,
}: Values): { amount: StockAmount | null } | { reason: ImportReason } {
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

const unitOf = ({ values, mapping }: FileRecord) =>
  values.stock_unit ?? mapping.stock_unit;

/** What the file says differently of a part in Hum. Its stock and cost are never compared. */
function differencesFrom(
  record: FileRecord,
  part: SitePart,
): ImportDifference[] {
  return detailFields.flatMap((field) => {
    if (!record.mapping.columns.includes(field)) return [];
    const file =
      (field === "stock_unit" ? unitOf(record) : record.values[field]) ?? null;
    // Every part has a unit, so a row without one says nothing about it.
    if (file === part[field] || (field === "stock_unit" && file === null))
      return [];
    return [{ field, hum: part[field], file }];
  });
}

/**
 * Plans the parts of a file and their opening stock. What nobody decided is
 * an error until someone does: no bin and no stock unit is ever guessed.
 */
export function planParts(
  records: readonly FileRecord[],
  matched: readonly (SitePart | null)[],
  site: PartSite,
  choices: BinChoices,
): PartsPlan {
  const booked = new Map<string, Map<string, string>>();
  // A balance from a guided import belongs to the system in its batch.
  // A separately booked number has no system and still blocks the row.
  const reserved = new Set(site.booked.map((b) => b.source_id));
  for (const { source_id, id, code, imported } of site.booked) {
    if (imported) continue;
    booked.set(
      source_id,
      (booked.get(source_id) ?? new Map<string, string>()).set(id, code),
    );
  }
  const live = new Set(site.bins.map(({ id }) => id));
  const places = new Map<
    string,
    ImportPlace & { bin_id: string | null; waiting: boolean }
  >();
  const parts: PlannedPart[] = [];
  let no_unit = 0;

  /** An opening balance under the same old number, for a part no import made. */
  function bookedAs(
    source_id: string | null,
    part: SitePart | null,
  ): ImportReason | null {
    const others = new Map(booked.get(source_id ?? ""));
    if (part) others.delete(part.id);
    if (others.size === 0) return null;
    const codes = part ? [part.code, ...others.values()] : [...others.values()];
    return {
      code: codes.length > 1 ? "source_id_ambiguous" : "source_id_booked",
      matches: codes.map((value) => ({ by: "code", value })),
    };
  }

  function placeOf({ values, origins }: FileRecord) {
    const words: BinWords = {
      storeroom: values.storeroom ?? "",
      bin: values.bin ?? "",
    };
    const key = binKey(words);
    let place = places.get(key);
    if (!place) {
      const named = site.bins.filter(
        (b) => b.name === words.bin && b.storeroom === words.storeroom,
      );
      const choice = choices.get(key);
      const target =
        choice === "left_out" || (choice && live.has(choice.id))
          ? choice
          : null;
      const chosen = target && target !== "left_out" ? target.id : null;
      place = {
        ...words,
        source: origins[0]?.source ?? "",
        records: 0,
        target,
        bin_id: choice || named.length !== 1 ? chosen : (named[0]?.id ?? null),
        waiting: false,
      };
      places.set(key, place);
    }
    place.records++;
    return place;
  }

  function settle(
    record: FileRecord,
    part: SitePart | null,
    outcome: number,
  ): ImportReason | null {
    const { values, source_id } = record;
    const own = record.own ?? bookedAs(source_id, part);
    if (own) return own;
    if (part) {
      const differences = differencesFrom(record, part);
      if (part.edited) return { code: "edited", ...part.edited, differences };
      return differences.length > 0
        ? { code: "refreshed", revived: false, differences }
        : null;
    }
    const place = parseOpeningQuantity(values.quantity).ok
      ? placeOf(record)
      : null;
    if (place?.target === "left_out") return { code: "left_out" };
    const stock_unit = unitOf(record);
    const stock = readStock(values);
    if (!values.stock_unit) no_unit++;
    if (stock_unit === null) return { code: "left_out" };
    if ("reason" in stock) return stock.reason;
    // Booking stock measures an old number in UTF-16 units, not characters.
    if (stock.amount && (source_id?.length ?? 0) > MAX_NAMEPLATE_LENGTH)
      return { code: "too_long", field: "source_id" };
    if (place && !place.bin_id) place.waiting = true;
    if (stock_unit === undefined) return { code: "unit_missing" };
    if (place && !place.bin_id)
      return {
        code: "bin_unplaced",
        storeroom: place.storeroom,
        bin: place.bin,
      };
    // The ledger reference is unique site-wide. Keep the exact ID on
    // every import row, even when the optional ledger reference is taken.
    const reference = source_id && reserved.has(source_id) ? null : source_id;
    if (stock.amount && reference) reserved.add(reference);
    parts.push({
      outcome,
      source_id: reference,
      name: values.name ?? "",
      description: values.description ?? null,
      manufacturer: values.manufacturer ?? null,
      manufacturer_part_number: values.manufacturer_part_number ?? null,
      stock_unit,
      stock:
        stock.amount && place?.bin_id
          ? { bin_id: place.bin_id, ...stock.amount }
          : null,
    });
    return null;
  }

  const outcomes = records.map((record, index): ImportOutcome => {
    const part = matched[index] ?? null;
    const reason = settle(record, part, index);
    return {
      kind: "part",
      origins: record.origins,
      rows: record.rows,
      source_id: record.source_id,
      name: record.values.name ?? "",
      result:
        reason === null
          ? part
            ? "no_change"
            : "new"
          : reason.code === "left_out"
            ? "left_out"
            : reason.code === "refreshed"
              ? "refreshed"
              : reason.code === "edited"
                ? "skipped"
                : "error",
      reason,
      parent: null,
      location: null,
    };
  });
  return {
    outcomes,
    existing: matched.map((part) => part?.id ?? null),
    parts,
    places: [...places.values()].flatMap(({ bin_id, waiting, ...place }) =>
      waiting || place.target ? [place] : [],
    ),
    no_unit,
  };
}
