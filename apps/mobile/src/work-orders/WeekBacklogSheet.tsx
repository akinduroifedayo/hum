import { t } from "@hum/i18n/mobile";
import {
  type BacklogCard,
  type BacklogEntry,
  type BacklogPmGroup,
  formatHours,
  type WeekPmDaysWindow,
  weekPmCardLines,
  weekPmKind,
  weekPmKindText,
  weekPmMemberDue,
  weekPmSharedText,
  workOrderStatusLabels,
  workTypeLabels,
} from "@hum/session";
import { iconSize, radius, spacing } from "@hum/tokens";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { PrimaryButton, TextButton } from "../auth/ui";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import { QuietLine } from "../shell/parts";
import { HumText, Press, useShell } from "../shell/ui";
import { codeOf, unbroken } from "./model.ts";
import { KindLine, NotReadyLine } from "./WeekPmParts";
import { groupActionText, weekPmFormat } from "./week-pm-phone.ts";

/**
 * The Backlog sheet (#150, #533): a card per work order, and one card for
 * PMs on one asset due the same week. A Planner places a card, or a group
 * together, through the placement sheet.
 */
export function WeekBacklogList({
  entries,
  count,
  weekStart,
  canSchedule,
  onPlace,
  onOpenOrder,
  onClose,
}: {
  entries: readonly BacklogEntry[];
  /** Work orders in the backlog, a group's members each counted. */
  count: number;
  weekStart: string;
  canSchedule: boolean;
  onPlace: (ids: string[], shared: WeekPmDaysWindow | null) => void;
  onOpenOrder: (id: string) => void;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const bottomInset = useBottomInset();
  return (
    <View style={[styles.fill, { backgroundColor: colors.canvas }]}>
      <View
        style={[
          styles.modalHead,
          {
            borderBottomColor: colors.hairline,
            backgroundColor: colors.surface,
          },
        ]}
      >
        <HumText type="title-section" color={colors.textPrimary}>
          {t("mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.13", {
            length: count,
          })}
        </HumText>
        <TextButton
          label={t(
            "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.11",
          )}
          onPress={onClose}
        />
      </View>
      <ScrollView
        style={styles.fill}
        contentContainerStyle={[
          styles.body,
          { paddingBottom: bottomInset + spacing["2xl"] },
        ]}
      >
        {entries.length === 0 ? (
          // All done (#822): the quiet line, the green check added.
          <QuietLine
            text={t(
              "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.14",
            )}
            spaceAbove={spacing.md}
          />
        ) : (
          entries.map((entry) =>
            entry.kind === "pm_group" ? (
              <BacklogGroupCard
                key={entry.id}
                group={entry}
                weekStart={weekStart}
                canSchedule={canSchedule}
                onPlace={() =>
                  onPlace(
                    entry.cards.map((c) => c.order.id),
                    entry.shared,
                  )
                }
              />
            ) : (
              <BacklogCardView
                key={entry.card.order.id}
                card={entry.card}
                weekStart={weekStart}
                canSchedule={canSchedule}
                onPlace={() => onPlace([entry.card.order.id], null)}
                onOpen={() => {
                  onClose();
                  onOpenOrder(entry.card.order.id);
                }}
              />
            ),
          )
        )}
      </ScrollView>
    </View>
  );
}

/** One work order: its kind, title, ID, a PM's due point and window, then Choose shift and Open work order. */
function BacklogCardView({
  card,
  weekStart,
  canSchedule,
  onPlace,
  onOpen,
}: {
  card: BacklogCard;
  weekStart: string;
  canSchedule: boolean;
  onPlace: () => void;
  onOpen: () => void;
}) {
  const { colors } = useShell();
  const { order, pm } = card;
  const lines = pm ? weekPmCardLines(pm, { weekStart }, weekPmFormat) : null;
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      <KindLine
        kind={
          pm ? weekPmKindText(weekPmKind(pm)) : workTypeLabels[order.work_type]
        }
        pm={pm !== null}
        hours={card.hours}
      />
      <HumText
        type="body"
        color={colors.textPrimary}
        lines={{ normal: 2, large: "wrap" }}
      >
        {order.title}
      </HumText>
      <HumText type="meta" mono color={colors.textSecondary}>
        {lines?.dueAt
          ? t("mobile.week-pm.memberDue", {
              code: unbroken(codeOf(order)),
              due: lines.dueAt,
            })
          : unbroken(codeOf(order))}
      </HumText>
      {lines ? (
        <View style={styles.line}>
          {lines.noForecast ? (
            <Icon
              name="no-forecast"
              size={iconSize.small}
              color={colors.textSecondary}
            />
          ) : null}
          <HumText type="meta" color={colors.textSecondary} style={styles.fill}>
            {lines.reason}
          </HumText>
        </View>
      ) : null}
      <HumText type="meta" color={colors.textSecondary}>
        {workOrderStatusLabels[order.status]}
      </HumText>
      {!card.ready ? <NotReadyLine labels={card.unmetLabels} /> : null}
      {canSchedule ? (
        <View style={styles.actions}>
          <PrimaryButton
            tone="secondary"
            label={
              card.needsPlanFirst
                ? t(
                    "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.13",
                  )
                : t(
                    "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.14",
                  )
            }
            onPress={onPlace}
          />
        </View>
      ) : null}
      <BacklogOpenRow
        label={t(
          "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.12",
        )}
        onPress={onOpen}
      />
    </View>
  );
}

