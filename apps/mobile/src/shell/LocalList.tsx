import { t } from "@hum/i18n/mobile";
import { spacing } from "@hum/tokens";
import { type ReactNode, useState } from "react";
import { View } from "react-native";
import { Field } from "../auth/ui";
import { filterOptions } from "./filter-options.ts";
import { HumText, useShell } from "./ui";

export function LocalList<T>({
  rows,
  name,
  text,
  children,
}: {
  rows: readonly T[];
  name: string;
  text: (row: T) => string;
  children: (visible: readonly T[]) => ReactNode;
}) {
  const { colors } = useShell();
  const [query, setQuery] = useState("");
  if (rows.length <= 7 && !query) return children(rows);
  const visible = filterOptions(rows, query, text);
  return (
    <>
      <View style={{ paddingVertical: spacing.sm, gap: spacing.sm }}>
        <Field
          label={t("mobile.option.search", { title: name })}
          returnKeyType="search"
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {query.trim() ? (
          <HumText
            accessibilityLiveRegion="polite"
            type="meta"
            color={colors.textSecondary}
            style={{ fontVariant: ["tabular-nums"] }}
          >
            {visible.length
              ? `${visible.length} / ${rows.length}`
              : t("mobile.option.empty")}
          </HumText>
        ) : null}
      </View>
      {visible.length ? children(visible) : null}
    </>
  );
}
