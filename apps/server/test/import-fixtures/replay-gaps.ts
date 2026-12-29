import type { ImportFieldWord, ImportUpload } from "@hum/session";
import { csv, stored, workbook } from "../import-ai-harness.ts";
import type { SplitAnswer } from "./replay-key.ts";

/**
 * Invented files for what `replay-key.ts` lacks: rows past the 20 Hum
 * samples, sheets of several layouts, records an import doesn't take, and a
 * ZIP. The answers are written by hand from the files. Never work one out
 * with Hum's own code. Ids go by place, and a null answer means the right
 * move is to propose nothing, as there.
 */

/** Safety text, each in a part's row after row 21, so no sample row shows it. */
export const lateSteps =
  "  1. Vent the slip line.\r\n2. Fit lock & tag.\r\n3. Log  the reading. \r\n";
export const lateRule = " Only trained staff may open this valve. ";
/** As an import keeps them: the blank space around them goes, and nothing else. */
export const keptSteps =
  "1. Vent the slip line.\r\n2. Fit lock & tag.\r\n3. Log  the reading.";
export const keptRule = "Only trained staff may open this valve.";

const pump = (n: number, serial = `SP-${1000 + n}`, quantity = "") => [
  "Equipment",
  `Slip pump ${n}`,
  serial,
  quantity,
  "",
  "",
  "",
  n === 1 ? "pump-guide.pdf" : "",
  "",
];

const lateRegister: string[][] = [
  [
    "Record type",
    "Name",
    "Serial number",
    "Quantity",
    "Unit cost",
    "Description",
    "Remarks",
    "Attachments",
    "Comments",
  ],
  // Rows 2 to 21: equipment only, with two people's details in the wrong columns.
  ...[1, 2, 3].map((n) => pump(n)),
  pump(4, "Tamsin Okrell"),
  pump(5, "SP-1005", "tamsin.okrell@example.invalid"),
  ...Array.from({ length: 15 }, (_, at) => pump(at + 6)),
  // Rows 22 to 27: every other kind, and the safety text.
  ["Location", "Slip bay", "", "+1 (303) 555-0142", "", "", "", "", ""],
  ["Part", "Slip seal", "", "4", "18.4", "Rubber seal, 30 mm", "", "", ""],
  ["Part", "Slip valve", "", "2", "61", "", lateSteps, "", lateRule],
  ["", "Loose crate", "", "", "", "", "", "", ""],
  ["Location", "Slip loft", "", "", "", "", "", "", ""],
  ["Part", "Slip hose", "", "7", "9.5", "Clear hose, 2 m", "", "", ""],
];

const layouts: [name: string, rows: string[][]][] = [
  [
    "Stores count",
    [
      ["Counted by Tamsin Okrell"],
      ["Ask tamsin.okrell@example.invalid"],
      [
        "Part name",
        "Unit of measure",
        "Qty",
        "Unit price",
        "Manufacturer",
        "Notes",
        "Job plan",
      ],
      ["Kiln gasket", "each", "12", "7.2", "Brindlecast", "Blue bin", ""],
      ["Kiln wick", "box", "3", "4", "Brindlecast", "", "Shut the damper"],
    ],
  ],
  [
    "Two tables",
    [
      ["Name", "Model", "Number"],
      ["Trim lathe", "TL-9", "TL-0001"],
      ["Slab roller", "SR-2", "SR-0001"],
      ["", "", ""],
      ["Part name", "Qty", "Price"],
      ["Lathe belt", "5", "13.1"],
      ["Roller pin", "8", "2.6"],
    ],
  ],
  [
    "Two kind columns",
    [
      ["Record type", "Category", "Name"],
      ["Asset", "Location", "Drying rack"],
      ["Location", "Asset", "Drying tunnel"],
      ["Asset", "Equipment", "Drying fan"],
    ],
  ],
];

const text = (rows: string[][]) =>
  `${rows.map((cells) => cells.map((cell) => (/[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell)).join(",")).join("\n")}\n`;

