import { t } from "@hum/i18n/mobile";
import {
  type BacklogCard,
  type BacklogEntry,
  type BacklogPmGroup,
  type WeekPmDaysWindow,
  weekPmCardLines,
  weekPmKind,
  weekPmKindText,
  weekPmMemberDue,
  weekPmSharedText,
  workOrderStatusLabels,
  workTypeLabels,
} from "@hum/session";
import {
  iconSize,
  phoneSizes,
  spacing,
  workOrderStatusIcon,
} from "@hum/tokens";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { WordsBy } from "../agents/WordsBy";
import { Tag } from "../asset-types/ui";
import { TextButton } from "../auth/ui";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import { QuietLine } from "../shell/parts";
import { HumText, Press, useShell } from "../shell/ui";
import { Panel, StatusLine } from "./blocks";
import { codeOf, unbroken } from "./model.ts";
import { statusLook } from "./status-color.ts";
import { WeekSheetHead } from "./WeekParts";
import { KindLine, NotReadyLine } from "./WeekPmParts";
import { estimateText } from "./week-hours.ts";
import { groupActionText, weekPmFormat } from "./week-pm-phone.ts";

/**
 * The Backlog sheet (#150, #533): a row per work order, and one row for PMs
 * on one asset due the same week. A Planner places one, or a group together,
 * through the placement sheet.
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
      <WeekSheetHead
        title={t("mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.13", {
          length: count,
        })}
        close={t(
          "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.11",
        )}
        onClose={onClose}
      />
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
          <Panel>
            {entries.map((entry) =>
              entry.kind === "pm_group" ? (
                <BacklogGroupRows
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
                <BacklogRow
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
            )}
          </Panel>
        )}
      </ScrollView>
    </View>
  );
}

/** One work order: its kind, title, ID, a PM's due point and window, then Choose shift and Open work order. */
function BacklogRow({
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
  const { colors, type } = useShell();
  const { order, pm } = card;
  const lines = pm ? weekPmCardLines(pm, { weekStart }, weekPmFormat) : null;
  return (
    <View style={styles.entry}>
      <KindLine
        kind={
          pm ? weekPmKindText(weekPmKind(pm)) : workTypeLabels[order.work_type]
        }
        pm={pm !== null}
        hours={card.hours}
      />
      <HumText type="body" text={type.rowTitle} color={colors.textPrimary}>
        {order.title}
      </HumText>
      <WordsBy by={order.title_by} />
      <HumText
        type="meta"
        text={type.rowMeta}
        mono
        color={colors.textSecondary}
      >
        {lines?.dueAt
          ? t("mobile.week-pm.memberDue", {
              code: unbroken(codeOf(order)),
              due: lines.dueAt,
            })
          : unbroken(codeOf(order))}
      </HumText>
      {lines ? (
        <Tag
          icon={lines.noForecast ? "no-forecast" : undefined}
          label={lines.reason}
        />
      ) : null}
      <StatusLine
        icon={workOrderStatusIcon[order.status]}
        label={workOrderStatusLabels[order.status]}
        {...statusLook(colors, order.status)}
        size="row"
      />
      {!card.ready ? <NotReadyLine labels={card.unmetLabels} /> : null}
      {canSchedule ? (
        <TextButton
          align="start"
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
function BacklogGroupRows({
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
  const { colors, type, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const at = { weekStart };
  return (
    <View style={[styles.entry, !canSchedule && styles.still]}>
      <KindLine
        kind={weekPmKindText("group", group.cards.length, true)}
        pm
        hours={group.hours}
      />
      <HumText type="body" text={type.rowTitle} color={colors.textPrimary}>
        {group.assetName}
      </HumText>
      {group.cards.map((card) => {
        const due = card.pm ? weekPmMemberDue(card.pm, at, weekPmFormat) : null;
        const code = unbroken(codeOf(card.order));
        return (
          <View
            key={card.order.id}
            style={[styles.member, large && styles.stacked]}
          >
            <View style={large ? undefined : styles.fill}>
              <HumText type="body" text={type.fact} color={colors.textPrimary}>
                {card.order.title}
              </HumText>
              <HumText
                type="meta"
                text={type.rowMeta}
                mono
                color={colors.textSecondary}
              >
                {due ? t("mobile.week-pm.memberDue", { code, due }) : code}
              </HumText>
            </View>
            {/* A member's estimate stays whole: beside its title, under it at large text. */}
            <HumText
              type="meta"
              text={type.rowMeta}
              tabular
              color={colors.textSecondary}
            >
              {estimateText(card.hours)}
            </HumText>
          </View>
        );
      })}
      <Tag label={weekPmSharedText(group.shared, at)} />
      {canSchedule ? (
        <TextButton
          align="start"
          label={groupActionText("chooseShift", group.cards.length)}
          onPress={onPlace}
        />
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
  const { colors, type, platform } = useShell();
  const [firstLineHeight, setFirstLineHeight] = useState(22);
  const target = touchTarget[platform].size;
  return (
    <Press
      label={label}
      onPress={onPress}
      style={[
        styles.openRow,
        {
          minHeight: target,
          paddingVertical: Math.max(0, (target - firstLineHeight) / 2),
        },
      ]}
    >
      <HumText
        type="body"
        text={type.fact}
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
  // Its last action's own height is the room under it.
  entry: {
    paddingHorizontal: phoneSizes.panel.padding,
    paddingTop: phoneSizes.row.paddingVertical,
    paddingBottom: spacing.unit,
    gap: spacing.unit,
  },
  still: { paddingBottom: phoneSizes.row.paddingVertical },
  member: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    paddingVertical: spacing.unit,
  },
  stacked: { flexDirection: "column", gap: 0 },
  openRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
});
