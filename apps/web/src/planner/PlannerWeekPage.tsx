import { t } from "@hum/i18n/web";
import {
  type BacklogReadinessFilter,
  buildPlannerWeek,
  capacityRatioText,
  dayAgendaOf,
  dayLabel,
  defaultAgendaDay,
  excessDeltaText,
  formatHours,
  isoWeekNumber,
  liveCrews,
  liveShifts,
  overCapacityText,
  type PlannerPlaceRef,
  previewPlacement,
  type SiteShift,
  shiftHoursLabel,
  shiftWeek,
  siteClock,
  siteToday,
  siteWorkers,
  type WeekGroupedPmTile,
  type WeekPm,
  type WeekPmDaysWindow,
  type WeekSingleTile,
  type WorkOrder,
  type WorkOrderDetail,
  type WorkOrderMove,
  weekPmGroupLines,
  weekPmLines,
  weekStartOf,
} from "@hum/session";
import { iconSize } from "@hum/tokens";
import {
  type DragEvent,
  type FormEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Badge } from "@/badge.tsx";
import { Menu, MenuItem, MenuTrigger } from "@/menu.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { plannerWeekCopy as words } from "../planner-week-copy.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, QuietLine, TryAgain } from "../shell/States.tsx";
import type { ToastAction } from "../shell/Toast.tsx";
import type { Layout } from "../shell-model.ts";
import { siteTimeZoneName } from "../site-fields.ts";
import { createWeekApi, type WeekApi } from "../week-api.ts";
import { weekCopy } from "../week-copy.ts";
import {
  breakInTileName as breakInName,
  breakInTileIds,
  lockPreviewOf,
  moveNeedsReason,
  placesOutsideBaseline,
  scheduleChangesCount,
  shortDay,
  showsConnectionNote,
  siteMoment,
  weekHeaderItems,
  weekLockStateOf,
} from "../week-model.ts";
import {
  backBodyText,
  backlogPmText,
  codesText,
  groupActionsShown,
  groupActionText,
  type InTurn,
  inTurnText,
  moveInTurn,
  weekEmptyText,
  weekPmMetaText,
} from "../week-pm-web.ts";
import type { ListState } from "../work-orders/useWorkOrders.ts";
import type { WorkAsset, WorkPlace } from "../work-orders/WorkOrderDialogs.tsx";
import type { WorkOrdersResult } from "../work-orders-api.ts";
import { codeOf, refusalText } from "../work-orders-model.ts";
import { ProposalMark } from "./BreakIn.tsx";
import { DraftWeekRow, DraftWeekSheet, useDraftWeek } from "./DraftWeek.tsx";
import { MoveBackDialog, PmGroupSheet } from "./PmGroupSheet.tsx";
import { ScheduleChangesSheet } from "./ScheduleChangesSheet.tsx";
import { useWeekLock } from "./useWeekLock.ts";
import { useWeekPms } from "./useWeekPms.ts";
import { WeekBand } from "./WeekBand.tsx";
import { LockWeekDialog, UnlockWeekDialog } from "./WeekLockDialogs.tsx";
import {
  BacklogCardView,
  BacklogGroupCard,
  PmReading,
  WeekGroupTile,
  WeekTile,
} from "./WeekPmTiles.tsx";

const defaultWeekApi = createWeekApi();

export interface PlannerWeekPageProps {
  siteId: string;
  siteName: string;
  timeZone: string;
  list: ListState;
  assets: readonly WorkAsset[];
  places: readonly WorkPlace[];
  online: boolean;
  layout: Layout;
  /** True only when the user holds Planner scheduling permission (`planWorkOrders`). */
  canSchedule: boolean;
  /** `lockWeek`: only the Planner locks and unlocks the week (#175). */
  canLock: boolean;
  weekApi?: WeekApi;
  boardSwitch: ReactNode;
  onReload: () => void;
  onOpenOrder: (id: string) => void;
  /** Opens a PM from the opened group (#533). */
  onOpenPm?: (id: string) => void;
  onCrews?: () => void;
  onUpdateOrder: (
    id: string,
    changes: {
      lead_id?: string | null;
      assignee_ids?: string[];
      crew_id?: string | null;
      scheduled_day?: string | null;
      scheduled_shift_id?: string | null;
      scheduled_start_time?: string | null;
      reason?: string;
    },
  ) => Promise<WorkOrdersResult<WorkOrderDetail>>;
  onMoveOrder: (
    id: string,
    move: WorkOrderMove,
  ) => Promise<WorkOrdersResult<WorkOrderDetail>>;
  notify: (text: string, done?: boolean, action?: ToastAction) => void;
  onRefused: () => void;
}

interface PlacementDraft {
  /** One work order, or every member of a PM group placed together (#533). */
  orderIds: string[];
  day: string;
  shiftId: string;
  crewId: string;
  leadId: string;
  startTime: string;
  /** Required when the move touches a locked week (#175). */
  reason: string;
  /** A PM group's shared window, for the preview's reading (#533). */
  shared: WeekPmDaysWindow | null;
}

type Refusal = Parameters<typeof refusalText>[0];

interface OffShiftDropNotice {
  orderId: string;
  code: string;
  day: string;
  message: string;
  availableShifts: SiteShift[];
}

