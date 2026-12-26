import { type AssetState, assetStateLabels } from "@hum/session";
import { Badge } from "@/badge.tsx";
import type { IconId } from "../shell-model.ts";

export const stateIcon: Record<AssetState, IconId> = {
  in_service: "power",
  out_of_service: "pause",
  in_storage: "cube",
  retired: "archive",
};

export function AssetStatePill({ state }: { state: AssetState }) {
  return (
    <Badge
      color={state === "retired" ? "neutral" : "ink"}
      icon={stateIcon[state]}
      className="pill-start"
    >
      {assetStateLabels[state]}
    </Badge>
  );
}
