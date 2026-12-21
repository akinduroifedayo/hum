import { spokenText } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useMemo, useState } from "react";
import { FlatList, Modal, StyleSheet, TextInput, View } from "react-native";
import { sheet } from "../shell/copy.ts";
import { useBottomInset, useTopInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, ShellProvider, useShell } from "../shell/ui";
import { firstRun } from "./copy.ts";

export interface PickerProps {
  visible: boolean;
  title: string;
  searchLabel?: string;
  options: readonly string[];
  selected: string;
  /** The words shown for an option, such as `Central Time (Chicago)`. */
  labelOf: (option: string) => string;
  detailOf?: (option: string) => string | undefined;
  /** Offer a typed value for time zones and currencies. Record pickers use known IDs only. */
  allowCustom?: boolean;
  empty?: string;
  onPick: (option: string) => void;
  onClose: () => void;
}

export function Picker(props: PickerProps) {
  const { platform, reduceMotion } = useShell();
  return (
    <Modal
      visible={props.visible}
      animationType={reduceMotion ? "none" : "slide"}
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
  searchLabel = firstRun.find(title),
  options,
  selected,
  labelOf,
  detailOf,
  allowCustom = true,
  empty,
  onPick,
  onClose,
}: PickerProps) {
  const { colors, platform } = useShell();
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
  const [query, setQuery] = useState("");
  const labelled = useMemo(
    () =>
      options.map((value) => {
        const label = labelOf(value);
        const detail = detailOf?.(value);
        return {
          value,
          label,
          detail,
          search: [label, detail].filter(Boolean).join(" ").toLowerCase(),
        };
      }),
    [options, labelOf, detailOf],
  );
  const typed = query.trim();
  const needle = typed.toLowerCase();
  const words = needle.split(/\s+/);
  const found = typed
    ? labelled.filter((row) =>
        allowCustom
          ? row.value.toLowerCase().includes(needle) ||
            row.label.toLowerCase().includes(needle)
          : words.every((word) => row.search.includes(word)),
      )
    : labelled;
  const data =
    allowCustom && typed && !options.some((o) => o.toLowerCase() === needle)
      ? [
          { value: typed, label: firstRun.use(typed), detail: undefined },
          ...found,
        ]
      : found;
  return (
    <View
      style={[
        styles.fill,
        {
          backgroundColor: colors.canvas,
          paddingTop: platform === "ios" ? spacing.md : topInset,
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
        placeholder={searchLabel}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={spokenText(searchLabel)}
        autoCorrect={false}
        spellCheck={allowCustom ? undefined : false}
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
        accessibilityLabel={spokenText(title)}
        data={data}
        keyExtractor={(row, i) =>
          allowCustom ? `${i}-${row.value}` : row.value
        }
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={7}
        ListEmptyComponent={
          empty ? (
            <HumText
              type="body"
              color={colors.textSecondary}
              style={styles.empty}
            >
              {empty}
            </HumText>
          ) : undefined
        }
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: bottomInset + spacing.lg }}
        renderItem={({ item }) => {
          const current = item.value === selected;
          return (
            <Press
              label={item.detail ? `${item.label}, ${item.detail}` : item.label}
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
                  paddingVertical: item.detail ? spacing.sm : 0,
                  borderBottomColor: colors.hairline,
                },
              ]}
            >
              <View style={styles.fill}>
                <HumText type="body-large" color={colors.textPrimary}>
                  {item.label}
                </HumText>
                {item.detail ? (
                  <HumText type="meta" color={colors.textSecondary}>
                    {item.detail}
                  </HumText>
                ) : null}
              </View>
              {current ? (
                <Icon name="check" size={20} color={colors.textPrimary} />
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
  empty: { padding: spacing.lg },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