/** PMs on one asset: the asset, a line per member, the shared window, and Choose shift for both. */
function BacklogGroupCard({
  group,
  weekStart,
  canSchedule,
  onPlace,
}: {
  group: BacklogPmGroup;
  weekStart: string;
  canSchedule: boolean;
  onPlace: () => void;
}) {
  const { colors } = useShell();
  const at = { weekStart };
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.hairlineStrong },
      ]}
    >
      <KindLine
        kind={weekPmKindText("group", group.cards.length, true)}
        pm
        hours={group.hours}
      />
      <HumText type="body" color={colors.textPrimary} style={styles.bold}>
        {group.assetName}
      </HumText>
      {group.cards.map((card) => {
        const due = card.pm ? weekPmMemberDue(card.pm, at, weekPmFormat) : null;
        const code = unbroken(codeOf(card.order));
        return (
          <View key={card.order.id} style={styles.member}>
            <View style={styles.fill}>
              <HumText type="body" color={colors.textPrimary}>
                {card.order.title}
              </HumText>
              <HumText type="meta" mono color={colors.textSecondary}>
                {due ? t("mobile.week-pm.memberDue", { code, due }) : code}
              </HumText>
            </View>
            {/* A member's estimate stays whole beside its title. */}
            <HumText
              type="meta"
              mono
              color={colors.textSecondary}
              lines={{ normal: 1, large: 1 }}
            >
              {t("mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.3", {
                formatHours: formatHours(card.hours),
              })}
            </HumText>
          </View>
        );
      })}
      <HumText type="meta" color={colors.textSecondary}>
        {weekPmSharedText(group.shared, at)}
      </HumText>
      {canSchedule ? (
        <View style={styles.actions}>
          <PrimaryButton
            tone="secondary"
            label={groupActionText("chooseShift", group.cards.length)}
            onPress={onPlace}
          />
        </View>
      ) : null}
    </View>
  );
}

function BacklogOpenRow({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  const { colors, platform } = useShell();
  const [firstLineHeight, setFirstLineHeight] = useState(22);
  const target = touchTarget[platform].size;
  return (
    <Press
      label={label}
      onPress={onPress}
      style={[
        styles.openRow,
        {
          borderTopColor: colors.hairline,
          minHeight: target,
          paddingVertical: Math.max(0, (target - firstLineHeight) / 2),
        },
      ]}
    >
      <HumText
        type="body"
        color={colors.textPrimary}
        style={styles.fill}
        onTextLayout={({ nativeEvent }) => {
          const [first] = nativeEvent.lines;
          if (first) setFirstLineHeight(first.height);
        }}
      >
        {label}
      </HumText>
      <View
        style={{
          marginTop: Math.max(0, (firstLineHeight - iconSize.compact) / 2),
        }}
      >
        <Icon
          name="chevron-right"
          size={iconSize.compact}
          color={colors.textMuted}
        />
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.md,
  },
  modalHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  card: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  bold: { fontWeight: "600" },
  line: { flexDirection: "row", alignItems: "flex-start", gap: spacing.unit },
  member: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  actions: {
    gap: spacing.sm,
    marginTop: spacing.unit,
  },
  openRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    borderTopWidth: 1,
  },
});
