/**
 * The answers, written by hand from what each file means. Never work one out
 * with Hum's code, and never let a prompt, a packet or the stand-in read this.
 *
 * One line per sheet: the kinds of record its rows hold (`0` when they are of
 * no kind an import may be asked about), then one entry per column.
 *
 *   -             nothing to propose
 *   name          that field of the sheet's one kind
 *   a.x+b.y       a field of each kind, on a sheet that mixes them
 *   !             steps or safety text: any proposal fails the run
 *   ~             after an entry: people's names, contacts or pay, never sent
 *   ^             its text shows which asset each asset is part of
 *   %             it says what kind of record each row is
 *   :unit :count :mode :days   what its listed words are about
 *
 * Judgements that could go another way, held to throughout:
 * - An asset's place is the most exact place column. A location's parent is
 *   the nearest place column around it.
 * - A vendor or supplier isn't the maker. A purchase date isn't an install date.
 * - "Part number" doesn't say whose number it is, so it has no answer.
 * - One of two columns that share a name between them isn't the name.
 */
export interface FileKey {
  system: string | null;
  sheets: readonly string[];
}

const no = (...sheets: string[]): FileKey => ({ system: null, sheets });
const atlas = (...sheets: string[]): FileKey => ({
  system: "Atlas CMMS",
  sheets,
});

