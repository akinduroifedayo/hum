import {
  type AssetState,
  type PmAssetState,
  pmHistory,
  pmRowOpenOrderOf,
  type RouteOutcome,
  type RouteRow,
  readRouteOutcome,
  readRouteRow,
  routeProgress,
  type WorkOrder,
} from "@hum/session";
import type { Json } from "@hum/sync";
import type { DeviceStore } from "@hum/sync/device";
import { routeRowsOf } from "../work-orders/route-rows.ts";
import { type PmSkipState, pmRecordsOf } from "./store.ts";

// Routes on the phone (#522): the same read as the server's `routeView`,
// from the rows this phone holds, so a route opens with no signal.

export interface RouteNode extends PmSkipState {
  /** With its open work order as this phone has it, queued stops included. */
  pm: RouteRow;
  /** Newest cycle first, as last synced. */
  history: RouteOutcome[];
}

/** What a route's rows name by id, as the phone already reads it elsewhere. */
export interface RouteNames {
  /** A location's names from the top of the site down, its own last. */
  path: (locationId: string) => readonly string[] | null;
  assets: readonly {
    id: string;
    name: string;
    code: string | null;
    location_id: string | null;
    state: AssetState;
  }[];
  places: ReadonlyMap<string, string>;
  /** When each Retired asset was retired. */
  retiredAt: ReadonlyMap<string, string>;
  orders: readonly WorkOrder[];
  people: readonly { id: string; name: string }[];
  crews: readonly { id: string; name: string }[];
  me: { id: string; name: string };
}

const rowsIn = (value: unknown): Record<string, Json>[] =>
  Array.isArray(value)
    ? value.filter((v) => typeof v === "object" && v !== null)
    : [];

/** Its lead, else its first person, else its crew, as the server names it. */
function assignedTo(order: WorkOrder, names: RouteNames): string | null {
  const personId = order.lead_id ?? order.assignee_ids[0];
  return (
    names.people.find((p) => p.id === personId)?.name ??
    names.crews.find((c) => c.id === order.crew_id)?.name ??
    null
  );
}

function outcomesByRoute(
  store: DeviceStore,
  siteId: string,
  names: RouteNames,
): Map<string, RouteOutcome[]> {
  const byRoute = new Map<string, RouteOutcome[]>();
  for (const row of store.records("pm_cycle_outcome")) {
    const { pm_id, work_order_id, created_by } = row.data;
    if (row.site_id !== siteId || typeof pm_id !== "string") continue;
    const code =
      typeof work_order_id === "string"
        ? store.record("work_order", work_order_id)?.data.code
        : null;
    const outcome = readRouteOutcome({
      ...row.data,
      id: row.id,
      work_order_code: typeof code === "string" ? code : null,
      skipped_by_name:
        row.data.outcome === "skipped"
          ? (names.people.find((p) => p.id === created_by)?.name ?? null)
          : null,
    });
    if (!outcome) continue;
    const list = byRoute.get(pm_id) ?? [];
    list.push(outcome);
    byRoute.set(pm_id, list);
  }
  return byRoute;
}

export function routeNodesOf(
  store: DeviceStore,
  siteId: string,
  names: RouteNames,
): RouteNode[] {
  const assets = new Map(names.assets.map((a) => [a.id, a]));
  const read = (row: Record<string, Json>): RouteRow | null => {
    if (row.kind !== "route") return null;
    const locationId = String(row.location_id);
    const path = names.path(locationId);
    return readRouteRow({
      ...row,
      open_work_order: null,
      last_outcome: null,
      location:
        path && path.length > 0
          ? { id: locationId, name: path[path.length - 1], path }
          : null,
      stops: rowsIn(row.checkpoints).map((stop, index) => {
        const asset = assets.get(String(stop.asset_id));
        const place = asset?.location_id ?? null;
        return {
          ...stop,
          position: index + 1,
          asset_name: asset?.name ?? null,
          asset_code: asset?.code ?? null,
          asset_state: (asset?.state ?? null) as PmAssetState | null,
          place: place && { id: place, name: names.places.get(place) },
          retired_at:
            asset?.state === "retired"
              ? (names.retiredAt.get(asset.id) ?? null)
              : null,
        };
      }),
    });
  };
  const records = pmRecordsOf(store, siteId, read);
  if (records.length === 0) return [];
  const outcomes = outcomesByRoute(store, siteId, names);
  return records.map(({ ownFields: _, pm, ...state }) => {
    const history = pmHistory(outcomes.get(pm.id) ?? []) as RouteOutcome[];
    const made = pmRowOpenOrderOf(pm, names.orders);
    const order = made && names.orders.find((o) => o.id === made.id);
    const rows = made && routeRowsOf(store, made.id, names.me);
    return {
      ...state,
      history,
      pm: {
        ...pm,
        last_outcome: history[0] ?? null,
        open_work_order:
          made && order && rows
            ? {
                ...made,
                assigned_to: assignedTo(order, names),
                progress: routeProgress(rows.checkpoints, rows.results),
                checkpoints: rows.checkpoints.map(
                  ({ id, asset_id, state }) => ({ id, asset_id, state }),
                ),
              }
            : null,
      },
    };
  });
}
