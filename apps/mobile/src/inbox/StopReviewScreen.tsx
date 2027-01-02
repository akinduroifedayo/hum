import { t } from "@hum/i18n/mobile";
import { iconSize, spacing } from "@hum/tokens";
import { useContext } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { OptionSheet, Section } from "../asset-types/ui";
import { Icon } from "../shell/icons";
import { largeTextScale, screenMargin } from "../shell/layout.ts";
import {
  BarInPlaceOfTabs,
  PinnedActionBar,
  PinnedBarScope,
} from "../shell/pinned-bar";
import { HumText, LargeTitle, useShell } from "../shell/ui";
import { ListRow, Panel, PanelRow } from "../work-orders/blocks";
import { inboxCopy as copy } from "./copy.ts";
import { ItemButton } from "./ItemButton";
import type { StopLine, StopReview } from "./stop-review.ts";

export function StopRow({
  title,
  subtitle,
  onPress,
}: {
  title: string;
  subtitle: string;
  onPress?: (() => void) | undefined;
}) {
  const { colors, type, fontScale, platform } = useShell();
  return (
    <ListRow
      title={title}
      titleLines="wrap"
      leading={
        fontScale < largeTextScale ? (
          <View
            style={[styles.tile, { backgroundColor: colors.surfaceElevated }]}
          >
            <Icon
              name="assets-tile"
              size={iconSize.prominent}
              color={colors.textSecondary}
            />
          </View>
        ) : null
      }
      label={[title, subtitle].filter(Boolean).join(", ")}
      state={
        platform === "android" && onPress ? (
          <Icon
            name="chevron-right"
            size={iconSize.compact}
            color={colors.textMuted}
          />
        ) : null
      }
      under={
        subtitle ? (
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {subtitle}
          </HumText>
        ) : null
      }
      {...(onPress && { onPress })}
    />
  );
}

function Values({
  title,
  rows,
  foot,
}: {
  title: string;
  rows: StopLine[];
  foot?: string | undefined;
}) {
  const { colors, type, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  if (!rows.length) return null;
  return (
    <Section flush title={title} {...(foot && { foot })}>
      {rows.map((row) => (
        <PanelRow key={row.label} style={large ? styles.stacked : styles.pair}>
          <HumText
            type="body"
            text={type.fact}
            color={colors.textSecondary}
            style={large ? undefined : styles.label}
          >
            {row.label}
          </HumText>
          <HumText
            type="body-large"
            text={type.fact}
            color={row.muted ? colors.textSecondary : colors.textPrimary}
            style={large ? undefined : styles.flex}
          >
            {row.value}
          </HumText>
        </PanelRow>
      ))}
    </Section>
  );
}

export function StopReviewScreen({
  review,
  open,
  discard,
  closeMenu,
}: {
  review: StopReview;
  open: () => void;
  discard: () => void;
  closeMenu?: (() => void) | undefined;
}) {
  const { colors, type, fontScale } = useShell();
  const onBarHeight = useContext(BarInPlaceOfTabs);
  const { record, subtitle, canOpen } = review;
  const large = fontScale >= largeTextScale;
  const openLabel = t("mobile.stopReview.open");
  const drop = <ItemButton label={copy.discard} onPress={discard} />;
  const go = canOpen ? (
    <ItemButton label={openLabel} tone="primary" onPress={open} />
  ) : null;
  const bar = (
    <PinnedActionBar>
      <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
        {t("mobile.stopReview.discard")}
      </HumText>
      {go && !large ? (
        <View style={styles.buttons}>
          <View style={styles.flex}>{drop}</View>
          <View style={styles.flex}>{go}</View>
        </View>
      ) : (
        <>
          {go}
          {drop}
        </>
      )}
    </PinnedActionBar>
  );
  return (
    <PinnedBarScope bar={bar} onBarHeight={onBarHeight}>
      {(clearance) => (
        <ScrollView
          contentContainerStyle={[
            styles.page,
            { paddingBottom: (clearance ?? 0) + spacing.lg },
          ]}
        >
          <LargeTitle text={review.title} kind="record" />
          <View style={styles.status}>
            <Icon
              name="warning"
              size={iconSize.compact}
              color={colors.redlineText}
            />
            <HumText
              type="body"
              text={type.rowTitle}
              color={colors.redlineText}
              style={styles.flex}
            >
              {copy.notApplied}
            </HumText>
          </View>
          <HumText type="body-large" color={colors.textPrimary}>
            {review.why}
          </HumText>
          {record ? (
            <Panel>
              <StopRow
                title={record.name}
                subtitle={[record.code, subtitle].filter(Boolean).join(" · ")}
                onPress={canOpen ? open : undefined}
              />
            </Panel>
          ) : null}
          <Values
            title={copy.whatYouEntered}
            rows={review.entered}
            foot={review.left}
          />
          <Values title={copy.alreadyInHum} rows={review.different} />
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {copy.notAppliedFooter}
          </HumText>
          {closeMenu ? (
            <OptionSheet
              title={review.title}
              options={[
                ...(canOpen ? [{ id: "open", label: openLabel }] : []),
                { id: "discard", label: copy.discard },
              ]}
              onPick={(id) => {
                closeMenu();
                if (id === "discard") discard();
                else if (canOpen) open();
              }}
              onClose={closeMenu}
            />
          ) : null}
        </ScrollView>
      )}
    </PinnedBarScope>
  );
}

const styles = StyleSheet.create({
  page: {
    paddingHorizontal: screenMargin,
    paddingTop: spacing.md,
    gap: spacing.lg,
  },
  flex: { flex: 1 },
  label: { width: "40%" },
  status: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  pair: { alignItems: "flex-start" },
  stacked: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: spacing.unit,
  },
  buttons: { flexDirection: "row", gap: spacing.sm },
  tile: { padding: spacing.sm, borderRadius: spacing.sm },
});