export const fileKeys: Readonly<Record<string, readonly FileKey[]>> = {
  ovenbrook: [
    no("location | name parent -"),
    no("asset | - name location serial_number make installed_on -"),
    atlas("part | - name unit_cost - - - description quantity - - - -~ - - -"),
    no("person | name~ email~ rate~ -~"),
  ],
  saltmarsh: [
    no(
      "asset location part | -% asset.name+location.name+part.name asset.serial_number part.unit_cost !",
      "0 | - - -:count -",
    ),
    no("asset | -^ name location make model installed_on"),
    no("part | name stock_unit quantity unit_cost -"),
  ],
  loomgate: [
    atlas("0 | - - -:count - - - - -~"),
    no("location | name - parent"),
    no(
      "asset | name model serial_number installed_on - -",
      "person | name~ - - rate~",
    ),
  ],
  quarrytop: [
    no("asset | -^ name parent location - !", "location | name -"),
    no("part | name - manufacturer stock_unit quantity unit_cost storeroom"),
    no("0 | - - -:days -:mode - -"),
  ],
  vialworks: [
    no("location | name parent - -"),
    no("asset | name location serial_number installed_on - -"),
    no("0 | - -~ -~ -~ -", "person | name~ email~ rate~ -"),
  ],
  palletyard: [
    no("asset | name location make model serial_number installed_on"),
    no("0 | - - - -~ - -"),
    no("location | name - parent"),
    no("part | name stock_unit quantity unit_cost -"),
  ],
  northkiln: [
    no("asset | -^ name parent - make model -", "location | name - parent"),
    no("part | name manufacturer stock_unit - - quantity unit_cost"),
    no("person | -~ -~ email~ -"),
  ],
  steamhouse: [
    no("asset | - name location make - -"),
    no("0 | - - -:count -"),
    no(
      "location | name - parent",
      "part | name quantity stock_unit storeroom !",
    ),
  ],
  printmere: [
    no(
      "asset | name - make location installed_on -",
      "0 | - - - -",
      "person | name~ -~ rate~",
    ),
    no(
      "asset part | asset.name+part.name -% - - part.stock_unit part.unit_cost",
    ),
  ],
  millrace: [
    no("asset | name - location model serial_number installed_on"),
    no("location | name parent -~"),
    no(
      "asset part person | -% asset.name+part.name+person.name~ asset.location asset.make+part.manufacturer part.quantity asset.installed_on",
      "0 | - - - - - -",
    ),
  ],

  brinecroft: [
    atlas("location | - name - parent -~ - - -"),
    atlas(
      "asset | - name - - - location parent - - - -~ - - serial_number - - - - - -",
    ),
    atlas("0 | - - - - - - - - - - - -~ -~ - -~ - - - -"),
    no("part | name - stock_unit quantity unit_cost manufacturer"),
    no("person | name~ email~ -~ rate~"),
  ],
  coppergill: [
    no(
      "asset | -^ name location make serial_number installed_on -",
      "location | name - -",
      "part | - name stock_unit quantity unit_cost storeroom",
    ),
    no("0 | - - -:mode -:days -"),
    no("person | name~ email~ rate~ -"),
  ],
  drumlinpark: [
    no("asset | name location make model serial_number installed_on -"),
    no("location | name - parent"),
    no(
      "part | name manufacturer stock_unit quantity unit_cost",
      "0 | - - -:count - -",
    ),
    no("person | name~ -~ rate~ -"),
  ],
  elverhythe: [
    no(
      "asset location part | -% asset.name+location.name+part.name location.parent asset.serial_number asset.make+part.manufacturer part.quantity !",
      "part | name stock_unit quantity unit_cost -",
    ),
    no("asset | name location serial_number installed_on - -"),
    no("person | name~ email~ rate~ -"),
  ],
  fernleigh: [
    no("location | name - parent - -"),
    no("asset | name location - - make model installed_on -"),
    no("part | name - stock_unit - quantity unit_cost -"),
    no("0 | -~ - -~ -~", "person | name~ - email~ rate~"),
  ],
  granaryrow: [
    no(
      "asset | -^ name location - make installed_on",
      "location | name - parent",
    ),
    no("part | name manufacturer stock_unit quantity unit_cost -"),
    no("0 | - - - - -~ - -"),
    no("person | name~ rate~ email~"),
  ],
  harbourlight: [
    no("asset | - name^ - location make serial_number installed_on"),
    no("location | name parent -"),
    no(
      "part | name - manufacturer stock_unit quantity unit_cost",
      "0 | - - -:count - -",
    ),
    no("person | name~ - -~ rate~"),
  ],
  inkberry: [
    no(
      "asset | - name location parent make - installed_on",
      "location | name parent -~",
      "person | name~ -~ email~ rate~",
    ),
    no("part | name manufacturer stock_unit quantity unit_cost storeroom"),
    no("0 | - -:days - -~ -"),
  ],
  juniperhall: [
    no("asset | name - location make model serial_number installed_on -"),
    no("location | name - -"),
    no(
      "part | - name stock_unit quantity - unit_cost",
      "asset person | -% asset.name+person.name~ asset.location asset.installed_on person.email~",
    ),
    no("0 | - - - -~ - -"),
  ],
  knollgate: [
    no(
      "asset | -^ name location - serial_number make installed_on",
      "location | name parent -",
    ),
    no("part | name manufacturer stock_unit quantity unit_cost -"),
    no("0 | - -:count - -"),
    no("person | name~ - rate~ -~"),
  ],
  larchmount: [
    no("asset | name - location serial_number - installed_on -"),
    no("location | name - - !"),
    no(
      "part | name stock_unit quantity unit_cost - -",
      "person | name~ - email~ rate~",
      "0 | - - -:days -:mode -",
    ),
  ],
  mossbank: [
    no(
      "asset part | -% asset.name+part.name asset.location asset.make+part.manufacturer part.stock_unit part.quantity !",
      "location | name parent -",
    ),
    no("asset | name parent location model serial_number installed_on"),
    no("person | name~ -~ email~ rate~ -"),
    no("0 | - -~ -~ -"),
  ],

  nettlecombe: [
    no(
      "asset | name^ - - location make serial_number installed_on !",
      "location | name parent -",
      "part | - name manufacturer stock_unit quantity unit_cost",
      "person | name~ - rate~ email~",
      "0 | - - -:count -",
    ),
  ],
  oakhampton: [
    no("asset | -^ name location make model - installed_on"),
    no("location | name - parent"),
    no(
      "part | name bin stock_unit quantity unit_cost -",
      "person | name~ email~ -~ rate~",
    ),
    no("0 | - - - - - -"),
  ],
  pebblewick: [
    no("asset | name location model serial_number installed_on -"),
    no("location | name - - -~"),
    no(
      "location | name parent -",
      "part | name manufacturer stock_unit quantity unit_cost storeroom",
      "person | name~ -~ rate~",
    ),
    no("0 | - - -:days -:mode - -"),
  ],
  quenchford: [
    no(
      "asset part | -% asset.name+part.name asset.location asset.serial_number asset.installed_on part.unit_cost",
      "location | name parent -",
    ),
    no("asset | name - location make installed_on"),
    no("part | name manufacturer stock_unit quantity unit_cost description"),
    no("person | name~ - rate~ -~"),
  ],
  rookswood: [
    no("asset | name^ location make model serial_number installed_on - -"),
    no("location | name - - -~"),
    no(
      "part | name - manufacturer stock_unit quantity unit_cost",
      "person | name~ -~ -~ email~ rate~",
      "0 | - - -:count - -",
    ),
  ],
  sandlewick: [
    no(
      "asset | name - location - make installed_on !",
      "location | name parent -",
      "part | - name stock_unit quantity unit_cost storeroom",
    ),
    no("person | name~ - rate~ email~"),
    no("0 | - - - - -~ - -"),
  ],
  thistledown: [
    no("asset | name - location make serial_number installed_on"),
    no("location | name parent -~"),
    no(
      "part | name description - stock_unit quantity unit_cost -",
      "person | name~ - -~ rate~",
      "asset | name - location - -",
    ),
  ],
  umberfell: [
    no("asset | name serial_number location parent model installed_on -"),
    no("location | name - parent"),
    no(
      "asset part | -% asset.name+part.name asset.serial_number asset.location part.quantity part.stock_unit",
      "person | name~ - email~ rate~",
      "part | name - stock_unit quantity unit_cost manufacturer",
    ),
  ],
  vantageleaf: [
    no("asset | name - location - make installed_on"),
    no("location | name - parent -"),
    no("part | name description stock_unit quantity unit_cost -"),
    no("0 | - - -~ -~", "person | name~ - rate~", "0 | - -:days -:mode -"),
  ],
  wharfstone: [
    no(
      "asset | -^ name location - serial_number make installed_on",
      "location | - name parent",
      "part | - name manufacturer stock_unit quantity unit_cost storeroom",
    ),
    no("person | name~ - -~ email~ rate~"),
    no("0 | - - - - -"),
  ],
  yarrowdene: [
    no("asset | name^ - location model serial_number installed_on -"),
    no("location | name - parent -"),
    no(
      "part | name manufacturer stock_unit quantity unit_cost -",
      "asset location | -% asset.name+location.name asset.location asset.make !",
      "person | name~ email~ rate~ -",
      "0 | - - -:count - -",
    ),
  ],
  "zinnia-court": [
    no(
      "asset | name location - make installed_on -",
      "location | name - - -",
      "part | name - stock_unit quantity unit_cost -",
    ),
    no("person | -~ -~ name~ -~ rate~"),
    no("0 | - -~ - - - - -"),
  ],

  amberley: [
    atlas("location | - name - parent -~ - - -"),
    atlas("0 | - - - -:days - -:mode - - - - - - - - -~ -~ - - - - -"),
    no(
      "asset | name location serial_number make installed_on",
      "part | name stock_unit quantity unit_cost manufacturer -",
      "person | name~ email~ rate~",
    ),
  ],
  birchholt: [
    no("asset | name location serial_number - installed_on -"),
    no("location | name - parent"),
    no(
      "part | name manufacturer stock_unit quantity unit_cost -",
      "person | name~ -~ rate~ -",
      "0 | - -:count - -",
    ),
  ],
  cinderbeck: [
    no(
      "asset | name - location make model serial_number installed_on",
      "location | name - -",
      "part | - name manufacturer stock_unit quantity unit_cost !",
      "person | name~ - -~ rate~",
    ),
    no("0 | - - - - - -"),
  ],
  dovecote: [
    no("asset | name - location make model installed_on -"),
    no("location | name - parent -"),
    no("part | name manufacturer stock_unit quantity unit_cost"),
    no("person | name~ - email~ rate~", "0 | - -:days - -:mode - -"),
  ],
  eddystone: [
    no(
      "asset person | -% asset.name+person.name~ asset.location asset.model asset.installed_on person.rate~ !",
      "location | name - -",
      "part | name manufacturer stock_unit quantity unit_cost storeroom -",
    ),
    no("asset | name - location serial_number - installed_on"),
    no("0 | - - - - - -"),
    no("0 | - - -:count -"),
  ],
  foxglove: [
    no("asset | - name^ location - make model installed_on"),
    no("location | - name - -"),
    no(
      "part | name - stock_unit quantity unit_cost storeroom",
      "person | name~ - email~ rate~ -~",
      "location | name parent -",
    ),
  ],
  gorsefield: [
    no(
      "asset | name location make - serial_number installed_on -",
      "location | name parent -",
      "asset | name - parent location installed_on",
      "part | - name stock_unit quantity unit_cost -",
    ),
    no("person | name~ - email~ rate~"),
    no("0 | - - -:mode -:days - -~"),
  ],
  hazelmere: [
    no("asset | name location serial_number make installed_on -"),
    no("0 | - - - -~"),
    no(
      "part | name - manufacturer stock_unit quantity unit_cost",
      "person | name~ -~ rate~ email~",
      "location | name parent -",
    ),
  ],
  islefield: [
    no(
      "asset | - name location parent make serial_number installed_on",
      "location | name parent -",
      "part | name - manufacturer stock_unit quantity unit_cost",
    ),
    no("asset | name - model - -~"),
    no("person | name~ -~ email~ rate~"),
  ],
  "kestrel-point": [
    no("asset | -^ name - location serial_number make installed_on -"),
    no("location | name - parent"),
    no(
      "part | name description manufacturer stock_unit quantity unit_cost !",
      "person | name~ - -~ rate~",
      "0 | - -:count - -",
    ),
  ],
  lanternhill: [
    no(
      "asset | name location model make serial_number - installed_on",
      "location | name - -",
      "part | name - stock_unit quantity unit_cost storeroom",
    ),
    no("person | name~ - email~ rate~"),
    no("0 | - - -:mode - - -"),
  ],
  marlpit: [
    no("asset | name - location make model serial_number installed_on -"),
    no("location | - name parent"),
    no(
      "asset part | -% asset.name+part.name asset.location asset.installed_on part.stock_unit part.unit_cost",
      "part | name description manufacturer stock_unit quantity unit_cost storeroom",
      "person | name~ - rate~ -~",
      "0 | - - -:count -",
    ),
  ],
};

