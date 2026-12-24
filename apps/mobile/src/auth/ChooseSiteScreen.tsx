import { spacing } from "@hum/tokens";
import { ScrollView, StyleSheet } from "react-native";
import { Screen } from "../shell/frame";
import { LocalList } from "../shell/LocalList";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, RecordTag, useShell } from "../shell/ui";
import { ListRow, Panel } from "../work-orders/blocks";
import { type SiteChoice, siteChoices } from "./choose-site.ts";
import { chooseSite } from "./copy.ts";
import { look } from "./look.ts";
import type { Profile } from "./profile.ts";
import { AuthTitle, TextButton, useBackground } from "./ui";

export function ChooseSiteScreen({
  profile,
  onChoose,
  onSignOut,
}: {
  profile: Profile;
  onChoose: (siteCode: string) => void;
  onSignOut: () => void;
}) {
  const { colors, platform } = useShell();
  const background = useBackground();
  const size = look[platform];
  const choices = siteChoices(profile);
  return (
    <Screen style={[styles.fill, { backgroundColor: background }]}>
      <PinnedBarScope
        bar={
          <PinnedActionBar style={styles.footer}>
            <HumText type="body" color={colors.textMuted} style={styles.centre}>
              {chooseSite.signedInAs(profile.view.person.email)}
            </HumText>
            <TextButton label={chooseSite.signOut} onPress={onSignOut} />
          </PinnedActionBar>
        }
      >
        {(clearance) => (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            style={styles.fill}
            contentContainerStyle={[
              styles.scroll,
              {
                paddingTop: size.headerTop,
                paddingHorizontal: size.margin,
              },
              clearance === null ? null : { paddingBottom: clearance },
            ]}
          >
            <AuthTitle
              title={chooseSite.title}
              help={chooseSite.help(
                choices.length,
                profile.view.organisation.name,
              )}
            />
            <LocalList
              rows={choices}
              name={chooseSite.title}
              text={(row) => [row.name, row.code, row.role].join(" ")}
            >
              {(visible) => (
                <Panel>
                  {visible.map((choice) => (
                    <Row
                      key={choice.code}
                      choice={choice}
                      onPress={() => onChoose(choice.code)}
                    />
                  ))}
                </Panel>
              )}
            </LocalList>
          </ScrollView>
        )}
      </PinnedBarScope>
    </Screen>
  );
}

function Row({ choice, onPress }: { choice: SiteChoice; onPress: () => void }) {
  const { colors, type } = useShell();
  const meta = choice.lastOpened
    ? `${choice.role} · ${chooseSite.lastOpened}`
    : choice.role;
  return (
    <ListRow
      leading={<RecordTag code={choice.code} />}
      title={choice.name}
      titleLines={2}
      under={
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {meta}
        </HumText>
      }
      label={`${choice.name}, ${choice.code}, ${meta}`}
      onPress={onPress}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  centre: { textAlign: "center" },
  scroll: { paddingBottom: spacing["2xl"] },
  footer: { alignItems: "center", gap: spacing.md },
});
