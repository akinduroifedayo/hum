import {
  type BacklogReadinessFilter,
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
  type SiteShift,
  shiftHoursLabel,
  shiftWeek,
  siteToday,
  siteWorkers,
  type WeekGroupedPmTile,
  type WorkOrder,
  type WorkOrderDetail,
  type WorkOrderMove,
  weekStartOf,
  workOrderStatusLabels,
} from "@hum/session";
import {
  type DragEvent,
  type FormEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { plannerWeekCopy as words } from "../planner-week-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import type { Layout } from "../shell-model.ts";
import { siteTimeZoneName } from "../site-fields.ts";
import type { ListState } from "../work-orders/useWorkOrders.ts";
import type { WorkAsset, WorkPlace } from "../work-orders/WorkOrderDialogs.tsx";
import { StatusPill } from "../work-orders/WorkOrderStatusPill.tsx";
import type { WorkOrdersResult } from "../work-orders-api.ts";
import { codeOf, refusalText } from "../work-orders-model.ts";

export interface PlannerWeekPageProps {
  siteName: string;
  timeZone: string;
  list: ListState;
  assets: readonly WorkAsset[];
  places: readonly WorkPlace[];
  online: boolean;
  layout: Layout;
  /** True only when the user holds Planner scheduling permission (`planWorkOrders`). */
  canSchedule: boolean;
  boardSwitch: ReactNode;
  onReload: () => void;
  onOpenOrder: (id: string) => void;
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
    },
  ) => Promise<WorkOrdersResult<WorkOrderDetail>>;
  onMoveOrder: (
    id: string,
    move: WorkOrderMove,
  ) => Promise<WorkOrdersResult<WorkOrderDetail>>;
  notify: (text: string, done?: boolean) => void;
  onRefused: () => void;
}

interface PlacementDraft {
  orderId: string;
  day: string;
  shiftId: string;
  crewId: string;
  leadId: string;
  startTime: string;
}

interface OffShiftDropNotice {
  orderId: string;
  code: string;
  day: string;
  message: string;
  availableShifts: SiteShift[];
}

