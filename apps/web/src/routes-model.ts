import {
  type AssetRow,
  buildTree,
  checkPmDraft,
  type LocationTree,
  newPmDraft,
  type PmDraftCheck,
  type PmField,
  type PmScheduleDraft,
  pmDraftOf,
  pmSaveBody,
  pmSearchFinds,
  type RouteLocation,
  type RouteRow,
  type RouteStop,
  type RouteStopView,
  readRouteStops,
  routeLiveStops,
  routeStopPaused,
  type TreeLocation,
} from "@hum/session";
import type { PmError } from "./pms-api.ts";

// What the route builder holds, checks and sends (#522, DESIGN.md Routes).

/** A checkpoint being set up, with what its asset was last seen as. */
export type RouteDraftStop = RouteStop &
  Pick<RouteStopView, "asset_name" | "asset_code" | "asset_state">;

export type RouteDraft = PmScheduleDraft & {
  asset_id: null;
  location_id: string;
  stops: RouteDraftStop[];
};

export type RouteField =
  | Exclude<PmField, "asset_id">
  | "location_id"
  | "sub_type_id"
  | "default_crew_id"
  | "checkpoints";

/** The builder's fields in the order the page shows them. */
const FIELDS = [
  "title",
  "location_id",
  "interval_days",
  "start_on",
  "lead_days",
  "tolerance_share",
  "default_crew_id",
  "sub_type_id",
  "estimated_hours",
  "checkpoints",
] as const satisfies RouteField[];

/** Fields behind `More schedule and work order fields`. */
const MORE: readonly RouteField[] = [
  "tolerance_share",
  "default_crew_id",
  "sub_type_id",
  "estimated_hours",
];

/** Why a field can't be saved; a checkpoint problem names its stop and item. */
export interface RouteProblem {
  field: RouteField;
  problem: string;
  /** The stop, from 0. */
  index?: number;
  /** The step or reading at it, from 0. */
  item?: number;
}

export const isMoreField = (field: RouteField) => MORE.includes(field);

export function newRouteDraft(today: string): RouteDraft {
  return {
    ...newPmDraft(today),
    asset_id: null,
    location_id: "",
    stops: [],
  };
}

/** An edited route's draft: a retired asset's stop has left the route. */
export function routeDraftOf(pm: RouteRow): RouteDraft {
  return {
    ...pmDraftOf(pm),
    location_id: pm.location_id,
    stops: routeLiveStops(pm).map((stop) => ({
      asset_id: stop.asset_id,
      checklist: stop.checklist,
      readings: stop.readings,
      asset_name: stop.asset_name,
      asset_code: stop.asset_code,
      asset_state: stop.asset_state,
    })),
  };
}

const stopBody = ({ asset_id, checklist, readings }: RouteDraftStop) => ({
  asset_id,
  checklist,
  readings,
});

export function checkRouteDraft(
  draft: RouteDraft,
  at: { today: string; siteShare: number },
): { problems: RouteProblem[]; schedule: PmDraftCheck } {
  const schedule = checkPmDraft(draft, at);
  const found = new Map<RouteField, RouteProblem>();
  for (const [field, problem] of Object.entries(schedule.problems))
    found.set(field as RouteField, { field: field as RouteField, problem });
  if (!draft.location_id)
    found.set("location_id", { field: "location_id", problem: "blank" });
  if (draft.stops.length === 0)
    found.set("checkpoints", { field: "checkpoints", problem: "blank" });
  else {
    const stops = readRouteStops(draft.stops.map(stopBody));
    if (!Array.isArray(stops)) found.set("checkpoints", stops);
  }
  return {
    problems: FIELDS.flatMap((field) => found.get(field) ?? []),
    schedule,
  };
}

export function routePreviewProblem(
  draft: RouteDraft,
  problems: PmDraftCheck["problems"],
): "dailyLead" | "invalid" | null {
  if (
    ![draft.interval_days, draft.start_on, draft.lead_days].every((v) =>
      v.trim(),
    )
  )
    return null;
  if (
    Number(draft.interval_days) === 1 &&
    problems.lead_days === "lead_not_shorter" &&
    !problems.start_on
  )
    return "dailyLead";
  return problems.interval_days || problems.start_on || problems.lead_days
    ? "invalid"
    : null;
}

