import { spokenText } from "@hum/session";
import { spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { SecondaryAction, TextAction } from "../asset-types/ui";
import { Chip } from "../audit/ui";
import { HumText, useShell } from "../shell/ui";
import { removeText } from "./overview-copy.ts";

// What Reports, PM compliance and a report people built draw the same way
// (DESIGN.md *Reports pages* › Phones).

/**
 * A measure's figure: 24/32, under its name. Words in place of a number read
 * as a row's title. A long one wraps before it runs out of its cell.
 */
export function ReportFigure({
  value,
  words = false,
}: {
  value: string;
  /** Not a number: `No cycles due`. */
  words?: boolean;
}) {
  const { colors, type } = useShell();
  return (
    <HumText
      type={words ? "row-title" : "title-section"}
      text={
        words
          ? type.rowTitle
          : { ...type.rowTitle, fontSize: 24, lineHeight: 32 }
      }
      tabular
      color={colors.textPrimary}
      style={styles.figure}
    >
      {value}
    </HumText>
  );
}

export interface FilterChip {
  key: string;
  /** What a screen reader says: `Crew, All crews`. */
  label: string;
  /** The words drawn, when they are not the label. */
  shown?: string;
  /** It narrows the page. */
  chosen: boolean;
  /** Opens its choices. Without it the chip is plain words, as offline. */
  onPress?: () => void;
}

/** A page's filters: one row that wraps, with what clears them at its end. */
export function FilterChips({
  chips,
  clear,
}: {
  chips: readonly FilterChip[];
  clear?: { label: string; onPress: () => void } | null;
}) {
  const { colors, type } = useShell();
  return (
    <View style={styles.chips}>
      {chips.map(({ key, label, shown = label, chosen, onPress }) =>
        onPress ? (
          <Chip
            key={key}
            label={label}
            shown={shown}
            chosen={chosen}
            menu
            wrap
            onPress={onPress}
          />
        ) : (
          <View
            key={key}
            accessible
            accessibilityRole="text"
            accessibilityLabel={spokenText(label)}
          >
            <HumText
              type="body"
              text={type.rowMeta}
              color={colors.textSecondary}
            >
              {shown}
            </HumText>
          </View>
        ),
      )}
      {clear ? (
        <TextAction label={clear.label} onPress={clear.onPress} />
      ) : null}
    </View>
  );
}

/** What narrows a page, on the page itself. A tap takes it off. */
export function RemoveChip({
  name,
  onRemove,
}: {
  name: string;
  onRemove: () => void;
}) {
  return (
    <Chip
      label={removeText(name)}
      shown={name}
      icon="close"
      chosen
      wrap
      onPress={onRemove}
    />
  );
}

/** A section with nothing to show: its sentence, and one action at most. */
export function NothingRow({
  text,
  action,
}: {
  text: string;
  action?: { label: string; onPress: () => void };
}) {
  const { colors, type } = useShell();
  return (
    <View style={styles.nothing}>
      <HumText type="body-large" text={type.fact} color={colors.textSecondary}>
        {text}
      </HumText>
      {action ? (
        <SecondaryAction label={action.label} onPress={action.onPress} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  figure: { flexShrink: 1, maxWidth: "100%" },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  nothing: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
});