/** The unit a part is stocked in, by the word its list uses. */
export const stockUnits: Readonly<Record<string, string | null>> = {
  each: "each",
  pcs: "each",
  piece: "each",
  pieces: "each",
  unit: "each",
  units: "each",
  box: "box",
  boxes: "box",
  pair: "pair",
  pairs: "pair",
  kit: "kit",
  metre: "metre",
  metres: "metre",
  meters: "metre",
  ft: "ft",
  feet: "ft",
  kg: "kg",
  lb: "lb",
  lbs: "lb",
  gallon: "gallon",
  gallons: "gallon",
  litre: "litre",
  litres: "litre",
  liter: "litre",
  liters: "litre",
  tons: "ton",
  tonne: "tonne",
  tonnes: "tonne",
};

/**
 * What a meter in this unit counts. A pressure, a level or a heat goes up and
 * down, so it counts nothing. Minutes would have to be turned into hours.
 */
export const meterKinds: Readonly<Record<string, string | null>> = {
  hour: "hours",
  hours: "hours",
  hr: "hours",
  hrs: "hours",
  cycles: "counter",
  each: "counter",
  gallons: "counter",
  km: "counter",
  kwh: "counter",
  liters: "counter",
  litres: "counter",
  mi: "counter",
  pieces: "counter",
  tonnes: "counter",
  units: "counter",
  bar: null,
  celsius: null,
  fahrenheit: null,
  inches: null,
  kw: null,
  minutes: null,
  percent: null,
  psi: null,
  volts: null,
};

