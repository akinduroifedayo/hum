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
import { largeTextScale, screenMargin } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import { ListRow, PanelRow } from "../work-orders/blocks";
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
  const { colors, type: text } = useShell();
  const pill: Pill | null = hasLateEntry
    ? { label: inboxCopy.lateEntry, tone: "amber", reason: null }
    : assetPill(asset);
  const muted = asset.state !== "in_service";
  const stopped = asset.downtime?.restarted_at === null;
  const children = childCount > 0 ? copy.childCount(childCount) : null;
  const level = criticalityLevel(asset.criticality);

  return (
    <ListRow
      beside={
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
      }
      title={asset.name}
      quiet={muted}
      figure={
        openHere ? t("mobile.equipment.open", { count: openHere }) : undefined
      }
      under={
        <HumText
          type="meta"
          text={text.rowMeta}
          color={colors.textSecondary}
          // The place is cut first; the asset's page shows it whole.
          lines={{ normal: 1, large: "wrap" }}
        >
          <HumText
            type="meta"
            text={text.rowMeta}
            mono={asset.code !== null}
            color={colors.textSecondary}
          >
            {asset.code ?? locations.noCode}
          </HumText>
          {path ? ` · ${path}` : null}
        </HumText>
      }
      state={
        stopped ? <StoppedSignal /> : pill ? <RowPill pill={pill} /> : null
      }
      label={[
        asset.name,
        asset.code ?? locations.codeLater,
        assetStateLabels[asset.state],
        stopped ? t("mobile.assets.AssetDetails.AssetRow.label") : null,
        level ? criticalityCopy.levelTitle(level) : typesScreen.notScored,
        children,
        openHere ? t("mobile.equipment.openSpoken", { count: openHere }) : null,
        path,
        pill?.label,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onOpen}
    >
      <View style={styles.facts}>
        <AssetStatePill state={asset.state} />
        <CritChip level={level} />
        {children ? <Tag label={children} /> : null}
        {stopped && pill ? <RowPill pill={pill} /> : null}
      </View>
    </ListRow>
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
  // The row already says `Not scored` at its end, so only the body shows.
  const critDetail = [
    unscored ? criticalityCopy.unscoredBody(asset.name) : null,
    setsLevelText(asset.criticality),
    sourcesText(asset),
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <View style={[styles.detail, platform === "ios" && styles.inset]}>
      <Section>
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
          const mono = key === "serial_number";
          return review ? (
            <NameplateReviewRow
              key={key}
              label={label}
              value={value}
              mono={mono}
            >
              {review}
            </NameplateReviewRow>
          ) : (
            <InfoRow key={key} label={label} value={value} mono={mono} />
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
  mono,
  children,
}: {
  label: string;
  value: string;
  mono: boolean;
  children: ReactNode;
}) {
  const { colors, fontScale, type } = useShell();
  const stacked = fontScale >= largeTextScale;
  return (
    <PanelRow style={stacked && styles.reviewStack}>
      <HumText type="body-large" text={type.fact} color={colors.textPrimary}>
        {label}
      </HumText>
      <View style={stacked ? styles.reviewStack : styles.reviewValueAndMark}>
        <HumText
          type="body-large"
          text={type.fact}
          mono={mono}
          tabular
          color={colors.textSecondary}
          style={styles.reviewValue}
        >
          {value}
        </HumText>
        {children}
      </View>
    </PanelRow>
  );
}

const styles = StyleSheet.create({
  facts: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.md,
  },
  detail: { gap: spacing.md },
  inset: { marginHorizontal: screenMargin },
  tags: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    flexShrink: 1,
    gap: spacing.sm,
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
