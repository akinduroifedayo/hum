import assert from "node:assert/strict";

/**
 * Every text an import request may hold, listed here again by hand. Never
 * import these from `src`: the check is worth something only while a word
 * added there fails here until someone reviews it too.
 */
const phrases = (text: string) =>
  text
    .split(/[,\n]/)
    .map((phrase) => phrase.trim())
    .filter(Boolean);

const records = phrases(
  "asset, equipment, item, location, machine, meter, part, pm, work order, workorder, wo",
);
const ofRecord = phrases(`barcode, category, class, code, condition,
  criticality, description, id, kind, name, no, number, priority, serial,
  serial no, serial number, status, title, type, unit`);

export const HEADINGS: ReadonlySet<string> = new Set([
  ...records.flatMap((record) => ofRecord.map((field) => `${record} ${field}`)),
  ...ofRecord.filter((field) => field !== "no"),
  ...phrases(
    `acquisition cost, acquisition date, actual hours, additional
    information, address, area, area code, area name, asset, asset location,
    asset make, asset manufacturer, asset model, asset parent, asset tag,
    assets, assignee, assignees, brand, building, building name, comments,
    commissioning date, company, company name, completion date, contact name,
    contractor, contractors, cost, cost center, cost centre, creation date,
    crew, crew name, currency, customer, date completed, date created, date due,
    date installed, days of week, department, department code, department name,
    desc, details, downtime, due date, due date delay, email, email address,
    employee, employee id, employee name, end date, equipment, equipment
    location, equipment make, equipment manufacturer, equipment model,
    equipment parent, equipment tag, estimated hours, facility, facility name,
    feedback, first name, floor, frequency, full name, functional location,
    hourly rate, install date, installation date, installed on, interval, item,
    items, job type, labor hours, labor rate, labour hours, labour rate, last
    name, last reading, line, line name, location, location parent, locations,
    long description, machine, machine location, machine make, machine
    manufacturer, machine model, make, manufacturer, manufacturer name, maximum
    quantity, meter, meter reading, mfg, mfr, minimum quantity, mobile number,
    model, model name, model no, model number, model year, next due date, non
    stock, notes, owner, owner name, parent, parent asset, parent code, parent
    equipment, parent id, parent location, parent name, parent number, part,
    parts, person, phone, phone number, plant, plant name, position, primary
    user, primary worker, production line, purchase cost, purchase date,
    purchase price, qty, quantity, reading, record kind, record type, recurrence
    type, remarks, replacement cost, requester, requester name, room, room name,
    severity, short description, site, site code, site name, start date, status
    code, storeroom, sub location, subcategory, sublocation, supplier, supplier
    name, suppliers, system, system name, team, team name, teams, technician,
    technician name, total cost, unit cost, unit of measure, unit price, units,
    uom, urgency, users, vendor, vendor name, vendors, warehouse, warranty,
    warranty date, warranty end date, warranty expiration, warranty expiration
    date, warranty expiry date, work order, work orders, work type, year, zone`.replace(
      /\s+/g,
      " ",
    ),
  ),
]);

