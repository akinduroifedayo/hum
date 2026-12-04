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
  Section,
  Tag,
  TextAction,
  TypeTile,
} from "../asset-types/ui";
import { Note } from "../auth/ui";
import { withLabelNote } from "../labels/refused.ts";
import { locations, rowPill } from "../locations/copy.ts";
import { RowPill } from "../locations/LocationRow";
import type { Pill } from "../locations/view.ts";
import { Icon } from "../shell/icons";
import { largeTextScale, screenMargin } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import {
  assetRefusal,
  assetCopy as copy,
  criticalityCopy,
  nameplateLabels,
} from "./copy.ts";
import { setsLevelText, sourcesText } from "./criticality.ts";
import type { AssetNode } from "./store.ts";

export function assetPill(asset: AssetNode): Pill | null {
  if (asset.sync === "synced") return null;
  if (asset.sync === "needs_review")
    return {
      label: rowPill.needs_review,
      tone: "redline",
      reason: withLabelNote(assetRefusal(asset.refusal), asset.refusal),
    };
  return {
    label: rowPill[asset.sync],
    tone: asset.sync === "uploading" ? "focus" : "amber",
    reason: null,
  };
}

export function AssetRow({
  asset,
  type,
  path,
  childCount,
  onOpen,
}: {
  asset: AssetNode;
  type?: AssetType;
  path?: string;
  childCount: number;
  onOpen: () => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const pill = assetPill(asset);
  const muted = asset.state !== "in_service";
  const state = assetStateLabels[asset.state];
  const children = childCount > 0 ? copy.childCount(childCount) : null;
  const level = criticalityLevel(asset.criticality);
  const crit = level ? typesScreen.crit(level) : typesScreen.notScored;
  const stateMeta = ` · ${state} · ${crit}`;
  return (
    <Press
      label={[
        asset.name,
        asset.code ?? locations.codeLater,
        state,
        level ? criticalityCopy.levelTitle(level) : typesScreen.notScored,
        children,
        path,
        pill?.label,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onOpen}
      style={[
        styles.row,
        { paddingHorizontal: platform === "ios" ? spacing.lg : screenMargin },
      ]}
    >
      <TypeTile drawing={type?.drawing ?? null} size={24} muted={muted} />
      <View style={styles.rowText}>
        <HumText
          type="body-large"
          color={muted ? colors.textSecondary : colors.textPrimary}
          numberOfLines={fontScale >= largeTextScale ? undefined : 2}
        >
          {asset.name}
        </HumText>
        <HumText
          type="meta"
          color={colors.textMuted}
          numberOfLines={fontScale >= largeTextScale ? undefined : 1}
        >
          <HumText
            type="meta"
            mono={asset.code !== null}
            color={colors.textMuted}
          >
            {asset.code ?? locations.noCode}
          </HumText>
          {stateMeta}
        </HumText>
        {children ? (
          <HumText type="meta" color={colors.textSecondary}>
            {children}
          </HumText>
        ) : null}
        {path ? (
          <HumText type="meta" color={colors.textMuted} numberOfLines={2}>
            {path}
          </HumText>
        ) : null}
      </View>
      {pill ? <RowPill pill={pill} /> : null}
      {platform === "ios" ? (
        <Icon name="chevron-right" size={14} color={colors.textMuted} />
      ) : null}
    </Press>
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
}: {
  asset: AssetNode;
  type?: AssetType;
  mark?: (field: string) => ReactNode;
  location?: { path: string; onOpen: () => void };
  parent?: { path: string; onOpen: () => void };
  /** Change state, for roles that may (#71). */
  onState?: () => void;
  onScore?: () => void;
}) {
  const { platform } = useShell();
  const extra = type ? assetFieldsOf(type, asset.field_values) : null;
  const unscored = asset.criticality === null && asset.state !== "retired";
  const critDetail = [setsLevelText(asset.criticality), sourcesText(asset)]
    .filter(Boolean)
    .join("\n");
  return (
    <View style={[styles.detail, platform === "ios" && styles.inset]}>
      {unscored ? (
        <Note
          tone="amber"
          icon="alert"
          title={criticalityCopy.unscoredTitle}
          body={criticalityCopy.unscoredBody(asset.name)}
          action={
            onScore ? (
              <TextAction
                label={criticalityCopy.scoreCriticality}
                onPress={onScore}
              />
            ) : undefined
          }
        />
      ) : null}
      <Section bare>
        <InfoRow
          label={copy.state}
          onPress={onState}
          trailing={
            <View style={styles.tags}>
              {asset.sync === "saved_on_device" || asset.sync === "queued" ? (
                <Tag label={rowPill[asset.sync]} />
              ) : null}
              <Tag label={assetStateLabels[asset.state]} />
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
      <Section
        title={type ? copy.typeFields(type.name) : copy.nameplate}
        foot={!type && asset.asset_type_id ? copy.typeUnavailable : undefined}
      >
        {nameplateFields.map((key) => (
          <InfoRow
            key={key}
            label={nameplateLabels[key]}
            value={asset[key] ?? copy.mapEmpty}
            mark={mark?.(key)}
          />
        ))}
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
        <Section title={copy.removedFields}>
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

const styles = StyleSheet.create({
  row: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  rowText: { flex: 1, gap: spacing.unit / 2 },
  detail: { gap: spacing.md },
  inset: { marginHorizontal: screenMargin },
  tags: { flexDirection: "row", gap: spacing.sm },
});
