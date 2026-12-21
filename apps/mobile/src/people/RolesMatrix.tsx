import {
  grant,
  permissionGroups,
  permissions,
  type Role,
  roleMatrixQualifier,
  roleName,
  roles,
  spokenText,
  roleMatrixCopy as words,
} from "@hum/session";
import { iconSize, radius, spacing } from "@hum/tokens";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { segmentedLook } from "../primitives.ts";
import { Icon } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";

import { peopleScreen } from "./copy.ts";

export function RolesMatrix({ query }: { query: string }) {
  const groups = permissionGroups(query);
  const { colors, platform, scheme } = useShell();
  const { minHeight } = segmentedLook(colors, scheme, platform);
  const [role, setRole] = useState<Role>(roles[0]);

  return (
    <View style={styles.section}>
      <HumText
        type="title-section"
        color={colors.textPrimary}
        accessibilityRole="header"
      >
        {words.title}
      </HumText>
      <HumText type="body" color={colors.textSecondary}>
        {words.description}
      </HumText>
      <ScrollView
        horizontal
        accessibilityRole="radiogroup"
        accessibilityLabel={spokenText(words.roles)}
        contentContainerStyle={styles.choices}
      >
        {roles.map((choice) => {
          const selected = role === choice;
          return (
            <Press
              key={choice}
              label={choice}
              role="radio"
              state={{ checked: selected }}
              onPress={() => setRole(choice)}
              style={[
                styles.choice,
                {
                  minHeight,
                  // Neutral selection, as the filter chips.
                  borderColor: selected
                    ? colors.textPrimary
                    : colors.hairlineStrong,
                  borderWidth: selected ? 1.5 : StyleSheet.hairlineWidth,
                  backgroundColor: selected
                    ? scheme === "dark"
                      ? colors.surfaceElevated
                      : colors.surfaceSubtle
                    : colors.surface,
                },
              ]}
            >
              <HumText type="body" color={colors.textPrimary}>
                {choice}
              </HumText>
            </Press>
          );
        })}
      </ScrollView>
      {groups.length === 0 && (
        <HumText
          type="body"
          color={colors.textSecondary}
          accessibilityLiveRegion="polite"
        >
          {peopleScreen.noPermission(query)}
        </HumText>
      )}
      {groups.map(({ name, actions }) => (
        <View key={name} style={styles.group}>
          <HumText
            type="meta"
            color={colors.textMuted}
            accessibilityRole="header"
          >
            {name}
          </HumText>
          {actions.map((action) => {
            const text = permissions[action].specLabel;
            const qualifier = roleMatrixQualifier(action);
            const value = grant(role, action);
            const answer =
              value === "own"
                ? words.own
                : value
                  ? words.allowed
                  : words.denied;
            return (
              <View
                key={action}
                accessible
                accessibilityLabel={spokenText(
                  `${roleName(role)}. ${[text, qualifier, answer].filter(Boolean).join(". ")}`,
                )}
                style={[styles.row, { borderBottomColor: colors.hairline }]}
              >
                <View style={styles.action}>
                  <HumText type="body" color={colors.textPrimary}>
                    {text}
                  </HumText>
                  {qualifier ? (
                    <HumText type="meta" color={colors.textMuted}>
                      {qualifier}
                    </HumText>
                  ) : null}
                </View>
                {value === "own" ? (
                  <HumText
                    type="meta"
                    color={colors.textMuted}
                    style={styles.value}
                  >
                    {words.own}
                  </HumText>
                ) : value ? (
                  <Icon
                    name="check"
                    size={iconSize.small}
                    color={colors.clear}
                  />
                ) : (
                  <View
                    style={[styles.dash, { backgroundColor: colors.textMuted }]}
                  />
                )}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  choices: { gap: spacing.sm, paddingVertical: spacing.unit },
  choice: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  group: { paddingTop: spacing.md },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: spacing.sm,
  },
  action: { flex: 1 },
  value: { maxWidth: "32%", textAlign: "right" },
  dash: { width: spacing.sm, height: 1.8, borderRadius: 1 },
});
