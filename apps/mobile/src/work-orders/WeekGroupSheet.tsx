import { t } from "@hum/i18n/mobile";
import {
  type JobConflict,
  spokenParts,
  type WeekGroupedPmTile,
  weekPmGroupLines,
  weekPmKindText,
  weekPmSharedText,
  weekPmSheetLines,
  workOrderStatusLabels,
} from "@hum/session";
import { spacing, workOrderStatusIcon } from "@hum/tokens";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SectionTitle, Tag } from "../asset-types/ui";
import { PrimaryButton, TextButton } from "../auth/ui";
import { KeyboardRoom } from "../shell/keyboard-room";
import { largeTextScale } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, useShell } from "../shell/ui";
import { useFormChanged } from "../sites/leave-form.ts";
import { Panel, StatusLine } from "./blocks";
import { codeOf, unbroken } from "./model.ts";
import { statusLook } from "./status-color.ts";
import { WeekRow } from "./WeekAgendaRows";
import { ConflictItems } from "./WeekConflicts";
import { ReasonField } from "./WeekLockSheets";
import { PmReading } from "./WeekPmParts";
import { estimateText } from "./week-hours.ts";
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
  conflicts = [],
  onOpenOrder,
  onMove,
  onBack,
  onClose,
  asking,
  onAsking,
  onChanged,
}: {
  tile: WeekGroupedPmTile;
  day: string;
  /** `Wed 16 Dec · Day shift · Crew A`. */
  where: string;
  weekStart: string;
  /** Move both and Back to backlog with the shift's name for the move-back body; null hides them. */
  actions: { shift: string } | null;
  /** Everything its members clash with this week (#1704). */
  conflicts?: readonly JobConflict[];
  onOpenOrder: (id: string) => void;
  onMove: () => void;
  /** Moves every member back with one reason; says why when none moved. */
  onBack: (reason: string) => Promise<string | null>;
  onClose: () => void;
  /** The sheet is asking for the move-back reason. */
  asking: boolean;
  onAsking: (asking: boolean) => void;
  onChanged: (changed: boolean) => void;
}) {
  const { colors, type, platform, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useFormChanged(asking && !busy && reason !== "", onChanged);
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
    <KeyboardRoom
      enabled={platform === "ios"}
      style={[styles.fill, { backgroundColor: colors.canvas }]}
    >
      <PinnedBarScope
        bar={
          <PinnedActionBar style={styles.foot}>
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
                  onPress={() => onAsking(false)}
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
            keyboardShouldPersistTaps="handled"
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
                <HumText
                  type="body"
                  text={type.fact}
                  color={colors.textSecondary}
                >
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
                <View style={[styles.head, large && styles.stacked]}>
                  <HumText
                    type="title-section"
                    accessibilityRole="header"
                    color={colors.textPrimary}
                    style={large ? undefined : styles.fill}
                  >
                    {weekPmKindText("group", count, true)}
                  </HumText>
                  {/* The total stays whole: beside the head, under it at large text. */}
                  <HumText
                    type="title-section"
                    tabular
                    color={colors.textPrimary}
                  >
                    {estimateText(tile.hours)}
                  </HumText>
                </View>
                <HumText
                  type="body"
                  text={type.fact}
                  color={colors.textPrimary}
                >
                  {tile.assetName}
                </HumText>
                <Tag label={where} />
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

                {conflicts.length > 0 ? (
                  <ConflictItems
                    conflicts={conflicts}
                    onOpenOrder={onOpenOrder}
                  />
                ) : null}

                <SectionTitle
                  title={t("mobile.week-pm.workOrders", { count })}
                  style={styles.section}
                />
                <Panel>
                  {tile.orders.map((wo, i) => {
                    const pm = tile.pms[i];
                    const lines = pm
                      ? weekPmSheetLines(pm, weekPmFormat, weekStart)
                      : null;
                    const hours = estimateText(wo.estimated_hours ?? 0);
                    const status = workOrderStatusLabels[wo.status];
                    return (
                      <WeekRow
                        key={wo.id}
                        label={spokenParts([
                          wo.title,
                          codeOf(wo),
                          `${hours} · ${status}`,
                          ...(lines?.due ? [lowerFirst(lines.due)] : []),
                          ...(lines?.onTime ? [lowerFirst(lines.onTime)] : []),
                        ])}
                        onPress={() => onOpenOrder(wo.id)}
                      >
                        <HumText
                          type="body"
                          text={type.rowTitle}
                          color={colors.textPrimary}
                        >
                          {wo.title}
                        </HumText>
                        <HumText
                          type="meta"
                          text={type.rowMeta}
                          mono
                          color={colors.textSecondary}
                        >
                          {unbroken(codeOf(wo))}
                        </HumText>
                        <Tag label={hours} />
                        <StatusLine
                          icon={workOrderStatusIcon[wo.status]}
                          label={status}
                          {...statusLook(colors, wo.status)}
                          size="row"
                        />
                        {lines?.due ? <Tag label={lines.due} /> : null}
                        {lines?.onTime ? (
                          <Tag
                            icon={lines.noForecast ? "no-forecast" : undefined}
                            label={lines.onTime}
                          />
                        ) : null}
                      </WeekRow>
                    );
                  })}
                </Panel>
                <Tag label={t("mobile.week-pm.separate")} />
              </>
            )}
          </ScrollView>
        )}
      </PinnedBarScope>
    </KeyboardRoom>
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
  stacked: { flexDirection: "column", gap: 0 },
  section: { marginTop: spacing.md },
  foot: { gap: spacing.sm },
});
