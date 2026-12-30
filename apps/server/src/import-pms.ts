import {
  addDays,
  checkPmDraft,
  daysBetween,
  type ImportOutcome,
  isDay,
  isRecordId,
  MAX_NAMEPLATE_LENGTH,
  type Meter,
  newPmDraft,
  numberInput,
  type PmMode,
  siteToday,
} from "@hum/session";

/**
 * A character that shows ink. No Unicode property covers blank glyphs, so
 * these are named: the blank Braille cell, the interlinear annotation marks,
 * the blank hieroglyphs and the null notehead.
 */
const READABLE =
  /[^\p{White_Space}\p{Cc}\p{Default_Ignorable_Code_Point}\u2800\uFFF9-\uFFFB\u{13441}\u{13442}\u{1D159}]/u;

/**
 * The field of the first safety cell that holds something, but nothing a
 * person could read. Nobody could review it, so it can't come in (Import
 * rule 25). It only tests the cell: accepted text keeps every character.
 */
export function unreadableCell(
  safety: Pick<PmValues, "steps" | "checklist" | "procedure">,
) {
  for (const field of ["steps", "checklist", "procedure"] as const) {
    const value = safety[field];
    if (value && !READABLE.test(value))
      return { field, code: "invalid", value } as const;
  }
  return null;
}

type Source = Pick<ImportOutcome, "source_id" | "rows" | "origins">;

interface MeterValues {
  kind: "meter";
  asset?: string;
  name?: string;
  meter_kind: Meter["kind"];
  unit?: string;
  latest_reading?: string;
}

interface PmValues {
  kind: "pm";
  asset?: string;
  name?: string;
  title?: string;
  mode?: PmMode;
  interval_days?: string;
  first_due?: string;
  last_done_on?: string;
  meter?: string;
  meter_interval?: string;
  last_done_reading?: string;
  steps?: string;
  checklist?: string;
  procedure?: string;
}

/** Already mapped by a person. A null ID means no identifying column was selected. */
export type MappedPmRecord = Source & { values: MeterValues | PmValues };

export interface ImportContext {
  now: Date;
  timeZone: string;
  siteShare: number;
  /** Site and file matches under the chosen reference, including planned IDs. */
  assets: ReadonlyMap<string, readonly string[]>;
  meters: ReadonlyMap<
    string,
    readonly (Pick<Meter, "id" | "asset_id"> & { reading: number | null })[]
  >;
}

export function mapPmRecord(
  { values, rows, origins, source_id }: MappedPmRecord,
  at: ImportContext,
) {
  const source = { rows, origins, source_id: source_id?.trim() ?? null };
  const error = (
    field: Exclude<keyof MeterValues | keyof PmValues, "kind"> | "source_id",
    code:
      | "blank"
      | "unknown"
      | "ambiguous"
      | "invalid"
      | "too_long"
      | "conflict",
  ) => ({ ...source, kind: "error", field, code }) as const;
  if (source.source_id === "") return error("source_id", "blank");
  if (source.source_id && [...source.source_id].length > MAX_NAMEPLATE_LENGTH)
    return error("source_id", "too_long");
  const asset = values.asset?.trim() ?? "";
  if (!asset) return error("asset", "blank");
  const matches = at.assets.get(asset) ?? [];
  if (matches.length > 1) return error("asset", "ambiguous");
  const asset_id = matches[0];
  if (!asset_id) return error("asset", "unknown");
  if (!isRecordId(asset_id)) return error("asset", "invalid");

  if (values.kind === "meter") {
    const name = values.name?.trim() ?? "";
    const unit = values.unit?.trim() ?? "";
    if (!name || name.length > 160 || name.includes("\0"))
      return error("name", "invalid");
    if (!unit || unit.length > 32 || unit.includes("\0"))
      return error("unit", "invalid");
    const kind = values.meter_kind;
    if (kind !== "hours" && kind !== "counter")
      return error("meter_kind", "invalid");
    if (kind === "hours" && unit !== "h" && unit !== "hr")
      return error("unit", "invalid");
    const latest = values.latest_reading?.trim();
    const reading = latest ? numberInput(latest) : null;
    if (latest && (reading === null || reading < 0))
      return error("latest_reading", "invalid");
    return {
      ...source,
      kind: "meter",
      fields: { asset_id, name, kind, unit: kind === "hours" ? "hr" : unit },
      starting_reading: reading,
    } as const;
  }

  const { steps, checklist, procedure } = values;
  const safety = { steps, checklist, procedure };
  // The cell goes back unchanged, for the person to correct.
  const unreadable = unreadableCell(safety);
  if (unreadable) return { ...source, kind: "error", ...unreadable } as const;

  const today = siteToday(at.now, at.timeZone);
  const draft = newPmDraft(today, asset_id);
  draft.title = values.title?.trim() ?? "";
  draft.mode = values.mode ?? draft.mode;
  if (draft.mode !== "fixed" && draft.mode !== "floating")
    return error("mode", "invalid");
  const first = values.first_due?.trim();
  const last = values.last_done_on?.trim();
  const meter = values.meter?.trim();
  const reading = values.last_done_reading?.trim();
  const interval = values.meter_interval?.trim();
  const days = values.interval_days?.trim();
  const hasMeter = Boolean(meter || reading || interval);
  const hasTime = Boolean(first || last || days) || !hasMeter;
  if (hasTime) {
    draft.interval_days = days ?? "";
    draft.lead_days = "0";
    if (last && (!isDay(last) || last > today))
      return error("last_done_on", "invalid");
    if (first) {
      // Hum's start is the beginning of the first interval, not its due day.
      if (!isDay(first)) return error("first_due", "invalid");
      if (
        !days ||
        !/^\d+$/.test(days) ||
        Number(days) > daysBetween("0100-01-01", first)
      )
        return error("interval_days", "invalid");
      draft.start_on = addDays(first, -Number(days));
      if (last && last !== draft.start_on)
        return error("last_done_on", "conflict");
    } else if (last) draft.start_on = last;
  }
  if (hasMeter) {
    if (!meter) return error("meter", "blank");
    const meters =
      at.meters.get(meter)?.filter((m) => m.asset_id === asset_id) ?? [];
    if (meters.length > 1) return error("meter", "ambiguous");
    const match = meters[0];
    if (!match) return error("meter", "unknown");
    draft.trigger = hasTime ? "both" : "meter";
    draft.meter_id = match.id;
    draft.meter_interval = interval ?? "";
    draft.start_reading = reading || String(match.reading ?? "");
  }
  const check = checkPmDraft(draft, { today, siteShare: at.siteShare });
  if (!check.ok)
    return {
      ...source,
      kind: "error",
      code: "invalid_pm",
      problems: check.problems,
      meterProblems: check.meterProblems,
    } as const;
  // Preserve the original cells outside the structured checklist until review.
  return {
    ...source,
    kind: "pm",
    name: values.name,
    draft,
    safety,
    switched_off: true,
    switched_off_reason: "import",
    schedule: null,
  } as const;
}

type Mapped = ReturnType<typeof mapPmRecord>;
export type MappedMeter = Extract<Mapped, { kind: "meter" }>;
export type MappedPm = Extract<Mapped, { kind: "pm" }>;