export function PlannerWeekPage({
  siteId,
  siteName,
  timeZone,
  list,
  assets,
  places,
  online,
  layout,
  canSchedule,
  canLock,
  weekApi = defaultWeekApi,
  boardSwitch,
  onReload,
  onOpenOrder,
  onOpenPm,
  onCrews,
  onUpdateOrder,
  onMoveOrder,
  notify,
  onRefused,
}: PlannerWeekPageProps) {
  const view = list.kind === "loading" ? null : list.view;
  const loadedAt = list.kind === "loading" ? null : list.at;
  const orders = view?.work_orders ?? [];
  const shifts = view?.shifts ?? [];
  const crews = view?.crews ?? [];
  const people = view?.people ?? [];

  const today = useMemo(() => siteToday(new Date(), timeZone), [timeZone]);
  const [weekStart, setWeekStart] = useState<string>(() => weekStartOf(today));
  const [crewFilter, setCrewFilter] = useState<string>("");
  const [shiftFilter, setShiftFilter] = useState<string>("");
  const [readinessFilter, setReadinessFilter] =
    useState<BacklogReadinessFilter>("all");
  const [backlogQuery, setBacklogQuery] = useState("");
  const [backlogOpen, setBacklogOpen] = useState<boolean>(
    () => layout === "wide",
  );
  const [backlogSheetOpen, setBacklogSheetOpen] = useState(false);
  const backlogButton = useRef<HTMLButtonElement>(null);
  const backlogSheet = useRef<HTMLDialogElement>(null);
  const [selectedDay, setSelectedDay] = useState<string>(today);
  const [dragOrderId, setDragOrderId] = useState<string | null>(null);
  const [dropCellKey, setDropCellKey] = useState<string | null>(null);
  const [dropNotice, setDropNotice] = useState<OffShiftDropNotice | null>(null);
  const [placement, setPlacement] = useState<PlacementDraft | null>(null);
  const [placementError, setPlacementError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // The opened PM group, the cell day it sits on, and Move back's question (#533).
  const [openGroup, setOpenGroup] = useState<{
    tile: WeekGroupedPmTile;
    day: string;
  } | null>(null);
  const [askingBack, setAskingBack] = useState(false);
  const groupTrigger = useRef<HTMLElement | null>(null);
  const returnFocusTo = useRef<HTMLElement | null>(null);
  const [reasonMissing, setReasonMissing] = useState(false);
  const [lockDialog, setLockDialog] = useState<"lock" | "unlock" | null>(null);
  const [changesOpen, setChangesOpen] = useState(false);

  const [narrow, setNarrow] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth < 768 : false,
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 767px)");
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const compact = narrow;
  const zoneName = siteTimeZoneName(timeZone);
  useEffect(() => {
    const sheet = backlogSheet.current;
    if (compact && backlogSheetOpen && sheet && !sheet.open) sheet.showModal();
  }, [compact, backlogSheetOpen]);
  const medium = layout === "compact" && !narrow;
  const allowMutate = canSchedule && online;

  const closeBacklogSheet = () => {
    backlogSheet.current?.close();
    setBacklogSheetOpen(false);
  };

  const assetRefs = useMemo<PlannerPlaceRef[]>(
    () => assets.map((a) => ({ id: a.id, code: a.code, name: a.name })),
    [assets],
  );
  const draftAssetName = (id: string) =>
    assets.find((a) => a.id === id)?.name ?? "";
  const placeRefs = useMemo<PlannerPlaceRef[]>(
    () => places.map((p) => ({ id: p.id, code: p.code, name: p.name })),
    [places],
  );

  // The week's PM answer (#533); null until it comes, or while offline before it.
  const {
    pms,
    failed: pmsFailed,
    retry: retryPms,
  } = useWeekPms({
    api: weekApi,
    siteId,
    weekStart,
    online,
    refresh: loadedAt,
  });
  const pmOf = useMemo(() => {
    const byOrder = new Map((pms ?? []).map((pm) => [pm.work_order_id, pm]));
    return (id: string): WeekPm | null => byOrder.get(id) ?? null;
  }, [pms]);

  const week = useMemo(
    () =>
      buildPlannerWeek({
        weekStart,
        orders,
        shifts,
        crews,
        people,
        assets: assetRefs,
        places: placeRefs,
        pms,
        filters: {
          crewId: crewFilter || null,
          shiftId: shiftFilter || null,
          readiness: readinessFilter,
          query: backlogQuery,
        },
      }),
    [
      weekStart,
      orders,
      shifts,
      crews,
      people,
      assetRefs,
      placeRefs,
      pms,
      crewFilter,
      shiftFilter,
      readinessFilter,
      backlogQuery,
    ],
  );

  // Keep selected agenda day inside the current week, defaulting to overloaded day or today.
  useEffect(() => {
    if (!week.days.some((d) => d.day === selectedDay)) {
      setSelectedDay(defaultAgendaDay(week, today));
    }
  }, [week, selectedDay, today]);

  const agenda = useMemo(
    () => dayAgendaOf(week, selectedDay),
    [week, selectedDay],
  );

  const activeCrews = useMemo(() => liveCrews(crews), [crews]);
  const activeShifts = useMemo(() => liveShifts(shifts), [shifts]);
  const workers = useMemo(() => siteWorkers(people), [people]);

  // Locked weeks and Draft week (#175).
  const weekLock = useWeekLock({
    api: weekApi,
    siteId,
    weekStart,
    online,
    refresh: loadedAt,
  });
  const weekView = weekLock.load.kind === "loading" ? null : weekLock.load.view;
  const weekAccess = {
    mayLock: canLock,
    draftAvailable: weekLock.draftAvailable,
    online,
  };
  // The week isn't loaded without its PMs, so it offers nothing to plan with.
  const weekFailed = pmsFailed && online;
  const headerItems = weekFailed
    ? []
    : weekHeaderItems(weekLockStateOf(weekLock.load), weekAccess);
  const breakIn = useMemo(() => breakInTileIds(weekView), [weekView]);
  const breakInTileName = (tile: WeekSingleTile) =>
    breakInName(
      codeOf(tile.order),
      tile.order.title,
      tile.hours,
      tile.ready ? null : `${words.notReady}: ${tile.unmetLabels.join(", ")}`,
    );
  const plan = useMemo(
    () => ({ weekStart, orders, shifts, crews }),
    [weekStart, orders, shifts, crews],
  );
  const openBacklog = () => {
    if (compact) setBacklogSheetOpen(true);
    else setBacklogOpen(true);
  };
  const draft = useDraftWeek({
    api: weekApi,
    siteId,
    ctx: plan,
    onUnavailable: weekLock.hideDraft,
    onRefused,
    onConfirmed: (scheduled, left) => {
      notify(weekCopy.confirmedToast(scheduled, left), true, {
        label: weekCopy.openBacklog,
        run: openBacklog,
        presentation: "work-area",
      });
      onReload();
    },
  });
  const lockOrUnlock = async (reason: string | null) => {
    const res =
      reason === null
        ? await weekApi.lock(siteId, weekStart)
        : await weekApi.unlock(siteId, weekStart, reason);
    if (res.ok) {
      weekLock.show(res.value);
      onReload();
      return true;
    }
    if (res.error.error === "role_refused") onRefused();
    return false;
  };

  const openPlacement = (
    target: WorkOrder | readonly WorkOrder[],
    preset?: { day?: string; shiftId?: string | null; crewId?: string | null },
    trigger?: HTMLElement | null,
    shared: WeekPmDaysWindow | null = null,
  ) => {
    if (!allowMutate) return;
    const members = "id" in target ? [target] : [...target];
    const order = members[0];
    if (!order) return;
    returnFocusTo.current =
      backlogSheetOpen && compact
        ? backlogButton.current
        : (trigger ?? (document.activeElement as HTMLElement));
    if (compact) closeBacklogSheet();
    const defaultDay =
      preset?.day ?? order.scheduled_day ?? defaultAgendaDay(week, today);
    const defaultCrewId = preset?.crewId ?? order.crew_id ?? "";
    const matchedCrew = activeCrews.find((c) => c.id === defaultCrewId);
    const defaultShiftId =
      preset?.shiftId ??
      matchedCrew?.shift_id ??
      order.scheduled_shift_id ??
      activeShifts[0]?.id ??
      "";
    setDropNotice(null);
    setPlacementError(null);
    setPlacement({
      orderIds: members.map((m) => m.id),
      day: defaultDay,
      shiftId: defaultShiftId,
      crewId: defaultCrewId,
      leadId: order.lead_id ?? "",
      startTime: order.scheduled_start_time ?? "",
      reason: "",
      shared,
    });
    setReasonMissing(false);
  };

  const closePlacement = () => {
    setPlacement(null);
    setPlacementError(null);
    const el = returnFocusTo.current;
    returnFocusTo.current = null;
    if (el && typeof el.focus === "function") {
      requestAnimationFrame(() => el.focus());
    }
  };

  // Escape closes the placement dialog and restores focus. The group sheet
  // and its Move back dialog close themselves.
  useEffect(() => {
    if (!placement) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closePlacement();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [placement]);

  const closeGroup = () => {
    setAskingBack(false);
    setOpenGroup(null);
    const el = groupTrigger.current;
    if (el?.isConnected) requestAnimationFrame(() => el.focus());
  };

  const handleDragStart = (e: DragEvent, orderId: string) => {
    if (!allowMutate) return;
    setDragOrderId(orderId);
    e.dataTransfer.setData("text/plain", orderId);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragEnd = () => {
    setDragOrderId(null);
    setDropCellKey(null);
  };

  const handleCellDrop = (
    e: DragEvent,
    day: string,
    shiftId: string | null,
    crewId: string | null,
    working: boolean,
  ) => {
    e.preventDefault();
    setDropCellKey(null);
    if (!allowMutate) return;
    const id = dragOrderId || e.dataTransfer.getData("text/plain");
    setDragOrderId(null);
    const order = orders.find((o) => o.id === id);
    if (!order) return;

    if (!working) {
      const check = previewPlacement({
        order,
        day,
        shiftId,
        crewId,
        shifts,
        crews,
        orders,
      });
      if (!check.ok) {
        setDropNotice({
          orderId: order.id,
          code: codeOf(order),
          day,
          message: check.message,
          availableShifts: check.availableShifts,
        });
      }
      return;
    }

    openPlacement(order, { day, shiftId, crewId });
  };

  const placementOrders = useMemo(
    () =>
      placement
        ? placement.orderIds.flatMap((id) => {
            const order = orders.find((o) => o.id === id);
            return order ? [order] : [];
          })
        : [],
    [placement, orders],
  );
  const placementOrder = placementOrders[0] ?? null;
  const placementCodes = codesText(placementOrders.map(codeOf));
  const placementPlansFirst = placementOrders.some(
    (o) => o.status === "approved",
  );

  const placementPreview = useMemo(() => {
    const [first, ...rest] = placementOrders;
    if (!placement || !first) return null;
    return previewPlacement({
      order: rest.length > 0 ? [first, ...rest] : first,
      day: placement.day,
      shiftId: placement.shiftId || null,
      crewId: placement.crewId || null,
      shifts,
      crews,
      orders,
    });
  }, [placement, placementOrders, shifts, crews, orders]);

  // The on-time reading the placement would give (#533): warned, never blocked.
  const placementReading = useMemo(() => {
    if (!placement || placementOrders.length === 0) return null;
    const memberPms = placementOrders.map((o) => pmOf(o.id));
    if (memberPms.some((pm) => pm === null)) return null;
    const known = memberPms.filter((pm): pm is WeekPm => pm !== null);
    const [only] = known;
    if (known.length === 1 && only) {
      const lines = weekPmLines(only, placement.day, { weekStart });
      return lines.noForecast ? null : lines;
    }
    const lines = weekPmGroupLines(known, placement.shared, placement.day, {
      weekStart,
    });
    return lines && { ...lines, noForecast: false };
  }, [placement, placementOrders, pmOf, weekStart]);

  const placementNeedsReason =
    placement !== null &&
    placementOrders.some(
      (o) =>
        o.status !== "approved" &&
        moveNeedsReason(weekView, o.scheduled_day, placement.day),
    );

  const codeOfId = (id: string) => {
    const order = orders.find((o) => o.id === id);
    return order ? codeOf(order) : id;
  };

  const refusedText = (error: Refusal, order: WorkOrder | null) => {
    if (error.error === "role_refused") {
      onRefused();
      return words.roleChanged;
    }
    return refusalText(
      error,
      order ? codeOf(order) : "",
      order?.status ?? null,
    );
  };

  /** A group that only part moved: close, say which, and reload. */
  const partMoved = (outcome: InTurn<Refusal>) => {
    if (!outcome.failed) return false;
    const failedId = outcome.failed.id;
    const why = refusedText(
      outcome.failed.error,
      orders.find((o) => o.id === failedId) ?? null,
    );
    if (outcome.moved.length === 0) {
      setPlacementError(why);
      return true;
    }
    closePlacement();
    notify(inTurnText(outcome, codeOfId, why));
    onReload();
    return true;
  };

  const handleSaveAsPlanned = async () => {
    if (!placement || !placementOrder || saving) return;
    setSaving(true);
    setPlacementError(null);
    const approved = placementOrders.filter((o) => o.status === "approved");
    const outcome = await moveInTurn<Refusal>(
      approved.map((o) => o.id),
      async (id) => {
        const res = await onMoveOrder(id, { kind: "plan", from: "approved" });
        return res.ok ? { ok: true } : { ok: false, error: res.error };
      },
    );
    setSaving(false);
    if (partMoved(outcome)) return;
    notify(words.plannedToast(codesText(approved.map(codeOf))), true);
    onReload();
  };

  const handleConfirmSchedule = async (e: FormEvent) => {
    e.preventDefault();
    if (!placement || !placementOrder || !placementPreview || saving) return;
    if (!placementPreview.ok) {
      setPlacementError(placementPreview.message);
      return;
    }
    if (placementPreview.needsPlanFirst || placementPlansFirst) {
      await handleSaveAsPlanned();
      return;
    }
    if (placementNeedsReason && placement.reason.trim() === "") {
      setReasonMissing(true);
      return;
    }
    setSaving(true);
    setPlacementError(null);

    // A group moves one work order at a time and stops at the first refusal.
    const outcome = await moveInTurn<Refusal>(
      placementOrders.map((o) => o.id),
      async (id) => {
        const order = placementOrders.find((o) => o.id === id);
        const updated = await onUpdateOrder(id, {
          lead_id: placement.leadId || null,
          crew_id: placement.crewId || null,
          scheduled_day: placement.day,
          scheduled_shift_id: placement.shiftId,
          scheduled_start_time: placement.startTime.trim() || null,
          ...(placementNeedsReason ? { reason: placement.reason.trim() } : {}),
        });
        if (!updated.ok) return { ok: false, error: updated.error };
        if (order?.status !== "planned") return { ok: true };
        const moved = await onMoveOrder(id, {
          kind: "schedule",
          from: "planned",
        });
        return moved.ok ? { ok: true } : { ok: false, error: moved.error };
      },
    );
    setSaving(false);
    if (partMoved(outcome)) return;

    notify(
      (placementOrder.status === "planned"
        ? words.scheduledToast
        : words.movedToast)(
        placementCodes,
        dayLabel(placement.day),
        placementPreview.shift.name,
      ),
      true,
    );
    onReload();
    closePlacement();
  };

  // Back to backlog: the whole group back to Planned with one reason (#533).
  const moveGroupBack = async (reason: string): Promise<string | null> => {
    if (!openGroup) return null;
    const members = openGroup.tile.orders;
    const outcome = await moveInTurn<Refusal>(
      members.map((o) => o.id),
      async (id) => {
        const res = await onMoveOrder(id, {
          kind: "back",
          from: "scheduled",
          reason,
        });
        return res.ok ? { ok: true } : { ok: false, error: res.error };
      },
    );
    if (outcome.failed) {
      const failedId = outcome.failed.id;
      const why = refusedText(
        outcome.failed.error,
        members.find((o) => o.id === failedId) ?? null,
      );
      if (outcome.moved.length === 0) return why;
      closeGroup();
      notify(inTurnText(outcome, codeOfId, why));
      onReload();
      return null;
    }
    closeGroup();
    notify(
      t("web.week-pm.movedBack", { codes: codesText(members.map(codeOf)) }),
      true,
    );
    onReload();
    return null;
  };

  /** `Wed 16 · Day shift · Crew A · Lead Dana Reyes`, from the group's first member. */
  const groupPlace = (tile: WeekGroupedPmTile, day: string) => {
    const first = tile.orders[0];
    const shift = shifts.find((s) => s.id === first?.scheduled_shift_id);
    const crew = crews.find((c) => c.id === first?.crew_id);
    const lead = people.find((p) => p.id === first?.lead_id);
    return [
      shortDay(day),
      shift?.name,
      crew?.name,
      lead ? t("web.week-pm.lead", { name: lead.name }) : undefined,
    ]
      .filter((part): part is string => Boolean(part))
      .join(" · ");
  };

  const openGroupSheet = (
    tile: WeekGroupedPmTile,
    day: string,
    trigger: HTMLElement,
  ) => {
    groupTrigger.current = trigger;
    setOpenGroup({ tile, day });
  };

  const moveGroup = () => {
    if (!openGroup) return;
    const { tile } = openGroup;
    // The sheet closes first: the placement dialog can't sit under a modal.
    setOpenGroup(null);
    openPlacement(tile.orders, undefined, groupTrigger.current, tile.shared);
  };

  if (list.kind === "loading") {
    return (
      <main className="pw-sheet" aria-busy="true">
        <header className="pw-head">
          <div className="pw-head-left">
            <div className="pw-head-top">
              {boardSwitch}
              <h1 className="hum-type-title-page pw-title">{words.title}</h1>
            </div>
            <p className="hum-type-meta">
              {words.siteTime(siteName, zoneName)}
            </p>
          </div>
        </header>
        <div className="pw-agenda">
          <div className="pw-skeleton" style={{ width: "45%" }} />
          <div className="pw-skeleton" style={{ height: 120 }} />
          <div className="pw-skeleton" style={{ height: 120 }} />
        </div>
      </main>
    );
  }

  if (list.kind === "failed" && !view) {
    return (
      <main className="pw-sheet">
        <header className="pw-head">
          <div className="pw-head-left">
            <div className="pw-head-top">
              {boardSwitch}
              <h1 className="hum-type-title-page pw-title">{words.title}</h1>
            </div>
          </div>
        </header>
        <div className="pw-agenda">
          <LoadFailed
            title={words.loadFailedTitle}
            body={online ? words.loadFailedBody : words.loadOfflineBody}
            offline={!online}
            onRetry={onReload}
          />
        </div>
      </main>
    );
  }

  const primaryOverload = week.overloadedDays[0] ?? null;
  const pmMeta = weekPmMetaText(pms);
  const backlogPms = backlogPmText(week.backlogAll);
  const empty = weekEmptyText(week.weekNumber, pms);

  const weekActions: Record<
    "draft" | "lock" | "unlock" | "changes",
    () => void
  > = {
    draft: () => void draft.start(),
    lock: () => setLockDialog("lock"),
    unlock: () => setLockDialog("unlock"),
    changes: () => setChangesOpen(true),
  };
  const weekActionLabel = (item: keyof typeof weekActions) =>
    item === "draft"
      ? draft.state.kind === "preparing"
        ? weekCopy.drafting
        : weekCopy.draftWeek
      : item === "lock"
        ? weekCopy.lockWeek
        : item === "unlock"
          ? weekCopy.unlockWeek
          : weekCopy.scheduleChanges(scheduleChangesCount(weekView));
  const weekActionIcon = (item: keyof typeof weekActions) => {
    const icon = weekActionIconId(item);
    return icon ? <Icon id={icon} size={16} /> : null;
  };
  const optionItems = headerItems.filter(
    (item): item is keyof typeof weekActions => item in weekActions,
  );

  const backlogPanel = (
    <aside
      className={`pw-backlog${medium ? " is-slideover" : ""}`}
      aria-label={words.backlogTitle}
    >
      <div className="pw-backlog-head">
        <h2 id="pw-backlog-title" className="hum-type-title-section">
          {words.backlogTitle}
        </h2>
        <span className="pw-backlog-meta">
          {t("web.planner.PlannerWeekPage.PlannerWeekPage.backlogPanel", {
            length: week.backlogAll.length,
            formatHours: formatHours(week.backlogHours),
          })}
        </span>
        {compact ? (
          <button
            type="button"
            className="site-form-close"
            aria-label={words.closeBacklog}
            onClick={closeBacklogSheet}
          >
            <Icon id="close" size={16} />
          </button>
        ) : null}
      </div>
      <SegmentedControl
        className="pw-backlog-tabs"
        aria-label={t(
          "web.planner.PlannerWeekPage.PlannerWeekPage.backlogPanel.2",
        )}
        selectedKeys={[readinessFilter]}
        onSelectionChange={onChoice<typeof readinessFilter>(setReadinessFilter)}
      >
        {(
          [
            ["all", words.backlogFilterAll],
            ["ready", words.backlogFilterReady],
            ["not_ready", words.backlogFilterNotReady],
          ] as const
        ).map(([val, label]) => (
          <SegmentedControlItem key={val} id={val}>
            {label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <div className="pw-backlog-search-wrap">
        <input
          type="search"
          className="pw-backlog-search"
          aria-label={words.backlogSearch}
          placeholder={words.backlogSearch}
          value={backlogQuery}
          onChange={(e) => setBacklogQuery(e.target.value)}
        />
      </div>
      <div className="pw-backlog-list">
        {week.backlogAll.length === 0 ? (
          <QuietLine text={words.noBacklogTitle} />
        ) : week.backlog.length === 0 ? (
          <div className="wo-empty">
            <p className="hum-type-body">{words.noFilteredBacklogTitle}</p>
            <p className="hum-type-meta">{words.noFilteredBacklogBody}</p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => {
                setReadinessFilter("all");
                setBacklogQuery("");
              }}
            >
              {words.resetSearch}
            </button>
          </div>
        ) : (
          week.backlogEntries.map((entry) =>
            entry.kind === "pm_group" ? (
              <BacklogGroupCard
                key={entry.id}
                group={entry}
                weekStart={weekStart}
                allowMutate={allowMutate}
                onOpenOrder={onOpenOrder}
                onPlace={(trigger) =>
                  openPlacement(
                    entry.cards.map((c) => c.order),
                    undefined,
                    trigger,
                    entry.shared,
                  )
                }
              />
            ) : (
              <BacklogCardView
                key={entry.card.order.id}
                card={entry.card}
                weekStart={weekStart}
                allowMutate={allowMutate}
                onDragStart={(e) => handleDragStart(e, entry.card.order.id)}
                onDragEnd={handleDragEnd}
                onOpen={() => onOpenOrder(entry.card.order.id)}
                onPlace={(trigger) =>
                  openPlacement(entry.card.order, undefined, trigger)
                }
              />
            ),
          )
        )}
      </div>
    </aside>
  );

  return (
    <main className="pw-sheet">
      <header className="pw-head">
        <div className="pw-head-left">
          <div className="pw-head-top">
            {boardSwitch}
            <h1 className="hum-type-title-page pw-title">{words.title}</h1>
          </div>
          <p className="hum-type-meta">
            {words.siteTime(siteName, zoneName)}
            {pmMeta ? ` · ${pmMeta}` : ""}
          </p>
        </div>

        <div className="pw-head-controls">
          <div className="pw-week-label">
            <div className="pw-week-stepper">
              <button
                type="button"
                className="pw-step-btn"
                aria-label={words.prevWeek}
                onClick={() => setWeekStart((w) => shiftWeek(w, -1))}
              >
                ‹
              </button>
              <span className="pw-week-range" aria-live="polite">
                {week.rangeLabel}
              </span>
              <button
                type="button"
                className="pw-step-btn"
                aria-label={words.nextWeek}
                onClick={() => setWeekStart((w) => shiftWeek(w, 1))}
              >
                ›
              </button>
            </div>
            {!online && loadedAt ? (
              <span className="hum-type-meta">
                {words.asLoaded(
                  dayLabel(siteToday(new Date(loadedAt), timeZone)),
                  siteClock(loadedAt, timeZone),
                )}
              </span>
            ) : null}
          </div>
          {!online ? <TryAgain onClick={onReload} /> : null}
          {headerItems.map((item) => {
            if (item === "backlog")
              return compact ? null : (
                <button
                  key={item}
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  aria-expanded={backlogOpen}
                  onClick={() => setBacklogOpen((v) => !v)}
                >
                  {words.backlogToggle(week.backlogAll.length)}
                </button>
              );
            if (item === "locked")
              return (
                <Badge key={item} icon="lock">
                  {weekCopy.locked}
                </Badge>
              );
            // 768–1279px and narrower: the rest sit in Week options.
            if (layout === "compact") return null;
            return (
              <button
                key={item}
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={item === "draft" && draft.state.kind === "preparing"}
                onClick={weekActions[item]}
              >
                {weekActionIcon(item)}
                {weekActionLabel(item)}
                {item === "draft" ? <ProposalMark /> : null}
              </button>
            );
          })}
          {layout === "compact" && optionItems.length > 0 ? (
            <WeekOptions
              items={optionItems}
              label={weekActionLabel}
              isDisabled={(item) =>
                item === "draft" && draft.state.kind === "preparing"
              }
              onAction={(item) => weekActions[item]()}
            />
          ) : null}
        </div>
      </header>

      <DraftWeekRow
        state={draft.state}
        weekStart={weekStart}
        onStop={draft.close}
        onRetry={draft.start}
      />

      {dropNotice ? (
        <div className="pw-drop-notice" role="alert">
          <div>
            <strong>{words.offShiftDropTitle}:</strong> {dropNotice.message}
          </div>
          <div className="pw-drop-actions">
            {dropNotice.availableShifts.length > 0 ? (
              <>
                <span>{words.availableShiftsPrompt}</span>
                {dropNotice.availableShifts.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={() => {
                      const o = orders.find((x) => x.id === dropNotice.orderId);
                      if (!o) return;
                      const matchedCrew = activeCrews.find(
                        (c) => c.shift_id === s.id,
                      );
                      openPlacement(o, {
                        day: dropNotice.day,
                        shiftId: s.id,
                        crewId: matchedCrew?.id ?? null,
                      });
                    }}
                  >
                    {words.pickWorkingShift(s.name, shiftHoursLabel(s))}
                  </button>
                ))}
              </>
            ) : null}
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => setDropNotice(null)}
            >
              {words.dismiss}
            </button>
          </div>
        </div>
      ) : null}

      <WeekBand
        load={weekLock.load}
        timeZone={timeZone}
        online={online}
        onRetry={weekLock.retry}
      />

      {!compact && !weekFailed ? (
        <section
          className="pw-summary-strip"
          aria-label={t(
            "web.planner.PlannerWeekPage.PlannerWeekPage.aria-label",
          )}
        >
          <div className="pw-summary-total">
            <span className="pw-ratio-hero">
              {capacityRatioText(week.plannedHours, week.availableHours)}
            </span>
            <span className="hum-type-meta">
              {words.plannedAvailable} · {words.crewsCount(week.crewCount)}
            </span>
          </div>

          {primaryOverload ? (
            <Badge color="redline" role="status">
              {primaryOverload.shortWeekday} {primaryOverload.dayNumber} ·{" "}
              {capacityRatioText(
                primaryOverload.plannedHours,
                primaryOverload.availableHours,
              )}{" "}
              · {overCapacityText(primaryOverload.excessHours)}
            </Badge>
          ) : null}

          <div className="pw-filters">
            <select
              className="pw-select"
              aria-label={words.crewFilterLabel}
              value={crewFilter}
              onChange={(e) => setCrewFilter(e.target.value)}
            >
              <option value="">{words.allCrews}</option>
              {activeCrews.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              className="pw-select"
              aria-label={words.shiftFilterLabel}
              value={shiftFilter}
              onChange={(e) => setShiftFilter(e.target.value)}
            >
              <option value="">{words.allShifts}</option>
              {activeShifts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </section>
      ) : null}

      {weekFailed ? (
        <div className="pw-agenda">
          <LoadFailed
            title={words.loadFailedTitle}
            body={words.loadFailedBody}
            offline={!online}
            onRetry={retryPms}
          />
        </div>
      ) : null}

      {week.rows.length === 0 && !weekFailed ? (
        <div className="wo-empty">
          <Icon id="calendar" size={24} />
          <h2 className="hum-type-title-section">{words.emptyWeekTitle}</h2>
          <p className="hum-type-body">{words.emptyWeekBody}</p>
          {onCrews ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={onCrews}
            >
              {words.openCrewsAndShifts}
            </button>
          ) : null}
        </div>
      ) : null}

      {week.rows.length > 0 && !week.hasPlacedWork && !weekFailed ? (
        <div className="pw-week-empty">
          <h2 className="hum-type-title-section">{empty.title}</h2>
          <p className="hum-type-body">{empty.body}</p>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={openBacklog}
          >
            {weekCopy.openBacklog}
          </button>
        </div>
      ) : null}

      {week.rows.length === 0 || weekFailed ? null : compact ? (
        /* Narrow web (<768px) day agenda */
        <section
          className="pw-agenda"
          aria-label={t(
            "web.planner.PlannerWeekPage.PlannerWeekPage.aria-label.2",
          )}
        >
          <fieldset className="pw-day-strip">
            <legend className="sr-only">
              {t("web.planner.PlannerWeekPage.PlannerWeekPage")}
            </legend>
            {week.days.map((d) => (
              <button
                key={d.day}
                type="button"
                className="pw-day-chip"
                aria-pressed={selectedDay === d.day}
                aria-label={`${d.label}, ${capacityRatioText(d.plannedHours, d.availableHours)}${d.overloaded ? `, ${overCapacityText(d.excessHours)}` : ""}`}
                onClick={() => setSelectedDay(d.day)}
              >
                <span className="pw-day-chip-wk">
                  {d.shortWeekday}
                  {d.overloaded ? (
                    <Icon id="warning" size={iconSize.compact} />
                  ) : null}
                </span>
                <span className="pw-day-chip-num">{d.dayNumber}</span>
              </button>
            ))}
          </fieldset>

          <div className="pw-agenda-day-head">
            <div>
              <h2 className="hum-type-title-section">{agenda.day.label}</h2>
              <p className="hum-type-meta">{words.plannedAvailable}</p>
            </div>
            <div style={{ textAlign: "right" }}>
              <div className="pw-ratio-hero">
                {capacityRatioText(
                  agenda.day.plannedHours,
                  agenda.day.availableHours,
                )}
              </div>
              {agenda.day.overloaded ? (
                <div className="pw-cell-delta">
                  <Icon id="warning" size={iconSize.compact} />
                  <span>{overCapacityText(agenda.day.excessHours)}</span>
                </div>
              ) : null}
            </div>
          </div>

          {agenda.workingCrews.map((crew) => (
            <div key={crew.rowId} className="pw-agenda-crew">
              <div className="pw-agenda-crew-head">
                <div>
                  <div className="pw-crew-name">{crew.name}</div>
                  <div className="pw-crew-meta">
                    {crew.shiftLabel}
                    {crew.hoursLabel ? ` · ${crew.hoursLabel}` : ""}
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div className="pw-cell-ratio">
                    {capacityRatioText(crew.plannedHours, crew.availableHours)}
                  </div>
                  {crew.overloaded ? (
                    <div className="pw-cell-delta">
                      <Icon id="warning" size={iconSize.compact} />
                      <span>{excessDeltaText(crew.excessHours)}</span>
                    </div>
                  ) : null}
                </div>
              </div>
              <div className="pw-cell-tiles">
                {crew.tiles.map((tile) =>
                  tile.kind === "pm_group" ? (
                    <WeekGroupTile
                      key={tile.id}
                      tile={tile}
                      day={agenda.day.day}
                      weekStart={weekStart}
                      agenda
                      onOpen={(trigger) =>
                        openGroupSheet(tile, agenda.day.day, trigger)
                      }
                    />
                  ) : (
                    <WeekTile
                      key={tile.id}
                      tile={tile}
                      day={agenda.day.day}
                      weekStart={weekStart}
                      breakInName={
                        breakIn.has(tile.order.id)
                          ? breakInTileName(tile)
                          : null
                      }
                      onOpen={() => onOpenOrder(tile.order.id)}
                    />
                  ),
                )}
              </div>
            </div>
          ))}

          {agenda.offShiftLine ? (
            <div className="pw-agenda-off-line">
              <span>{agenda.offShiftLine}</span>
              <span>{words.offShiftCrews}</span>
            </div>
          ) : null}

          <button
            ref={backlogButton}
            type="button"
            className="hum-btn hum-btn--primary"
            aria-haspopup="dialog"
            aria-expanded={backlogSheetOpen}
            onClick={() => setBacklogSheetOpen(true)}
          >
            <span>
              {t("web.planner.PlannerWeekPage.PlannerWeekPage.3", {
                backlogTitle: words.backlogTitle,
                length: week.backlogAll.length,
                formatHours: formatHours(week.backlogHours),
              })}
            </span>
            {canSchedule && backlogPms ? (
              <span className="pw-backlog-pms">{backlogPms}</span>
            ) : null}
          </button>

          {backlogSheetOpen ? (
            <dialog
              ref={backlogSheet}
              className="pw-backlog-sheet"
              aria-labelledby="pw-backlog-title"
              onCancel={(event) => {
                event.preventDefault();
                closeBacklogSheet();
              }}
            >
              {backlogPanel}
            </dialog>
          ) : null}
        </section>
      ) : (
        /* Wide (>=1280px) and Tablet (768-1279px) 7-day grid */
        <div className="pw-body">
          {backlogOpen ? backlogPanel : null}
          <div className="pw-grid-wrap">
            <table className="pw-grid" aria-label={words.title}>
              <thead>
                <tr>
                  <th scope="col" className="pw-crew-col">
                    <div className="pw-crew-name">{words.crewHeaderTitle}</div>
                    <div className="pw-crew-meta">{words.crewHeaderSub}</div>
                  </th>
                  {week.days.map((d) => (
                    <th key={d.day} scope="col">
                      <div className="pw-day-head">
                        <span
                          className={`pw-day-title${d.overloaded ? " is-over" : ""}`}
                        >
                          {d.shortWeekday} {d.dayNumber}
                          {d.overloaded ? (
                            <>
                              <Icon id="warning" size={iconSize.compact} />
                              <span className="sr-only">
                                {overCapacityText(d.excessHours)}
                              </span>
                            </>
                          ) : null}
                        </span>
                        <span className="pw-day-ratio">
                          {capacityRatioText(d.plannedHours, d.availableHours)}
                        </span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {week.rows.map((row) => (
                  <tr key={row.id}>
                    <th scope="row" className="pw-crew-col">
                      <div className="pw-crew-name">{row.name}</div>
                      <div className="pw-crew-meta">
                        {row.shiftLabel}
                        {row.hoursLabel ? ` · ${row.hoursLabel}` : ""}
                      </div>
                      <div className="pw-crew-ratio">
                        {capacityRatioText(
                          row.plannedHours,
                          row.availableHours,
                        )}
                      </div>
                    </th>
                    {row.cells.map((cell) => {
                      const key = `${row.id}:${cell.day}`;
                      return (
                        <td
                          key={key}
                          className={`pw-cell${cell.working ? "" : " is-off"}${cell.overloaded ? " is-over" : ""}${dropCellKey === key ? " is-drop-target" : ""}`}
                          aria-label={
                            cell.working
                              ? `${row.name}, ${dayLabel(cell.day)}, ${capacityRatioText(cell.plannedHours, cell.availableHours)}`
                              : `${row.name}, ${dayLabel(cell.day)}, ${words.offShift}`
                          }
                          onDragOver={
                            allowMutate
                              ? (e) => {
                                  e.preventDefault();
                                  e.dataTransfer.dropEffect = cell.working
                                    ? "move"
                                    : "none";
                                  setDropCellKey(key);
                                }
                              : undefined
                          }
                          onDragLeave={
                            allowMutate
                              ? () =>
                                  setDropCellKey((cur) =>
                                    cur === key ? null : cur,
                                  )
                              : undefined
                          }
                          onDrop={
                            allowMutate
                              ? (e) =>
                                  handleCellDrop(
                                    e,
                                    cell.day,
                                    cell.shiftId,
                                    cell.crewId,
                                    cell.working,
                                  )
                              : undefined
                          }
                        >
                          {cell.working || cell.orders.length > 0 ? (
                            <>
                              <div className="pw-cell-head">
                                <span className="pw-cell-ratio">
                                  {capacityRatioText(
                                    cell.plannedHours,
                                    cell.availableHours,
                                  )}
                                </span>
                                {cell.overloaded ? (
                                  <span className="pw-cell-delta">
                                    <Icon
                                      id="warning"
                                      size={iconSize.compact}
                                    />
                                    <span>
                                      {excessDeltaText(cell.excessHours)}
                                    </span>
                                  </span>
                                ) : null}
                              </div>
                              <div className="pw-cell-tiles">
                                {cell.tiles.map((tile) =>
                                  tile.kind === "pm_group" ? (
                                    <WeekGroupTile
                                      key={tile.id}
                                      tile={tile}
                                      day={cell.day}
                                      weekStart={weekStart}
                                      onOpen={(trigger) =>
                                        openGroupSheet(tile, cell.day, trigger)
                                      }
                                    />
                                  ) : (
                                    <WeekTile
                                      key={tile.id}
                                      tile={tile}
                                      day={cell.day}
                                      weekStart={weekStart}
                                      breakInName={
                                        breakIn.has(tile.order.id)
                                          ? breakInTileName(tile)
                                          : null
                                      }
                                      hoverTitle
                                      drag={{
                                        draggable: allowMutate,
                                        onDragStart: (e) =>
                                          handleDragStart(e, tile.order.id),
                                        onDragEnd: handleDragEnd,
                                      }}
                                      onOpen={() => onOpenOrder(tile.order.id)}
                                    />
                                  ),
                                )}
                              </div>
                            </>
                          ) : (
                            <span className="sr-only">{words.offShift}</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>

            <footer className="pw-grid-foot">
              <span>
                {words.capacityLegend}
                {!canSchedule ? ` · ${words.readOnlyHint}` : ""}
              </span>
              <span className="pw-legend-off">
                <span className="pw-legend-swatch" aria-hidden="true" />
                <span>{words.offShift}</span>
              </span>
            </footer>
          </div>
        </div>
      )}

      {!online ? (
        <footer className="pw-offline-foot" role="status">
          <Icon id="wifi-off" size={16} />
          <strong>{words.offline}</strong>
          {showsConnectionNote(weekAccess) ? (
            <span>{weekCopy.needsConnection}</span>
          ) : null}
        </footer>
      ) : null}

      {/* Placement Review Dialog */}
      {placement && placementOrder ? (
        <div className="hum-dialog-backdrop" role="presentation">
          <div
            className="hum-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pw-place-title"
          >
            <header className="hum-dialog-head">
              <h2 id="pw-place-title" className="hum-type-title-section">
                {placementPlansFirst
                  ? words.placementPlanTitle(placementCodes)
                  : words.placementTitle(placementCodes)}
              </h2>
              <p className="hum-type-meta">
                {placementOrders.map((o) => o.title).join(" · ")}
              </p>
            </header>

            <form className="hum-dialog-body" onSubmit={handleConfirmSchedule}>
              {placementPlansFirst ? (
                <div className="pw-banner" role="note">
                  {words.placementApprovedNote}
                </div>
              ) : null}

              <label className="hum-field">
                <span className="hum-label">{words.dayLabel}</span>
                <input
                  type="date"
                  className="hum-input"
                  value={placement.day}
                  onChange={(e) =>
                    setPlacement((p) => (p ? { ...p, day: e.target.value } : p))
                  }
                  required
                />
              </label>

              <label className="hum-field">
                <span className="hum-label">{words.shiftLabel}</span>
                <select
                  className="hum-input"
                  value={placement.shiftId}
                  onChange={(e) =>
                    setPlacement((p) =>
                      p ? { ...p, shiftId: e.target.value } : p,
                    )
                  }
                  required
                >
                  {activeShifts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({shiftHoursLabel(s)})
                    </option>
                  ))}
                </select>
              </label>

              <label className="hum-field">
                <span className="hum-label">{words.crewLabel}</span>
                <select
                  className="hum-input"
                  value={placement.crewId}
                  onChange={(e) => {
                    const nextCrewId = e.target.value;
                    const c = activeCrews.find((x) => x.id === nextCrewId);
                    setPlacement((p) =>
                      p
                        ? {
                            ...p,
                            crewId: nextCrewId,
                            shiftId: c?.shift_id ?? p.shiftId,
                          }
                        : p,
                    );
                  }}
                >
                  <option value="">{words.noCrew}</option>
                  {activeCrews.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="hum-field">
                <span className="hum-label">{words.leadLabel}</span>
                <select
                  className="hum-input"
                  value={placement.leadId}
                  onChange={(e) =>
                    setPlacement((p) =>
                      p ? { ...p, leadId: e.target.value } : p,
                    )
                  }
                >
                  <option value="">{words.noLead}</option>
                  {workers.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="hum-field">
                <span className="hum-label">{words.startTimeLabel}</span>
                <input
                  type="time"
                  className="hum-input"
                  value={placement.startTime}
                  onChange={(e) =>
                    setPlacement((p) =>
                      p ? { ...p, startTime: e.target.value } : p,
                    )
                  }
                />
              </label>

              {placementPreview ? (
                placementPreview.ok ? (
                  <div className="pw-preview-box">
                    <div className="pw-preview-row">
                      <span>{words.capacityPreviewLabel}</span>
                      <span
                        className={`pw-preview-ratio${placementPreview.overloadedAfter ? " is-over" : ""}`}
                      >
                        {capacityRatioText(
                          placementPreview.beforePlanned,
                          placementPreview.availableHours,
                        )}{" "}
                        →{" "}
                        {capacityRatioText(
                          placementPreview.afterPlanned,
                          placementPreview.availableHours,
                        )}
                        {placementPreview.overloadedAfter
                          ? ` · ${excessDeltaText(placementPreview.excessAfter)}`
                          : ""}
                      </span>
                    </div>
                    {placementReading ? (
                      <PmReading {...placementReading} />
                    ) : null}
                    {!placementPreview.ready ? (
                      <div className="pw-not-ready">
                        <Icon id="warning" size={iconSize.compact} />
                        <div>
                          <div>
                            {words.readinessWarningTitle}:{" "}
                            {placementPreview.unmetLabels.join(", ")}
                          </div>
                          <div className="hum-type-meta">
                            {placementPreview.unmet.includes(
                              "permit_or_lockout",
                            )
                              ? words.readinessPermitNote
                              : words.readinessOtherNote}
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="pw-drop-notice" role="alert">
                    {placementPreview.message}
                  </div>
                )
              ) : null}

              {placementPreview?.ok &&
              placementOrders.some((o) =>
                placesOutsideBaseline(weekView, o.id, placement.day),
              ) ? (
                <div className="wk-flag is-breakin">
                  <Icon id="break-in" size={16} />
                  {weekCopy.notInBaseline}
                </div>
              ) : null}

              {placementNeedsReason ? (
                <label className="hum-field">
                  <span className="hum-label">
                    {weekCopy.changeReasonLabel}
                  </span>
                  <textarea
                    className="hum-input wk-textarea"
                    value={placement.reason}
                    maxLength={500}
                    aria-invalid={reasonMissing}
                    aria-describedby="pw-reason-help"
                    onChange={(e) => {
                      const reason = e.target.value;
                      setPlacement((p) => (p ? { ...p, reason } : p));
                      if (reason.trim() !== "") setReasonMissing(false);
                    }}
                  />
                  <span id="pw-reason-help" className="hum-type-meta">
                    {reasonMissing
                      ? weekCopy.changeReasonMissing
                      : weekCopy.changeReasonHelper}
                  </span>
                </label>
              ) : null}

              {placementError ? (
                <div className="pw-drop-notice" role="alert">
                  {placementError}
                </div>
              ) : null}

              <footer className="hum-dialog-foot">
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={closePlacement}
                  disabled={saving}
                >
                  {words.cancel}
                </button>
                {placementPlansFirst ? (
                  <button
                    type="button"
                    className="hum-btn hum-btn-primary"
                    onClick={handleSaveAsPlanned}
                    disabled={saving}
                  >
                    {words.saveAsPlanned}
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="hum-btn hum-btn-primary"
                    disabled={saving || !placementPreview?.ok}
                  >
                    {words.confirmSchedule}
                  </button>
                )}
              </footer>
            </form>
          </div>
        </div>
      ) : null}

      {lockDialog === "lock" ? (
        <LockWeekDialog
          preview={lockPreviewOf(plan)}
          siteName={siteName}
          zoneName={zoneName}
          onLock={() => lockOrUnlock(null)}
          onClose={() => setLockDialog(null)}
        />
      ) : null}
      {lockDialog === "unlock" && weekView?.week ? (
        <UnlockWeekDialog
          weekNumber={isoWeekNumber(weekStart)}
          lockedAt={siteMoment(weekView.week.locked_at, timeZone)}
          onUnlock={(reason) => lockOrUnlock(reason)}
          onClose={() => setLockDialog(null)}
        />
      ) : null}
      {changesOpen ? (
        <ScheduleChangesSheet
          load={weekLock.load}
          ctx={plan}
          siteName={siteName}
          zoneName={zoneName}
          timeZone={timeZone}
          onRetry={weekLock.retry}
          onClose={() => setChangesOpen(false)}
        />
      ) : null}
      {draft.state.kind === "open" ? (
        <DraftWeekSheet
          state={draft.state}
          ctx={plan}
          people={people}
          workers={workers}
          pms={{ pms, assetName: draftAssetName }}
          dispatch={draft.dispatch}
          onConfirm={() => void draft.confirm()}
        />
      ) : null}

      {openGroup ? (
        <PmGroupSheet
          tile={openGroup.tile}
          day={openGroup.day}
          place={groupPlace(openGroup.tile, openGroup.day)}
          weekStart={weekStart}
          actions={groupActionsShown(openGroup.tile.orders, allowMutate)}
          onClose={closeGroup}
          onOpenOrder={(id) => {
            setOpenGroup(null);
            onOpenOrder(id);
          }}
          {...(onOpenPm
            ? {
                onOpenPm: (id: string) => {
                  setOpenGroup(null);
                  onOpenPm(id);
                },
              }
            : {})}
          onMove={moveGroup}
          onBack={() => setAskingBack(true)}
        />
      ) : null}
      {openGroup && askingBack ? (
        <MoveBackDialog
          title={groupActionText("back", openGroup.tile.orders.length)}
          body={backBodyText(
            openGroup.tile.orders.map(codeOf),
            openGroup.day,
            shifts.find(
              (s) => s.id === openGroup.tile.orders[0]?.scheduled_shift_id,
            )?.name ?? "",
          )}
          onMove={moveGroupBack}
          onClose={() => setAskingBack(false)}
        />
      ) : null}
    </main>
  );
}

type WeekAction = "draft" | "lock" | "unlock" | "changes";

/** The same icon in the wide header and in Week options; Draft week has none. */
function weekActionIconId(item: WeekAction) {
  if (item === "draft") return undefined;
  return item === "changes" ? "history" : "lock";
}

/**
 * Week options (#870): at 768–1279px and on a phone the header's week
 * actions sit in this menu, in the header's order. The Menu part places it
 * under its labelled button and keeps it inside the window (the #433 fix).
 */
function WeekOptions({
  items,
  label,
  isDisabled,
  onAction,
}: {
  items: readonly WeekAction[];
  label: (item: WeekAction) => string;
  isDisabled: (item: WeekAction) => boolean;
  onAction: (item: WeekAction) => void;
}) {
  return (
    <MenuTrigger>
      <button type="button" className="hum-btn hum-btn--secondary">
        {weekCopy.weekOptions}
        <Icon id="chevron-down" size={16} />
      </button>
      <Menu aria-label={weekCopy.weekOptions}>
        {items.map((item) => (
          <MenuItem
            key={item}
            id={item}
            icon={weekActionIconId(item)}
            textValue={label(item)}
            isDisabled={isDisabled(item)}
            onAction={() => onAction(item)}
          >
            {label(item)}
            {item === "draft" ? <ProposalMark /> : null}
          </MenuItem>
        ))}
      </Menu>
    </MenuTrigger>
  );
}