export const VALUES: ReadonlySet<string> = new Set(
  phrases(
    `active, inactive, in service, out of service, in use, in storage, in stock,
    out of stock, operational, running, standby, idle, down, offline, online,
    available, unavailable, retired, disposed, decommissioned, archived, draft,
    new, open, reopened, requested, submitted, approved, rejected, declined,
    planned, to plan, scheduled, unscheduled, ready, assigned, unassigned,
    pending, waiting, waiting for parts, awaiting parts, on hold, in progress,
    started, paused, blocked, overdue, complete, completed, done, finished,
    resolved, signed off, closed, cancelled, canceled, skipped, missed, expired,
    enabled, disabled, yes, no, true, false, none, critical, emergency, urgent,
    high, highest, medium, normal, moderate, low, lowest, routine, standard,
    major, minor, red, orange, yellow, green, corrective, preventive,
    preventative, predictive, reactive, breakdown, break fix, inspection,
    calibration, lubrication, cleaning, installation, modification, replacement,
    project, planned maintenance, unplanned maintenance, corrective maintenance,
    preventive maintenance, preventative maintenance, predictive maintenance,
    reactive maintenance, mechanical, electrical, hydraulic, pneumatic,
    instrumentation, plumbing, hvac, asset, assets, equipment, location,
    locations, building, area, machine, meter, meters, part, parts, pm, pms,
    person, people, work order, work orders, calendar, floating, fixed, daily,
    weekly, biweekly, monthly, quarterly, yearly, annual, annually, hourly,
    monday, tuesday, wednesday, thursday, friday, saturday, sunday, each, pcs,
    piece, pieces, unit, units, box, boxes, pair, pairs, kit, kits, hour, hours,
    hr, hrs, minute, minutes, min, second, seconds, sec, day, days, week, weeks,
    month, months, year, years, cycle, cycles, km, kilometers, kilometres, mi,
    mm, cm, metre, metres, inch, inches, ft, feet, kg, lb, lbs, gallon, gallons,
    litre, litres, liter, liters, psi, bar, kpa, mpa, rpm, hz, kw, kwh, amps,
    volts, celsius, fahrenheit, percent, ton, tons, tonne, tonnes`.replace(
      /\s+/g,
      " ",
    ),
  ),
);

