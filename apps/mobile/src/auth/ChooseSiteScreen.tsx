import { radius, spacing } from "@hum/tokens";
import { Fragment, useContext } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Screen } from "../shell/frame";
import { Icon } from "../shell/icons";
import { LocalList } from "../shell/LocalList";
import { largeTextScale } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { TextScaleOverride } from "../shell/textScale.ts";
import { codeTile, HumText, Press, useShell } from "../shell/ui";
import { type SiteChoice, siteChoices } from "./choose-site.ts";
import { chooseSite } from "./copy.ts";
import { look } from "./look.ts";
import type { Profile } from "./profile.ts";
import { TextButton, useBackground } from "./ui";

export function ChooseSiteScreen({
  profile,
  onChoose,
  onSignOut,
}: {
  profile: Profile;
  onChoose: (siteCode: string) => void;
  onSignOut: () => void;
}) {
  const { colors, platform, scheme } = useShell();
  const background = useBackground();
  const size = look[platform];
  const ios = platform === "ios";
  const choices = siteChoices(profile);
  const titleScale = Math.min(
    useContext(TextScaleOverride) ?? 1,
    largeTextScale,
  );
  return (
    <Screen style={[styles.fill, { backgroundColor: background }]}>
      <PinnedBarScope
        bar={
          <PinnedActionBar background={background} style={styles.footer}>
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
            <View
              style={[styles.titleBlock, { marginBottom: size.afterTitle }]}
            >
              <HumText
                type="large-title"
                color={colors.textPrimary}
                accessibilityRole="header"
                maxScale={largeTextScale}
                style={{
                  fontSize: size.title * titleScale,
                  lineHeight: size.titleLine * titleScale,
                  fontWeight: size.titleWeight,
                }}
              >
                {chooseSite.title}
              </HumText>
              <HumText
                type={ios ? "body" : "body-large"}
                color={colors.textSecondary}
              >
                {chooseSite.help(
                  choices.length,
                  profile.view.organisation.name,
                )}
              </HumText>
            </View>
            <LocalList
              rows={choices}
              name={chooseSite.title}
              text={(row) => [row.name, row.code, row.role].join(" ")}
            >
              {(visible) => (
                <View
                  style={[
                    styles.group,
                    {
                      marginHorizontal: ios ? 0 : -spacing.sm,
                      backgroundColor: colors.surface,
                      borderColor:
                        ios && scheme === "light"
                          ? "transparent"
                          : colors.hairline,
                      borderWidth: ios ? StyleSheet.hairlineWidth : 1,
                    },
                  ]}
                >
                  {visible.map((choice, i) => (
                    <Fragment key={choice.code}>
                      {i > 0 ? (
                        <View
                          style={[
                            styles.divider,
                            { backgroundColor: colors.hairline },
                            ios ? styles.dividerInset : null,
                          ]}
                        />
                      ) : null}
                      <Row
                        choice={choice}
                        onPress={() => onChoose(choice.code)}
                      />
                    </Fragment>
                  ))}
                </View>
              )}
            </LocalList>
          </ScrollView>
        )}
      </PinnedBarScope>
    </Screen>
  );
}

function Row({ choice, onPress }: { choice: SiteChoice; onPress: () => void }) {
  const { colors, platform, scheme } = useShell();
  const ios = platform === "ios";
  const tile = codeTile(colors, scheme, choice.lastOpened);
  const meta = choice.lastOpened
    ? `${choice.role} · ${chooseSite.lastOpened}`
    : choice.role;
  return (
    <Press
      label={`${choice.name}, ${choice.code}, ${meta}`}
      onPress={onPress}
      style={[
        styles.row,
        {
          minHeight: ios ? 60 : 72,
          paddingLeft: ios ? spacing.lg : spacing.xl,
          backgroundColor:
            !ios && choice.lastOpened ? colors.surfaceSubtle : undefined,
        },
      ]}
    >
      <View style={[styles.tile, tile.style]}>
        <HumText type="body" mono color={tile.fg} style={styles.strong}>
          {choice.code}
        </HumText>
      </View>
      <View style={styles.text}>
        <HumText
          type="body-large"
          color={colors.textPrimary}
          lines={{ normal: 2, large: "wrap" }}
          style={choice.lastOpened && styles.strong}
        >
          {choice.name}
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
          {meta}
        </HumText>
      </View>
      {ios ? (
        <Icon name="chevron-right" size={16} color={colors.textMuted} />
      ) : null}
    </Press>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  centre: { textAlign: "center" },
  strong: { fontWeight: "600" },
  scroll: { paddingBottom: spacing["2xl"] },
  titleBlock: { gap: spacing.sm },
  group: { borderRadius: radius.sheet, overflow: "hidden" },
  divider: { height: StyleSheet.hairlineWidth },
  dividerInset: { marginLeft: spacing.lg },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
    paddingRight: spacing.lg,
    paddingVertical: spacing.md,
  },
  tile: {
    minWidth: 40,
    minHeight: 32,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  text: { flex: 1, flexShrink: 1, gap: 2 },
  footer: { alignItems: "center", gap: spacing.md },
});