export function PlannerWeekPage({
  siteName,
  timeZone,
  list,
  assets,
  places,
  online,
  layout,
  canSchedule,
  boardSwitch,
  onReload,
  onOpenOrder,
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
  const [groupedModal, setGroupedModal] = useState<WeekGroupedPmTile | null>(
    null,
  );
  const returnFocusTo = useRef<HTMLElement | null>(null);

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
  const placeRefs = useMemo<PlannerPlaceRef[]>(
    () => places.map((p) => ({ id: p.id, code: p.code, name: p.name })),
    [places],
  );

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

  const openPlacement = (
    order: WorkOrder,
    preset?: { day?: string; shiftId?: string | null; crewId?: string | null },
    trigger?: HTMLElement | null,
  ) => {
    if (!allowMutate) return;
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
      orderId: order.id,
      day: defaultDay,
      shiftId: defaultShiftId,
      crewId: defaultCrewId,
      leadId: order.lead_id ?? "",
      startTime: order.scheduled_start_time ?? "",
    });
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

  // Escape closes dialogs and restores focus.
  useEffect(() => {
    if (!placement && !groupedModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (placement) closePlacement();
        else if (groupedModal) setGroupedModal(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [placement, groupedModal]);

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

  const placementOrder = placement
    ? (orders.find((o) => o.id === placement.orderId) ?? null)
    : null;

  const placementPreview = useMemo(() => {
    if (!placement || !placementOrder) return null;
    return previewPlacement({
      order: placementOrder,
      day: placement.day,
      shiftId: placement.shiftId || null,
      crewId: placement.crewId || null,
      shifts,
      crews,
      orders,
    });
  }, [placement, placementOrder, shifts, crews, orders]);

  const handleSaveAsPlanned = async () => {
    if (!placement || !placementOrder || saving) return;
    setSaving(true);
    setPlacementError(null);
    const res = await onMoveOrder(placementOrder.id, {
      kind: "plan",
      from: placementOrder.status,
    });
    setSaving(false);
    if (!res.ok) {
      if (res.error.error === "role_refused") {
        setPlacementError(words.roleChanged);
        onRefused();
      } else {
        setPlacementError(
          refusalText(res.error, codeOf(placementOrder), placementOrder.status),
        );
      }
      return;
    }
    notify(words.plannedToast(codeOf(placementOrder)), true);
    onReload();
  };

  const handleConfirmSchedule = async (e: FormEvent) => {
    e.preventDefault();
    if (!placement || !placementOrder || !placementPreview || saving) return;
    if (!placementPreview.ok) {
      setPlacementError(placementPreview.message);
      return;
    }
    if (placementPreview.needsPlanFirst) {
      await handleSaveAsPlanned();
      return;
    }
    setSaving(true);
    setPlacementError(null);

    const updated = await onUpdateOrder(placementOrder.id, {
      lead_id: placement.leadId || null,
      crew_id: placement.crewId || null,
      scheduled_day: placement.day,
      scheduled_shift_id: placement.shiftId,
      scheduled_start_time: placement.startTime.trim() || null,
    });

    if (!updated.ok) {
      setSaving(false);
      if (updated.error.error === "role_refused") {
        setPlacementError(words.roleChanged);
        onRefused();
      } else {
        setPlacementError(
          refusalText(
            updated.error,
            codeOf(placementOrder),
            placementOrder.status,
          ),
        );
      }
      return;
    }

    if (placementOrder.status === "planned") {
      const moved = await onMoveOrder(placementOrder.id, {
        kind: "schedule",
        from: "planned",
      });
      if (!moved.ok) {
        setSaving(false);
        if (moved.error.error === "role_refused") {
          setPlacementError(words.roleChanged);
          onRefused();
        } else {
          setPlacementError(
            refusalText(
              moved.error,
              codeOf(placementOrder),
              placementOrder.status,
            ),
          );
        }
        return;
      }
      notify(
        words.scheduledToast(
          codeOf(placementOrder),
          dayLabel(placement.day),
          placementPreview.shift.name,
        ),
        true,
      );
    } else {
      notify(
        words.movedToast(
          codeOf(placementOrder),
          dayLabel(placement.day),
          placementPreview.shift.name,
        ),
        true,
      );
    }

    setSaving(false);
    onReload();
    closePlacement();
  };

  if (list.kind === "loading") {
    return (
      <main className="pw-sheet" aria-busy="true">
        <header className="pw-head">
          <div className="pw-head-left">
            <div className="pw-head-top">
              {boardSwitch}
              <h1 className="hum-type-title-page">{words.title}</h1>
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
              <h1 className="hum-type-title-page">{words.title}</h1>
            </div>
          </div>
        </header>
        <div className="wo-empty">
          <Icon id="calendar" size={24} />
          <h2 className="hum-type-title-section">{words.loadFailedTitle}</h2>
          <p className="hum-type-body">{words.loadFailedBody}</p>
          <button
            type="button"
            className="hum-btn hum-btn-primary"
            onClick={onReload}
          >
            {words.tryAgain}
          </button>
        </div>
      </main>
    );
  }

  const primaryOverload = week.overloadedDays[0] ?? null;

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
          {week.backlogAll.length} · {formatHours(week.backlogHours)} h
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
      <fieldset className="pw-backlog-tabs">
        <legend className="sr-only">Backlog filter</legend>
        {(
          [
            ["all", words.backlogFilterAll],
            ["ready", words.backlogFilterReady],
            ["not_ready", words.backlogFilterNotReady],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            className="pw-backlog-tab"
            aria-pressed={readinessFilter === val}
            onClick={() => setReadinessFilter(val)}
          >
            {label}
          </button>
        ))}
      </fieldset>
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
          <div className="wo-empty">
            <p className="hum-type-body">{words.noBacklogTitle}</p>
            <p className="hum-type-meta">{words.noBacklogBody}</p>
          </div>
        ) : week.backlog.length === 0 ? (
          <div className="wo-empty">
            <p className="hum-type-body">{words.noFilteredBacklogTitle}</p>
            <p className="hum-type-meta">{words.noFilteredBacklogBody}</p>
            <button
              type="button"
              className="hum-btn hum-btn-secondary"
              onClick={() => {
                setReadinessFilter("all");
                setBacklogQuery("");
              }}
            >
              {words.resetSearch}
            </button>
          </div>
        ) : (
          week.backlog.map((card) => (
            <article
              key={card.order.id}
              className="pw-backlog-card"
              draggable={allowMutate}
              onDragStart={(e) => handleDragStart(e, card.order.id)}
              onDragEnd={handleDragEnd}
            >
              <div className="pw-card-top">
                <span className="pw-card-id-group">
                  {allowMutate ? (
                    <span className="pw-drag-grip" aria-hidden="true">
                      ⋮⋮
                    </span>
                  ) : null}
                  <span className="hum-tag-id pw-code">
                    {codeOf(card.order)}
                  </span>
                </span>
                <span className="pw-hours">{formatHours(card.hours)} h</span>
              </div>
              <button
                type="button"
                className="pw-card-title"
                title={card.order.title}
                onClick={() => onOpenOrder(card.order.id)}
              >
                {card.order.title}
              </button>
              <span className="pw-card-status">
                <StatusPill status={card.order.status} />
              </span>
              {!card.ready ? (
                <div className="pw-not-ready">
                  <span aria-hidden="true">▲</span>
                  <div className="pw-not-ready-list">
                    <span>{words.notReady}</span>
                    {card.unmetLabels.map((lbl) => (
                      <span key={lbl}>{lbl}</span>
                    ))}
                  </div>
                </div>
              ) : null}
              {allowMutate ? (
                <button
                  type="button"
                  className="pw-card-action"
                  onClick={(e) =>
                    openPlacement(card.order, undefined, e.currentTarget)
                  }
                >
                  {card.needsPlanFirst
                    ? `${words.planWorkOrder} ›`
                    : `${words.chooseShift} ›`}
                </button>
              ) : (
                <button
                  type="button"
                  className="pw-card-action"
                  onClick={() => onOpenOrder(card.order.id)}
                >
                  {words.openWorkOrder} ›
                </button>
              )}
            </article>
          ))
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
            <h1 className="hum-type-title-page">{words.title}</h1>
          </div>
          <p className="hum-type-meta">{words.siteTime(siteName, zoneName)}</p>
        </div>

        <div className="pw-head-controls">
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
          {!compact ? (
            <button
              type="button"
              className="hum-btn hum-btn-secondary"
              aria-expanded={backlogOpen}
              onClick={() => setBacklogOpen((v) => !v)}
            >
              {words.backlogToggle(week.backlogAll.length)}
            </button>
          ) : null}
        </div>
      </header>

      {!online ? (
        <div className="pw-banner" role="status">
          <span>{words.offlineBanner(loadedAt)}</span>
          <button
            type="button"
            className="hum-btn hum-btn-secondary"
            onClick={onReload}
          >
            {words.tryAgain}
          </button>
        </div>
      ) : null}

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
                    className="hum-btn hum-btn-secondary"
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
              className="hum-btn hum-btn-secondary"
              onClick={() => setDropNotice(null)}
            >
              {words.dismiss}
            </button>
          </div>
        </div>
      ) : null}

      {!compact ? (
        <section
          className="pw-summary-strip"
          aria-label="Week capacity summary"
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
            <div className="pw-overload-pill" role="status">
              <span aria-hidden="true">▲</span>
              <span>
                {primaryOverload.shortWeekday} {primaryOverload.dayNumber} ·{" "}
                {capacityRatioText(
                  primaryOverload.plannedHours,
                  primaryOverload.availableHours,
                )}{" "}
                · {overCapacityText(primaryOverload.excessHours)}
              </span>
            </div>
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

      {week.rows.length === 0 ? (
        <div className="wo-empty">
          <Icon id="calendar" size={24} />
          <h2 className="hum-type-title-section">{words.emptyWeekTitle}</h2>
          <p className="hum-type-body">{words.emptyWeekBody}</p>
          {onCrews ? (
            <button
              type="button"
              className="hum-btn hum-btn-secondary"
              onClick={onCrews}
            >
              {words.openCrewsAndShifts}
            </button>
          ) : null}
        </div>
      ) : compact ? (
        /* Narrow web (<768px) day agenda */
        <section className="pw-agenda" aria-label="Day agenda">
          <fieldset className="pw-day-strip">
            <legend className="sr-only">Days of week</legend>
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
                  {d.overloaded ? " ▲" : ""}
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
                  <span aria-hidden="true">▲</span>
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
                      <span aria-hidden="true">▲</span>
                      <span>{excessDeltaText(crew.excessHours)}</span>
                    </div>
                  ) : null}
                </div>
              </div>
              <div className="pw-cell-tiles">
                {crew.tiles.map((tile) =>
                  tile.kind === "pm_group" ? (
                    <button
                      key={tile.id}
                      type="button"
                      className="pw-tile is-pm-group"
                      onClick={() => setGroupedModal(tile)}
                    >
                      <div className="pw-card-top">
                        <span className="hum-tag-id pw-code">
                          {tile.assetCode ?? tile.assetName}
                        </span>
                        <span className="pw-hours">
                          {formatHours(tile.hours)} h
                        </span>
                      </div>
                      <span className="pw-tile-title">{tile.assetName}</span>
                      <span className="pw-tile-group-tag">
                        {words.groupedPms(tile.orders.length)}
                      </span>
                    </button>
                  ) : (
                    <button
                      key={tile.id}
                      type="button"
                      className={`pw-tile${tile.ready ? "" : " is-not-ready"}`}
                      onClick={() => onOpenOrder(tile.order.id)}
                    >
                      <div className="pw-card-top">
                        <span className="hum-tag-id pw-code">
                          {codeOf(tile.order)}
                        </span>
                        <span className="pw-hours">
                          {formatHours(tile.hours)} h
                        </span>
                      </div>
                      <span className="pw-tile-title">{tile.order.title}</span>
                      {!tile.ready ? (
                        <div className="pw-not-ready">
                          <span aria-hidden="true">▲</span>
                          <span>
                            {words.notReady} · {tile.unmetLabels.join(", ")}
                          </span>
                        </div>
                      ) : null}
                    </button>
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
            {words.backlogTitle} · {week.backlogAll.length} ·{" "}
            {formatHours(week.backlogHours)} h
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
                              <span aria-hidden="true">▲</span>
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
                                    <span aria-hidden="true">▲</span>
                                    <span>
                                      {excessDeltaText(cell.excessHours)}
                                    </span>
                                  </span>
                                ) : null}
                              </div>
                              <div className="pw-cell-tiles">
                                {cell.tiles.map((tile) =>
                                  tile.kind === "pm_group" ? (
                                    <button
                                      key={tile.id}
                                      type="button"
                                      className="pw-tile is-pm-group"
                                      onClick={() => setGroupedModal(tile)}
                                    >
                                      <div className="pw-card-top">
                                        <span className="hum-tag-id pw-code">
                                          {tile.assetCode ?? tile.assetName}
                                        </span>
                                        <span className="pw-hours">
                                          {formatHours(tile.hours)} h
                                        </span>
                                      </div>
                                      <span className="pw-tile-title">
                                        {tile.assetName}
                                      </span>
                                      <span className="pw-tile-group-tag">
                                        {words.groupedPms(tile.orders.length)}
                                      </span>
                                    </button>
                                  ) : (
                                    <button
                                      key={tile.id}
                                      type="button"
                                      className={`pw-tile${tile.ready ? "" : " is-not-ready"}`}
                                      draggable={allowMutate}
                                      title={`${codeOf(tile.order)} · ${tile.order.title}${tile.ready ? "" : ` · ${words.notReady}: ${tile.unmetLabels.join(", ")}`}`}
                                      onDragStart={(e) =>
                                        handleDragStart(e, tile.order.id)
                                      }
                                      onDragEnd={handleDragEnd}
                                      onClick={() => onOpenOrder(tile.order.id)}
                                    >
                                      <div className="pw-card-top">
                                        <span className="hum-tag-id pw-code">
                                          {codeOf(tile.order)}
                                        </span>
                                        <span className="pw-hours">
                                          {formatHours(tile.hours)} h
                                        </span>
                                      </div>
                                      <span className="pw-tile-title">
                                        {tile.order.title}
                                      </span>
                                      {!tile.ready ? (
                                        <div className="pw-not-ready">
                                          <span aria-hidden="true">▲</span>
                                          <span>
                                            {words.notReady} ·{" "}
                                            {tile.unmetLabels.join(", ")}
                                          </span>
                                        </div>
                                      ) : null}
                                    </button>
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
                {placementOrder.status === "approved"
                  ? words.placementPlanTitle(codeOf(placementOrder))
                  : words.placementTitle(codeOf(placementOrder))}
              </h2>
              <p className="hum-type-meta">{placementOrder.title}</p>
            </header>

            <form className="hum-dialog-body" onSubmit={handleConfirmSchedule}>
              {placementOrder.status === "approved" ? (
                <div className="pw-banner" role="note">
                  {words.placementApprovedNote}
                </div>
              ) : null}

              <label className="hum-field">
                <span className="hum-field-label">{words.dayLabel}</span>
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
                <span className="hum-field-label">{words.shiftLabel}</span>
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
                <span className="hum-field-label">{words.crewLabel}</span>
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
                <span className="hum-field-label">{words.leadLabel}</span>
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
                <span className="hum-field-label">{words.startTimeLabel}</span>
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
                    {!placementPreview.ready ? (
                      <div className="pw-not-ready">
                        <span aria-hidden="true">▲</span>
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

              {placementError ? (
                <div className="pw-drop-notice" role="alert">
                  {placementError}
                </div>
              ) : null}

              <footer className="hum-dialog-foot">
                <button
                  type="button"
                  className="hum-btn hum-btn-secondary"
                  onClick={closePlacement}
                  disabled={saving}
                >
                  {words.cancel}
                </button>
                {placementOrder.status === "approved" ? (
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

      {/* Grouped PMs Dialog */}
      {groupedModal ? (
        <div className="hum-dialog-backdrop" role="presentation">
          <div
            className="hum-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pw-grouped-title"
          >
            <header className="hum-dialog-head">
              <h2 id="pw-grouped-title" className="hum-type-title-section">
                {words.groupedDialogTitle(
                  groupedModal.assetCode
                    ? `${groupedModal.assetCode} · ${groupedModal.assetName}`
                    : groupedModal.assetName,
                )}
              </h2>
              <p className="hum-type-meta">{words.groupedDialogBody}</p>
            </header>
            <div className="hum-dialog-body">
              {groupedModal.orders.map((wo) => (
                <button
                  key={wo.id}
                  type="button"
                  className="pw-tile"
                  onClick={() => {
                    setGroupedModal(null);
                    onOpenOrder(wo.id);
                  }}
                >
                  <div className="pw-card-top">
                    <span className="hum-tag-id pw-code">{codeOf(wo)}</span>
                    <span className="pw-hours">
                      {formatHours(wo.estimated_hours ?? 0)} h ·{" "}
                      {workOrderStatusLabels[wo.status]}
                    </span>
                  </div>
                  <span className="pw-tile-title">{wo.title}</span>
                </button>
              ))}
            </div>
            <footer className="hum-dialog-foot">
              <button
                type="button"
                className="hum-btn hum-btn-secondary"
                onClick={() => setGroupedModal(null)}
              >
                {words.dismiss}
              </button>
            </footer>
          </div>
        </div>
      ) : null}
    </main>
  );
}