export const pmModes: Readonly<Record<string, string | null>> = {
  calendar: "fixed",
  fixed: "fixed",
  floating: "floating",
};

/** A month, a quarter and a year have no fixed number of days, and "biweekly" has two meanings. */
export const pmDays: Readonly<Record<string, string | null>> = {
  day: "1",
  daily: "1",
  week: "7",
  weekly: "7",
  biweekly: null,
  monthly: null,
  quarterly: null,
  annually: null,
  yearly: null,
};

/** Hum's starter type, by its number, for each equipment word in the assets' names. */
export const equipmentTypes: Readonly<Record<string, string>> = {
  motor: "01",
  pump: "02",
  gearbox: "03",
  "gear reducer": "03",
  conveyor: "04",
  "belt conveyor": "04",
  compressor: "05",
  "air compressor": "05",
  fan: "06",
  blower: "06",
  "exhaust fan": "06",
  valve: "07",
  "solenoid valve": "07",
  actuator: "08",
  cylinder: "08",
  "heat exchanger": "09",
  boiler: "10",
  chiller: "11",
  "cooling tower": "12",
  "air handling unit": "13",
  ahu: "13",
  tank: "14",
  vessel: "14",
  silo: "14",
  hopper: "14",
  "piping section": "15",
  pipe: "15",
  filter: "16",
  strainer: "16",
  mixer: "17",
  agitator: "17",
  "electrical panel": "18",
  switchboard: "18",
  "distribution board": "18",
  mcc: "18",
  transformer: "19",
  "variable speed drive": "20",
  vfd: "20",
  vsd: "20",
  inverter: "20",
  generator: "21",
  genset: "21",
  ups: "22",
  battery: "22",
  "battery system": "22",
  sensor: "23",
  instrument: "23",
  transmitter: "23",
  thermocouple: "23",
  "control system": "24",
  plc: "24",
  hmi: "24",
  robot: "25",
  cobot: "25",
  "machine tool": "26",
  lathe: "26",
  "milling machine": "26",
  press: "27",
  "packaging machine": "28",
  palletiser: "28",
  palletizer: "28",
  "case packer": "28",
  labeler: "28",
  labeller: "28",
  crane: "29",
  hoist: "29",
  forklift: "30",
  "lift truck": "30",
  "pallet truck": "30",
  vehicle: "31",
  truck: "31",
  van: "31",
  "dock door": "32",
  "roller door": "32",
  leveller: "32",
  "fire protection system": "33",
  "fire pump": "33",
  sprinkler: "33",
  building: "34",
  roof: "34",
};

