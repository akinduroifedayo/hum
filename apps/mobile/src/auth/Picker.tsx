import { radius, spacing } from "@hum/tokens";
import { useMemo, useState } from "react";
import { FlatList, Modal, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { sheet } from "../shell/copy.ts";
import { Icon } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, ShellProvider, useShell } from "../shell/ui";
import { firstRun } from "./copy.ts";

export interface PickerProps {
  visible: boolean;
  title: string;
  options: readonly string[];
  selected: string;
  /** The words shown for an option, such as `Central Time (Chicago)`. */
  labelOf: (option: string) => string;
  onPick: (option: string) => void;
  onClose: () => void;
}

/** A searchable list for time zone and currency, full-screen on both platforms. */
export function Picker(props: PickerProps) {
  const { platform } = useShell();
  return (
    <Modal
      visible={props.visible}
      animationType="slide"
      presentationStyle={platform === "ios" ? "pageSheet" : "fullScreen"}
      onRequestClose={props.onClose}
    >
      <ShellProvider platform={platform}>
        <Body {...props} />
      </ShellProvider>
    </Modal>
  );
}

function Body({
  title,
  options,
  selected,
  labelOf,
  onPick,
  onClose,
}: PickerProps) {
  const { colors, platform } = useShell();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState("");
  const labelled = useMemo(
    () => options.map((value) => ({ value, label: labelOf(value) })),
    [options, labelOf],
  );
  const q = query.trim().toLowerCase();
  const found = labelled.filter(
    (o) =>
      o.value.toLowerCase().includes(q) || o.label.toLowerCase().includes(q),
  );
  const typed = query.trim();
  const rows =
    typed && !options.some((o) => o.toLowerCase() === typed.toLowerCase())
      ? [{ value: typed, label: firstRun.use(typed) }]
      : [];
  const data = [...rows, ...found];
  return (
    <View
      style={[
        styles.fill,
        {
          backgroundColor: colors.canvas,
          paddingTop: platform === "ios" ? spacing.md : insets.top,
        },
      ]}
    >
      <View style={styles.bar}>
        <HumText
          type="title-section"
          color={colors.textPrimary}
          accessibilityRole="header"
          style={styles.fill}
        >
          {title}
        </HumText>
        <Press
          label={sheet.close}
          onPress={onClose}
          style={[styles.close, { minWidth: touchTarget[platform].size }]}
        >
          <Icon name="close" color={colors.textPrimary} />
        </Press>
      </View>
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder={firstRun.find(title)}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={firstRun.find(title)}
        autoCorrect={false}
        autoCapitalize="none"
        selectionColor={colors.focus}
        style={[
          styles.search,
          {
            color: colors.textPrimary,
            backgroundColor: colors.surface,
            borderColor: colors.hairlineStrong,
            minHeight: touchTarget[platform].size,
          },
        ]}
      />
      <FlatList
        accessibilityRole={platform === "android" ? "radiogroup" : undefined}
        accessibilityLabel={title}
        data={data}
        keyExtractor={(row, i) => `${i}-${row.value}`}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: insets.bottom + spacing.lg }}
        renderItem={({ item }) => {
          const current = item.value === selected;
          return (
            <Press
              label={item.label}
              role={platform === "android" ? "radio" : "button"}
              state={
                platform === "android"
                  ? { checked: current }
                  : { selected: current }
              }
              onPress={() => onPick(item.value)}
              style={[
                styles.row,
                {
                  minHeight: touchTarget[platform].size + 8,
                  borderBottomColor: colors.hairline,
                },
              ]}
            >
              <HumText
                type="body-large"
                color={colors.textPrimary}
                style={styles.fill}
              >
                {item.label}
              </HumText>
              {current ? (
                <Icon name="check" size={20} color={colors.focus} />
              ) : null}
            </Press>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  close: { alignItems: "center", justifyContent: "center", minHeight: 44 },
  search: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.md,
    fontSize: 17,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
