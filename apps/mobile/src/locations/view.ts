import { containsRecordText, type LocationTree } from "@hum/session";
import type { SyncState } from "@hum/sync/device";
import { assetCopy } from "../assets/copy.ts";
import { withLabelNote } from "../labels/refused.ts";
import type { IconName } from "../shell/icons";
import { locations, recordSynced, refusalText, rowPill } from "./copy.ts";
import type { LocationNode } from "./store.ts";

export type Tree = LocationTree<LocationNode>;

export const SEPARATOR = " › ";
const ELLIPSIS = "…";

export interface Pill {
  label: string;
  tone: "amber" | "focus" | "redline" | "clear" | "slate";
  /** The state's own icon, where its tone's isn't the one. */
  icon?: IconName;
  /** Needs review only: why, shown when the state is tapped. */
  reason?: string | null;
}

const pillTone: Record<Exclude<SyncState, "synced">, Pill["tone"]> = {
  saved_on_device: "amber",
  queued: "amber",
  uploading: "focus",
  needs_review: "redline",
};

/** A record's or change's sync state in the words and tone its header shows. */
export function stateTag(
  state: Exclude<SyncState, "synced">,
): Pick<Pill, "label" | "tone"> {
  return { label: rowPill[state], tone: pillTone[state] };
}

export function pillFor(node: LocationNode): Pill | null {
  if (node.sync === "synced") return null;
  return {
    ...stateTag(node.sync),
    reason:
      node.sync === "needs_review"
        ? withLabelNote(refusalText(node.refusal), node.refusal)
        : null,
  };
}

export function recordPill(pill: Pill | null): Pill {
  return pill ?? { label: recordSynced, tone: "clear", reason: null };
}

export interface Row {
  id: string;
  name: string;
  /** The server's code, or null before the location has uploaded. */
  code: string | null;
  /** Locations inside, at any depth. */
  inside: number;
  /** Assets inside this location and its sublocations. */
  assetCount?: number;
  pill: Pill | null;
}

const rowOf = (tree: Tree, node: LocationNode): Row => ({
  id: node.id,
  name: node.name,
  code: node.code,
  inside: tree.countBelow(node.id),
  pill: pillFor(node),
});

/** `Dallas Plant 02 › … › Drive Unit DU-3 › Gearbox GB-304` once a path has more than four places. */
export function shortPath(places: readonly string[]): string {
  const shown =
    places.length > 4
      ? [places[0] as string, ELLIPSIS, ...places.slice(-2)]
      : places;
  return shown.join(SEPARATOR);
}

/** The site, then each location down to `id`, itself included. */
export function placesTo(tree: Tree, site: string, id: string): string[] {
  const node = tree.get(id);
  return [
    site,
    ...tree.path(id).map((p) => p.name),
    ...(node ? [node.name] : []),
  ];
}

export interface Level {
  /** null: the site itself, whose header is the shell's. */
  location: LocationNode | null;
  /** The back button: the parent's name, or the site's. */
  back: string;
  meta: string;
  /** Deep places only: the short path and the full one. */
  path: { short: string; full: string } | null;
  rows: Row[];
}

/** One level of the drill-down: a location (or the site, `id` null) and the locations directly inside it. */
export function levelOf(tree: Tree, site: string, id: string | null): Level {
  const location = id === null ? null : (tree.get(id) ?? null);
  const rows = tree
    .children(location?.id ?? null)
    .map((node) => rowOf(tree, node));
  if (!location) return { location, back: site, meta: "", path: null, rows };
  const ancestors = tree.path(location.id);
  const places = placesTo(tree, site, location.id);
  return {
    location,
    back: ancestors.at(-1)?.name ?? site,
    meta: locations.meta(location.code, tree.countBelow(location.id)),
    path:
      ancestors.length >= 2
        ? { short: shortPath(places), full: places.join(SEPARATOR) }
        : null,
    rows,
  };
}

export interface Hit extends Row {
  /** Where it is: the site and the locations above it. */
  path: string;
}

