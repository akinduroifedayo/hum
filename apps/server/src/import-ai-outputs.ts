import {
  type ImportKind,
  importProposalFields,
  importProposalKinds,
} from "@hum/session";

/**
 * All the text about an import's files that may leave Hum. A heading or value
 * goes out only when the whole of it is on a list here, and then as the
 * list's own words. A sample goes out as one of a few shapes. So nothing
 * depends on spotting an instruction: text nobody listed can't be sent.
 *
 * Adding a word sends it to every site's AI. Leave out anything that also
 * reads as an instruction by itself (tag, contact, update frequency), single
 * letters, and words that are also people's names (bill, amber, miles).
 */
export const MASK = "[masked]";

/** What a column sends beside its heading. `text` and `heading` send nothing more. */
export type FieldSends = "values" | "samples" | "text" | "heading";

const phrases = (list: string): string[] =>
  list.split(",").map((phrase) => phrase.trim().replace(/\s+/g, " "));

const RECORDS = phrases(
  // i18n-ignore: words matched in a customer's file, never shown
  "asset, equipment, item, location, machine, meter, part, pm, work order, workorder, wo",
);

/** Headings that also go after a record's name: `status` and `asset status`. */
const RECORD_FIELDS: Partial<Record<FieldSends, string[]>> = {
  values: phrases(
    // i18n-ignore: headings matched in a customer's file, never shown
    "category, class, condition, criticality, kind, priority, status, type, unit",
  ),
  samples: phrases(
    // i18n-ignore: headings matched in a customer's file, never shown
    "barcode, code, id, number, serial, serial no, serial number",
  ),
  // i18n-ignore: headings matched in a customer's file, never shown
  text: phrases("description, name, title"),
};

const FIELDS: Record<FieldSends, string[]> = {
  values: phrases(
    // i18n-ignore: headings matched in a customer's file, never shown
    `days of week, job type, non stock, record kind, record type, recurrence
    type, severity, status code, unit of measure, units, uom, urgency, work
    type`,
  ),
  samples: phrases(
    // i18n-ignore: headings matched in a customer's file, never shown
    `completion date, creation date, date completed, date created, date due,
    due date, due date delay, end date, estimated hours, frequency, maximum
    quantity, meter reading, minimum quantity, next due date, qty, quantity,
    reading, start date, warranty date, warranty end date, warranty expiration,
    warranty expiration date, warranty expiry date`,
  ),
  text: phrases(
    // i18n-ignore: headings matched in a customer's file, never shown
    `additional information, comments, desc, details, feedback, long
    description, notes, remarks, short description`,
  ),
  heading: phrases(
    // i18n-ignore: headings matched in a customer's file, never shown
    `acquisition cost, acquisition date, actual hours, address, area, area
    code, area name, asset, asset location, asset make, asset manufacturer,
    asset model, asset parent, asset tag, assets, assignee, assignees, brand,
    building, building name, commissioning date, company, company name, contact
    name, contractor, contractors, cost, cost center, cost centre, crew, crew
    name, currency, customer, date installed, department, department code,
    department name, downtime, email, email address, employee, employee id,
    employee name, equipment, equipment location, equipment make, equipment
    manufacturer, equipment model, equipment parent, equipment tag, facility,
    facility name, first name, floor, full name, functional location, hourly
    rate, install date, installation date, installed on, interval, item, items,
    labor hours, labor rate, labour hours, labour rate, last name, last
    reading, line, line name, location, location parent, locations, machine,
    machine location, machine make, machine manufacturer, machine model, make,
    manufacturer, manufacturer name, meter, mfg, mfr, mobile number, model,
    model name, model no, model number, model year, owner, owner name, parent,
    parent asset, parent code, parent equipment, parent id, parent location,
    parent name, parent number, part, parts, person, phone, phone number,
    plant, plant name, position, primary user, primary worker, production line,
    purchase cost, purchase date, purchase price, replacement cost, requester,
    requester name, room, room name, site, site code, site name, storeroom, sub
    location, subcategory, sublocation, supplier, supplier name, suppliers,
    system, system name, team, team name, teams, technician, technician name,
    total cost, unit cost, unit price, users, vendor, vendor name, vendors,
    warehouse, warranty, work order, work orders, year, zone`,
  ),
};

