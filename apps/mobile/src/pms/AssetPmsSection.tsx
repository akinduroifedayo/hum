import { t } from "@hum/i18n/mobile";
import {
  type AssetType,
  assetPmDetail,
  assetPmSwitchLabel,
  assetPms,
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
import { readingText } from "../meters/copy.ts";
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
  types: readonly AssetType[];
  onOpen: (open: PmsOpen) => void;
  onViewDefaults?: (typeId: string, assetName: string) => void;
  onOpenWorkOrder: (id: string) => void;
  onMessage: (text: string) => void;
}) {
  const { colors, platform } = useShell();
  // On Android a Section keeps this margin itself.
  const card = platform === "ios" ? styles.margin : null;
  const [switching, setSwitching] = useState<{
    entry: PmEntry;
    move: PmSwitchMove;
  } | null>(null);
  const [denied, setDenied] = useState(false);
  const assetId = asset.id;
  const [expandedFor, setExpandedFor] = useState<string | null>(null);
  const expanded = expandedFor === assetId;
  const entries = useMemo(
    () => pmEntries({ ...data.facts, today: data.today }),
    [data.facts, data.today],
  );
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
  const source =
    section.sharedSource ??
    (copiedFrom ? t("mobile.pms.copiedPm", { type: copiedFrom.name }) : null);
  const foot = assetPmsFoot({
    copied: copiedFrom !== null,
    rows: section.rows.length,
    build,
    online: data.online,
    denied,
  });
  return (
    <View style={styles.section}>
      <View style={card}>
        <Section title={pmCopy.title} count={section.rows.length} inset />
      </View>
      {copiedFrom && source ? (
        <View style={[styles.margin, styles.gap]}>
          <Press
            label={source}
            state={{ expanded }}
            onPress={() => setExpandedFor(expanded ? null : assetId)}
            style={styles.disclosure}
          >
            <HumText type="body" color={colors.textPrimary} style={styles.fill}>
              {source}
            </HumText>
            <Icon
              name={expanded ? "chevron-down" : "chevron-right"}
              size={16}
              color={colors.textSecondary}
            />
          </Press>
          {expanded ? (
            <>
              <HumText type="body" color={colors.textSecondary}>
                {defaultPmText.assetIntro(copiedFrom.name, { phone: true })}
              </HumText>
              <HumText
                type="body"
                color={colors.textPrimary}
                style={styles.medium}
              >
                {defaultPmText.assetStartingPoints({ mayBuild: build })}
              </HumText>
            </>
          ) : null}
        </View>
      ) : null}
      {look === "none" ? (
        <HumText type="body" color={colors.textSecondary} style={styles.margin}>
          {defaultPmsCopy.assetNone}
        </HumText>
      ) : null}
      {look === "list" ? (
        <View style={card}>
          <Section inset>
            {section.rows.map((entry) => {
              const pm = entry.node.pm;
              const pill = statePill(entry.view);
              const detail = assetPmDetail(entry.view.pm, entry.due, {
                today: data.today,
                reading: readingText,
                sharedSource: section.sharedSource,
              });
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
        </View>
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
  disclosure: {
    flexDirection: "row",
    minHeight: 48,
    alignItems: "center",
    gap: spacing.sm,
  },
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
