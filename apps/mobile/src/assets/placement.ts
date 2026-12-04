import type { AssetTree } from "@hum/session";
import { locations } from "../locations/copy.ts";
import type { LocationNode } from "../locations/store.ts";
import { SEPARATOR, type Tree } from "../locations/view.ts";
import { assetCopy } from "./copy.ts";
import type { AssetNode } from "./store.ts";

export interface Placement {
  locationId: string;
  parentId: string | null;
}

export function selectLocation(
  placement: Placement,
  locationId: string,
): Placement {
  return placement.locationId === locationId
    ? placement
    : { locationId, parentId: null };
}

interface PlaceChoice {
  id: string;
  label: string;
  detail?: string;
}

export function locationChoices(tree: Tree): PlaceChoice[] {
  const choices: PlaceChoice[] = [];
  const stack = [...tree.children(null)].reverse().map((node) => ({
    node,
    trail: [] as string[],
  }));
  for (let entry = stack.pop(); entry; entry = stack.pop()) {
    const { node, trail } = entry;
    choices.push({
      id: node.id,
      label: node.name,
      detail: [...trail, node.code ?? locations.noCode].join(SEPARATOR),
    });
    const nextTrail = [...trail.slice(-1), node.name];
    for (const child of [...tree.children(node.id)].reverse())
      stack.push({ node: child, trail: nextTrail });
  }
  return choices;
}

export function parentChoices(
  tree: AssetTree<AssetNode, LocationNode>,
  locationId: string,
): PlaceChoice[] {
  return [
    { id: "", label: assetCopy.none },
    ...tree.parentChoices(locationId).flatMap(({ asset }) => {
      if (asset.state === "retired") return [];
      const parent = asset.parent_id ? tree.get(asset.parent_id) : undefined;
      return [
        {
          id: asset.id,
          label: asset.name,
          detail: [
            asset.code ?? locations.noCode,
            parent?.location_id === locationId ? parent.name : undefined,
          ]
            .filter(Boolean)
            .join(SEPARATOR),
        },
      ];
    }),
  ];
}
