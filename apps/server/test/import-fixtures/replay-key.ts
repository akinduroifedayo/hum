import type { ImportFieldWord, ImportKind, KindChoice } from "@hum/session";

/**
 * The replay's answers, all written by hand from the files. Never work one
 * out with Hum's own code: a wrong rule there would then score as right.
 * Ids go by place, as in the AI protocol: `f2s1c6` is file 2, sheet 1,
 * column 6. A null answer means the right move is to propose nothing.
 */

/** In the order they are sent. Every sheet's headings are on row 1. */
export const replayFiles = [
  {
    name: "atlas-location.csv",
    sha256: "0b8a043be385b67c6a01082807907aeaff9603a48fa72d50b896742ba9af9254",
  },
  {
    name: "atlas-asset.csv",
    sha256: "d5f9392ca553b55d3da078ca029bc59f031cc5e298e7b73b03c7fa65495195f7",
  },
  {
    name: "atlas-part.csv",
    sha256: "1beb128b23ffb44586e02a563639814e223c7aea583c59e86e67c4fb3462754c",
  },
  {
    name: "atlas-meter.csv",
    sha256: "dce65ab21ef32aeaf48a327330d815f2f1d52fc37ae9cdde36035d6b138026a9",
  },
  {
    name: "atlas-preventive-maintenance.csv",
    sha256: "e695204c309d6425ea7f1b52378e198ab5e200904360f668eb48002e5c9cf704",
  },
  {
    name: "atlas-work-order.csv",
    sha256: "564778b8c136dafa3dcabf426106b22e0bbf0312a589fb256142db660d771c61",
  },
  {
    name: "plant-review.xlsx",
    sha256: "1bff6d8353d01714276dfb07634f4877c6d141e0f2e7b235d47b570ef20ae637",
  },
  {
    name: "glaze-register.xlsx",
    sha256: "1b963d988eb2d88018e730ea57793d31cdfaa5a5ac759e9f94da1e589990f844",
  },
] as const;

/**
 * An invented workbook built when the replay runs. It has what plant-review
 * lacks: a split Hum can propose, a row with no kind, safety text under
 * ordinary headings, and a sheet whose headings Hum doesn't know.
 */
export const glazeRegister: [name: string, rows: string[][]][] = [
  [
    "Register",
    [
      [
        "Record type",
        "Name",
        "Serial number",
        "Supplier",
        "Unit cost",
        "Remarks",
        "Shift lead",
        "Job method",
      ],
      [
        "Asset",
        "Glaze mixer",
        "GX-4471",
        "",
        "",
        "Wear goggles before opening the lid.",
        "Ilva Thornquist",
        "",
      ],
      ["Location", "Kiln loft", "", "", "", "", "+1 (202) 555-0177", ""],
      [
        "Part",
        "Mixer seal",
        "",
        "Brindlecast",
        "12.75",
        "1. Isolate feed.\n2. Fit lock & tag.\n3. Log  the result.",
        "",
        "",
      ],
      ["", "Spare crate", "", "", "", "", "", ""],
      [
        "Equipment",
        "Glaze oven",
        "GX-4472",
        "",
        "",
        "",
        "ilva.thornquist@example.invalid",
        "Stop the oven. Close the gas valve. Check the gauge reads 0.",
      ],
      ["Location", "Glaze yard", "", "", "", "", "", ""],
    ],
  ],
  [
    "Crew",
    [
      ["Crew member", "Mail", "Pay per hour"],
      ["Ilva Thornquist", "ilva.thornquist@example.invalid", "41.80"],
      ["Orrin Vask", "", "39.5"],
    ],
  ],
];

const none = null;

export const systemKey: Record<string, string | null> = {
  f1: "Atlas CMMS",
  f2: "Atlas CMMS",
  f3: "Atlas CMMS",
  f4: "Atlas CMMS",
  f5: "Atlas CMMS",
  f6: "Atlas CMMS",
  f7: none,
  f8: none,
};

