import { spokenText } from "@hum/session";
import { disabledOpacity, spacing } from "@hum/tokens";
import { StyleSheet, Switch, View } from "react-native";
import { FormSheet, Section } from "../asset-types/ui";
import { switchLook } from "../primitives.ts";
import { Icon } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { arrangeCopy, compareText, sectionNames } from "./overview-copy.ts";
import {
  type Arrangement,
  moveSection,
  type OverviewSection,
  type OverviewWeeks,
  toggleSection,
} from "./overview-model.ts";

export function ArrangeSheet({
  arrangement,
  weeks,
  compare,
  onCompare,
  onChange,
  onClose,
}: {
  arrangement: Arrangement;
  weeks: OverviewWeeks;
  compare: boolean;
  onCompare: (compare: boolean) => void;
  onChange: (next: Arrangement) => void;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const { order, hidden } = arrangement;
  return (
    <FormSheet
      title={arrangeCopy.title}
      dismiss={{ label: arrangeCopy.done }}
      onClose={onClose}
      androidSystemInsets
    >
      <Section bare>
        <View style={styles.row}>
          <HumText
            type="body-large"
            color={colors.textPrimary}
            style={styles.name}
          >
            {compareText(weeks)}
          </HumText>
          <Switch
            accessibilityLabel={spokenText(compareText(weeks))}
            value={compare}
            onValueChange={onCompare}
            {...switchLook(colors)}
          />
        </View>
      </Section>
      <Section foot={arrangeCopy.note}>
        {order.map((section, at) => (
          <SectionRow
            key={section}
            section={section}
            shown={!hidden.includes(section)}
            locked={
              !hidden.includes(section) && hidden.length >= order.length - 1
            }
            onToggle={() => onChange(toggleSection(arrangement, section))}
            onUp={
              at > 0
                ? () => onChange(moveSection(arrangement, section, -1))
                : undefined
            }
            onDown={
              at < order.length - 1
                ? () => onChange(moveSection(arrangement, section, 1))
                : undefined
            }
          />
        ))}
      </Section>
    </FormSheet>
  );
}

function SectionRow({
  section,
  shown,
  locked,
  onToggle,
  onUp,
  onDown,
}: {
  section: OverviewSection;
  shown: boolean;
  locked: boolean;
  onToggle: () => void;
  onUp: (() => void) | undefined;
  onDown: (() => void) | undefined;
}) {
  const { colors } = useShell();
  const name = sectionNames[section];
  return (
    <View style={styles.row}>
      <HumText type="body-large" color={colors.textPrimary} style={styles.name}>
        {name}
      </HumText>
      <View style={styles.controls}>
        <Move label={arrangeCopy.up(name)} up onPress={onUp} />
        <Move label={arrangeCopy.down(name)} up={false} onPress={onDown} />
        <Switch
          accessibilityLabel={spokenText(arrangeCopy.show(name))}
          value={shown}
          disabled={locked}
          onValueChange={onToggle}
          {...switchLook(colors)}
        />
      </View>
    </View>
  );
}

function Move({
  label,
  up,
  onPress,
}: {
  label: string;
  up: boolean;
  onPress: (() => void) | undefined;
}) {
  const { colors, platform } = useShell();
  const size = touchTarget[platform].size;
  return (
    <Press
      label={label}
      onPress={onPress}
      style={[
        styles.move,
        {
          minWidth: size,
          minHeight: size,
          opacity: onPress ? 1 : disabledOpacity,
        },
      ]}
    >
      <View style={up ? styles.up : undefined}>
        <Icon name="chevron-down" size={20} color={colors.textPrimary} />
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  name: { flexShrink: 1 },
  controls: { flexDirection: "row", alignItems: "center", gap: spacing.unit },
  move: { alignItems: "center", justifyContent: "center" },
  up: { transform: [{ rotate: "180deg" }] },
});