/** Every location of the site whose name or code holds the query, ignoring case, by name. */
export function searchLocations(
  tree: Tree,
  site: string,
  query: string,
): Hit[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [];
  const hits: Hit[] = [];
  const stack = [...tree.children(null)].reverse();
  for (let node = stack.pop(); node; node = stack.pop()) {
    if (
      containsRecordText(node.name, needle) ||
      containsRecordText(node.code ?? "", needle)
    )
      hits.push({
        ...rowOf(tree, node),
        path: shortPath([site, ...tree.path(node.id).map((p) => p.name)]),
      });
    for (const child of [...tree.children(node.id)].reverse())
      stack.push(child);
  }
  return hits.sort(
    (a, b) =>
      a.name.localeCompare(b.name, "en", {
        numeric: true,
        sensitivity: "base",
      }) || a.path.localeCompare(b.path),
  );
}

export type ActionId = "add" | "asset" | "rename" | "move";

export interface RowAction {
  id: ActionId;
  label: string;
}

/** A row's menu. Empty for a role that can't edit locations: then there is no menu at all. */
export function rowActions(
  name: string,
  mayEdit: boolean,
  mayAddAsset = false,
): RowAction[] {
  if (!mayEdit) return [];
  return [
    { id: "add", label: locations.addInside(name) },
    ...(mayAddAsset
      ? [{ id: "asset" as const, label: assetCopy.newIn(name) }]
      : []),
    { id: "rename", label: locations.rename },
    { id: "move", label: locations.move },
  ];
}

/** The `+` button's label on a level. */
export function addLabel(tree: Tree, site: string, id: string | null): string {
  const location = id === null ? undefined : tree.get(id);
  return location
    ? locations.addInside(location.name)
    : locations.addToSite(site);
}

export interface MoveRow {
  /** null: the top level, directly under the site. */
  target: string | null;
  name: string;
  code: string | null;
  /** Locations inside at any depth; null for the top level. */
  inside: number | null;
  /** The location being moved: it can't go inside itself. */
  disabled: boolean;
  /** Where the location is now. */
  here: boolean;
  /** It has locations inside to browse into. */
  opens: boolean;
}

export interface MoveLevel {
  /** The site, then the locations down to the level being browsed. */
  crumbs: string[];
  /** The level above (null: the site), or undefined at the site. */
  up: string | null | undefined;
  rows: MoveRow[];
}

/**
 * One level of the move picker for `moving`, browsing inside `browse` (null:
 * the site). At the site the first row is the top level itself. A location
 * can't move inside itself, so its row is disabled and doesn't open; what is
 * inside it is never reached.
 */
export function moveLevel(
  tree: Tree,
  site: string,
  moving: string,
  browse: string | null,
): MoveLevel {
  const now = moveStart(tree, moving);
  const rows: MoveRow[] = tree.children(browse).map((node) => {
    const disabled = !tree.canMoveTo(moving, node.id);
    return {
      target: node.id,
      name: node.name,
      code: node.code,
      inside: tree.countBelow(node.id),
      disabled,
      here: node.id === now,
      opens: !disabled && tree.children(node.id).length > 0,
    };
  });
  if (browse === null)
    rows.unshift({
      target: null,
      name: site,
      code: null,
      inside: null,
      disabled: false,
      here: now === null,
      opens: false,
    });
  return {
    crumbs: browse === null ? [site] : placesTo(tree, site, browse),
    up: browse === null ? undefined : moveStart(tree, browse),
    rows,
  };
}

/** Where the location would sit after the move, itself last. */
export function newPath(
  tree: Tree,
  site: string,
  moving: string,
  target: string | null,
): string[] {
  const name = tree.get(moving)?.name ?? "";
  return target === null
    ? [site, name]
    : [...placesTo(tree, site, target), name];
}

/** The level the move picker opens on: where the location is now. */
export function moveStart(tree: Tree, moving: string): string | null {
  return tree.path(moving).at(-1)?.id ?? null;
}