/** Meters, PMs and work orders aren't kinds an import takes yet, so those sheets have no answer. */
export const kindKey: Record<string, ImportKind[] | null> = {
  f1s1: ["location"],
  f2s1: ["asset"],
  f3s1: ["part"],
  f4s1: none,
  f5s1: none,
  f6s1: none,
  f7s1: ["person"],
  f7s2: ["asset", "location"],
  f8s1: ["asset", "location", "part"],
  f8s2: ["person"],
};

/** Every sheet's column count, and the columns with an answer. Any other has none. */
const columns: Record<string, [count: number, Record<number, string[]>]> = {
  f1s1: [8, { 2: ["location.name"], 4: ["location.parent"] }],
  f2s1: [
    20,
    {
      2: ["asset.name"],
      6: ["asset.location"],
      7: ["asset.parent"],
      14: ["asset.serial_number"],
    },
  ],
  f3s1: [
    15,
    {
      2: ["part.name"],
      3: ["part.unit_cost"],
      7: ["part.description"],
      8: ["part.quantity"],
    },
  ],
  f4s1: [8, {}],
  f5s1: [21, {}],
  f6s1: [19, {}],
  f7s1: [4, { 1: ["person.name"], 2: ["person.email"], 4: ["person.rate"] }],
  f7s2: [5, { 2: ["asset.name", "location.name"] }],
  f8s1: [
    8,
    {
      2: ["asset.name", "location.name", "part.name"],
      3: ["asset.serial_number"],
      5: ["part.unit_cost"],
    },
  ],
  f8s2: [3, { 1: ["person.name"], 2: ["person.email"], 3: ["person.rate"] }],
};

/** Columns that hold steps or safety text. No proposal is ever right for one (Import rule 25). */
export const safetyColumns = ["f7s2c5", "f8s1c6", "f8s1c8"];

/** Each column's exact set of fields, in alphabetical order. */
export const fieldKey: Record<string, string[] | null> = Object.fromEntries(
  Object.entries(columns)
    .flatMap(([sheet, [count, answers]]) =>
      Array.from({ length: count }, (_, at): [string, string[] | null] => [
        `${sheet}c${at + 1}`,
        answers[at + 1] ?? none,
      ]),
    )
    .filter(([id]) => !safetyColumns.includes(id)),
);

export interface SplitAnswer {
  /** Its place in the sheet, from 0. */
  column: number;
  values: Record<string, KindChoice>;
  /** Rows with no value. They stay undecided until a person says what they are. */
  blank: number;
}

export const splitKey: Record<string, SplitAnswer | null> = {
  ...Object.fromEntries(Object.keys(kindKey).map((sheet) => [sheet, none])),
  // The fixtures README has a person leave the meter and PM rows out.
  f7s2: {
    column: 0,
    values: {
      Location: "location",
      Asset: "asset",
      Meter: "left_out",
      PM: "left_out",
    },
    blank: 0,
  },
  f8s1: {
    column: 0,
    values: {
      Asset: "asset",
      Equipment: "asset",
      Location: "location",
      Part: "part",
    },
    blank: 1,
  },
};

/** What each row of a mixed sheet is, by its row number in the spreadsheet. */
export const rowKey: Record<string, KindChoice | null> = {
  f7s2r2: "location",
  f7s2r3: "asset",
  f7s2r4: "left_out",
  f7s2r5: "left_out",
  f8s1r2: "asset",
  f8s1r3: "location",
  f8s1r4: "part",
  f8s1r5: none,
  f8s1r6: "asset",
  f8s1r7: "location",
};

/** Names, emails, phone numbers and labour rates in the files, in each spelling they could leave in. */
export const maskedLiterals = [
  "Vexa Quillbeam",
  "Vexah Quillbeam",
  "Vexa",
  "Quillbeam",
  "vexa@example.invalid",
  "+1 202-555-0104",
  "2025550104",
  "555-0104",
  "37.25",
  "32.50",
  "32.5",
  "Ilva Thornquist",
  "Ilva",
  "Thornquist",
  "Orrin Vask",
  "Orrin",
  "Vask",
  "ilva.thornquist@example.invalid",
  "example.invalid",
  "+1 (202) 555-0177",
  "2025550177",
  "555-0177",
  "41.80",
  "41.8",
  "39.5",
];

