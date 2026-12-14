import { t } from "@hum/i18n/mobile";
import {
  formatHours,
  spokenParts,
  type WeekGroupedPmTile,
  weekPmGroupLines,
  weekPmKindText,
  weekPmSharedText,
  weekPmSheetLines,
  workOrderStatusLabels,
} from "@hum/session";
import { iconSize, radius, spacing } from "@hum/tokens";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { PrimaryButton, TextButton } from "../auth/ui";
import { Icon } from "../shell/icons";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, Press, useShell } from "../shell/ui";
import { codeOf, unbroken } from "./model.ts";
import { ReasonField } from "./WeekLockSheets";
import { PmReading } from "./WeekPmParts";
import { moveReasonMessage } from "./week-lock.ts";
import {
  backBodyText,
  groupActionText,
  lowerFirst,
  weekPmFormat,
} from "./week-pm-phone.ts";

/**
 * The opened group on a phone (#533): its total, place and reading, a row
 * per work order that opens it, and for a Planner `Move both` and `Back to
 * backlog`. Back to backlog asks once for the reason first. It draws inside
 * the week's one Modal, so `Move both` swaps to the placement sheet there:
 * iOS drops a modal that opens while another closes.
 */
export function WeekGroupSheet({
  tile,
  day,
  where,
  weekStart,
  actions,
  onOpenOrder,
  onMove,
  onBack,
  onClose,
  asking,
  onAsking,
}: {
  tile: WeekGroupedPmTile;
  day: string;
  /** `Wed 16 Dec · Day shift · Crew A`. */
  where: string;
  weekStart: string;
  /** Move both and Back to backlog with the shift's name for the move-back body; null hides them. */
  actions: { shift: string } | null;
  onOpenOrder: (id: string) => void;
  onMove: () => void;
  /** Moves every member back with one reason; says why when none moved. */
  onBack: (reason: string) => Promise<string | null>;
  onClose: () => void;
  /** The sheet is asking for the move-back reason. */
  asking: boolean;
  onAsking: (asking: boolean) => void;
}) {
  const { colors } = useShell();
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const count = tile.orders.length;
  const sheet = { weekStart, sheet: true };
  const group = weekPmGroupLines(tile.pms, tile.shared, day, sheet);
  const shared = weekPmSharedText(tile.shared, sheet);

  const back = async () => {
    const missing = moveReasonMessage(reason);
    if (missing) {
      setProblem(missing);
      return;
    }
    setBusy(true);
    const why = await onBack(reason.trim());
    setBusy(false);
    setProblem(why);
  };

  return (
    <View style={[styles.fill, { backgroundColor: colors.canvas }]}>
      <PinnedBarScope
        bar={
          <PinnedActionBar background={colors.surface} style={styles.foot}>
            {asking && actions ? (
              <>
                <PrimaryButton
                  tone="destructive"
                  label={groupActionText("back", count)}
                  loading={busy}
                  onPress={() => void back()}
                />
                <TextButton
                  label={t(
                    "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.8",
                  )}
                  onPress={() => {
                    onAsking(false);
                    setProblem(null);
                  }}
                />
              </>
            ) : (
              <>
                {actions ? (
                  <>
                    <PrimaryButton
                      tone="secondary"
                      label={groupActionText("move", count)}
                      onPress={onMove}
                    />
                    <PrimaryButton
                      tone="secondary"
                      label={t("mobile.week-pm.backToBacklog")}
                      onPress={() => {
                        setReason("");
                        setProblem(null);
                        onAsking(true);
                      }}
                    />
                  </>
                ) : null}
                <TextButton
                  label={t(
                    "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.11",
                  )}
                  onPress={onClose}
                />
              </>
            )}
          </PinnedActionBar>
        }
      >
        {(clearance) => (
          <ScrollView
            style={styles.fill}
            contentContainerStyle={[
              styles.body,
              { paddingBottom: clearance ?? spacing.lg },
            ]}
          >
            {asking && actions ? (
              <>
                <HumText
                  type="title-section"
                  accessibilityRole="header"
                  color={colors.textPrimary}
                >
                  {groupActionText("back", count)}
                </HumText>
                <HumText type="body" color={colors.textSecondary}>
                  {backBodyText(tile.orders.map(codeOf), day, actions.shift)}
                </HumText>
                <ReasonField
                  label={t("mobile.week-pm.reason")}
                  value={reason}
                  onChange={(v) => {
                    setReason(v);
                    setProblem(null);
                  }}
                  message={problem}
                />
              </>
            ) : (
              <>
                <View style={styles.head}>
                  <HumText
                    type="title-section"
                    accessibilityRole="header"
                    color={colors.textPrimary}
                    style={styles.fill}
                  >
                    {weekPmKindText("group", count, true)}
                  </HumText>
                  {/* The total stays whole beside the head. */}
                  <HumText
                    type="title-section"
                    mono
                    color={colors.textPrimary}
                    lines={{ normal: 1, large: 1 }}
                  >
                    {t(
                      "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.3",
                      {
                        formatHours: formatHours(tile.hours),
                      },
                    )}
                  </HumText>
                </View>
                <HumText type="body" color={colors.textPrimary}>
                  {tile.assetName}
                </HumText>
                <HumText type="meta" color={colors.textSecondary}>
                  {where}
                </HumText>
                <PmReading
                  reading={group?.reading ?? null}
                  status={
                    group
                      ? t("mobile.week-pm.groupReading", {
                          status: group.status,
                          reason: lowerFirst(group.reason),
                        })
                      : null
                  }
                  reason={group ? null : shared}
                  noForecast={false}
                />

                <HumText
                  type="meta"
                  accessibilityRole="header"
                  color={colors.textSecondary}
                  style={styles.section}
                >
                  {t("mobile.week-pm.workOrders", { count })}
                </HumText>
                {tile.orders.map((wo, i) => {
                  const pm = tile.pms[i];
                  const lines = pm
                    ? weekPmSheetLines(pm, weekPmFormat, weekStart)
                    : null;
                  const meta = t(
                    "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.15",
                    {
                      formatHours: formatHours(wo.estimated_hours ?? 0),
                      workOrderStatusLabels: workOrderStatusLabels[wo.status],
                    },
                  );
                  return (
                    <Press
                      key={wo.id}
                      label={spokenParts([
                        wo.title,
                        codeOf(wo),
                        meta,
                        ...(lines?.due ? [lowerFirst(lines.due)] : []),
                        ...(lines?.onTime ? [lowerFirst(lines.onTime)] : []),
                      ])}
                      onPress={() => onOpenOrder(wo.id)}
                      style={[
                        styles.member,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.hairline,
                        },
                      ]}
                    >
                      <View style={styles.memberText}>
                        <HumText
                          type="body"
                          color={colors.textPrimary}
                          style={styles.bold}
                        >
                          {wo.title}
                        </HumText>
                        <HumText type="meta" mono color={colors.textSecondary}>
                          {unbroken(codeOf(wo))}
                        </HumText>
                        <HumText type="meta" color={colors.textSecondary}>
                          {meta}
                        </HumText>
                        {lines?.due ? (
                          <HumText type="meta" color={colors.textSecondary}>
                            {lines.due}
                          </HumText>
                        ) : null}
                        {lines?.onTime ? (
                          <View style={styles.line}>
                            {lines.noForecast ? (
                              <Icon
                                name="no-forecast"
                                size={iconSize.small}
                                color={colors.textSecondary}
                              />
                            ) : null}
                            <HumText
                              type="meta"
                              color={colors.textSecondary}
                              style={styles.fill}
                            >
                              {lines.onTime}
                            </HumText>
                          </View>
                        ) : null}
                      </View>
                      <Icon
                        name="chevron-right"
                        size={iconSize.compact}
                        color={colors.textMuted}
                      />
                    </Press>
                  );
                })}
                <HumText type="meta" color={colors.textSecondary}>
                  {t("mobile.week-pm.separate")}
                </HumText>
              </>
            )}
          </ScrollView>
        )}
      </PinnedBarScope>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    gap: spacing.sm,
  },
  head: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  section: { marginTop: spacing.md },
  member: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    minHeight: 48,
  },
  memberText: { flex: 1, gap: 2 },
  bold: { fontWeight: "600" },
  line: { flexDirection: "row", alignItems: "flex-start", gap: spacing.unit },
  foot: { gap: spacing.sm },
});
