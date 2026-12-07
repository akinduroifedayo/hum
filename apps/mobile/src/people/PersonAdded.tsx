import type { PersonWithLink } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { PinnedBarScope } from "../shell/pinned-bar";
import { HumText, useShell } from "../shell/ui";
import { BarButton, BarIcon, ScreenBar } from "../sites/ui";
import { linkStep, personScreen } from "./copy.ts";
import { firstName, linkUrl, placeLine } from "./model.ts";
import { Avatar, Badge, PinnedPrimary, QuietButton, shareLink } from "./ui";

/**
 * The link to send after adding a person (an invite) or restoring their
 * access (a reset): shown once, shared through the system share sheet.
 */
export function PersonAdded({
  result,
  via,
  server,
  organisation,
  onAddAnother,
  onDone,
}: {
  result: PersonWithLink;
  via: "added" | "restored";
  server: string;
  organisation: string;
  onAddAnother?: () => void;
  onDone: () => void;
}) {
  const { colors, platform, scheme } = useShell();
  const ios = platform === "ios";
  const [shared, setShared] = useState(false);
  const { person, link } = result;
  const first = firstName(person.name);
  const words = link.kind === "invite" ? linkStep.invite : linkStep.reset;
  const url = linkUrl(server, link);
  const background =
    ios || scheme === "dark" ? colors.canvas : colors.surfaceElevated;

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <ScreenBar
        kind="sheet"
        title={
          ios
            ? null
            : via === "added"
              ? linkStep.addedTitle
              : personScreen.title
        }
        leading={
          ios ? null : (
            <BarIcon label={linkStep.close} icon="close" onPress={onDone} />
          )
        }
        trailing={
          ios ? (
            <BarButton
              label={linkStep.done}
              strong
              align="end"
              onPress={onDone}
            />
          ) : null
        }
      />
      <PinnedBarScope
        bar={
          <PinnedPrimary
            label={shared ? linkStep.shared : words.share}
            icon={shared ? "check" : "share"}
            background={background}
            onPress={() =>
              shareLink(url, linkStep.shareTitle(organisation)).then(setShared)
            }
            below={
              via === "added" && onAddAnother ? (
                <QuietButton
                  label={linkStep.addAnother}
                  onPress={onAddAnother}
                />
              ) : null
            }
          />
        }
      >
        {(clearance) => (
          <ScrollView
            contentContainerStyle={[
              styles.body,
              clearance === null ? null : { paddingBottom: clearance },
            ]}
          >
            <View style={styles.hero}>
              <Avatar
                initials={person.initials}
                access={person.access}
                variant="added"
                onCanvas
              />
              <HumText
                type="title-page"
                color={colors.textPrimary}
                accessibilityRole="header"
                style={[styles.centre, ios ? styles.strong : styles.regular]}
              >
                {via === "added"
                  ? linkStep.added(person.name)
                  : linkStep.restored(person.name)}
              </HumText>
              <HumText
                type="body"
                color={colors.textSecondary}
                style={styles.centre}
              >
                {placeLine(person)}
              </HumText>
              {person.access === "invited" && link.kind === "invite" ? (
                <Badge label={linkStep.invited} />
              ) : null}
            </View>
            <View
              style={[
                styles.card,
                {
                  backgroundColor: colors.surface,
                  borderColor:
                    scheme === "dark" ? colors.hairline : "transparent",
                },
              ]}
            >
              <HumText
                type="body-large"
                color={colors.textPrimary}
                style={styles.strong}
              >
                {words.card(first)}
              </HumText>
              <HumText type="body" color={colors.textSecondary}>
                {words.body(first)}
              </HumText>
              <View
                style={[
                  styles.link,
                  {
                    backgroundColor:
                      scheme === "dark" ? colors.canvas : colors.surfaceSubtle,
                    borderColor: colors.hairline,
                  },
                ]}
              >
                <HumText type="body" mono selectable color={colors.textPrimary}>
                  {url}
                </HumText>
              </View>
              <HumText type="meta" color={colors.textMuted}>
                {words.help}
              </HumText>
            </View>
          </ScrollView>
        )}
      </PinnedBarScope>
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { textAlign: "center" },
  strong: { fontWeight: "600" },
  regular: { fontWeight: "400" },
  body: { gap: spacing["2xl"], padding: spacing.lg },
  hero: { alignItems: "center", gap: spacing.sm, paddingTop: spacing.lg },
  card: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
  },
  link: {
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
