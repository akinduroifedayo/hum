import { type AssetState, assetStateLabels } from "@hum/session";
import type { IconName } from "../shell/icons";
import { useShell } from "../shell/ui";
import { StatusLine } from "../work-orders/blocks";

/** An asset's state. Each has its own icon, so none rests on colour. */
const stateIcon: Record<AssetState, IconName> = {
  in_service: "power",
  out_of_service: "pause-circle",
  in_storage: "cube",
  retired: "archive",
};

export function AssetStatePill({ state }: { state: AssetState }) {
  const { colors } = useShell();
  return (
    <StatusLine
      size="row"
      icon={stateIcon[state]}
      label={assetStateLabels[state]}
      color={state === "retired" ? colors.textSecondary : colors.textPrimary}
    />
  );
}