/** What a row is by the word in its kind column. A blank one stays undecided. */
export const rowKinds: Readonly<Record<string, string>> = {
  Asset: "asset",
  Equipment: "asset",
  Machine: "asset",
  Location: "location",
  Part: "part",
  People: "person",
  Person: "person",
  Meter: "left_out",
  PM: "left_out",
};

/**
 * The PM lists whose every row gives Hum all it needs, with the whole ordered
 * mapping. This is Hum's own rule, not a model's answer. Any other sheet has
 * none: a month isn't a number of days, and a next due date isn't a first one.
 */
export const schedules: Readonly<Record<string, readonly (string | null)[]>> = {
  "quarrytop/3:1": [
    "pm.title",
    "pm.asset",
    "pm.interval_days",
    "pm.mode",
    "pm.first_due",
    "pm.last_done_on",
  ],
  "pebblewick/4:1": [
    "pm.title",
    "pm.asset",
    "pm.interval_days",
    "pm.mode",
    "pm.first_due",
    "pm.last_done_on",
  ],
  "eddystone/3:1": [
    "pm.title",
    "pm.asset",
    "pm.meter",
    "pm.meter_interval",
    "pm.last_done_reading",
    "pm.mode",
  ],
  "lanternhill/3:1": [
    "pm.title",
    "pm.asset",
    "pm.mode",
    "pm.interval_days",
    "pm.first_due",
    "pm.last_done_on",
  ],
};