/** The shapes a sample may take. Letters never show how many there were. */
export const SAMPLES: readonly RegExp[] = [
  /^$|^\[masked\]$/,
  // A number, a date and a time without letters keep their digit counts.
  /^[+-]?#{1,20}([.,]#{1,6})?%?$/,
  /^[+-]?#{1,3}(,###){1,4}([.,]#{1,6})?%?$/,
  /^(#{4}([-/.])#{1,2}[-/.]#{1,2}|#{1,2}[-/.]#{1,2}[-/.](##|####))( ##?:##(:##(\.#{1,6})?)?)?$/,
  /^##?:##(:##(\.#{1,6})?)?$/,
  // With a month's name, a T, a Z, am or pm, every run is one character.
  /^(A\.? #,? #|#[ -]A[ -]#|#[-/.]#[-/.]#)([A ]#:#(:#(\.#)?)?( ?A)?)?$/,
  /^#:#(:#(\.#)?)? ?A$/,
  // A code has at most five runs.
  /^(?=.*#)(?!.*(AA|##))([A#][-_./]?){0,4}[A#]$/,
];

const KINDS = ["location", "asset", "part", "person"];
export const FIELDS = [
  "location.name",
  "location.parent",
  "location.attachments",
  "asset.name",
  "asset.parent",
  "asset.location",
  "asset.serial_number",
  "asset.make",
  "asset.model",
  "asset.installed_on",
  "asset.attachments",
  "part.name",
  "part.description",
  "part.manufacturer",
  "part.manufacturer_part_number",
  "part.stock_unit",
  "part.storeroom",
  "part.bin",
  "part.quantity",
  "part.unit_cost",
  "person.name",
  "person.email",
  "person.rate",
];

const SYSTEMS = ["Atlas CMMS", "MaintainX", "UpKeep"];

/** The lists #1495 added. An import is sent all of `TYPES` and `ANSWERS`, and of `WORDS` those its asset names hold. */
export const TYPES = phrases(
  `01 Motor, 02 Pump, 03 Gearbox, 04 Conveyor, 05 Compressor, 06 Fan or blower,
  07 Valve, 08 Actuator, 09 Heat exchanger, 10 Boiler, 11 Chiller,
  12 Cooling tower, 13 Air handling unit, 14 Tank or vessel, 15 Piping section,
  16 Filter, 17 Mixer or agitator, 18 Electrical panel, 19 Transformer,
  20 Variable speed drive, 21 Generator, 22 UPS or battery system,
  23 Sensor or instrument, 24 Control system (PLC), 25 Robot, 26 Machine tool,
  27 Press, 28 Packaging machine, 29 Crane or hoist, 30 Forklift, 31 Vehicle,
  32 Dock door or leveller, 33 Fire protection system, 34 Building or roof`,
);
export const WORDS = phrases(
  `motor, pump, gearbox, conveyor, compressor, fan, blower, valve, actuator,
  heat exchanger, boiler, chiller, cooling tower, air handling unit, tank,
  vessel, piping section, filter, mixer, agitator, electrical panel,
  transformer, variable speed drive, generator, ups, battery system, sensor,
  instrument, control system, plc, robot, machine tool, press,
  packaging machine, crane, hoist, forklift, vehicle, dock door, leveller,
  fire protection system, building, roof, gear reducer, belt conveyor,
  air compressor, exhaust fan, solenoid valve, cylinder, ahu, silo, hopper,
  pipe, strainer, switchboard, distribution board, mcc, vfd, vsd, inverter,
  genset, battery, transmitter, thermocouple, hmi, cobot, lathe,
  milling machine, palletiser, palletizer, case packer, labeller, labeler,
  lift truck, pallet truck, truck, van, roller door, sprinkler, fire pump`,
);
export const ANSWERS = phrases(
  `unit:each, unit:box, unit:pair, unit:kit, unit:hour, unit:metre, unit:km,
  unit:mm, unit:cm, unit:inch, unit:ft, unit:kg, unit:lb, unit:gallon,
  unit:litre, unit:ton, unit:tonne, count:hours, count:counter,
  schedule:fixed, schedule:floating, days:1, days:7`,
);

export interface SentColumn {
  sheet: string;
  id: string;
  header: string;
  values?: string[];
  samples?: string[];
}

/**
 * Reads the exact bytes a provider got, and fails on any text in them that
 * isn't one of the lists above or a position.
 */
export function readClosedBody(body: string): SentColumn[] {
  const { feature, data, ...rest } = JSON.parse(body);
  const { columns, kinds, fields, systems, types, words, answers, ...others } =
    data;
  assert.deepEqual([rest, others], [{}, {}]);
  assert.equal(feature, "import_matching");
  assert.deepEqual(kinds, KINDS);
  assert.deepEqual(fields, FIELDS);
  assert.deepEqual(systems, SYSTEMS);
  assert.deepEqual(types, TYPES);
  // Only those the file's asset names hold, in the list's order and each once.
  assert.deepEqual(
    words,
    WORDS.filter((word) => words.includes(word)),
  );
  assert.deepEqual(answers, ANSWERS);
  assert.equal(
    body,
    JSON.stringify({
      feature,
      data: {
        columns,
        kinds,
        fields,
        systems,
        types,
        words,
        answers,
      },
    }),
  );
  const ids = new Set<string>();
  return columns.map((text: string) => {
    const column: SentColumn = JSON.parse(text);
    const { sheet, id, header, values, samples } = column;
    assert.equal(
      text,
      JSON.stringify({ sheet, id, header, values, samples }),
      "a key or a byte beside the five known ones",
    );
    for (const list of [values, samples])
      assert.ok(list === undefined || Array.isArray(list));
    assert.match(id, /^f[1-9]\d{0,2}s[1-9]\d{0,2}c[1-9]\d{0,2}$/);
    assert.equal(id.slice(0, id.indexOf("c")), sheet);
    assert.ok(!ids.has(id), `${id} is there twice`);
    ids.add(id);
    assert.ok(HEADINGS.has(header), `heading ${JSON.stringify(header)}`);
    assert.ok((values?.length ?? 0) <= 50 && (samples?.length ?? 0) <= 20);
    assert.equal(new Set(values).size, values?.length ?? 0);
    for (const value of values ?? [])
      assert.ok(
        value === "[masked]" || VALUES.has(value),
        `value ${JSON.stringify(value)}`,
      );
    for (const sample of samples ?? [])
      assert.ok(
        SAMPLES.some((shape) => shape.test(sample)),
        `sample ${JSON.stringify(sample)}`,
      );
    return column;
  });
}
