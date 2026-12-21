import { t } from "@hum/i18n/mobile";
import { assetStateLabels } from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { OptionSheet } from "../asset-types/ui";
import { rowPill } from "../locations/copy.ts";
import { Icon } from "../shell/icons";
import { screenMargin } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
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
  const { colors } = useShell();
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
      <Press
        label={`${title}, ${label(value)}`}
        onPress={() => setShow(true)}
        style={styles.press}
      >
        <Icon name="sliders" size={16} color={colors.textSecondary} />
        <HumText type="body" color={colors.textPrimary} style={styles.label}>
          {label(value)}
        </HumText>
        <Icon name="chevron-down" size={15} color={colors.textSecondary} />
      </Press>
      {action ? (
        <Press
          label={label(action)}
          style={styles.press}
          onPress={() => onChange(action)}
        >
          <HumText
            type="meta"
            color={action === "all" ? colors.textSecondary : colors.amberText}
            style={styles.label}
          >
            {label(action)}
          </HumText>
        </Press>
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
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: spacing.md,
    paddingHorizontal: screenMargin,
  },
  press: {
    minHeight: 48,
    maxWidth: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  label: { fontWeight: "600", flexShrink: 1 },
});