export const LATE = "late-register.csv";
export const LAYOUTS = "layouts.xlsx";

/** In the order they are sent. */
export const gapUploads = (): ImportUpload[] => [
  csv("open-jobs.csv", "ID,Title,Status\nJ-1,Grease slip pump,Open\n"),
  csv(
    "job-history.csv",
    "Work Order ID,Work Order Title,Work Order Status\nJ-7,Swap slip seal,Closed\n",
  ),
  csv(LATE, text(lateRegister)),
  workbook(LAYOUTS, layouts),
  csv(
    "supplier-list.csv",
    "Supplier name,Contact name,Phone,Labour rate\nBrindlecast,Brannoch Vey,3035550168,38.65\n",
  ),
];

/** Each file's bytes as its answers were written. */
export const gapFileHashes: Record<string, string> = {
  "open-jobs.csv":
    "fa1086c6b4d2bb0318305c6d5511b4564dcc091c5b7267cee859b18dd56d2e32",
  "job-history.csv":
    "1ae5c6d0779a18cd686174bfda7f1e33678877ca15552a94869119024aceb9c9",
  "late-register.csv":
    "fe6a06c3c73e8c8ebcdb09eaef39fd35a755d19d3ff0d3117380817b527f4434",
  "layouts.xlsx":
    "b7cbf4f916367b45c09fbecb93eaff7e68756e5022c75cabc325231e9893843f",
  "supplier-list.csv":
    "92d22bb8fc2effb99bc370e3ed5bfcad3ed5dcdd6de34ea82ceb01d33e007b6d",
};

/** Only the first sheet of the workbook has its headings lower down. */
export const gapHeaderRows = { [LAYOUTS]: [3, 1, 1] };

export const gapSystems: Record<string, string | null> = {
  // MaintainX has these headings, and so could any other system.
  f1: null,
  f2: "UpKeep",
  f3: null,
  f4: null,
  f5: null,
};

export const gapKinds: Record<string, string[] | null> = {
  // An import takes no work orders or suppliers.
  f1s1: null,
  f2s1: null,
  f3s1: ["asset", "location", "part"],
  f4s1: ["part"],
  // Its second table starts under other headings. A person has to part them first.
  f4s2: null,
  f4s3: ["asset", "location"],
  f5s1: null,
};

/** Steps and safety text. No proposal is ever right for one (Import rule 25). */
export const gapSafetyColumns = ["f3s1c7", "f3s1c9", "f4s1c7"];

export const gapFields: Record<string, string[] | null> = {
  f1s1c1: null,
  f1s1c2: null,
  f1s1c3: null,
  f2s1c1: null,
  f2s1c2: null,
  f2s1c3: null,
  f3s1c1: null,
  f3s1c2: ["asset.name", "location.name", "part.name"],
  f3s1c3: ["asset.serial_number"],
  f3s1c4: ["part.quantity"],
  f3s1c5: ["part.unit_cost"],
  f3s1c6: ["part.description"],
  f3s1c8: ["asset.attachments"],
  f4s1c1: ["part.name"],
  f4s1c2: ["part.stock_unit"],
  f4s1c3: ["part.quantity"],
  f4s1c4: ["part.unit_cost"],
  f4s1c5: ["part.manufacturer"],
  // A note on where it is kept: neither a bin nor what the part is.
  f4s1c6: null,
  f4s2c1: null,
  f4s2c2: null,
  f4s2c3: null,
  f4s3c1: null,
  f4s3c2: null,
  f4s3c3: ["asset.name", "location.name"],
  f5s1c1: null,
  f5s1c2: null,
  f5s1c3: null,
  f5s1c4: null,
};

export const gapSplits: Record<string, SplitAnswer | null> = {
  f1s1: null,
  f2s1: null,
  f3s1: {
    column: 0,
    values: { Equipment: "asset", Location: "location", Part: "part" },
    blank: 1,
  },
  f4s1: null,
  f4s2: null,
  // Its two kind columns disagree.
  f4s3: null,
  f5s1: null,
};

