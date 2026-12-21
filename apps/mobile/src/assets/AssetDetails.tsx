import { t } from "@hum/i18n/mobile";
import {
  type AssetType,
  assetFieldsOf,
  assetStateLabels,
  criticalityLevel,
  formatAssetValue,
  nameplateFields,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { typesScreen } from "../asset-types/copy.ts";
import {
  CritChip,
  InfoRow,
  SecondaryAction,
  Section,
  Tag,
} from "../asset-types/ui";
import { DocumentsEntry } from "../documents/DocumentsEntry";
import { inboxCopy } from "../inbox/copy.ts";
import { withLabelNote } from "../labels/refused.ts";
import { locations, rowPill } from "../locations/copy.ts";
import { RowPill } from "../locations/LocationRow";
import { type Pill, stateTag } from "../locations/view.ts";
import { Icon } from "../shell/icons";
import { largeTextScale, screenMargin } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { AssetStatePill } from "./AssetStatePill";
import {
  assetRefusal,
  assetCopy as copy,
  criticalityCopy,
  nameplateLabels,
} from "./copy.ts";
import { setsLevelText, sourcesText } from "./criticality.ts";
import { StoppedSignal } from "./DowntimePanel";
import { AssetPicture } from "./picture";
import type { AssetNode } from "./store.ts";

export function assetPill(asset: AssetNode): Pill | null {
  if (asset.sync === "synced") return null;
  return {
    ...stateTag(asset.sync),
    reason:
      asset.sync === "needs_review"
        ? withLabelNote(assetRefusal(asset.refusal), asset.refusal)
        : null,
  };
}

export function AssetRow({
  asset,
  openHere,
  type,
  path,
  childCount,
  hasLateEntry,
  lane,
  onOpen,
}: {
  asset: AssetNode;
  openHere?: number | undefined;
  type?: AssetType;
  lane: boolean;
  path?: string;
  childCount: number;
  hasLateEntry: boolean;
  onOpen: () => void;
}) {
  const { colors, platform } = useShell();
  const pill: Pill | null = hasLateEntry
    ? { label: inboxCopy.lateEntry, tone: "amber", reason: null }
    : assetPill(asset);
  const muted = asset.state !== "in_service";
  const state = assetStateLabels[asset.state];
  const stopped = asset.downtime?.restarted_at === null;
  const children = childCount > 0 ? copy.childCount(childCount) : null;
  const level = criticalityLevel(asset.criticality);
  const crit = level ? typesScreen.crit(level) : typesScreen.notScored;

  return (
    <View
      style={[
        styles.row,
        { paddingHorizontal: platform === "ios" ? spacing.lg : screenMargin },
      ]}
    >
      <AssetPicture
        assetId={asset.id}
        name={asset.name}
        mainPhoto={asset.main_photo}
        type={type ?? null}
        slot="row"
        lane={lane}
        muted={muted}
        openable
      />
      <Press
        label={[
          asset.name,
          asset.code ?? locations.codeLater,
          state,
          stopped ? t("mobile.assets.AssetDetails.AssetRow.label") : null,
          level ? criticalityCopy.levelTitle(level) : typesScreen.notScored,
          children,
          openHere
            ? t("mobile.equipment.openSpoken", { count: openHere })
            : null,
          path,
          pill?.label,
        ]
          .filter(Boolean)
          .join(", ")}
        onPress={onOpen}
        style={styles.rowAction}
      >
        <View style={styles.rowText}>
          <View style={styles.facts}>
            <HumText
              type="meta"
              mono={asset.code !== null}
              color={colors.textSecondary}
            >
              {asset.code ?? locations.noCode}
            </HumText>
            <HumText type="meta" color={colors.textSecondary}>
              {crit}
            </HumText>
          </View>
          <HumText
            type="body-large"
            style={{ fontWeight: "600" }}
            color={muted ? colors.textSecondary : colors.textPrimary}
            lines={{ normal: 2, large: "wrap" }}
          >
            {asset.name}
          </HumText>
          {path ? (
            <HumText
              type="meta"
              color={colors.textMuted}
              lines={{ normal: 2, large: "wrap" }}
            >
              {path}
            </HumText>
          ) : null}
          <View style={styles.facts}>
            <HumText
              type="meta"
              color={muted ? colors.amberText : colors.textSecondary}
            >
              {state}
            </HumText>
            {stopped ? <StoppedSignal /> : null}
            {children ? (
              <HumText type="meta" color={colors.textSecondary}>
                {children}
              </HumText>
            ) : null}
            {openHere ? (
              <View
                style={[
                  styles.facts,
                  {
                    backgroundColor: colors.focusBg,
                    paddingVertical: 3,
                    paddingHorizontal: 6,
                    borderRadius: 6,
                    gap: 4,
                  },
                ]}
              >
                <Icon name="work-order" size={14} color={colors.focus} />
                <HumText
                  type="meta"
                  color={colors.focus}
                  style={{ fontWeight: "600" }}
                >
                  {t("mobile.equipment.open", { count: openHere })}
                </HumText>
              </View>
            ) : null}
          </View>
        </View>
        {pill ? <RowPill pill={pill} /> : null}
        {platform === "ios" ? (
          <Icon name="chevron-right" size={14} color={colors.textMuted} />
        ) : null}
      </Press>
    </View>
  );
}

export function AssetDetails({
  asset,
  type,
  location,
  parent,
  onState,
  onScore,
  mark,
  spareParts,
}: {
  asset: AssetNode;
  type?: AssetType;
  mark?: (field: string) => ReactNode;
  location?: { path: string; onOpen: () => void };
  parent?: { path: string; onOpen: () => void };
  /** Change state, for roles that may (#71). */
  onState?: () => void;
  onScore?: () => void;
  /** Spare parts fitting this asset and its type (#1104), separate from Documents. */
  spareParts?: ReactNode;
}) {
  const { platform } = useShell();
  const extra = type ? assetFieldsOf(type, asset.field_values) : null;
  const unscored = asset.criticality === null && asset.state !== "retired";
  // The row's chip already says `Not scored` in amber, so only the body shows.
  const critDetail = [
    unscored ? criticalityCopy.unscoredBody(asset.name) : null,
    setsLevelText(asset.criticality),
    sourcesText(asset),
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <View style={[styles.detail, platform === "ios" && styles.inset]}>
      <Section bare>
        <DocumentsEntry
          owner={{ kind: "asset", id: asset.id, name: asset.name }}
        />
        <InfoRow
          label={copy.state}
          onPress={onState}
          trailing={
            <View style={styles.tags}>
              {asset.sync === "saved_on_device" || asset.sync === "queued" ? (
                <Tag label={rowPill[asset.sync]} />
              ) : null}
              <AssetStatePill state={asset.state} />
              {asset.downtime?.restarted_at === null ? <StoppedSignal /> : null}
            </View>
          }
        />
        <InfoRow
          label={criticalityCopy.criticality}
          detail={critDetail || undefined}
          onPress={onScore}
          trailing={<CritChip level={criticalityLevel(asset.criticality)} />}
        />
      </Section>
      {unscored && onScore ? (
        // Android's sections run full width; the button keeps the margin.
        <View style={platform === "ios" ? null : styles.inset}>
          <SecondaryAction
            label={criticalityCopy.scoreCriticality}
            onPress={onScore}
          />
        </View>
      ) : null}
      {spareParts ? (
        <View style={platform === "ios" ? null : styles.inset}>
          {spareParts}
        </View>
      ) : null}
      <Section
        title={type ? copy.typeFields(type.name) : copy.nameplate}
        foot={!type && asset.asset_type_id ? copy.typeUnavailable : undefined}
      >
        {nameplateFields.map((key) => {
          const label = nameplateLabels[key];
          const value = asset[key] ?? copy.mapEmpty;
          const review = mark?.(key);
          return review ? (
            <NameplateReviewRow key={key} label={label} value={value}>
              {review}
            </NameplateReviewRow>
          ) : (
            <InfoRow key={key} label={label} value={value} />
          );
        })}
        {extra?.live.map(({ field, value }) => (
          <InfoRow
            key={field.id}
            label={field.name}
            detail={
              field.kind === "choice" &&
              field.options?.some((o) => o.id === value && o.removed)
                ? copy.removedChoice
                : undefined
            }
            value={
              value === undefined
                ? copy.mapEmpty
                : formatAssetValue(field, value)
            }
          />
        ))}
      </Section>
      {extra?.removed.length ? (
        <Section foldable title={copy.removedFields}>
          {extra.removed.map(({ field, text }) => (
            <InfoRow
              key={field.id}
              label={field.name}
              detail={copy.removed}
              value={text}
            />
          ))}
        </Section>
      ) : null}
      <Section title={copy.place}>
        <InfoRow
          label={copy.location}
          detail={location?.path}
          onPress={location?.onOpen}
          value={location ? undefined : copy.mapEmpty}
        />
        <InfoRow
          label={copy.parent}
          detail={parent?.path}
          onPress={parent?.onOpen}
          value={parent ? undefined : copy.none}
        />
      </Section>
    </View>
  );
}

function NameplateReviewRow({
  label,
  value,
  children,
}: {
  label: string;
  value: string;
  children: ReactNode;
}) {
  const { colors, platform, fontScale } = useShell();
  const stacked = fontScale >= largeTextScale;
  return (
    <View
      style={[
        styles.reviewRow,
        { minHeight: platform === "ios" ? 56 : 66 },
        stacked && styles.reviewStack,
      ]}
    >
      <HumText type="body-large" color={colors.textPrimary}>
        {label}
      </HumText>
      <View style={stacked ? styles.reviewStack : styles.reviewValueAndMark}>
        <HumText
          type={stacked ? "body" : "body-large"}
          mono={stacked}
          color={colors.textSecondary}
          style={styles.reviewValue}
        >
          {value}
        </HumText>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  rowAction: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 48,
  },
  facts: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  rowText: { flex: 1, gap: 5, paddingVertical: 5 },
  detail: { gap: spacing.md },
  inset: { marginHorizontal: screenMargin },
  tags: { flexDirection: "row", gap: spacing.sm },
  reviewRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  reviewValueAndMark: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    flexWrap: "wrap",
    columnGap: spacing.sm,
  },
  reviewStack: {
    flexDirection: "column",
    alignItems: "flex-start",
    gap: spacing.unit,
  },
  reviewValue: { flexShrink: 1 },
});
