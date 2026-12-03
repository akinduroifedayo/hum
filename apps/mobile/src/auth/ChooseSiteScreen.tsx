import { radius, spacing } from "@hum/tokens";
import { Fragment, useContext } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { TextScaleOverride } from "../shell/textScale.ts";
import { HumText, inverse, Press, useShell } from "../shell/ui";
import { type SiteChoice, siteChoices } from "./choose-site.ts";
import { chooseSite } from "./copy.ts";
import { look } from "./look.ts";
import type { Profile } from "./profile.ts";
import { TextButton, useBackground } from "./ui";

/**
 * After sign-in, for a person with more than one site (49-24 iOS, 49-31
 * Android). Tapping a row opens that site; there is no primary button.
 */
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
  const insets = useSafeAreaInsets();
  const background = useBackground();
  const size = look[platform];
  const ios = platform === "ios";
  const choices = siteChoices(profile);
  const titleScale = Math.min(
    useContext(TextScaleOverride) ?? 1,
    largeTextScale,
  );
  return (
    <View style={[styles.fill, { backgroundColor: background }]}>
      <ScrollView
        style={styles.fill}
        contentContainerStyle={[
          styles.scroll,
          {
            paddingTop: insets.top + size.headerTop,
            paddingHorizontal: size.margin,
          },
        ]}
      >
        <View style={[styles.titleBlock, { marginBottom: size.afterTitle }]}>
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
            {chooseSite.help(choices.length, profile.view.organisation.name)}
          </HumText>
        </View>
        <View
          style={[
            styles.group,
            {
              marginHorizontal: ios ? 0 : -spacing.sm,
              backgroundColor: colors.surface,
              borderColor:
                ios && scheme === "light" ? "transparent" : colors.hairline,
              borderWidth: ios ? StyleSheet.hairlineWidth : 1,
            },
          ]}
        >
          {choices.map((choice, i) => (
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
              <Row choice={choice} onPress={() => onChoose(choice.code)} />
            </Fragment>
          ))}
        </View>
      </ScrollView>
      <View
        style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}
      >
        <HumText type="body" color={colors.textMuted} style={styles.centre}>
          {chooseSite.signedInAs(profile.view.person.email)}
        </HumText>
        <TextButton label={chooseSite.signOut} onPress={onSignOut} />
      </View>
    </View>
  );
}

function Row({ choice, onPress }: { choice: SiteChoice; onPress: () => void }) {
  const { colors, platform, scheme, fontScale } = useShell();
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const tile = choice.lastOpened
    ? inverse(colors, scheme)
    : {
        bg: scheme === "dark" ? colors.surfaceElevated : colors.surfaceSubtle,
        fg: colors.textPrimary,
      };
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
      <View style={[styles.tile, { backgroundColor: tile.bg }]}>
        <HumText type="body" mono color={tile.fg} style={styles.strong}>
          {choice.code}
        </HumText>
      </View>
      <View style={styles.text}>
        <HumText
          type="body-large"
          color={colors.textPrimary}
          numberOfLines={large ? undefined : 2}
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
  footer: { alignItems: "center", gap: spacing.md, paddingTop: spacing.md },
});
