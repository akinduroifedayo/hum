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
import { iconSize, spacing } from "@hum/tokens";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { InfoRow, Section } from "../asset-types/ui";
import { Chip } from "../audit/ui";
import { Icon } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import { peopleScreen } from "./copy.ts";

export function RolesMatrix({ query }: { query: string }) {
  const groups = permissionGroups(query);
  const { colors } = useShell();
  const [role, setRole] = useState<Role>(roles[0]);

  return (
    <View style={styles.page}>
      <View style={styles.head}>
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
          {roles.map((choice) => (
            <Chip
              key={choice}
              label={choice}
              radio
              chosen={role === choice}
              onPress={() => setRole(choice)}
            />
          ))}
        </ScrollView>
      </View>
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
        <Section key={name} title={name} flush>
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
              <InfoRow
                key={action}
                plain
                label={text}
                detail={qualifier ?? undefined}
                value={value === "own" ? words.own : undefined}
                trailing={
                  value === "own" ? undefined : value ? (
                    <Icon
                      name="check"
                      size={iconSize.small}
                      color={colors.clear}
                    />
                  ) : (
                    <View
                      style={[
                        styles.dash,
                        { backgroundColor: colors.textMuted },
                      ]}
                    />
                  )
                }
                spoken={`${roleName(role)}. ${[text, qualifier, answer].filter(Boolean).join(". ")}`}
              />
            );
          })}
        </Section>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: spacing.lg },
  head: { gap: spacing.sm },
  choices: { gap: spacing.sm, paddingVertical: spacing.unit },
  dash: { width: spacing.sm, height: 1.8, borderRadius: 1 },
});
