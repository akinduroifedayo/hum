// Hand keys. Never use these to construct the loopback replies.
export const matches = {
  "part.stock_unit": { PCS: "each", pcs: "each", Boxes: "box", Zorbs: null },
  "meter.meter_kind": { Hrs: "hours", Cycles: "counter", Zorbs: null },
  "pm.mode": { Calendar: "fixed", Floating: "floating", Quivermode: null },
  "pm.interval_days": {
    Weekly: "7",
    Daily: "1",
    Monthly: null,
    Biweekly: null,
  },
  types: { pump: "Pump", motor: "Motor", press: "Press" },
  parents: { f1s1: 1, f2s1: null, f3s1: null },
};

// Each list is the complete choice of ids, including mandatory zero totals.
// Optional details are useful here only for the missing name and open values.
const totals = [
  "new",
  "new.person",
  "new.pm",
  "refreshed",
  "no_change",
  "skipped",
  "left_out",
  "error",
  "error.blocked",
  "error.missing",
];
const rows = [
  ["new", 2, false, [2, 4]],
  ["error", 1, true, [3]],
  ["error.missing", 1, true, [3]],
];
export const categories = {
  "import_review.all": {
    ids: [...totals, "error.name_missing"],
    facts: [...rows, ["error.name_missing", 1, true, [3]]],
  },
  "import_review.decisions": {
    ids: ["decisions.all", "decisions.by_hand", "decisions.values"],
    facts: [
      [
        "decisions.all",
        3,
        true,
        ["f1s1/location/values/1/2", "f1s1/location/column/2/1"],
      ],
      ["decisions.by_hand", 1, true, ["f1s1/location/column/2/1"]],
      ["decisions.values", 2, true, ["f1s1/location/values/1/2"]],
    ],
  },
  import_summary: { ids: totals, facts: rows },
};
