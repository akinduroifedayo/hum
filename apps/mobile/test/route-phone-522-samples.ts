import type { WorkOrder } from "@hum/session";
import type { Json, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { type RouteNames, routeNodesOf } from "../src/pms/route-store.ts";
import { workOrdersOf } from "../src/work-orders/store.ts";

// An invented route of four stops and its open order, as a phone holds them.

export const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const SITE = uuid(2);
export const PLACE = uuid(3);
export const ROUTE = uuid(40);
export const ORDER = uuid(2531);
export const me = { id: uuid(5), name: "Dana Reyes" };
export const assetId = (n: number) => uuid(200 + n);
const at = "2026-12-12T16:00:00.000Z";

export const row = (
  table: string,
  data: { id: string } & Record<string, Json>,
): SyncedRow => ({
  table,
  row: {
    site_id: SITE,
    version: 1,
    field_versions: {},
    deleted_at: null,
    ...data,
  },
});

export const pull = (store: DeviceStore, rows: SyncedRow[]) =>
  store.applyPull({
    sites: [SITE],
    pages: [{ site_id: SITE, cursor: "next", more: false, rows }],
  });

export const pmRow = (extra: Record<string, Json> = {}) =>
  row("pm", {
    id: ROUTE,
    kind: "route",
    asset_id: null,
    location_id: PLACE,
    checkpoints: [1, 2, 3, 4].map((n) => ({
      asset_id: assetId(n),
      checklist: [],
      readings: [],
    })),
    code: "PM-0040",
    title: "Line 3 weekly checks",
    work_type: "preventive",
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
    next_due_on: "2026-12-14",
    cycle_index: 2,
    ...extra,
  });

export const outcomeRow = (
  id: number,
  extra: Record<string, Json> = {},
): SyncedRow =>
  row("pm_cycle_outcome", {
    id: uuid(id),
    pm_id: ROUTE,
    cycle_index: 1,
    due_on: "2026-12-07",
    ended_on: "2026-12-07",
    work_order_id: null,
    outcome: "on_time",
    reason: null,
    checkpoints: [1, 2, 4].map((n) => ({
      asset_id: assetId(n),
      checkpoint_id: uuid(500 + n),
      outcome: n === 2 ? "late" : "on_time",
      on: "2026-12-07",
    })),
    ...extra,
  });

export const orderRow = (extra: Record<string, Json> = {}) =>
  row("work_order", {
    id: ORDER,
    location_id: PLACE,
    asset_id: null,
    status: "in_progress",
    code: "WO-2531",
    work_type: "preventive",
    title: "Line 3 weekly checks",
    urgency: "normal",
    priority: 3,
    target_from: at,
    finish_by: at,
    status_since: at,
    created_at: at,
    created_by: me.id,
    lead_id: me.id,
    pm_id: ROUTE,
    pm_cycle_index: 2,
    pm_due_on: "2026-12-14",
    pm_tolerance_days: 0.7,
    pm_version: 1,
    ...extra,
  });

export const checkpointRows = () =>
  [1, 2, 3, 4].map((n) =>
    row("work_order_checkpoint", {
      id: uuid(100 + n),
      work_order_id: ORDER,
      position: n,
      asset_id: assetId(n),
      state: n === 3 ? "left_out" : "active",
      readings: [],
    }),
  );

export function openStore(rows: SyncedRow[]): DeviceStore {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  pull(store, rows);
  return store;
}

const ASSETS = [
  "Conveyor CV-1",
  "Air Compressor AC-2",
  "Labeler LB-3",
  "Gearbox GB-4",
];

export const names = (
  store: DeviceStore,
  extra: Partial<RouteNames> = {},
): RouteNames => ({
  path: (id) => (id === PLACE ? ["Packaging", "Line 3"] : null),
  assets: ASSETS.map((label, index) => {
    const [code = ""] = label.split(" ").slice(-1);
    return {
      id: assetId(index + 1),
      name: label.slice(0, -code.length - 1),
      code,
      location_id: PLACE,
      state:
        index === 2 ? ("out_of_service" as const) : ("in_service" as const),
    };
  }),
  places: new Map([[PLACE, "Line 3"]]),
  retiredAt: new Map(),
  orders: workOrdersOf(
    store,
    SITE,
    { ...me, roles: ["technician"], guest: false } as never,
    [],
  ).orders as readonly WorkOrder[],
  people: [me],
  crews: [],
  me,
  ...extra,
});

export const routesOf = (store: DeviceStore, extra: Partial<RouteNames> = {}) =>
  routeNodesOf(store, SITE, names(store, extra));
