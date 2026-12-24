import type { PersonWithLink } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Tag } from "../asset-types/ui";
import { TextButton } from "../auth/ui";
import { ActionButton } from "../shell/action-button";
import { PinnedBarScope } from "../shell/pinned-bar";
import { HumText, useShell } from "../shell/ui";
import { BarButton, BarIcon, ScreenBar } from "../sites/ui";
import { linkStep, personScreen } from "./copy.ts";
import { firstName, linkStepOf, linkUrl, placeLine } from "./model.ts";
import { Avatar, PinnedPrimary, shareLink } from "./ui";

/**
 * The link to send after adding a person (an invite), restoring their
 * access or making a new link on their page (a reset or invite): shown once,
 * shared through the system share sheet. With the site's mail on (#413) Hum
 * is emailing it: Done on top, sharing second, stacked full width.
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
  via: "added" | "restored" | "link";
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
  const step = linkStepOf(link, result.emailing, first);
  const mailOn = step.primary === "done";
  const url = linkUrl(server, link);
  const share = () =>
    shareLink(url, linkStep.shareTitle(organisation)).then(setShared);
  const addAnother =
    via === "added" && onAddAnother ? (
      <TextButton
        align="stretch"
        label={linkStep.addAnother}
        onPress={onAddAnother}
      />
    ) : null;
  const background = colors.canvas;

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
          ios && !mailOn ? (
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
          mailOn ? (
            <PinnedPrimary
              label={linkStep.done}
              onPress={onDone}
              below={
                <>
                  {/* DESIGN.md L470, L523: the label stays Copy and never swaps; the Share sheet confirms. */}
                  <ActionButton
                    tone="secondary"
                    label={step.share}
                    icon="share"
                    onPress={share}
                  />
                  {addAnother}
                </>
              }
            />
          ) : (
            <PinnedPrimary
              label={shared ? linkStep.shared : step.share}
              icon={shared ? "check" : "share"}
              onPress={share}
              below={addAnother}
            />
          )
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
              />
              <HumText
                type="title-page"
                color={colors.textPrimary}
                accessibilityRole="header"
                style={[styles.centre, ios ? styles.strong : styles.regular]}
              >
                {via === "added"
                  ? linkStep.added(person.name)
                  : via === "restored"
                    ? linkStep.restored(person.name)
                    : person.name}
              </HumText>
              <HumText
                type="body"
                color={colors.textSecondary}
                style={styles.centre}
              >
                {placeLine(person)}
              </HumText>
              {person.access === "invited" && link.kind === "invite" ? (
                <Tag label={linkStep.invited} />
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
              {step.card ? (
                <HumText
                  type="body-large"
                  color={colors.textPrimary}
                  style={styles.strong}
                >
                  {step.card}
                </HumText>
              ) : null}
              <HumText
                type="body"
                color={mailOn ? colors.textPrimary : colors.textSecondary}
              >
                {step.emailing ?? step.body}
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
                {step.help}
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
