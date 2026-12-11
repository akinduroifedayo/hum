import { t } from "@hum/i18n/mobile";
import {
  buildPlannerWeek,
  capacityRatioText,
  dayAgendaOf,
  dayLabel,
  defaultAgendaDay,
  excessDeltaText,
  formatHours,
  liveCrews,
  liveShifts,
  overCapacityText,
  type PlannerPlaceRef,
  previewPlacement,
  shiftHoursLabel,
  shiftWeek,
  siteToday,
  siteWorkers,
  type WeekGroupedPmTile,
  weekStartOf,
  workOrderStatusLabels,
} from "@hum/session";
import { iconSize, radius, spacing } from "@hum/tokens";
import { useEffect, useMemo, useState } from "react";
import { Modal, ScrollView, StyleSheet, View } from "react-native";
import { PrimaryButton, TextButton } from "../auth/ui";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import {
  MoreControl,
  PageTitle,
  ScreenBar,
  Snackbar,
  useArrivalFocus,
} from "../sites/ui";
import { DraftWeekSheet } from "./DraftWeekSheet";
import { draftCopy } from "./draft-week.ts";
import { codeOf, unbroken } from "./model.ts";
import { ScheduleChangesScreen } from "./ScheduleChangesScreen";
import { useWeekControls } from "./useWeekControls.ts";
import { LockWeekSheet, ReasonField, UnlockWeekSheet } from "./WeekLockSheets";
import {
  BreakInMarker,
  DialogFailure,
  ProposalRow,
  WeekBandGroup,
  type WeekOptionsMenuProps,
  WeekOptionsSheet,
} from "./WeekParts";
import type { PhoneWorkOrders } from "./WorkOrdersScreen";
import {
  lockedMoveOf,
  lockPreviewOf,
  moveReasonMessage,
  unlockBody,
  unlockTitle,
  weekCopy,
} from "./week-lock.ts";
import { WeekOptionsMenu } from "./week-options";

/**
 * The week's bar on a pushed screen (#717): Back to Work orders, the sync
 * pill, and More only when the week has options to show. No title: it stays
 * in the content.
 */
export function WeekBar({
  onClose,
  onOptions,
  menu,
}: {
  onClose: () => void;
  onOptions: (() => void) | null;
  /** The options for iOS's pull-down; Android's More opens the sheet instead. */
  menu?: Omit<WeekOptionsMenuProps, "label">;
}) {
  return (
    <ScreenBar
      kind="screen"
      title={null}
      back={{
        label: t(
          "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.back.label",
        ),
        onPress: onClose,
      }}
      trailing={
        onOptions ? (
          WeekOptionsMenu && menu ? (
            <WeekOptionsMenu label={weekCopy.options} {...menu} />
          ) : (
            <MoreControl label={weekCopy.options} onPress={onOptions} />
          )
        ) : undefined
      }
    />
  );
}

export interface PlannerWeekScreenProps {
  data: PhoneWorkOrders;
  onClose: () => void;
  onOpenOrder: (id: string) => void;
  onMessage: (text: string) => void;
}

interface PhonePlacementDraft {
  orderId: string;
  day: string;
  shiftId: string;
  crewId: string;
  leadId: string;
}

