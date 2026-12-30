import { csv, upload } from "./import-runner.ts";

export function files(next: boolean) {
  const suffix = next ? " revised" : "";
  const omitted = (row: string[]) => (next ? [] : [row]);
  return [
    upload(
      csv("places.csv", [
        ["ID", "Name"],
        ["L1", `Dock${suffix}`],
        ...omitted(["L2", "Annex"]),
      ]),
      { kind: "location", heads: { Name: "name" } },
    ),
    upload(
      csv("assets.csv", [
        ["ID", "Name", "Place"],
        ["A1", `Press${suffix}`, "L1"],
        ...omitted(["A2", "Lathe", "L2"]),
      ]),
      { kind: "asset", heads: { Name: "name", Place: "location" } },
    ),
    upload(
      csv("parts.csv", [
        ["ID", "Name", "Unit", "Store", "Bin", "Qty", "Cost"],
        [
          "B1",
          `Seal${suffix}`,
          "each",
          "Spares",
          "Blue",
          next ? "99" : "4",
          next ? "31" : "2",
        ],
        ...omitted(["B2", "Ring", "each", "Spares", "Blue", "1", "3"]),
      ]),
      {
        kind: "part",
        heads: {
          Name: "name",
          Unit: "stock_unit",
          Store: "storeroom",
          Bin: "bin",
          Qty: "quantity",
          Cost: "unit_cost",
        },
      },
    ),
    upload(
      csv("meters.csv", [
        ["ID", "Name", "Asset", "Kind", "Unit", "Reading"],
        [
          "M1",
          `Cycles${suffix}`,
          "A1",
          "counter",
          "strokes",
          next ? "88" : "12",
        ],
        [next ? "M4" : "M2", "Other", next ? "A1" : "A2", "hours", "h", "7"],
      ]),
      {
        kind: "meter",
        heads: {
          Name: "name",
          Asset: "asset",
          Kind: "meter_kind",
          Unit: "unit",
          Reading: "latest_reading",
        },
      },
    ),
    upload(
      csv("plans.csv", [
        ["ID", "Title", "Asset", "Days", "Steps"],
        ["P1", "Inspect", "A1", next ? "14" : "7", "Isolate at Q4"],
        ["P3", "Guard", "A1", "5", next ? "Changed procedure" : "Keep the key"],
        [next ? "P4" : "P2", "Oil", next ? "A1" : "A2", "8", "Stop"],
      ]),
      {
        kind: "pm",
        heads: {
          Title: "title",
          Asset: "asset",
          Days: "interval_days",
          Steps: "steps",
        },
      },
    ),
    upload(
      csv("jobs.csv", [
        ["ID", "Title", "Asset", "Status", "Priority", "Type"],
        ...(next ? [["W6", "Replace", "A1", "Open", "Red", "Fix"]] : []),
        ["W1", `Repair${suffix}`, "A1", "Open", "Red", "Fix"],
        ["W3", `Prior${suffix}`, "A1", "Done", "Red", "Fix"],
        ["W4", `Check${suffix}`, "A1", "Open", "Red", "Fix"],
        [
          next ? "W5" : "W2",
          next ? "Extra" : "Old",
          "A1",
          "Open",
          "Red",
          "Fix",
        ],
      ]),
      {
        kind: "work_order",
        heads: {
          Title: "name",
          Asset: "asset",
          Status: "status",
          Priority: "priority",
          Type: "work_type",
        },
        words: {
          Status: { Open: "approved", Done: "closed" },
          Priority: { Red: "high" },
          Type: { Fix: "corrective" },
        },
      },
    ),
  ];
}