/** What the server said a save was refused for, when it names a field. */
export function routeRefusal(error: PmError): RouteProblem | null {
  if (error.error !== "bad_request") return null;
  const field = FIELDS.find((f) => f === error.field);
  if (!field) return null;
  return {
    field,
    problem: error.problem ?? "invalid",
    ...(error.index !== undefined && { index: error.index }),
    ...(error.item !== undefined && { item: error.item }),
  };
}

export function routeSaveBody(
  draft: RouteDraft,
  at: { editTolerance: boolean; current?: RouteRow },
): Record<string, unknown> {
  const { asset_id, checklist, parts, ...schedule } = pmSaveBody(draft, at);
  return {
    ...schedule,
    location_id: draft.location_id,
    checkpoints: draft.stops.map(stopBody),
  };
}

/** Whether a field behind the closed row is set, so the row opens itself. */
export function routeMoreIsSet(draft: RouteDraft): boolean {
  return (
    draft.mode !== "fixed" ||
    draft.urgency !== "normal" ||
    draft.tolerance !== "site" ||
    draft.default_crew_id !== "" ||
    draft.sub_type_id !== "" ||
    draft.estimated_hours !== ""
  );
}

/** One stop moved to another place in the walk, the rest keeping their order. */
export function moveRouteStop<T>(
  stops: readonly T[],
  from: number,
  to: number,
): T[] {
  const next = [...stops];
  if (to < 0 || to >= next.length) return next;
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export function addRouteAssets(
  stops: readonly RouteDraftStop[],
  assets: readonly AssetRow[],
): RouteDraftStop[] {
  const on = new Set(stops.map((stop) => stop.asset_id));
  return [
    ...stops,
    ...assets
      .filter((asset) => !on.has(asset.id))
      .map((asset) => ({
        asset_id: asset.id,
        checklist: [],
        readings: [],
        asset_name: asset.name,
        asset_code: asset.code,
        asset_state: asset.state,
      })),
  ];
}

/** The checkpoint to show once the one at `index` has gone. */
export function stopAfterRemoval(
  stops: readonly RouteDraftStop[],
  index: number,
): string | null {
  return (stops[index + 1] ?? stops[index - 1])?.asset_id ?? null;
}

function locationOf(tree: LocationTree, id: string): RouteLocation | null {
  const own = tree.get(id);
  if (!own) return null;
  return {
    id,
    name: own.name,
    path: [...tree.path(id).map((above) => above.name), own.name],
  };
}

/** Every location of the site in tree order, for the `Location` select. */
export function routeLocations(rows: readonly TreeLocation[]): RouteLocation[] {
  const tree = buildTree(rows);
  return tree
    .children(null)
    .flatMap((top) => [top.id, ...tree.descendantIds(top.id)])
    .flatMap((id) => locationOf(tree, id) ?? []);
}

export interface RouteAssetChoice {
  asset: AssetRow;
  onRoute: boolean;
  paused: boolean;
}

/**
 * The assets a route in this location may walk, as the server takes them: in
 * the location or anywhere below it, never Retired, in tree order.
 */
export function routeAssetChoices(
  at: {
    assets: readonly AssetRow[];
    locations: readonly TreeLocation[];
    location_id: string;
    stops: readonly RouteDraftStop[];
  },
  query: string,
): RouteAssetChoice[] {
  const tree = buildTree(at.locations);
  const places = [at.location_id, ...tree.descendantIds(at.location_id)];
  const order = new Map(places.map((id, n) => [id, n]));
  const on = new Set(at.stops.map((stop) => stop.asset_id));
  return at.assets
    .filter(
      (asset) =>
        asset.state !== "retired" &&
        order.has(asset.location_id) &&
        pmSearchFinds(query, [asset.name, asset.code]),
    )
    .sort(
      (a, b) =>
        (order.get(a.location_id) ?? 0) - (order.get(b.location_id) ?? 0) ||
        a.code.localeCompare(b.code, "en", { numeric: true }),
    )
    .map((asset) => ({
      asset,
      onRoute: on.has(asset.id),
      paused: routeStopPaused({ asset_state: asset.state }),
    }));
}