export function PlannerWeekScreen({
  data,
  onClose,
  onOpenOrder,
  onMessage,
}: PlannerWeekScreenProps) {
  const { colors, fontScale } = useShell();
  const bottomInset = useBottomInset();
  const large = fontScale >= largeTextScale;
  const canSchedule = data.may("planWorkOrders");

  const today = useMemo(
    () => siteToday(new Date(), data.timeZone),
    [data.timeZone],
  );
  const [weekStart, setWeekStart] = useState<string>(() => weekStartOf(today));
  const [selectedDay, setSelectedDay] = useState<string>(today);
  const [backlogOpen, setBacklogOpen] = useState(false);
  const [groupedModal, setGroupedModal] = useState<WeekGroupedPmTile | null>(
    null,
  );
  const [placement, setPlacement] = useState<PhonePlacementDraft | null>(null);
  const [placeError, setPlaceError] = useState<string | null>(null);
  // A move in a locked week asks for a reason (#175).
  const [placeReason, setPlaceReason] = useState("");
  const [placeReasonError, setPlaceReasonError] = useState<string | null>(null);
  const [placeBusy, setPlaceBusy] = useState(false);

  const assetRefs = useMemo<PlannerPlaceRef[]>(
    () => data.assets.map((a) => ({ id: a.id, code: a.code, name: a.name })),
    [data.assets],
  );
  const placeRefs = useMemo<PlannerPlaceRef[]>(
    () => data.places.map((p) => ({ id: p.id, code: p.code, name: p.name })),
    [data.places],
  );

  const week = useMemo(
    () =>
      buildPlannerWeek({
        weekStart,
        orders: data.orders,
        shifts: data.schedule.shifts,
        crews: data.schedule.crews,
        people: data.schedule.people,
        assets: assetRefs,
        places: placeRefs,
      }),
    [weekStart, data.orders, data.schedule, assetRefs, placeRefs],
  );

  // Locked weeks and Draft week (#175).
  const {
    api,
    lock,
    band,
    reportFailed,
    lockKind,
    dialog,
    setDialog,
    dialogBusy,
    dialogFailed,
    setDialogFailed,
    weekCall,
    changesOpen,
    setChangesOpen,
    optionsOpen,
    setOptionsOpen,
    draft,
    dispatch,
    draftCtx,
    startDraft,
    stopDraft,
    confirmDraft,
    toast,
    setToast,
    options,
    optionsNote,
    pickOption,
    openOptions,
  } = useWeekControls({
    data,
    weekStart,
    backlog: week.backlogAll.map((c) => c.order),
  });

  useEffect(() => {
    if (!week.days.some((d) => d.day === selectedDay)) {
      setSelectedDay(defaultAgendaDay(week, today));
    }
  }, [week, selectedDay, today]);

  const agenda = useMemo(
    () => dayAgendaOf(week, selectedDay),
    [week, selectedDay],
  );

  const activeShifts = useMemo(
    () => liveShifts(data.schedule.shifts),
    [data.schedule.shifts],
  );
  const activeCrews = useMemo(
    () => liveCrews(data.schedule.crews),
    [data.schedule.crews],
  );
  const workers = useMemo(
    () => siteWorkers(data.schedule.people),
    [data.schedule.people],
  );

  useBack(() => {
    if (draft.kind === "open") {
      dispatch(draft.editing ? { type: "edit", id: null } : { type: "cancel" });
      return true;
    }
    if (dialog) {
      if (!dialogBusy) setDialog(null);
      return true;
    }
    if (optionsOpen) {
      setOptionsOpen(false);
      return true;
    }
    if (changesOpen) {
      setChangesOpen(false);
      return true;
    }
    if (placement) {
      setPlacement(null);
      setPlaceError(null);
      return true;
    }
    if (groupedModal) {
      setGroupedModal(null);
      return true;
    }
    if (backlogOpen) {
      setBacklogOpen(false);
      return true;
    }
    onClose();
    return true;
  }, true);

  const placementOrder = placement
    ? (data.orders.find((o) => o.id === placement.orderId) ?? null)
    : null;
  const placing = placement !== null && placementOrder !== null;

  const preview = useMemo(() => {
    if (!placement || !placementOrder) return null;
    return previewPlacement({
      order: placementOrder,
      day: placement.day,
      shiftId: placement.shiftId || null,
      crewId: placement.crewId || null,
      shifts: data.schedule.shifts,
      crews: data.schedule.crews,
      orders: data.orders,
    });
  }, [placement, placementOrder, data.schedule, data.orders]);

  const lockedMove =
    placement && placementOrder && lock && placementOrder.status !== "approved"
      ? lockedMoveOf(lock.rows, placementOrder, placement.day)
      : null;

  const openPlace = (orderId: string) => {
    if (!canSchedule) return;
    const order = data.orders.find((o) => o.id === orderId);
    if (!order) return;
    setPlaceReason("");
    setPlaceReasonError(null);
    const crewId = order.crew_id ?? activeCrews[0]?.id ?? "";
    const crew = activeCrews.find((c) => c.id === crewId);
    const shiftId =
      order.scheduled_shift_id ?? crew?.shift_id ?? activeShifts[0]?.id ?? "";
    setPlaceError(null);
    setPlacement({
      orderId,
      day: order.scheduled_day ?? selectedDay,
      shiftId,
      crewId,
      leadId: order.lead_id ?? "",
    });
  };

  const confirmPlacement = () => {
    if (!placement || !placementOrder || !preview) return;
    if (!preview.ok) {
      setPlaceError(preview.message);
      return;
    }
    if (preview.needsPlanFirst) {
      const moved = data.move(placementOrder.id, {
        kind: "plan",
        from: placementOrder.status,
      });
      if (!moved.ok) {
        setPlaceError(
          t(
            "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.confirmPlacement",
          ),
        );
        return;
      }
      onMessage(
        t(
          "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.confirmPlacement.2",
          { codeOf: codeOf(placementOrder) },
        ),
      );
      return;
    }
    const changes = {
      lead_id: placement.leadId || null,
      crew_id: placement.crewId || null,
      scheduled_day: placement.day,
      scheduled_shift_id: placement.shiftId,
    };
    if (lockedMove?.reason) {
      const problem = moveReasonMessage(placeReason);
      if (problem) {
        setPlaceReasonError(problem);
        return;
      }
      // Online, the reason goes with the move; offline the move still
      // saves on the device and shows as pending.
      if (api) {
        void moveWithReason(placementOrder, changes, preview.shift.name);
        return;
      }
    }
    const res = data.plan(
      placementOrder.id,
      changes,
      placementOrder.status === "planned" ? "scheduled" : undefined,
      lockedMove?.reason ? placeReason.trim() : undefined,
    );
    if (!res.ok) {
      setPlaceError(
        t(
          "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.confirmPlacement.3",
        ),
      );
      return;
    }
    if (placementOrder.status === "planned") {
      const scheduled = data.move(placementOrder.id, {
        kind: "schedule",
        from: "planned",
      });
      if (!scheduled.ok) {
        setPlaceError(
          t(
            "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.confirmPlacement.4",
          ),
        );
        return;
      }
    }
    onMessage(
      t(
        "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.confirmPlacement.5",
        {
          codeOf: codeOf(placementOrder),
          dayLabel: dayLabel(placement.day),
          name: preview.shift.name,
        },
      ),
    );
    setPlacement(null);
    setBacklogOpen(false);
  };

  const moveWithReason = async (
    order: NonNullable<typeof placementOrder>,
    changes: Parameters<PhoneWorkOrders["plan"]>[1],
    shiftName: string,
  ) => {
    if (!api || !changes.scheduled_day) return;
    setPlaceBusy(true);
    const moved = await api.move(order.id, changes, placeReason.trim());
    const scheduled =
      moved.kind === "ok" && order.status === "planned"
        ? await api.schedule(order.id)
        : moved;
    setPlaceBusy(false);
    if (moved.kind !== "ok") {
      setPlaceError(
        t(
          "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.moveWithReason",
        ),
      );
      return;
    }
    data.week?.refresh();
    onMessage(
      scheduled.kind === "ok"
        ? t(
            "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.moveWithReason.2",
            {
              codeOf: codeOf(order),
              dayLabel: dayLabel(changes.scheduled_day),
              shiftName,
            },
          )
        : t(
            "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.moveWithReason.3",
            {
              codeOf: codeOf(order),
              dayLabel: dayLabel(changes.scheduled_day),
            },
          ),
    );
    setPlacement(null);
    setBacklogOpen(false);
  };

  // The week and Schedule changes are the two route visits here: focus on
  // the week's constant title on arrival and on the way back, never on a
  // week step, sheet or refresh (#754). Schedule changes heads its own
  // screen: that visit never waits out here.
  const changesShown = Boolean(changesOpen && lock);
  const arrival = useArrivalFocus(
    changesShown ? "changes" : "week",
    changesShown,
    null,
  );

  if (changesOpen && lock)
    return (
      <ScheduleChangesScreen
        view={lock.view}
        weekStart={weekStart}
        siteName={data.siteName}
        timeZone={data.timeZone}
        onBack={() => setChangesOpen(false)}
        failed={reportFailed}
        onRetry={() => data.week?.refresh()}
      />
    );

  return (
    <View style={[styles.fill, { backgroundColor: colors.canvas }]}>
      <WeekBar
        onClose={onClose}
        // More only with an action to pick: the offline note alone isn't
        // one (design lead, #717 issuecomment-7561665155).
        onOptions={options.length > 0 ? openOptions : null}
        menu={{ options, note: optionsNote, onPick: pickOption }}
      />

      <ScrollView
        style={styles.fill}
        contentContainerStyle={[
          styles.body,
          { paddingBottom: bottomInset + spacing["2xl"] },
        ]}
      >
        <View style={styles.headerBlock}>
          {/* One title, here on both platforms: the Android bar holds
              Back, the sync pill and More, with no title (#717). */}
          <PageTitle ref={arrival.title}>
            {t("mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen")}
          </PageTitle>
          <View style={styles.metaLine}>
            <HumText type="meta" color={colors.textSecondary}>
              {lockKind === "locked" ? `${data.siteName} ·` : data.siteName}
            </HumText>
            {lockKind === "locked" ? (
              // The lock and its word wrap together, never off the edge (#175).
              <View style={styles.lockedTag}>
                <Icon name="lock" size={14} color={colors.textSecondary} />
                <HumText type="meta" color={colors.textSecondary}>
                  {weekCopy.locked}
                </HumText>
              </View>
            ) : null}
          </View>
        </View>

        {draft.kind === "preparing" ||
        draft.kind === "nothing" ||
        draft.kind === "failed" ? (
          <ProposalRow
            state={draft.kind}
            weekStart={weekStart}
            onStop={stopDraft}
            onRetry={() => void startDraft()}
            onDismiss={() => dispatch({ type: "dismiss" })}
          />
        ) : null}

        {/* Week stepper */}
        <View
          style={[
            styles.stepper,
            {
              backgroundColor: colors.surface,
              borderColor: colors.hairlineStrong,
            },
          ]}
        >
          <Press
            label={t(
              "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label",
            )}
            onPress={() => setWeekStart((w) => shiftWeek(w, -1))}
            style={styles.stepBtn}
          >
            <Icon name="chevron-left" size={18} color={colors.textPrimary} />
          </Press>
          <HumText type="meta" mono color={colors.textPrimary}>
            {week.rangeLabel}
          </HumText>
          <Press
            label={t(
              "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.2",
            )}
            onPress={() => setWeekStart((w) => shiftWeek(w, 1))}
            style={styles.stepBtn}
          >
            <Icon name="chevron-right" size={18} color={colors.textPrimary} />
          </Press>
        </View>

        {reportFailed ? (
          <DialogFailure
            text={t(
              "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.text",
            )}
            onRetry={() => data.week?.refresh()}
          />
        ) : lockKind !== "never" ? (
          <WeekBandGroup
            band={band}
            onOpenChanges={() => setChangesOpen(true)}
          />
        ) : null}

        {/* 7-day strip */}
        <View style={[styles.dayStrip, large && styles.dayStripWrap]}>
          {week.days.map((d) => {
            const active = d.day === selectedDay;
            return (
              <Press
                key={d.day}
                label={`${d.label}, ${capacityRatioText(d.plannedHours, d.availableHours)}${d.overloaded ? `, ${overCapacityText(d.excessHours)}` : ""}`}
                state={{ selected: active }}
                onPress={() => setSelectedDay(d.day)}
                style={[
                  styles.dayCell,
                  {
                    backgroundColor: active
                      ? colors.textPrimary
                      : colors.surface,
                    borderColor: active ? colors.textPrimary : colors.hairline,
                  },
                ]}
              >
                <HumText
                  type="meta"
                  color={active ? colors.surface : colors.textSecondary}
                >
                  {d.shortWeekday}
                </HumText>
                <HumText
                  type="body"
                  mono
                  color={active ? colors.surface : colors.textPrimary}
                >
                  {String(d.dayNumber)}
                </HumText>
              </Press>
            );
          })}
        </View>

        {/* Selected day overload summary */}
        <View
          style={[
            styles.daySummary,
            { borderBottomColor: colors.hairline },
            large && styles.stackGap,
          ]}
        >
          <View>
            <HumText type="title-section" color={colors.textPrimary}>
              {agenda.day.label}
            </HumText>
            <HumText type="meta" color={colors.textSecondary}>
              {t("mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.2")}
            </HumText>
          </View>
          <View style={large ? undefined : styles.rightAlign}>
            <HumText type="title-section" mono color={colors.textPrimary}>
              {capacityRatioText(
                agenda.day.plannedHours,
                agenda.day.availableHours,
              )}
            </HumText>
            {agenda.day.overloaded ? (
              <View style={styles.overLine}>
                <Icon
                  name="warning"
                  size={iconSize.compact}
                  color={colors.redlineText}
                />
                <HumText type="meta" mono color={colors.redlineText}>
                  {overCapacityText(agenda.day.excessHours)}
                </HumText>
              </View>
            ) : null}
          </View>
        </View>

        {/* Working crews in web grid order */}
        {agenda.workingCrews.map((crew) => (
          <View
            key={crew.rowId}
            style={[
              styles.crewCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.hairline,
              },
            ]}
          >
            <View style={[styles.crewHeader, large && styles.stackGap]}>
              <View style={styles.fill}>
                <HumText
                  type="body"
                  color={colors.textPrimary}
                  style={styles.bold}
                >
                  {crew.name}
                </HumText>
                <HumText type="meta" color={colors.textSecondary}>
                  {crew.shiftLabel}
                  {crew.hoursLabel ? ` · ${crew.hoursLabel}` : ""}
                </HumText>
              </View>
              <View style={large ? undefined : styles.rightAlign}>
                <HumText type="meta" mono color={colors.textPrimary}>
                  {capacityRatioText(crew.plannedHours, crew.availableHours)}
                </HumText>
                {crew.overloaded ? (
                  <View style={styles.overLine}>
                    <Icon
                      name="warning"
                      size={iconSize.compact}
                      color={colors.redlineText}
                    />
                    <HumText type="meta" mono color={colors.redlineText}>
                      {excessDeltaText(crew.excessHours)}
                    </HumText>
                  </View>
                ) : null}
              </View>
            </View>

            {crew.tiles.map((tile) =>
              tile.kind === "pm_group" ? (
                <Press
                  key={tile.id}
                  label={t(
                    "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.3",
                    {
                      assetName: tile.assetName,
                      length: tile.orders.length,
                      formatHours: formatHours(tile.hours),
                    },
                  )}
                  onPress={() => setGroupedModal(tile)}
                  style={[
                    styles.tile,
                    {
                      backgroundColor: colors.surfaceSubtle,
                      borderColor: colors.focus,
                    },
                  ]}
                >
                  <View style={styles.tileTop}>
                    <HumText type="meta" mono color={colors.textPrimary}>
                      {unbroken(tile.assetCode ?? tile.assetName)}
                    </HumText>
                    <HumText type="meta" mono color={colors.textSecondary}>
                      {t(
                        "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.3",
                        { formatHours: formatHours(tile.hours) },
                      )}
                    </HumText>
                  </View>
                  <HumText type="body" color={colors.textPrimary}>
                    {tile.assetName}
                  </HumText>
                  <HumText type="meta" color={colors.focus}>
                    {t(
                      "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.4",
                      { length: tile.orders.length },
                    )}
                  </HumText>
                </Press>
              ) : (
                <Press
                  key={tile.id}
                  label={t(
                    "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.6",
                    {
                      codeOf: codeOf(tile.order),
                      title: tile.order.title,
                      formatHours: formatHours(tile.hours),
                      value: tile.ready
                        ? ""
                        : t(
                            "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.4",
                            { join: tile.unmetLabels.join(", ") },
                          ),
                      value2: lock?.view.breakIn.has(tile.order.id)
                        ? t(
                            "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.5",
                          )
                        : "",
                    },
                  )}
                  onPress={() => onOpenOrder(tile.order.id)}
                  style={[
                    styles.tile,
                    {
                      backgroundColor: tile.ready
                        ? colors.surfaceSubtle
                        : colors.amberBg,
                      borderColor: tile.ready ? colors.hairline : colors.amber,
                    },
                  ]}
                >
                  <View style={styles.tileTop}>
                    <HumText type="meta" mono color={colors.textPrimary}>
                      {unbroken(codeOf(tile.order))}
                    </HumText>
                    <HumText type="meta" mono color={colors.textSecondary}>
                      {t(
                        "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.3",
                        { formatHours: formatHours(tile.hours) },
                      )}
                    </HumText>
                  </View>
                  <HumText type="body" color={colors.textPrimary}>
                    {tile.order.title}
                  </HumText>
                  {lock?.view.breakIn.has(tile.order.id) ? (
                    <BreakInMarker />
                  ) : null}
                  {!tile.ready ? (
                    <NotReadyLine labels={tile.unmetLabels} />
                  ) : null}
                </Press>
              ),
            )}
          </View>
        ))}

        {/* Combined off-shift crews line */}
        {agenda.offShiftLine ? (
          <View
            style={[
              styles.offLine,
              {
                backgroundColor: colors.surfaceSubtle,
                borderColor: colors.hairline,
              },
            ]}
          >
            <HumText type="meta" color={colors.textSecondary}>
              {agenda.offShiftLine}
            </HumText>
            <HumText type="meta" color={colors.textMuted}>
              {t("mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.6")}
            </HumText>
          </View>
        ) : null}

        {/* Backlog button */}
        <Press
          label={t(
            "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.7",
            {
              length: week.backlogAll.length,
              formatHours: formatHours(week.backlogHours),
            },
          )}
          onPress={() => setBacklogOpen(true)}
          style={[
            styles.backlogBar,
            {
              backgroundColor: colors.surface,
              borderColor: colors.hairlineStrong,
            },
          ]}
        >
          <HumText type="body" color={colors.textPrimary} style={styles.bold}>
            {t("mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.7", {
              length: week.backlogAll.length,
              formatHours: formatHours(week.backlogHours),
            })}
          </HumText>
          <Icon name="chevron-right" size={18} color={colors.textSecondary} />
        </Press>
      </ScrollView>

      <Modal
        visible={backlogOpen || placing}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() =>
          placing ? setPlacement(null) : setBacklogOpen(false)
        }
      >
        {placement && placementOrder ? (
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
                {placementOrder.status === "approved"
                  ? t(
                      "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.8",
                      { codeOf: codeOf(placementOrder) },
                    )
                  : t(
                      "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.9",
                      { codeOf: codeOf(placementOrder) },
                    )}
              </HumText>
              <TextButton
                label={t(
                  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.8",
                )}
                onPress={() => setPlacement(null)}
              />
            </View>
            <ScrollView
              style={styles.fill}
              contentContainerStyle={[
                styles.body,
                { paddingBottom: bottomInset + spacing["2xl"] },
              ]}
            >
              <HumText
                type="body"
                color={colors.textPrimary}
                style={styles.bold}
              >
                {placementOrder.title}
              </HumText>

              <HumText type="meta" color={colors.textSecondary}>
                {t("mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.10")}
              </HumText>
              <View style={styles.choiceWrap}>
                {week.days.map((d) => (
                  <Press
                    key={d.day}
                    label={d.label}
                    state={{ selected: placement.day === d.day }}
                    onPress={() =>
                      setPlacement((p) => (p ? { ...p, day: d.day } : p))
                    }
                    style={[
                      styles.choiceBtn,
                      {
                        backgroundColor:
                          placement.day === d.day
                            ? colors.surfaceElevated
                            : colors.surface,
                        borderColor:
                          placement.day === d.day
                            ? colors.textPrimary
                            : colors.hairline,
                      },
                    ]}
                  >
                    <HumText type="meta" color={colors.textPrimary}>
                      {`${d.shortWeekday} ${d.dayNumber}`}
                    </HumText>
                  </Press>
                ))}
              </View>

              <HumText type="meta" color={colors.textSecondary}>
                {t("mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.11")}
              </HumText>
              <View style={styles.choiceWrap}>
                {activeCrews.map((c) => {
                  const selected = placement.crewId === c.id;
                  return (
                    <Press
                      key={c.id}
                      label={c.name}
                      state={{ selected }}
                      onPress={() =>
                        setPlacement((p) =>
                          p
                            ? {
                                ...p,
                                crewId: c.id,
                                shiftId: c.shift_id ?? p.shiftId,
                              }
                            : p,
                        )
                      }
                      style={[
                        styles.choiceBtn,
                        {
                          backgroundColor: selected
                            ? colors.surfaceElevated
                            : colors.surface,
                          borderColor: selected
                            ? colors.textPrimary
                            : colors.hairline,
                        },
                      ]}
                    >
                      <HumText type="meta" color={colors.textPrimary}>
                        {c.name}
                      </HumText>
                    </Press>
                  );
                })}
              </View>

              {workers.length > 0 ? (
                <>
                  <HumText type="meta" color={colors.textSecondary}>
                    {t(
                      "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.12",
                    )}
                  </HumText>
                  <View style={styles.choiceWrap}>
                    {workers.map((w) => {
                      const selected = placement.leadId === w.id;
                      return (
                        <Press
                          key={w.id}
                          label={w.name}
                          state={{ selected }}
                          onPress={() =>
                            setPlacement((p) =>
                              p ? { ...p, leadId: selected ? "" : w.id } : p,
                            )
                          }
                          style={[
                            styles.choiceBtn,
                            {
                              backgroundColor: selected
                                ? colors.surfaceElevated
                                : colors.surface,
                              borderColor: selected
                                ? colors.textPrimary
                                : colors.hairline,
                            },
                          ]}
                        >
                          <HumText type="meta" color={colors.textPrimary}>
                            {w.name}
                          </HumText>
                        </Press>
                      );
                    })}
                  </View>
                </>
              ) : null}

              {preview ? (
                preview.ok ? (
                  <View
                    style={[
                      styles.crewCard,
                      {
                        backgroundColor: colors.surfaceSubtle,
                        borderColor: colors.hairline,
                      },
                    ]}
                  >
                    <HumText type="meta" color={colors.textSecondary}>
                      {`${preview.dayLabel} · ${preview.shift.name} (${shiftHoursLabel(preview.shift)})`}
                    </HumText>
                    <HumText
                      type="body"
                      mono
                      color={
                        preview.overloadedAfter
                          ? colors.redlineText
                          : colors.textPrimary
                      }
                    >
                      {`${capacityRatioText(preview.beforePlanned, preview.availableHours)} → ${capacityRatioText(preview.afterPlanned, preview.availableHours)}${preview.overloadedAfter ? ` · ${excessDeltaText(preview.excessAfter)}` : ""}`}
                    </HumText>
                    {!preview.ready ? (
                      <NotReadyLine labels={preview.unmetLabels} />
                    ) : null}
                  </View>
                ) : (
                  <HumText type="meta" color={colors.redlineText}>
                    {preview.message}
                  </HumText>
                )
              ) : null}

              {lockedMove?.notInBaseline ? (
                <View style={styles.metaLine}>
                  <Icon name="break-in" size={16} color={colors.redline} />
                  <HumText
                    type="meta"
                    color={colors.textPrimary}
                    style={styles.fill}
                  >
                    {weekCopy.notInBaseline}
                  </HumText>
                </View>
              ) : null}

              {lockedMove?.reason ? (
                <ReasonField
                  label={weekCopy.moveReason}
                  helper={weekCopy.moveHelper}
                  value={placeReason}
                  onChange={(v) => {
                    setPlaceReason(v);
                    setPlaceReasonError(null);
                  }}
                  message={placeReasonError}
                />
              ) : null}

              {placeError ? (
                <HumText type="meta" color={colors.redlineText}>
                  {placeError}
                </HumText>
              ) : null}

              <PrimaryButton
                label={
                  placementOrder.status === "approved"
                    ? t(
                        "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.9",
                      )
                    : t(
                        "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.10",
                      )
                }
                disabled={!preview?.ok}
                loading={placeBusy}
                onPress={confirmPlacement}
              />
            </ScrollView>
          </View>
        ) : (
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
                {t(
                  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.13",
                  { length: week.backlogAll.length },
                )}
              </HumText>
              <TextButton
                label={t(
                  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.11",
                )}
                onPress={() => setBacklogOpen(false)}
              />
            </View>
            <ScrollView
              style={styles.fill}
              contentContainerStyle={[
                styles.body,
                { paddingBottom: bottomInset + spacing["2xl"] },
              ]}
            >
              {week.backlogAll.length === 0 ? (
                <HumText type="body" color={colors.textSecondary}>
                  {t(
                    "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.14",
                  )}
                </HumText>
              ) : (
                week.backlogAll.map((card) => (
                  <View
                    key={card.order.id}
                    style={[
                      styles.crewCard,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.hairline,
                      },
                    ]}
                  >
                    <View style={styles.tileTop}>
                      <HumText type="meta" mono color={colors.textPrimary}>
                        {unbroken(codeOf(card.order))}
                      </HumText>
                      <HumText type="meta" mono color={colors.textSecondary}>
                        {t(
                          "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.3",
                          { formatHours: formatHours(card.hours) },
                        )}
                      </HumText>
                    </View>
                    <HumText
                      type="body"
                      color={colors.textPrimary}
                      lines={{ normal: 2, large: "wrap" }}
                    >
                      {card.order.title}
                    </HumText>
                    <HumText type="meta" color={colors.textSecondary}>
                      {workOrderStatusLabels[card.order.status]}
                    </HumText>
                    {!card.ready ? (
                      <NotReadyLine labels={card.unmetLabels} />
                    ) : null}
                    {canSchedule ? (
                      <View style={styles.modalActions}>
                        {/* One primary per view (DESIGN.md): every card has
                            this, so it is the standard secondary (#801). */}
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
                          onPress={() => openPlace(card.order.id)}
                        />
                      </View>
                    ) : null}
                    {/* The quieter way in: a plain row, not a second button (#823). */}
                    <BacklogOpenRow
                      label={t(
                        "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.12",
                      )}
                      onPress={() => {
                        setBacklogOpen(false);
                        onOpenOrder(card.order.id);
                      }}
                    />
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        )}
      </Modal>

      {/* Grouped PMs modal */}
      <Modal
        visible={groupedModal !== null}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setGroupedModal(null)}
      >
        {groupedModal ? (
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
                {groupedModal.assetName}
              </HumText>
              <TextButton
                label={t(
                  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.11",
                )}
                onPress={() => setGroupedModal(null)}
              />
            </View>
            <ScrollView
              style={styles.fill}
              contentContainerStyle={[
                styles.body,
                { paddingBottom: bottomInset + spacing["2xl"] },
              ]}
            >
              {groupedModal.orders.map((wo) => (
                <Press
                  key={wo.id}
                  label={`${codeOf(wo)}, ${wo.title}`}
                  onPress={() => {
                    setGroupedModal(null);
                    onOpenOrder(wo.id);
                  }}
                  style={[
                    styles.crewCard,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.hairline,
                    },
                  ]}
                >
                  <View style={styles.tileTop}>
                    <HumText type="meta" mono color={colors.textPrimary}>
                      {unbroken(codeOf(wo))}
                    </HumText>
                    <HumText type="meta" mono color={colors.textSecondary}>
                      {t(
                        "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.15",
                        {
                          formatHours: formatHours(wo.estimated_hours ?? 0),
                          workOrderStatusLabels:
                            workOrderStatusLabels[wo.status],
                        },
                      )}
                    </HumText>
                  </View>
                  <HumText type="body" color={colors.textPrimary}>
                    {wo.title}
                  </HumText>
                </Press>
              ))}
            </ScrollView>
          </View>
        ) : null}
      </Modal>

      {dialog === "lock" ? (
        <LockWeekSheet
          preview={lockPreviewOf({
            week,
            orders: data.orders,
            weekStart,
            siteName: data.siteName,
            timeZone: data.timeZone,
          })}
          busy={dialogBusy}
          failed={dialogFailed}
          onLock={() => {
            if (api) void weekCall(() => api.lock(weekStart));
            else setDialogFailed(true);
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === "unlock" && lock ? (
        <UnlockWeekSheet
          title={unlockTitle(weekStart)}
          body={unlockBody(lock.view, data.timeZone)}
          busy={dialogBusy}
          failed={dialogFailed}
          onUnlock={(reason) => {
            if (api) void weekCall(() => api.unlock(weekStart, reason));
            else setDialogFailed(true);
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {optionsOpen ? (
        <WeekOptionsSheet
          options={options}
          note={optionsNote}
          onPick={pickOption}
          onClose={() => setOptionsOpen(false)}
        />
      ) : null}
      {draft.kind === "open" ? (
        <DraftWeekSheet
          state={draft}
          ctx={draftCtx}
          people={data.schedule.people}
          days={week.days.map((d) => ({
            day: d.day,
            label: d.label,
            short: `${d.shortWeekday} ${d.dayNumber}`,
          }))}
          crews={activeCrews}
          dispatch={dispatch}
          onConfirm={() => void confirmDraft()}
        />
      ) : null}
      {toast ? (
        <Snackbar
          text={toast}
          action={{
            label: draftCopy.openBacklog,
            onPress: () => {
              setToast(null);
              setBacklogOpen(true);
            },
          }}
          bottom={bottomInset + spacing.lg}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.md,
  },
  headerBlock: { gap: 2 },
  metaLine: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.unit,
  },
  lockedTag: { flexDirection: "row", alignItems: "center", gap: spacing.unit },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.unit,
    minHeight: 48,
  },
  stepBtn: {
    minWidth: 48,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  dayStrip: {
    flexDirection: "row",
    gap: 4,
  },
  dayStripWrap: {
    flexWrap: "wrap",
  },
  dayCell: {
    flex: 1,
    minWidth: 44,
    minHeight: 50,
    borderWidth: 1,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  daySummary: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  stackGap: {
    flexDirection: "column",
    alignItems: "flex-start",
    gap: spacing.unit,
  },
  rightAlign: { alignItems: "flex-end" },
  overLine: { flexDirection: "row", alignItems: "center", gap: spacing.unit },
  crewCard: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  crewHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  bold: { fontWeight: "600" },
  tile: {
    borderWidth: 1,
    borderRadius: radius.sm,
    padding: spacing.sm,
    gap: 4,
    minHeight: 48,
  },
  tileTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  offLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  backlogBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    minHeight: 50,
  },
  modalHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalActions: {
    gap: spacing.sm,
    marginTop: spacing.unit,
  },
  openRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    borderTopWidth: 1,
  },
  choiceWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.unit,
  },
  choiceBtn: {
    minHeight: 48,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
});

/**
 * A Backlog card's way into the work order (#823): a plain ink row with a
 * chevron, never a violet link. When the label wraps at large text sizes the
 * chevron stays beside its first line.
 */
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

/**
 * The amber not-ready line: the Hum warning icon, then the unmet checks.
 * DESIGN.md › Icons for every status and reason: never a text glyph.
 */
function NotReadyLine({ labels }: { labels: readonly string[] }) {
  const { colors } = useShell();
  return (
    <View style={styles.overLine}>
      <Icon name="warning" size={iconSize.compact} color={colors.amberText} />
      <HumText type="meta" color={colors.amberText}>
        {t("mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.5", {
          join: labels.join(", "),
        })}
      </HumText>
    </View>
  );
}
