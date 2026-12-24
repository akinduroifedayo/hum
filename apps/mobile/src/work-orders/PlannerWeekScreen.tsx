import { t } from "@hum/i18n/mobile";
import {
  buildPlannerWeek,
  capacityRatioText,
  dayAgendaOf,
  dayLabel,
  defaultAgendaDay,
  excessDeltaText,
  liveCrews,
  liveShifts,
  moveFrom,
  overCapacityText,
  type PlannerPlaceRef,
  previewPlacement,
  shiftHoursLabel,
  shiftWeek,
  siteToday,
  siteWorkers,
  unestimatedWork,
  type WeekGroupedPmTile,
  type WeekPmDaysWindow,
  type WorkOrder,
  weekStartOf,
} from "@hum/session";
import { iconSize, radius, spacing } from "@hum/tokens";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import type { AskParts } from "../ask/AskHum";
import { PrimaryButton, TextButton } from "../auth/ui";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { LoadFailedNote, SkeletonBars } from "../shell/states";
import { HumText, Press, useShell } from "../shell/ui";
import { useDisclosure } from "../shell/useDisclosure";
import {
  MoreControl,
  NoConnectionBanner,
  PageTitle,
  ScreenBar,
  Snackbar,
  useArrivalFocus,
} from "../sites/ui";
import { DraftWeekSheet } from "./DraftWeekSheet";
import { draftCopy } from "./draft-week.ts";
import { codeOf } from "./model.ts";
import { ScheduleChangesScreen } from "./ScheduleChangesScreen";
import { useWeekControls } from "./useWeekControls.ts";
import { useWeekPms } from "./useWeekPms.ts";
import { AgendaGroupRow, AgendaRow } from "./WeekAgendaRows";
import { WeekBacklogList } from "./WeekBacklogSheet";
import { WeekGroupSheet } from "./WeekGroupSheet";
import { LockWeekSheet, ReasonField, UnlockWeekSheet } from "./WeekLockSheets";
import {
  DialogFailure,
  ProposalRow,
  WeekBandGroup,
  type WeekOptionsMenuProps,
  WeekOptionsSheet,
  WeekTaskModal,
} from "./WeekParts";
import { NotReadyLine, PmReading, WeekLoadFailed } from "./WeekPmParts";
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
import {
  asLoadedText,
  backlogFootText,
  codesText,
  groupActionsShown,
  type InTurn,
  inTurnText,
  moveInTurn,
  placementReading,
  weekEmptyText,
  weekPmMetaText,
} from "./week-pm-phone.ts";

/**
 * The week's bar on a pushed screen (#717): Back to Work orders, the sync
 * pill, and More only when the week has options to show. No title: it stays
 * in the content.
 */
export function WeekBar({
  fromToday,
  returnLabel,
  onClose,
  onOptions,
  menu,
  ask,
}: {
  ask?: AskParts | null;
  fromToday?: boolean | undefined;
  /** The page Back returns to, when it isn't Today or Work orders. */
  returnLabel?: string | undefined;
  onClose: () => void;
  onOptions: (() => void) | null;
  /** The options for iOS's pull-down; Android's More opens the sheet instead. */
  menu?: Omit<WeekOptionsMenuProps, "label">;
}) {
  const more = onOptions ? (
    WeekOptionsMenu && menu ? (
      <WeekOptionsMenu label={weekCopy.options} {...menu} />
    ) : (
      <MoreControl label={weekCopy.options} onPress={onOptions} />
    )
  ) : undefined;
  return (
    <ScreenBar
      kind="screen"
      title={null}
      back={{
        label:
          returnLabel ??
          (fromToday
            ? t("mobile.shell.copy.tabLabels.home")
            : t(
                "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.back.label",
              )),
        onPress: onClose,
      }}
      trailing={
        ask ? (
          <View style={styles.barEnd}>
            {ask.trigger(true)}
            {more}
          </View>
        ) : (
          more
        )
      }
    />
  );
}

