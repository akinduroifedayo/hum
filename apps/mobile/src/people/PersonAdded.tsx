import type { PersonWithLink } from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Tag } from "../asset-types/ui";
import { TextButton } from "../auth/ui";
import { ActionButton } from "../shell/action-button";
import { recordTextMaxScale, screenMargin } from "../shell/layout.ts";
import { PinnedBarScope } from "../shell/pinned-bar";
import { HumText, useShell } from "../shell/ui";
import { BarButton, BarIcon, ScreenBar } from "../sites/ui";
import { Panel } from "../work-orders/blocks";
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
  const { colors, platform, type } = useShell();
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
              link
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
                text={type.recordTitle}
                color={colors.textPrimary}
                accessibilityRole="header"
                maxScale={recordTextMaxScale}
                style={styles.centre}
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
                <Tag icon="person-plus" label={linkStep.invited} />
              ) : null}
            </View>
            <View style={styles.section}>
              <Panel kind="lead">
                {step.card ? (
                  <HumText
                    type="body-large"
                    text={type.rowTitle}
                    color={colors.textPrimary}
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
                <HumText type="body" mono selectable color={colors.textPrimary}>
                  {url}
                </HumText>
              </Panel>
              <HumText type="body" color={colors.textSecondary}>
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
  body: { gap: spacing["2xl"], padding: screenMargin },
  hero: { alignItems: "center", gap: spacing.sm, paddingTop: spacing.lg },
  section: { gap: spacing.sm },
});