const HEADINGS = new Map<string, FieldSends>();
for (const sends of ["values", "samples", "text", "heading"] as const) {
  const ofRecord = RECORD_FIELDS[sends] ?? [];
  for (const heading of [
    ...FIELDS[sends],
    ...ofRecord,
    ...RECORDS.flatMap((record) => ofRecord.map((name) => `${record} ${name}`)),
  ])
    HEADINGS.set(heading, sends);
}
// "No" alone is an answer or an order, not a number.
for (const record of RECORDS) HEADINGS.set(`${record} no`, "samples");

const UNITS = new Set(
  phrases(
    // i18n-ignore: units matched in a customer's file, never shown
    `each, pcs, piece, pieces, unit, units, box, boxes, pair, pairs, kit, kits,
    hour, hours, hr, hrs, minute, minutes, min, second, seconds, sec, day, days,
    week, weeks, month, months, year, years, cycle, cycles, km, kilometers,
    kilometres, mi, mm, cm, metre, metres, inch, inches, ft, feet, kg, lb, lbs,
    gallon, gallons, litre, litres, liter, liters, psi, bar, kpa, mpa, rpm, hz,
    kw, kwh, amps, volts, celsius, fahrenheit, percent, ton, tons, tonne,
    tonnes`,
  ),
);

const VALUES = new Set([
  ...phrases(
    // i18n-ignore: statuses matched in a customer's file, never shown
    `active, inactive, in service, out of service, in use, in storage, in stock,
    out of stock, operational, running, standby, idle, down, offline, online,
    available, unavailable, retired, disposed, decommissioned, archived, draft,
    new, open, reopened, requested, submitted, approved, rejected, declined,
    planned, to plan, scheduled, unscheduled, ready, assigned, unassigned,
    pending, waiting, waiting for parts, awaiting parts, on hold, in progress,
    started, paused, blocked, overdue, complete, completed, done, finished,
    resolved, signed off, closed, cancelled, canceled, skipped, missed, expired,
    enabled, disabled, yes, no, true, false, none`,
  ),
  ...phrases(
    // i18n-ignore: priorities matched in a customer's file, never shown
    `critical, emergency, urgent, high, highest, medium, normal, moderate, low,
    lowest, routine, standard, major, minor, red, orange, yellow, green`,
  ),
  ...phrases(
    // i18n-ignore: types matched in a customer's file, never shown
    `corrective, preventive, preventative, predictive, reactive, breakdown,
    break fix, inspection, calibration, lubrication, cleaning, installation,
    modification, replacement, project, planned maintenance, unplanned
    maintenance, corrective maintenance, preventive maintenance, preventative
    maintenance, predictive maintenance, reactive maintenance, mechanical,
    electrical, hydraulic, pneumatic, instrumentation, plumbing, hvac, asset,
    assets, equipment, location, locations, building, area, machine, meter,
    meters, part, parts, pm, pms, person, people, work order, work orders,
    calendar, floating, fixed, daily, weekly, biweekly, monthly, quarterly,
    yearly, annual, annually, hourly, monday, tuesday, wednesday, thursday,
    friday, saturday, sunday`,
  ),
  ...UNITS,
]);

/** The kinds an import holds or will hold (Import rules 1 to 8 and 19). */
const KINDS = new Set(
  // i18n-ignore: Hum's own words in the AI protocol, never shown
  ["location", "asset", "part", "person", "meter", "pm", "work order"],
);
const KIND_FIELDS = new Set<string>([
  ...importProposalKinds.flatMap((kind) => importProposalFields[kind]),
  ...phrases(
    // i18n-ignore: Hum's own words in the AI protocol, never shown
    `barcode, category, completed_on, description, due, email, estimated_hours,
    labour_rate, phone, priority, quantity, serial, source_id, status, title,
    unit, unit_cost`,
  ),
]);

/** What a cell of a kind column says, in the listed value's spelling, and the kind it means. */
const KIND_VALUES: ReadonlyMap<string, ImportKind> = new Map([
  ["asset", "asset"],
  ["assets", "asset"],
  ["equipment", "asset"],
  ["machine", "asset"],
  ["location", "location"],
  ["locations", "location"],
  ["part", "part"],
  ["parts", "part"],
  ["people", "person"],
  ["person", "person"],
]);

export function plain(text: string): string {
  return text.normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "");
}

