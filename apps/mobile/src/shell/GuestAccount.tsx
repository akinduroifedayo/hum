import { currentSite, dayWithYear, type Session } from "@hum/session";
import { spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { Section, Tag } from "../asset-types/ui";
import { PrimaryButton } from "../auth/ui";
import { PanelRow } from "../work-orders/blocks";
import { guestAccount } from "./copy.ts";
import { HumText, useShell } from "./ui";

/**
 * A guest's own account (#176): their name, that they are a guest, their site
 * and when their access ends. Nothing about anyone else, and no other site.
 */
export function GuestAccount({
  session,
  onSignOut,
}: {
  session: Session & { guest: { ends_on: string } };
  onSignOut: () => void;
}) {
  const { colors, type } = useShell();
  const fact = (words: string) => (
    <PanelRow>
      <HumText
        type="body-large"
        text={type.fact}
        color={colors.textPrimary}
        style={styles.fact}
      >
        {words}
      </HumText>
    </PanelRow>
  );
  return (
    <View style={styles.stack}>
      <View style={styles.account}>
        <Section flush title={guestAccount.title}>
          <PanelRow style={styles.name}>
            <HumText
              type="body-large"
              text={type.rowTitle}
              color={colors.textPrimary}
            >
              {session.person.name}
            </HumText>
            <Tag label={guestAccount.badge} />
          </PanelRow>
          {fact(guestAccount.site(currentSite(session).name))}
          {fact(guestAccount.endsOn(dayWithYear(session.guest.ends_on)))}
        </Section>
        <HumText type="body" color={colors.textSecondary}>
          {guestAccount.boundary}
        </HumText>
      </View>
      <PrimaryButton
        label={guestAccount.signOut}
        tone="secondary"
        onPress={onSignOut}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.xl },
  account: { gap: spacing.sm },
  name: { flexWrap: "wrap", columnGap: spacing.sm, rowGap: 2 },
  fact: { flex: 1 },
});
