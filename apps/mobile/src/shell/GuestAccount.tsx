import { currentSite, dayWithYear, type Session } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { PrimaryButton } from "../auth/ui";
import { guestAccount } from "./copy.ts";
import { HumText, useShell } from "./ui";

/**
 * A guest's own account (#176): their name, the Guest badge, their site and
 * when their access ends. Nothing about anyone else, and no other site.
 */
export function GuestAccount({
  session,
  onSignOut,
}: {
  session: Session & { guest: { ends_on: string } };
  onSignOut: () => void;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.stack}>
      {/* A section under the tab's own title (#821): one display title per screen. */}
      <HumText
        type="title-section"
        color={colors.textPrimary}
        accessibilityRole="header"
      >
        {guestAccount.title}
      </HumText>
      <View style={styles.row}>
        <HumText type="row-title" color={colors.textPrimary}>
          {session.person.name}
        </HumText>
        {/* A badge keeps its one word on its line at every size. */}
        <View style={[styles.badge, { borderColor: colors.hairline }]}>
          <HumText
            type="pill"
            color={colors.textSecondary}
            lines={{ normal: 1, large: 1 }}
          >
            {guestAccount.badge}
          </HumText>
        </View>
      </View>
      <HumText type="body" color={colors.textSecondary}>
        {guestAccount.site(currentSite(session).name)}
      </HumText>
      <HumText type="body" color={colors.textPrimary}>
        {guestAccount.endsOn(dayWithYear(session.guest.ends_on))}
      </HumText>
      <HumText type="body" color={colors.textSecondary}>
        {guestAccount.boundary}
      </HumText>
      <PrimaryButton
        label={guestAccount.signOut}
        tone="secondary"
        gloved
        onPress={onSignOut}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.md },
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  badge: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
  },
});