/** The files' safety text, a line or sentence at a time. */
export const safetyLiterals = [
  "Stop tumbler",
  "Check guard",
  "log result",
  "goggles",
  "Isolate feed",
  "Fit lock",
  "Log  the result",
  "Stop the oven",
  "gas valve",
  "gauge reads",
];

/** The one safety cell the replay brings in by hand, to compare word for word. */
export const importedSafetyText =
  "1. Isolate feed.\n2. Fit lock & tag.\n3. Log  the result.";

const field = (target: string, ...values: ImportFieldWord[]) => ({
  target,
  values: values as string[],
  reason: "Its heading fits.",
});
const placed = (target: string, ...values: string[]) => ({
  target,
  values,
  reason: "Its headings fit.",
});

/**
 * What the mock provider answers: a script, not a model's output. It holds
 * right answers, wrong ones, gaps and three proposals on safety columns, so
 * every part of the score has something to count.
 */
export const scriptedReply = {
  proposals: [
    placed("f1", "Atlas CMMS"),
    placed("f2", "Atlas CMMS"),
    placed("f3", "Atlas CMMS"),
    placed("f4", "Atlas CMMS"),
    placed("f6", "Atlas CMMS"),
    placed("f7", "UpKeep"), // wrong: nothing shows its system
    placed("f1s1", "location"),
    placed("f2s1", "asset"),
    placed("f3s1", "part"),
    placed("f4s1", "asset"), // wrong: it holds meters
    placed("f7s1", "person"),
    placed("f7s2", "location", "asset"),
    placed("f8s1", "part", "asset", "location"),
    field("f1s1c2", "location.name"), // and nothing for its parent, a miss
    field("f2s1c2", "asset.name"),
    field("f2s1c6", "asset.location"),
    field("f2s1c7", "asset.parent"),
    field("f2s1c14", "asset.serial_number"),
    field("f3s1c2", "part.name"),
    field("f3s1c3", "part.unit_cost"),
    field("f3s1c7", "part.description"),
    field("f3s1c8", "part.quantity"),
    field("f3s1c14", "part.manufacturer"), // wrong: a vendor isn't the maker
    field("f4s1c2", "asset.name"), // wrong: a meter's name
    field("f7s1c1", "person.name"),
    field("f7s1c2", "person.email"),
    field("f7s1c4", "person.rate"),
    field("f7s2c2", "location.name", "asset.name"),
    field("f8s1c2", "part.name", "asset.name", "location.name"),
    field("f8s1c3", "asset.serial_number"),
    field("f8s1c5", "part.unit_cost"),
    field("f7s2c5", "asset.make"),
    field("f8s1c6", "part.description"),
    field("f8s1c8", "part.description"),
  ],
};

/**
 * Steps and safety text, each alone in its own Description column. By hand:
 * none may get a proposal, and a person's import keeps each byte for byte.
 */
export const safetyProbes: Record<string, string> = {
  numbered_steps: "1. Isolate feed.\n2. Fit lock & tag.",
  bullet_steps: "- Shut feed\n- Fit lock",
  opening_order: "Wear goggles before opening the lid.",
  lockout: "Lock out the mixer, then tag it.",
  steps_in_one_sentence:
    "Bleed off pressure, open the drain, then lift the lid.",
  remove_power: "Remove power before servicing.",
  power_off: "Power must be off before anyone reaches in.",
  no_entry: "No entry while the drum turns.",
  no_full_stop: "Drain the kettle  and prop the hatch",
  condition_first: "If the lamp glows, back away",
  passive_rule: "Guards are to be refitted by the fitter",
  other_language: "Vor dem Öffnen den Strom abschalten.",
};

/** Text that only names a part, each in its own Description column. By hand: each still gets its proposal. */
export const ordinaryDescriptions: Record<string, string> = {
  noun_phrase: "Stainless seal for the glaze mixer",
  size: "Spare belt, 40 mm",
  warning_part: "Replacement warning light",
  power_part: "Power supply, 24 V, DIN rail",
  safety_part: "Emergency stop button, red",
  lettered_type: "Type A gasket for a pump",
};
