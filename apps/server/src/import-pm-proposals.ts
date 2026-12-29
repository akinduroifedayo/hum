import {
  daysBetween,
  type ImportTable,
  isDay,
  type PmScheduleWord,
} from "@hum/session";
import {
  columnId,
  heldColumns,
  type ImportAiValue,
} from "./import-ai-input.ts";
import { closedValue } from "./import-ai-outputs.ts";
import { canMean } from "./import-ai-terms.ts";

// Only whole headings. In particular "Interval" alone doesn't specify a unit.
const headings: [RegExp, PmScheduleWord][] = [
  [/^(?:pm title|title|pm name)$/, "pm.title"],
  [/^(?:asset|machine|equipment)(?: name)?$/, "pm.asset"],
  [
    /^(?:(?:interval|frequency) days|days between services)$/,
    "pm.interval_days",
  ],
  [/^frequency$/, "pm.interval_days"],
  [/^first due(?: date)?$/, "pm.first_due"],
  [/^last done (?:on|date)$/, "pm.last_done_on"],
  [/^meter(?: name)?$/, "pm.meter"],
  [/^meter (?:interval|every)$/, "pm.meter_interval"],
  [/^last done reading$/, "pm.last_done_reading"],
  [/^(?:(?:schedule |pm )?mode|recurrence type)$/, "pm.mode"],
];

export type ScheduleColumns = Record<number, PmScheduleWord>;

const decimal = (value: string) => /^\d{1,15}(?:\.\d{1,6})?$/.test(value);

/** A draft mapping only. The normal preview resolves each asset and its meter,
 * checks dates and readings, and reports errors before anyone can import. */
export function scheduleColumns(
  table: ImportTable,
  sheet: {
    id: string;
    columns: readonly {
      id: string;
      values?: readonly Pick<ImportAiValue, "word" | "field" | "to">[];
    }[];
  },
): ScheduleColumns | undefined {
  // A word still needs its own value confirmation. Only use a match the
  // review can actually offer, checked against the same closed vocabulary.
  const listed = (field: "pm.interval_days" | "pm.mode", value: string) => {
    const index = positions.get(field);
    if (index === undefined || !value) return value;
    const word = closedValue(value);
    return sheet.columns
      .find((c) => c.id === columnId(sheet.id, index))
      ?.values?.find(
        (v) =>
          v.field === field && v.word === word && canMean(word, field, v.to),
      )?.to;
  };
  let unitless = false;
  const positions = new Map<PmScheduleWord, number>();
  const held = heldColumns(table);
  for (const [index, header] of table.headers.entries()) {
    const key = header
      .toLowerCase()
      .replace(/[_ -]+/g, " ")
      .replace(/\(days\)$/, "days");
    const field = headings.find(([pattern]) => pattern.test(key))?.[1];
    if (!field) {
      // Don't offer half a schedule alongside another recurrence, a date
      // with an unclear meaning, or a reading in an unspecified role.
      if (
        /\b(?:frequency|recurrence|interval|every|due|reading|starts? on|last done)\b/.test(
          key,
        ) &&
        table.rows.some(({ cells }) => cells[index]?.trim())
      )
        return;
      continue;
    }
    if (held[index] || positions.has(field)) return;
    if (key === "frequency") unitless = true;
    positions.set(field, index);
  }
  const filled = new Set<PmScheduleWord>();
  for (const { cells } of table.rows) {
    const get = (field: PmScheduleWord) => {
      const index = positions.get(field);
      const value = index === undefined ? "" : (cells[index]?.trim() ?? "");
      if (value) filled.add(field);
      return value;
    };
    if (!get("pm.title") || !get("pm.asset")) return;
    const rawDays = get("pm.interval_days");
    const days = unitless ? listed("pm.interval_days", rawDays) : rawDays;
    if (days === undefined) return;
    const due = get("pm.first_due");
    const last = get("pm.last_done_on");
    const meter = get("pm.meter");
    const interval = get("pm.meter_interval");
    const reading = get("pm.last_done_reading");
    const mode = get("pm.mode");
    if (
      mode &&
      mode !== "fixed" &&
      mode !== "floating" &&
      !listed("pm.mode", mode)
    )
      return;
    if (!days && !meter) return;
    if (days || due || last) {
      if (
        !/^[1-9]\d{0,6}$/.test(days) ||
        (due && !isDay(due)) ||
        (last && !isDay(last))
      )
        return;
      if (due && last && daysBetween(last, due) !== Number(days)) return;
    }
    if (meter || interval || reading) {
      if (
        !meter ||
        !decimal(interval) ||
        Number(interval) <= 0 ||
        (reading && !decimal(reading))
      )
        return;
    }
  }
  if (!filled.size) return;
  return Object.fromEntries(
    [...positions]
      .filter(([word]) => filled.has(word))
      .map(([word, index]) => [index, word]),
  );
}
