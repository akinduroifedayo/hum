import { type AssetState, assetStateLabels } from "@hum/session";
import { Icon } from "../shell/Icon.tsx";
import type { IconId } from "../shell-model.ts";

export const stateIcon: Record<AssetState, IconId> = {
  in_service: "power",
  out_of_service: "pause",
  in_storage: "cube",
  retired: "archive",
};

export function AssetStatePill({ state }: { state: AssetState }) {
  return (
    <span
      className={state === "retired" ? "asset-state is-retired" : "asset-state"}
    >
      <Icon id={stateIcon[state]} size={13} />
      {assetStateLabels[state]}
    </span>
  );
}
