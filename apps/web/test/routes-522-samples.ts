import { type RouteDetail, readRouteDetail } from "@hum/session";

// Invented sample data for the route tests (#522).
export const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const SITE = uuid(1);
export const PACKAGING = uuid(2);
export const LINE = uuid(3);
export const BAY = uuid(4);
export const OTHER = uuid(5);
export const ROUTE = uuid(9);
export const METER = uuid(50);
export const ORDER = uuid(60);

export const locations = [
  { id: PACKAGING, parent_id: null, name: "Packaging", code: "PKG" },
  { id: LINE, parent_id: PACKAGING, name: "Line 3", code: "L3" },
  { id: BAY, parent_id: LINE, name: "Compressor bay", code: "L3-C" },
  { id: OTHER, parent_id: null, name: "Utilities", code: "UTL" },
];

const ASSETS = [
  ["Conveyor", "CV-3", LINE, "in_service"],
  ["Air Compressor", "AC-2", BAY, "in_service"],
  ["Palletizer", "PZ-1", LINE, "in_service"],
  ["Case Sealer", "CS-4", LINE, "out_of_service"],
  ["Gearbox", "GB-12", LINE, "in_service"],
  ["Feed Pump", "FP-7", OTHER, "in_service"],
  ["Old Wrapper", "SW-9", LINE, "retired"],
] as const;

export const assetId = (i: number) => uuid(100 + i);

export const assets = ASSETS.map(([name, code, location_id, state], i) => ({
  id: assetId(i),
  site_id: SITE,
  parent_id: null,
  location_id,
  location_name: null,
  name,
  code,
  state,
  type_id: null,
  version: 1,
  criticality: null,
}));

export const step = (title: string, more: Record<string, unknown> = {}) => ({
  section: "",
  kind: "pass_fail",
  title,
  required: true,
  reading_unit: null,
  reading_min: null,
  reading_max: null,
  ...more,
});

export const stopBody = (
  i: number,
  more: Record<string, unknown> = {},
): Record<string, unknown> => ({
  position: i + 1,
  asset_id: assetId(i),
  asset_name: ASSETS[i]?.[0],
  asset_code: ASSETS[i]?.[1],
  asset_state: ASSETS[i]?.[3],
  place: { id: LINE, name: "Line 3" },
  retired_at: null,
  checklist: [step("Check guard")],
  readings: [],
  ...more,
});

export const routePm = (more: Record<string, unknown> = {}) => ({
  id: ROUTE,
  site_id: SITE,
  code: "PM-0210",
  kind: "route",
  asset_id: null,
  location_id: LINE,
  title: "Line 3 weekly walk",
  sub_type_id: null,
  mode: "fixed",
  interval_days: 7,
  start_on: "2026-12-07",
  lead_days: 2,
  estimated_hours: null,
  default_crew_id: null,
  urgency: "normal",
  tolerance_share: null,
  switched_off: false,
  next_due_on: "2026-12-21",
  open_due_on: null,
  cycle_index: 3,
  version: 4,
  ...more,
});

const location = { id: LINE, name: "Line 3", path: ["Packaging", "Line 3"] };

/** What the server answers for a route's detail. */
export const routeAnswer = (
  pm: Record<string, unknown> = {},
  more: Record<string, unknown> = {},
) => ({
  pm: routePm(pm),
  version: { id: uuid(70), number: 4, created_by_name: "Priya Nair" },
  location,
  stops: [
    stopBody(0),
    stopBody(1, {
      checklist: [step("Drain receiver"), step("Check belts")],
      readings: [{ meter_id: METER, required: true }],
    }),
    stopBody(2),
    stopBody(3),
  ],
  open_work_order: null,
  outcomes: [],
  ...more,
});

export const openOrder = {
  id: ORDER,
  code: "WO-2531",
  status: "in_progress",
  pm_due_on: "2026-12-14",
  pm_cycle_index: 2,
  pm_version: 3,
  assigned_to: "Marco Vélez",
  progress: {
    done: 2,
    skipped: 0,
    left_out: 1,
    to_do: 5,
    total: 8,
    next: null,
  },
  checkpoints: [],
};

export const outcome = (
  n: number,
  result: string,
  each: string[],
  more: Record<string, unknown> = {},
) => ({
  id: uuid(80 + n),
  cycle_index: n,
  due_on: "2026-12-07",
  ended_on: "2026-12-08",
  outcome: result,
  reason: null,
  skipped_by_name: null,
  work_order_id: uuid(90 + n),
  work_order_code: `WO-24${n}0`,
  checkpoints: each.map((o, i) => ({ asset_id: assetId(i), outcome: o })),
  ...more,
});

export function routeDetail(
  pm: Record<string, unknown> = {},
  more: Record<string, unknown> = {},
): RouteDetail {
  const read = readRouteDetail(routeAnswer(pm, more));
  if (!read) throw new Error("the sample route is malformed");
  return read;
}