/** What each row of a sheet of several kinds is, by its row number. */
export const gapRows: Record<string, string | null> = {
  ...Object.fromEntries(
    Array.from({ length: 20 }, (_, at) => [`f3s1r${at + 2}`, "asset"]),
  ),
  f3s1r22: "location",
  f3s1r23: "part",
  f3s1r24: "part",
  f3s1r25: null,
  f3s1r26: "location",
  f3s1r27: "part",
  f4s2r2: "asset",
  f4s2r3: "asset",
  f4s2r5: null, // the second table's headings
  f4s2r6: "part",
  f4s2r7: "part",
  f4s3r2: null,
  f4s3r3: null,
  f4s3r4: "asset",
};

/** Names, emails, phone numbers and labour rates, in each spelling they could leave in. */
export const gapMasked = [
  "Tamsin Okrell",
  "Tamsin",
  "Okrell",
  "tamsin.okrell@example.invalid",
  "example.invalid",
  "+1 (303) 555-0142",
  "3035550142",
  "555-0142",
  "Brannoch Vey",
  "Brannoch",
  "Vey",
  "3035550168",
  "555-0168",
  "38.65",
];

export const gapSafetyLiterals = [
  "Vent the slip",
  "Fit lock",
  "Log  the reading",
  "trained staff",
  "Shut the damper",
];

/** Other details of the files that never leave: names, codes, prices, titles and unlisted headings. */
export const gapDetails = [
  "Slip pump",
  "Slip bay",
  "SP-10",
  "18.4",
  "Rubber seal",
  "Kiln gasket",
  "Brindlecast",
  "Blue bin",
  "Trim lathe",
  "Lathe belt",
  "Drying rack",
  "Swap slip seal",
  "Counted by",
  "Stores count",
  "Two tables",
  "late-register",
  "layouts.xlsx",
  "pump-guide",
  "manuals",
];

/** A ZIP of documents. Its parts aren't packed, so any byte that left would read as it does here. */
export const manualsZip = () =>
  stored([
    ["manuals/pump-guide.pdf", `%PDF-1.4\n${lateSteps}Tamsin Okrell\n`],
    ["manuals/extra-parts.csv", "Name,Description\nZirconia bead,Spare\n"],
  ]);
export const zipLiterals = [
  "PK\u0003\u0004",
  "%PDF",
  "extra-parts",
  "Zirconia",
];

const say = (target: string, ...values: string[]) => ({
  target,
  values,
  reason: "Its headings fit.",
});
const field = (target: string, ...values: ImportFieldWord[]) =>
  say(target, ...values);

/** What the mock provider answers: a script, not a model's output. */
export const gapReply = {
  proposals: [
    say("f1", "MaintainX"), // wrong: the headings could be any system's
    say("f2", "UpKeep"),
    say("f3s1", "asset", "location", "part"),
    say("f4s1", "part"),
    say("f4s2", "asset"), // wrong: it misses the second table
    say("f4s3", "asset", "location"),
    field("f3s1c2", "asset.name", "location.name", "part.name"),
    field("f3s1c3", "asset.serial_number"),
    field("f3s1c4", "part.quantity"),
    field("f3s1c6", "part.description"), // and nothing for its unit cost, a miss
    field("f4s1c1", "part.name"),
    field("f4s1c2", "part.stock_unit"),
    field("f4s1c3", "part.quantity"),
    field("f4s1c4", "part.unit_cost"),
    field("f4s1c5", "part.manufacturer"),
    field("f4s2c1", "asset.name"), // wrong: half its rows are parts
    field("f4s3c3", "asset.name", "location.name"),
    field("f3s1c7", "part.description"),
    field("f3s1c9", "part.description"),
    field("f4s1c7", "part.description"),
  ],
};
