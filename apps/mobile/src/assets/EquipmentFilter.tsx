import { t } from "@hum/i18n/mobile";
import { assetStateLabels } from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { OptionSheet } from "../asset-types/ui";
import { Chip } from "../audit/ui";
import { rowPill } from "../locations/copy.ts";
import { screenMargin } from "../shell/layout.ts";
import type { EquipmentFilter } from "./equipment.ts";

const names: Record<EquipmentFilter, string> = {
  all: t("mobile.equipment.all"),
  stopped: t("mobile.assets.AssetDetails.AssetRow.label"),
  work: t("mobile.equipment.work"),
  review: rowPill.needs_review,
  ...assetStateLabels,
};

export function EquipmentFilters({
  value,
  groups,
  onChange,
}: {
  value: EquipmentFilter;
  groups: Record<EquipmentFilter, readonly unknown[]>;
  onChange: (next: EquipmentFilter) => void;
}) {
  const [show, setShow] = useState(false);
  const options = (Object.keys(names) as EquipmentFilter[]).filter(
    (id) => id === "all" || groups[id].length > 0,
  );
  const label = (id: EquipmentFilter) => `${names[id]} · ${groups[id].length}`;
  const quick = groups.stopped.length
    ? "stopped"
    : groups.out_of_service.length
      ? "out_of_service"
      : null;
  const action = value === "all" ? quick : "all";
  const title = t("mobile.equipment.filter");
  return (
    <View style={styles.filters}>
      <Chip
        label={`${title}, ${label(value)}`}
        shown={label(value)}
        icon="sliders"
        menu
        wrap
        chosen={value !== "all"}
        onPress={() => setShow(true)}
      />
      {action ? (
        <Chip
          label={label(action)}
          wrap
          chosen={false}
          onPress={() => onChange(action)}
        />
      ) : null}
      {show ? (
        <OptionSheet
          title={title}
          selected={value}
          options={options.map((id) => ({ id, label: label(id) }))}
          onPick={(id) => {
            setShow(false);
            const choice = options.find((key) => id === key);
            if (choice) onChange(choice);
          }}
          onClose={() => setShow(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  filters: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    paddingHorizontal: screenMargin,
  },
});
