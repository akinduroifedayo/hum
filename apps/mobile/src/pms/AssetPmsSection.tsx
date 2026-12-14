import {
  type AssetType,
  assetPmDetail,
  assetPmSwitchLabel,
  assetPms,
  dayLabel,
  defaultPmText,
  type PmSwitchMove,
  pmSwitchLabel,
  pmSwitchOffer,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { defaultPmsCopy } from "../asset-types/copy.ts";
import { SecondaryAction, Section, TextAction } from "../asset-types/ui";
import { RowPill } from "../locations/LocationRow";
import { Icon } from "../shell/icons";
import type { PmsOpen } from "../shell/pm-trail.ts";
import { HumText, Press, useShell } from "../shell/ui";
import type { PmDetail } from "./api.ts";
import { assetPmsFoot, assetPmsLook } from "./asset-pms-look.ts";
import { pmCopy } from "./copy.ts";
import { type PmEntry, pmEntries, statePill } from "./model.ts";
import { PmSwitchSheet } from "./PmSwitchSheet";
import type { PhonePms } from "./PmsScreen";
import {
  mergePm,
  type PmControlOutcome,
  staleKey,
  switchedText,
} from "./state-controls.ts";

/**
 * The asset's PMs on its page: copies from its type first. Switching goes
 * through the PM confirm, never straight from the row.
 */
export function AssetPmsSection({
  data,
  asset,
  types,
  onOpen,
  onViewDefaults,
  onOpenWorkOrder,
  onMessage,
}: {
  data: PhonePms;
  asset: { id: string; name: string };
  /** The asset types the person can read. */
  types: readonly AssetType[];
  /** A PM's page, or `New PM` for the asset, over the asset page. */
  onOpen: (open: PmsOpen) => void;
  /** Left out for anyone who can't read asset types. */
  onViewDefaults?: (typeId: string, assetName: string) => void;
  onOpenWorkOrder: (id: string) => void;
  onMessage: (text: string) => void;
}) {
  const { colors } = useShell();
  const [switching, setSwitching] = useState<{
    entry: PmEntry;
    move: PmSwitchMove;
  } | null>(null);
  const [denied, setDenied] = useState(false);
  const assetId = asset.id;
  const entries = useMemo(() => pmEntries(data.facts), [data.facts]);
  const open = (pmId: string | null) =>
    onOpen({ pmId, order: null, asset: { ...asset, create: pmId === null } });
  const section = useMemo(() => {
    const byId = new Map(entries.map((e) => [e.node.pm.id, e]));
    const look = assetPms(
      entries.map((e) => e.node.pm),
      assetId,
      types,
    );
    return {
      ...look,
      rows: look.rows.flatMap((pm) => byId.get(pm.id) ?? []),
    };
  }, [entries, assetId, types]);
  const build = data.may.build;
  const look = assetPmsLook({
    held: data.held,
    rows: section.rows.length,
    build,
  });
  if (look === "hidden") return null;

  const serverCopy = (detail: PmDetail) => {
    data.reads.put(`detail:${detail.pm.id}`, detail, new Date());
    const list = data.reads.get<PmDetail["pm"][]>(staleKey(data.siteId));
    if (list)
      data.reads.put(
        staleKey(data.siteId),
        mergePm(list.value, detail.pm),
        new Date(list.at),
      );
    data.refresh();
  };
  const settle = (
    move: PmSwitchMove,
    outcome: PmControlOutcome<PmDetail, PmDetail>,
  ) => {
    switch (outcome.kind) {
      case "done":
      case "happened": {
        const now = outcome.kind === "done" ? outcome.value : outcome.fresh;
        setSwitching(null);
        serverCopy(now);
        return onMessage(switchedText(move, now.pm));
      }
      case "refused":
      case "uncertain":
        return outcome.fresh ? serverCopy(outcome.fresh) : data.refresh();
      case "access":
        setSwitching(null);
        setDenied(true);
        if (outcome.fresh) serverCopy(outcome.fresh);
        else data.refresh();
        return onMessage(pmCopy.accessLost);
      case "signed_out":
        return data.onLost(outcome.error);
    }
  };

  const copiedFrom = section.copiedFrom;
  const foot = assetPmsFoot({
    copied: copiedFrom !== null,
    rows: section.rows.length,
    build,
    online: data.online,
    denied,
  });
  return (
    <View style={styles.section}>
      <Section title={pmCopy.title} count={section.rows.length} inset />
      {copiedFrom ? (
        <View style={[styles.margin, styles.gap]}>
          <HumText type="body" color={colors.textSecondary}>
            {defaultPmText.assetIntro(copiedFrom.name, { phone: true })}
          </HumText>
          <HumText type="body" color={colors.textPrimary} style={styles.medium}>
            {defaultPmText.assetStartingPoints({ mayBuild: build })}
          </HumText>
        </View>
      ) : null}
      {look === "none" ? (
        <HumText type="body" color={colors.textSecondary} style={styles.margin}>
          {defaultPmsCopy.assetNone}
        </HumText>
      ) : null}
      {look === "list" ? (
        <Section inset>
          {section.rows.map((entry) => {
            const pm = entry.node.pm;
            const pill = statePill(entry.view);
            const detail = assetPmDetail(pm, dayLabel);
            const move = denied
              ? null
              : pmSwitchOffer(entry.view, data.may, data.online);
            return (
              <View key={pm.id} style={styles.row}>
                <Press
                  label={[pm.title, pm.code, pill.label, detail]
                    .filter(Boolean)
                    .join(", ")}
                  onPress={() => open(pm.id)}
                  style={styles.fill}
                >
                  <HumText
                    type="body-large"
                    color={colors.textPrimary}
                    lines={{ normal: 2, large: "wrap" }}
                  >
                    {pm.title}
                  </HumText>
                  <View style={styles.pills}>
                    {pm.code ? (
                      <HumText type="meta" mono color={colors.textSecondary}>
                        {pm.code}
                      </HumText>
                    ) : null}
                    <RowPill
                      pill={{
                        label: pill.label,
                        tone: pill.tone,
                        reason: null,
                      }}
                      icon={pill.icon}
                      fit
                    />
                  </View>
                  <HumText type="body" color={colors.textSecondary}>
                    {detail}
                  </HumText>
                </Press>
                {move ? (
                  <SecondaryAction
                    label={pmSwitchLabel(move)}
                    spoken={assetPmSwitchLabel(move, pm)}
                    align="stretch"
                    onPress={() => setSwitching({ entry, move })}
                  />
                ) : null}
              </View>
            );
          })}
          {section.frequentCheck ? (
            <View key="frequent-check" accessible style={styles.noteRow}>
              <View
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <Icon name="info" size={20} color={colors.textSecondary} />
              </View>
              <HumText
                type="body"
                color={colors.textSecondary}
                style={styles.fill}
              >
                {defaultPmText.frequentCheck()}
              </HumText>
            </View>
          ) : null}
        </Section>
      ) : null}
      {copiedFrom && onViewDefaults ? (
        <View style={styles.margin}>
          <TextAction
            label={defaultPmText.viewDefaults(copiedFrom.name)}
            onPress={() => onViewDefaults(copiedFrom.id, asset.name)}
          />
        </View>
      ) : null}
      {build ? (
        <View style={styles.margin}>
          <SecondaryAction
            label={defaultPmsCopy.newPm}
            spoken={pmCopy.newPm}
            align="stretch"
            onPress={() => open(null)}
          />
        </View>
      ) : null}
      {foot ? (
        <HumText type="body" color={colors.textSecondary} style={styles.margin}>
          {defaultPmText.assetFoot(section.on, section.off, foot)}
        </HumText>
      ) : null}
      {switching ? (
        <PmSwitchSheet
          api={data.api}
          entry={switching.entry}
          move={switching.move}
          online={data.online}
          onOutcome={(outcome) => settle(switching.move, outcome)}
          onOpenWorkOrder={(order) => {
            setSwitching(null);
            onOpenWorkOrder(order.id);
          }}
          onClose={() => setSwitching(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  medium: { fontWeight: "500" },
  section: { gap: spacing.md },
  gap: { gap: spacing.sm },
  margin: { marginHorizontal: spacing.lg },
  pills: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  row: {
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  noteRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    minHeight: 56,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
});
