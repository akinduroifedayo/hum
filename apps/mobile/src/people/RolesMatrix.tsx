import {
  grant,
  permissions,
  roleMatrixGroups,
  roleMatrixQualifier,
  roles,
  roleMatrixCopy as words,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { ScrollView, StyleSheet, View } from "react-native";
import { HumText, useShell } from "../shell/ui";

export function RolesMatrix() {
  const { colors, fontScale } = useShell();
  const label = { width: 216 * Math.max(1, fontScale) };
  const cell = { width: 92 * Math.max(1, fontScale) };
  const line = { borderBottomColor: colors.hairline };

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
      <ScrollView horizontal accessibilityLabel={words.roles}>
        <View>
          <View style={[styles.row, line]}>
            <HumText type="meta" color={colors.textMuted} style={label}>
              {words.action}
            </HumText>
            {roles.map((role) => (
              <HumText
                type="meta"
                color={colors.textPrimary}
                style={[cell, styles.cell]}
                key={role}
              >
                {role}
              </HumText>
            ))}
          </View>
          {roleMatrixGroups.map(({ name, actions }) => (
            <View key={name}>
              <HumText
                type="meta"
                color={colors.textMuted}
                accessibilityRole="header"
                style={styles.group}
              >
                {name}
              </HumText>
              {actions.map((action) => {
                const text = permissions[action].specLabel;
                const qualifier = roleMatrixQualifier(action);
                return (
                  <View key={action} style={[styles.row, line]}>
                    <View style={label}>
                      <HumText type="body" color={colors.textPrimary}>
                        {text}
                      </HumText>
                      {qualifier ? (
                        <HumText type="meta" color={colors.textMuted}>
                          {qualifier}
                        </HumText>
                      ) : null}
                    </View>
                    {roles.map((role) => {
                      const value = grant(role, action);
                      const answer =
                        value === "own"
                          ? words.own
                          : value
                            ? words.allowed
                            : words.denied;
                      return (
                        <HumText
                          key={role}
                          type="meta"
                          color={
                            value === true
                              ? colors.textPrimary
                              : colors.textMuted
                          }
                          style={[cell, styles.cell]}
                          accessibilityLabel={`${role}, ${text}. ${answer}`}
                        >
                          {value === "own" ? words.own : value ? "✓" : "—"}
                        </HumText>
                      );
                    })}
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  row: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: spacing.sm,
  },
  cell: { textAlign: "center", paddingHorizontal: spacing.unit },
  group: { paddingTop: spacing.md },
});