/** The text in the lists' spelling, as written and with `SerialNumber` taken apart. */
function spellings(text: string): string[] {
  const source = plain(text).replaceAll("#", " number ");
  const apart = source.replace(
    /\p{Ll}(?=\p{Lu})|\p{Lu}(?=\p{Lu}\p{Ll})/gu,
    "$& ",
  );
  // Any other sign stays, so a heading that loses more than these isn't listed.
  return [source, apart].map((spelling) =>
    spelling
      .toLowerCase()
      .replace(/[\s\p{P}\p{Sc}]+/gu, " ")
      .trim(),
  );
}

/** The listed heading this is, `[masked]` for any other, or "" for a blank one. */
export function closedHeading(text: string): string {
  const [whole = "", apart = ""] = spellings(text);
  if (whole === "") return "";
  return [whole, apart].find((spelling) => HEADINGS.has(spelling)) ?? MASK;
}

export const sendsOf = (heading: string): FieldSends | undefined =>
  HEADINGS.get(heading);

/** The listed value this is, `[masked]` for any other, or "" for a blank cell. */
export function closedValue(cell: string): string {
  if (plain(cell).trim() === "") return "";
  return spellings(cell).find((spelling) => VALUES.has(spelling)) ?? MASK;
}

/** Whether the cell is a listed unit as it stands, whatever its case. */
export const isListedUnit = (cell: string): boolean =>
  UNITS.has(cell.toLowerCase());

/** The listed word this cell is and the kind of record it means, or null. */
export function kindValue(
  cell: string,
): { word: string; kind: ImportKind } | null {
  const word = closedValue(cell);
  const kind = KIND_VALUES.get(word);
  return kind ? { word, kind } : null;
}

const DAY =
  "(?:\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}|\\d{1,2}[-/.]\\d{1,2}[-/.](?:\\d{4}|\\d{2}))";
const MONTH =
  // i18n-ignore: month names matched in a customer's file, never shown
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const NAMED_DAY = `(?:${MONTH}\\.? \\d{1,2},? \\d{4}|\\d{1,2}[ -]${MONTH}[ -](?:\\d{4}|\\d{2}))`;
const TIME = "\\d{1,2}:\\d{2}(?::\\d{2}(?:\\.\\d{1,6})?)?(?: ?[ap]m|z)?";
const DATE_OR_TIME = new RegExp(
  `^(?:(?:${DAY}|${NAMED_DAY})(?:[t ]${TIME})?|${TIME})$`,
  "i",
);
const NUMBER = /^[+-]?(?:\d{1,20}|\d{1,3}(?:,\d{3}){1,4})(?:[.,]\d{1,6})?%?$/;
const CODE = /^[a-z\d]+(?:[-_./][a-z\d]+)*$/i;
const MAX_CODE_CHARS = 32;
const MAX_CODE_RUNS = 5;

/** Each run of letters as one `A` and each run of digits as one `#`, so no word shows its length. */
const collapsed = (text: string) =>
  text.replace(/[a-z]+/gi, "A").replace(/\d+/g, "#");

/** The shape of a number, date, time or code, `[masked]` for any other cell, or "" for a blank one. */
export function closedSample(cell: string): string {
  const source = plain(cell).trim();
  if (source === "") return "";
  if (NUMBER.test(source) || DATE_OR_TIME.test(source))
    return /[a-z]/i.test(source)
      ? collapsed(source)
      : source.replace(/\d/g, "#");
  const isCode =
    source.length <= MAX_CODE_CHARS &&
    CODE.test(source) &&
    /\d/.test(source) &&
    (source.match(/[a-z]+|\d+/gi)?.length ?? 0) <= MAX_CODE_RUNS;
  return isCode ? collapsed(source) : MASK;
}

/** The kinds and `kind.field` words a caller asks for that are Hum's own. No other name is sent. */
export function closedVocabulary(
  vocabulary: Readonly<Record<string, readonly string[]>>,
): { kinds: string[]; fields: string[] } {
  const kinds = Object.keys(vocabulary).filter((kind) => KINDS.has(kind));
  return {
    kinds,
    fields: kinds.flatMap((kind) =>
      (vocabulary[kind] ?? [])
        .filter((field) => KIND_FIELDS.has(field))
        .map((field) => `${kind}.${field}`),
    ),
  };
}