export interface PlannerWeekScreenProps {
  data: PhoneWorkOrders;
  ask?: AskParts | null;
  fromToday?: boolean | undefined;
  returnLabel?: string | undefined;
  /** Opens on this week with its recovery plan to review, once (#1265). */
  recoveryWeek?: string | undefined;
  onRecoveryStarted?: () => void;
  onClose: () => void;
  onOpenOrder: (id: string) => void;
  onMessage: (text: string) => void;
}

interface PhonePlacementDraft {
  /** One work order, or a #533 group placed together. */
  orderIds: string[];
  /** A group's shared window, for its reading. */
  shared: WeekPmDaysWindow | null;
  day: string;
  shiftId: string;
  crewId: string;
  leadId: string;
}

type Placed = { ok: true } | { ok: false; error: string };

export function PlannerWeekScreen({
  data,
  ask,
  fromToday,
  returnLabel,
  recoveryWeek,
  onRecoveryStarted,
  onClose,
  onOpenOrder,
  onMessage,
}: PlannerWeekScreenProps) {
  const { colors, fontScale, platform, scheme, reduceMotion } = useShell();
  const activeInk = scheme === "dark" ? colors.canvas : colors.textOnFill;
  const { width } = useWindowDimensions();
  const bottomInset = useBottomInset();
  const large = fontScale >= largeTextScale;
  const canSchedule = data.may("planWorkOrders");

  const today = useMemo(
    () => siteToday(new Date(), data.timeZone),
    [data.timeZone],
  );
  const [weekStart, setWeekStart] = useState<string>(
    () => recoveryWeek ?? weekStartOf(today),
  );
  const [selectedDay, setSelectedDay] = useState<string>(today);
  const [metrics, setMetrics] = useState(false);
  const summaryFade = useDisclosure(metrics);
  const strip = useRef<ScrollViewInstance>(null);
  const [stripWidth, setStripWidth] = useState(0);
  const dayWidth = Math.max(
    platform === "ios" ? 44 : 48,
    Math.ceil(44 * fontScale),
    Math.floor((stripWidth - 24) / 7),
  );
  const [backlogOpen, setBacklogOpen] = useState(false);
  const [groupedId, setGroupedId] = useState<string | null>(null);
  const [groupAsking, setGroupAsking] = useState(false);
  const [placement, setPlacement] = useState<PhonePlacementDraft | null>(null);
  const [placeError, setPlaceError] = useState<string | null>(null);
  // A move in a locked week asks for a reason (#175).
  const [placeReason, setPlaceReason] = useState("");
  const [placeReasonError, setPlaceReasonError] = useState<string | null>(null);
  const [placeBusy, setPlaceBusy] = useState(false);
  const [footHeight, setFootHeight] = useState(0);

  const assetRefs = useMemo<PlannerPlaceRef[]>(
    () => data.assets.map((a) => ({ id: a.id, code: a.code, name: a.name })),
    [data.assets],
  );
  const placeRefs = useMemo<PlannerPlaceRef[]>(
    () => data.places.map((p) => ({ id: p.id, code: p.code, name: p.name })),
    [data.places],
  );

  // The week's PMs (#533): saved on the phone, asked again whenever it can.
  const weekPms = useWeekPms({
    api: data.week?.api ?? null,
    saved: data.week?.saved ?? null,
    weekStart,
    revision: data.revision,
  });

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
        pms: weekPms.pms,
      }),
    [weekStart, data.orders, data.schedule, assetRefs, placeRefs, weekPms.pms],
  );
  const pmsView = weekPms.viewOf(
    week.hasPlacedWork || week.backlogAll.length > 0,
  );
  const pmById = useMemo(
    () => new Map((weekPms.pms ?? []).map((pm) => [pm.work_order_id, pm])),
    [weekPms.pms],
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
    needsReason,
    startRecovery,
    retryDraft,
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
  const mayRecover = canSchedule && api !== null;
  useEffect(() => {
    if (!recoveryWeek || !mayRecover) return;
    onRecoveryStarted?.();
    void startRecovery();
  }, [recoveryWeek, mayRecover]);

  useEffect(() => {
    if (!week.days.some((d) => d.day === selectedDay)) {
      setSelectedDay(defaultAgendaDay(week, today));
    }
  }, [week, selectedDay, today]);

  const agenda = useMemo(
    () => dayAgendaOf(week, selectedDay),
    [week, selectedDay],
  );

  useEffect(() => {
    const index = week.days.findIndex((d) => d.day === selectedDay);
    if (index >= 0 && stripWidth)
      strip.current?.scrollTo({
        x: Math.max(0, (dayWidth + 4) * index - (stripWidth - dayWidth) / 2),
        animated: false,
      });
  }, [dayWidth, selectedDay, stripWidth, week.days]);
  const unknownHours = unestimatedWork(week, agenda.day.day);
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
    if (groupedId) {
      if (groupAsking) setGroupAsking(false);
      else closeGroup();
      return true;
    }
    if (backlogOpen) {
      setBacklogOpen(false);
      return true;
    }
    onClose();
    return true;
  }, true);

  const placementOrders = useMemo(
    () =>
      placement
        ? placement.orderIds.flatMap((id) =>
            data.orders.filter((o) => o.id === id),
          )
        : [],
    [placement, data.orders],
  );
  const placementOrder = placementOrders[0] ?? null;
  const placing = placement !== null && placementOrder !== null;
  const placementCodes = codesText(placementOrders.map(codeOf));
  const planFirst = placementOrders.some((o) => o.status === "approved");

  const preview = useMemo(() => {
    const [first, ...rest] = placementOrders;
    if (!placement || !first) return null;
    return previewPlacement({
      order: [first, ...rest],
      day: placement.day,
      shiftId: placement.shiftId || null,
      crewId: placement.crewId || null,
      shifts: data.schedule.shifts,
      crews: data.schedule.crews,
      orders: data.orders,
    });
  }, [placement, placementOrders, data.schedule, data.orders]);

  // A locked week asks each member for the reason; one answer serves all.
  const lockedOf = (order: WorkOrder) =>
    placement && lock && order.status !== "approved"
      ? lockedMoveOf(lock.rows, order, placement.day)
      : null;
  const lockedMoves = placementOrders.map(lockedOf);
  const lockedMove = {
    reason: lockedMoves.some((m) => m?.reason),
    notInBaseline: lockedMoves.some((m) => m?.notInBaseline),
  };

  // The reading this placement would give; it warns and never disables.
  const reading = placement
    ? placementReading(
        placement.orderIds,
        (id) => pmById.get(id) ?? null,
        placement.day,
        placement.shared,
        weekStart,
      )
    : null;

  const openPlace = (
    orderIds: string[],
    shared: WeekPmDaysWindow | null = null,
  ) => {
    if (!canSchedule) return;
    const order = data.orders.find((o) => o.id === orderIds[0]);
    if (!order) return;
    setPlaceReason("");
    setPlaceReasonError(null);
    const crewId = order.crew_id ?? activeCrews[0]?.id ?? "";
    const crew = activeCrews.find((c) => c.id === crewId);
    const shiftId =
      order.scheduled_shift_id ?? crew?.shift_id ?? activeShifts[0]?.id ?? "";
    setPlaceError(null);
    setPlacement({
      orderIds,
      shared,
      day: order.scheduled_day ?? selectedDay,
      shiftId,
      crewId,
      leadId: order.lead_id ?? "",
    });
  };

  const closeGroup = () => {
    setGroupedId(null);
    setGroupAsking(false);
  };

  const closePlacement = () => {
    setPlacement(null);
    setBacklogOpen(false);
  };

  const codeOfId = (id: string) => {
    const order = data.orders.find((o) => o.id === id);
    return order ? codeOf(order) : id;
  };

  /** A group that only part moved: close, and say which moved and which did not. */
  const partMoved = (outcome: InTurn<string>) => {
    if (!outcome.failed) return false;
    if (outcome.moved.length === 0) {
      setPlaceError(outcome.failed.error);
      return true;
    }
    onMessage(inTurnText(outcome, codeOfId, outcome.failed.error));
    closePlacement();
    return true;
  };

  const confirmPlacement = async () => {
    if (!placement || !placementOrder || !preview || placeBusy) return;
    if (!preview.ok) {
      setPlaceError(preview.message);
      return;
    }
    if (preview.needsPlanFirst) {
      const approved = placementOrders.filter((o) => o.status === "approved");
      const outcome = await moveInTurn<string>(
        approved.map((o) => o.id),
        (id) =>
          data.move(id, { kind: "plan", from: "approved" }).ok
            ? { ok: true }
            : {
                ok: false,
                error: t(
                  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.confirmPlacement",
                ),
              },
      );
      if (partMoved(outcome)) return;
      onMessage(
        t(
          "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.confirmPlacement.2",
          { codeOf: codesText(approved.map(codeOf)) },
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
    if (lockedMove.reason) {
      const problem = moveReasonMessage(placeReason);
      if (problem) {
        setPlaceReasonError(problem);
        return;
      }
    }
    setPlaceBusy(true);
    setPlaceError(null);
    // Saved with its reason but not yet Scheduled (#175).
    const unscheduled: WorkOrder[] = [];
    let sent = false;
    const placeOne = async (order: WorkOrder): Promise<Placed> => {
      const reason = lockedOf(order)?.reason ? placeReason.trim() : undefined;
      // Online, the reason goes with the move; offline the move still
      // saves on the device and shows as pending.
      if (reason !== undefined && api) {
        const moved = await api.move(order.id, changes, reason);
        if (moved.kind !== "ok")
          return { ok: false, error: notSaved(placementOrders.length) };
        sent = true;
        if (order.status === "planned") {
          const scheduled = await api.schedule(order.id);
          if (scheduled.kind !== "ok") unscheduled.push(order);
        }
        return { ok: true };
      }
      const res = data.plan(
        order.id,
        changes,
        order.status === "planned" ? "scheduled" : undefined,
        reason,
      );
      if (!res.ok)
        return {
          ok: false,
          error: t(
            "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.confirmPlacement.3",
          ),
        };
      if (order.status === "planned") {
        const scheduled = data.move(order.id, {
          kind: "schedule",
          from: "planned",
        });
        if (!scheduled.ok)
          return {
            ok: false,
            error: t(
              "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.confirmPlacement.4",
            ),
          };
      }
      return { ok: true };
    };
    // A group moves one work order at a time and stops at the first refusal.
    const outcome = await moveInTurn<string>(
      placementOrders.map((o) => o.id),
      (id) => {
        const order = placementOrders.find((o) => o.id === id);
        return order ? placeOne(order) : { ok: true };
      },
    );
    setPlaceBusy(false);
    if (sent) data.week?.refresh();
    if (partMoved(outcome)) return;
    const scheduled = placementOrders.filter((o) => !unscheduled.includes(o));
    onMessage(
      [
        ...(scheduled.length > 0
          ? [
              t(
                "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.confirmPlacement.5",
                {
                  codeOf: codesText(scheduled.map(codeOf)),
                  dayLabel: dayLabel(placement.day),
                  name: preview.shift.name,
                },
              ),
            ]
          : []),
        ...(unscheduled.length > 0
          ? [
              t(
                "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.moveWithReason.3",
                {
                  codeOf: codesText(unscheduled.map(codeOf)),
                  dayLabel: dayLabel(placement.day),
                },
              ),
            ]
          : []),
      ].join(" "),
    );
    closePlacement();
  };

  // The opened group (#533), found again on each render so a move closes it.
  const groupTile =
    groupedId === null
      ? null
      : (agenda.workingCrews
          .flatMap((crew) => crew.tiles)
          .find(
            (tile): tile is WeekGroupedPmTile =>
              tile.kind === "pm_group" && tile.id === groupedId,
          ) ?? null);
  const groupFirst = groupTile?.orders[0] ?? null;
  const groupDay = groupFirst?.scheduled_day ?? agenda.day.day;
  const groupShift =
    data.schedule.shifts.find((s) => s.id === groupFirst?.scheduled_shift_id)
      ?.name ?? "";
  const groupCrew =
    data.schedule.crews.find((c) => c.id === groupFirst?.crew_id)?.name ?? null;

  // Back to backlog: every member back to Planned with the one reason.
  const moveGroupBack = async (
    tile: WeekGroupedPmTile,
    reason: string,
  ): Promise<string | null> => {
    const outcome = await moveInTurn<string>(
      tile.orders.map((o) => o.id),
      (id) =>
        data.move(id, moveFrom("scheduled", "back", reason)).ok
          ? { ok: true }
          : { ok: false, error: notSaved(tile.orders.length) },
    );
    if (outcome.failed && outcome.moved.length === 0)
      return outcome.failed.error;
    closeGroup();
    onMessage(
      outcome.failed
        ? inTurnText(outcome, codeOfId, outcome.failed.error)
        : t("mobile.week-pm.movedBack", {
            codes: codesText(tile.orders.map(codeOf)),
          }),
    );
    return null;
  };

  const pmMeta = pmsView.kind === "ready" ? weekPmMetaText(pmsView.pms) : null;
  const asLoaded =
    pmsView.kind === "ready" && pmsView.asLoaded !== null
      ? asLoadedText(pmsView.asLoaded, data.timeZone)
      : null;
  const empty = weekEmptyText(
    week.weekNumber,
    pmsView.kind === "ready" ? pmsView.pms : null,
  );
  // The pinned bar's height already holds the bottom inset.
  const aboveFoot = footHeight + spacing.sm;
  const retryNote =
    pmsView.kind === "ready" && pmsView.retry ? (
      <LoadFailedNote
        title={t("mobile.week-pm.loadFailedTitle")}
        body={t("mobile.week-pm.loadFailedBody")}
        action={{
          label: t("mobile.week-pm.tryAgain"),
          onPress: weekPms.retry,
        }}
        snackbarBottom={platform === "android" ? aboveFoot : undefined}
      />
    ) : null;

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
        fromToday={fromToday}
        returnLabel={returnLabel}
        onClose={onClose}
        // More only with an action to pick: the offline note alone isn't
        // one (design lead, #717 issuecomment-7561665155).
        onOptions={options.length > 0 ? openOptions : null}
        menu={{ options, note: optionsNote, onPick: pickOption }}
        ask={ask}
      />
      {ask?.strip}

      {/* The Backlog, pinned at the foot (#533). */}
      <PinnedBarScope
        onBarHeight={setFootHeight}
        bar={
          <PinnedActionBar>
            <Press
              label={backlogFootText(week.backlogAll, canSchedule)}
              onPress={() => setBacklogOpen(true)}
              style={[
                styles.backlogBar,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.hairlineStrong,
                },
              ]}
            >
              <HumText
                type="body"
                color={colors.textPrimary}
                style={[styles.bold, styles.fill]}
              >
                {backlogFootText(week.backlogAll, canSchedule)}
              </HumText>
              <Icon
                name="chevron-right"
                size={iconSize.compact}
                color={colors.textSecondary}
              />
            </Press>
          </PinnedActionBar>
        }
      >
        {(clearance) => (
          <ScrollView
            style={styles.fill}
            contentContainerStyle={[
              styles.body,
              { paddingBottom: clearance ?? spacing["2xl"] },
            ]}
          >
            <View style={styles.headerBlock}>
              {/* One title, here on both platforms: the Android bar holds
              Back, the sync pill and More, with no title (#717). */}
              <PageTitle ref={arrival.title}>
                {t("mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen")}
              </PageTitle>
              <View style={styles.metaLine}>
                {selectedDay !== today && (
                  <Press
                    label={t("mobile.work-orders.TodayScreen.TodayScreen")}
                    onPress={() => {
                      setWeekStart(weekStartOf(today));
                      setSelectedDay(today);
                    }}
                    style={styles.stepBtn}
                  >
                    <HumText
                      type="body"
                      color={colors.focus}
                      style={styles.bold}
                    >
                      {t("mobile.work-orders.TodayScreen.TodayScreen")}
                    </HumText>
                  </Press>
                )}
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
                onRetry={() => void retryDraft()}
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
                <Icon
                  name="chevron-left"
                  size={18}
                  color={colors.textPrimary}
                />
              </Press>
              <View style={styles.weekLabel}>
                <HumText type="meta" mono color={colors.textPrimary}>
                  {week.rangeLabel}
                </HumText>
                {[pmMeta, asLoaded].map((line) =>
                  line ? (
                    <HumText
                      key={line}
                      type="meta"
                      color={colors.textSecondary}
                      style={styles.centered}
                    >
                      {line}
                    </HumText>
                  ) : null,
                )}
              </View>
              <Press
                label={t(
                  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.2",
                )}
                onPress={() => setWeekStart((w) => shiftWeek(w, 1))}
                style={styles.stepBtn}
              >
                <Icon
                  name="chevron-right"
                  size={18}
                  color={colors.textPrimary}
                />
              </Press>
            </View>

            {platform === "ios" ? retryNote : null}

            {reportFailed ? (
              <DialogFailure
                text={t(
                  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.text",
                )}
                onRetry={() => data.week?.refresh()}
              />
            ) : lockKind !== "never" ? (
              <View>
                <Press
                  label={t("mobile.planning.metrics")}
                  state={{ expanded: metrics }}
                  onPress={() => setMetrics(!metrics)}
                  style={[
                    styles.metrics,
                    { borderBottomColor: colors.hairline },
                  ]}
                >
                  <HumText
                    type="meta"
                    color={colors.textSecondary}
                    style={[styles.fill, styles.bold]}
                  >
                    {t("mobile.planning.metrics")}
                  </HumText>
                  {band && !metrics && (
                    <HumText
                      type="meta"
                      color={colors.textPrimary}
                      style={{ flexShrink: 1 }}
                    >
                      {weekCopy.breakIn} · {band.breakIn.value}
                    </HumText>
                  )}
                  <Icon
                    name={metrics ? "chevron-down" : "chevron-right"}
                    size={16}
                    color={colors.textSecondary}
                  />
                </Press>
                {metrics && (
                  <Animated.View style={{ opacity: summaryFade }}>
                    <WeekBandGroup
                      band={band}
                      onOpenChanges={() => setChangesOpen(true)}
                    />
                  </Animated.View>
                )}
              </View>
            ) : null}

            {/* 7-day strip */}
            <ScrollView
              horizontal
              ref={strip}
              showsHorizontalScrollIndicator={false}
              onLayout={(e) => setStripWidth(e.nativeEvent.layout.width)}
              contentContainerStyle={styles.dayStrip}
            >
              {week.days.map((d) => {
                const active = d.day === selectedDay;
                const used = d.availableHours
                  ? Math.min(1, d.plannedHours / d.availableHours)
                  : d.plannedHours > 0
                    ? 1
                    : 0;
                return (
                  <Press
                    key={d.day}
                    label={`${d.day === today ? `${t("mobile.work-orders.TodayScreen.TodayScreen")}, ` : ""}${d.label}, ${capacityRatioText(d.plannedHours, d.availableHours)}${d.overloaded ? `, ${overCapacityText(d.excessHours)}` : ""}`}
                    state={{ selected: active }}
                    onPress={() => setSelectedDay(d.day)}
                    style={[
                      styles.dayCell,
                      { width: dayWidth },
                      {
                        backgroundColor: active ? colors.focus : colors.surface,
                        borderColor: active
                          ? colors.focus
                          : d.day === today
                            ? colors.textSecondary
                            : colors.hairline,
                      },
                    ]}
                  >
                    <HumText
                      type="meta"
                      color={active ? activeInk : colors.textSecondary}
                    >
                      {d.shortWeekday}
                    </HumText>
                    <HumText
                      type="body"
                      mono
                      color={active ? activeInk : colors.textPrimary}
                    >
                      {String(d.dayNumber)}
                    </HumText>
                    <View
                      style={[
                        styles.capacityTrack,
                        {
                          backgroundColor: active
                            ? colors.focus
                            : colors.hairline,
                        },
                      ]}
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                    >
                      {active && (
                        <View
                          style={[
                            StyleSheet.absoluteFill,
                            { backgroundColor: activeInk, opacity: 0.28 },
                          ]}
                        />
                      )}
                      <View
                        style={{
                          height: 4,
                          width: `${Math.round(100 * used)}%`,
                          backgroundColor: active
                            ? activeInk
                            : d.overloaded
                              ? colors.redlineText
                              : colors.focus,
                        }}
                      />
                    </View>
                  </Press>
                );
              })}
            </ScrollView>

            {pmsView.kind === "loading" ? (
              <SkeletonBars shape="lines" label={t("mobile.week-pm.loading")} />
            ) : pmsView.kind === "failed" ? (
              <WeekLoadFailed onRetry={weekPms.retry} />
            ) : pmsView.kind === "offline_empty" ? (
              <NoConnectionBanner
                inset
                body={t("mobile.week-pm.loadOfflineBody")}
              />
            ) : (
              <>
                {week.rows.length > 0 && !week.hasPlacedWork ? (
                  <View style={styles.emptyWeek}>
                    <HumText type="title-section" color={colors.textPrimary}>
                      {empty.title}
                    </HumText>
                    <HumText type="body" color={colors.textSecondary}>
                      {empty.body}
                    </HumText>
                    <PrimaryButton
                      tone="secondary"
                      label={draftCopy.openBacklog}
                      onPress={() => setBacklogOpen(true)}
                    />
                  </View>
                ) : null}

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
                      {t(
                        "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.2",
                      )}
                    </HumText>
                  </View>
                  <View style={large ? undefined : styles.rightAlign}>
                    <HumText
                      type="title-section"
                      mono
                      color={colors.textPrimary}
                    >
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

                {unknownHours ? (
                  <HumText type="meta" color={colors.textSecondary}>
                    {unknownHours}
                  </HumText>
                ) : null}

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
                          {capacityRatioText(
                            crew.plannedHours,
                            crew.availableHours,
                          )}
                        </HumText>
                        {crew.overloaded ? (
                          <View style={styles.overLine}>
                            <Icon
                              name="warning"
                              size={iconSize.compact}
                              color={colors.redlineText}
                            />
                            <HumText
                              type="meta"
                              mono
                              color={colors.redlineText}
                            >
                              {excessDeltaText(crew.excessHours)}
                            </HumText>
                          </View>
                        ) : null}
                      </View>
                    </View>

                    {crew.tiles.map((tile) =>
                      tile.kind === "pm_group" ? (
                        <AgendaGroupRow
                          key={tile.id}
                          tile={tile}
                          day={agenda.day.day}
                          weekStart={weekStart}
                          onOpen={() => setGroupedId(tile.id)}
                        />
                      ) : (
                        <AgendaRow
                          key={tile.id}
                          tile={tile}
                          day={agenda.day.day}
                          weekStart={weekStart}
                          breakIn={
                            lock?.view.breakIn.has(tile.order.id) ?? false
                          }
                          onOpen={() => onOpenOrder(tile.order.id)}
                        />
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
                      {t(
                        "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.6",
                      )}
                    </HumText>
                  </View>
                ) : null}
              </>
            )}
          </ScrollView>
        )}
      </PinnedBarScope>
      {platform === "ios" ? null : retryNote}

      <WeekTaskModal
        visible={backlogOpen || placing || groupTile !== null}
        animationType={reduceMotion ? "none" : "slide"}
        presentationStyle="pageSheet"
        onRequestClose={() => {
          if (placing) setPlacement(null);
          else if (groupTile && groupAsking) setGroupAsking(false);
          else if (groupTile) closeGroup();
          else setBacklogOpen(false);
        }}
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
                {planFirst
                  ? t(
                      "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.8",
                      { codeOf: placementCodes },
                    )
                  : t(
                      "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.9",
                      { codeOf: placementCodes },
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
                {
                  paddingBottom:
                    (platform === "ios" ? bottomInset : 0) + spacing["2xl"],
                },
              ]}
            >
              <HumText
                type="body"
                color={colors.textPrimary}
                style={styles.bold}
              >
                {placementOrders.map((o) => o.title).join(" · ")}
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

              {reading ? (
                // Early or late here warns; it never disables the confirm.
                <PmReading
                  reading={reading.reading}
                  status={reading.status}
                  reason={reading.reason}
                  noForecast={false}
                />
              ) : null}

              {lockedMove.notInBaseline ? (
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

              {lockedMove.reason ? (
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
                  planFirst
                    ? t(
                        "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.9",
                      )
                    : t(
                        "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.10",
                      )
                }
                disabled={!preview?.ok}
                loading={placeBusy}
                onPress={() => void confirmPlacement()}
              />
            </ScrollView>
          </View>
        ) : groupTile ? (
          <WeekGroupSheet
            tile={groupTile}
            day={groupDay}
            where={
              groupCrew
                ? t("mobile.week-pm.placeCrew", {
                    day: dayLabel(groupDay),
                    shift: groupShift,
                    crew: groupCrew,
                  })
                : t("mobile.week-pm.place", {
                    day: dayLabel(groupDay),
                    shift: groupShift,
                  })
            }
            weekStart={weekStart}
            actions={
              groupActionsShown(groupTile.orders, canSchedule)
                ? { shift: groupShift }
                : null
            }
            onOpenOrder={(id) => {
              closeGroup();
              onOpenOrder(id);
            }}
            onMove={() => {
              closeGroup();
              openPlace(
                groupTile.orders.map((o) => o.id),
                groupTile.shared,
              );
            }}
            onBack={(reason) => moveGroupBack(groupTile, reason)}
            onClose={closeGroup}
            asking={groupAsking}
            onAsking={setGroupAsking}
          />
        ) : (
          <WeekBacklogList
            entries={week.backlogEntries}
            count={week.backlogAll.length}
            weekStart={weekStart}
            canSchedule={canSchedule}
            onPlace={openPlace}
            onOpenOrder={onOpenOrder}
            onClose={() => setBacklogOpen(false)}
          />
        )}
      </WeekTaskModal>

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
          draftPms={{
            pms: weekPms.pms,
            weekStart,
            assetName: (id) => data.assets.find((a) => a.id === id)?.name ?? "",
          }}
          people={data.schedule.people}
          days={week.days.map((d) => ({
            day: d.day,
            label: d.label,
            short: `${d.shortWeekday} ${d.dayNumber}`,
          }))}
          crews={activeCrews}
          needsReason={needsReason}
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
          bottom={aboveFoot}
        />
      ) : null}
    </View>
  );
}

/** A refused move: the #175 sentence for one, a shorter one inside a group's part move. */
function notSaved(count: number): string {
  return count > 1
    ? t("mobile.week-pm.notSaved")
    : t(
        "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.moveWithReason",
      );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  barEnd: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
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
  metrics: {
    minHeight: 48,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  dayCell: {
    minWidth: 44,
    minHeight: 62,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  capacityTrack: {
    width: "68%",
    height: 4,
    marginTop: spacing.unit,
    borderRadius: radius.pill,
    overflow: "hidden",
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
  offLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  weekLabel: {
    flex: 1,
    alignItems: "center",
    gap: 2,
    paddingVertical: spacing.unit,
  },
  centered: { textAlign: "center" },
  emptyWeek: { gap: spacing.sm, paddingVertical: spacing.md },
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
