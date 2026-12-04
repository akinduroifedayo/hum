import type { AssetMoveTarget, AssetTree } from "@hum/session";
import type { LocationNode } from "../locations/store.ts";
import { SEPARATOR } from "../locations/view.ts";
import type { AssetNode } from "./store.ts";

type Tree = AssetTree<AssetNode, LocationNode>;
export type MoveLevel = Pick<AssetMoveTarget, "kind" | "id" | "name">;
export type MoveDestination = Omit<AssetMoveTarget, "depth">;

const locationLevel = ({ id, name }: LocationNode): MoveLevel => ({
  kind: "location",
  id,
  name,
});
const assetLevel = ({ id, name }: AssetNode): MoveLevel => ({
  kind: "asset",
  id,
  name,
});

export function moveAncestors(tree: Tree, level: MoveLevel): MoveLevel[] {
  return level.kind === "location"
    ? tree.locations.path(level.id).map(locationLevel)
    : [
        ...tree.locationPath(level.id).map(locationLevel),
        ...tree.parents(level.id).map(assetLevel),
      ];
}

export function initialMoveLevel(tree: Tree, asset: AssetNode) {
  // Start one level above the current destination so its siblings are visible.
  return moveAncestors(tree, assetLevel(asset)).at(-2) ?? null;
}

export function moveDestinationPath(
  tree: Tree,
  site: string,
  level: MoveLevel,
) {
  return [
    site,
    ...moveAncestors(tree, level).map((item) => item.name),
    level.name,
  ].join(SEPARATOR);
}

export function canOpenMoveLevel(
  tree: Tree,
  asset: AssetNode,
  level: MoveLevel,
) {
  const allowed = (row: AssetNode) =>
    row.id !== asset.id && row.state !== "retired";
  return level.kind === "location"
    ? tree.locations.children(level.id).length > 0 ||
        tree.roots(level.id).some(allowed)
    : tree.children(level.id).some(allowed);
}

export function moveLevelTargets(
  tree: Tree,
  asset: AssetNode,
  level: MoveLevel | null,
): MoveDestination[] {
  const locations =
    level?.kind === "asset" ? [] : tree.locations.children(level?.id ?? null);
  const assets =
    level === null
      ? []
      : level.kind === "location"
        ? tree.roots(level.id)
        : tree.children(level.id);
  return [
    ...locations.map((row) => ({
      ...locationLevel(row),
      code: row.code,
      place: { location_id: row.id, parent_id: null },
      here: asset.location_id === row.id && asset.parent_id === null,
    })),
    ...assets
      .filter((row) => row.id !== asset.id && row.state !== "retired")
      .map((row) => ({
        ...assetLevel(row),
        code: row.code,
        place: { location_id: row.location_id, parent_id: row.id },
        here: asset.parent_id === row.id,
      })),
  ];
}
