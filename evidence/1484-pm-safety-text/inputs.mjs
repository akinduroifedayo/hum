// The invented safety cells and PM records that integration.test.ts.txt imports.
// Run `node inputs.mjs` to print each one's name, UTF-8 byte length and SHA-256.
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

/** The three cells of an imported PM with every kind of safety text. */
export const CELLS = {
  steps: "  1. Isolate \u03a9\r\n\t2. \u9501\u5b9a  ",
  checklist: " \t\n ",
  procedure: "\ufeffR\u00e9viser \u{1f6e0}\ufe0f\n",
};

/** The single `steps` cells. */
export const STEPS = {
  lockOut: "Lock out",
  later: "Later",
  oneCell: "1. Lock out\r\n2. Try",
  shortCell: "1. Lock out",
};

const WEEKLY = { interval_days: "7" };
const METER = { meter: "Run", meter_interval: "100", last_done_reading: "50" };

/** One PM row as the importer's mapper takes it. */
const record = (schedule, cells) => ({
  source_id: "X1",
  rows: [2],
  origins: [{ source: "plans.csv", row: 2 }],
  values: {
    kind: "pm",
    asset: "a",
    title: "Oil drive",
    ...schedule,
    ...cells,
  },
});
const weekly = (last_done_on, cells) =>
  record({ ...WEEKLY, last_done_on }, cells);

/** Every distinct record, on the test's own fixed dates. */
export const RECORDS = {
  "weekly, three cells": weekly("2026-10-01", CELLS),
  "weekly, Lock out": weekly("2026-10-01", { steps: STEPS.lockOut }),
  "weekly, Later": weekly("2026-10-01", { steps: STEPS.later }),
  "weekly, no cells": weekly("2026-10-01", {}),
  "meter, three cells": record(METER, CELLS),
  "one cell": weekly("2027-11-05", { steps: STEPS.oneCell }),
  "damaged cell": weekly("2027-11-05", { steps: STEPS.shortCell }),
  "copy cell": weekly("2028-02-13", { steps: STEPS.shortCell }),
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const inputs = [
    ...Object.entries(CELLS).map(([name, text]) => [`cell ${name}`, text]),
    ...Object.entries(STEPS).map(([name, text]) => [`steps ${name}`, text]),
    ...Object.entries(RECORDS).map(([name, value]) => [
      `record ${name}`,
      JSON.stringify(value),
    ]),
  ];
  for (const [name, text] of inputs) {
    const bytes = Buffer.from(text, "utf8");
    const hash = createHash("sha256").update(bytes).digest("hex");
    console.log(`${name}\t${bytes.length}\t${hash}`);
  }
}
