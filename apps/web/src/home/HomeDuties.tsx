import { t } from "@hum/i18n/web";
import {
  createPlannerHome,
  createShortageBoard,
  dayLabel,
  dayWithYear,
  type HomeSummary,
  hoursText,
  type Monitor,
  type MonitorState,
  mayHere,
  movementMoney,
  type PlannerCapacityCell,
  type PlannerJob,
  readinessCheckLabels,
  type Session,
  type ShortageOrder,
  type ShortageRow,
  type ShortageTarget,
  shortageRowKeys,
  workOrderStatusLabels,
} from "@hum/session";
import {
  createSiteHome,
  type SiteApproval,
  type SiteHomeView,
  siteHomeScope,
  siteHomeView,
} from "@hum/session/site-home";
import {
  type ReadSiteFigure,
  SITE_FIGURES,
  type SiteFigure,
  type SiteFigureId,
  type SiteMeasure,
} from "@hum/session/site-performance";
import { type ReactNode, useEffect, useRef } from "react";
import { Checkbox } from "@/checkbox.tsx";
import { automaticFetch, writeSignal } from "../api-call.ts";
import { pageHeading } from "../focus-return.ts";
import { createShortagesRead } from "../monitor-api.ts";
import { createPlannerHomeRead } from "../planner-home-api.ts";
import { Icon } from "../shell/Icon.tsx";
import { SkeletonLines } from "../shell/States.tsx";
import { createSiteHomeReads } from "../site-performance-api.ts";
import {
  Freshness,
  HomeCard,
  type HomeContext,
  JobRow,
  LinkButton,
  Quiet,
  SlotBody,
  WidgetFailed,
} from "./HomeParts.tsx";
import { useLostAccess } from "./home-access.ts";
import { homeLift } from "./home-model.ts";
import { siteVisitKey, startSiteVisit } from "./site-visit.ts";
import {
  type HomeVisit,
  takeShortageReturn,
  useController,
  useStore,
} from "./useHome.ts";

export function figureName(id: SiteFigureId): string {
  switch (id) {
    case "pm_compliance":
      return t("web.home.figure.pm_compliance");
    case "time_to_repair":
      return t("web.home.figure.time_to_repair");
    case "time_between_stops":
      return t("web.home.figure.time_between_stops");
    case "backlog_count":
      return t("web.home.figure.backlog_count");
    case "backlog_hours":
      return t("web.home.figure.backlog_hours");
    case "downtime":
      return t("web.home.figure.downtime");
    case "cost":
      return t("web.home.figure.cost");
  }
}

export function figureValue(
  { id, money }: Pick<ReadSiteFigure, "id" | "money">,
  value: number,
): string {
  switch (SITE_FIGURES[id].unit) {
    case "percent":
      return t("web.home.percent", { value });
    case "count":
      return String(value);
    case "hours":
      return hoursText(value);
    case "money":
      return money ? movementMoney(money.currency, value) : String(value);
  }
}

/** A missing earlier period reads differently from one that didn't change. */
export function changeText(figure: ReadSiteFigure): string {
  const { change } = figure;
  if (change.state === "no_data") return t("web.home.change.noData");
  if (change.state === "missing_history")
    return change.recorded_from
      ? t("web.home.change.missingSince", {
          day: dayWithYear(change.recorded_from.slice(0, 10)),
        })
      : t("web.home.change.missing");
  if (change.amount === 0) return t("web.home.change.same");
  const amount =
    SITE_FIGURES[figure.id].unit === "percent"
      ? t("web.home.change.points", { count: Math.abs(change.amount) })
      : figureValue(figure, Math.abs(change.amount));
  return change.amount > 0
    ? t("web.home.change.up", { amount })
    : t("web.home.change.down", { amount });
}

function targetText(figure: ReadSiteFigure): string | null {
  const { target } = figure;
  if (!target) return null;
  if (target.state === "no_target_set") return t("web.home.target.none");
  const value = figureValue(figure, target.applied);
  return SITE_FIGURES[figure.id].direction === "at_least"
    ? t("web.home.target.atLeast", { value })
    : t("web.home.target.atMost", { value });
}

function Figure({ figure }: { figure: SiteFigure }) {
  if (figure.state === "failed")
    return (
      <div className="home-measure-figure">
        <span>{figureName(figure.id)}</span>
        <span className="home-sub">{t("web.home.figure.failed")}</span>
      </div>
    );
  const off = figure.target?.state === "off_target";
  const target = targetText(figure);
  return (
    <div className="home-measure-figure">
      <span>{figureName(figure.id)}</span>
      <strong>
        {figure.value === null
          ? t("web.home.figure.none")
          : figureValue(figure, figure.value)}
      </strong>
      {target ? (
        <span className="home-limit" data-tone={off ? "amber" : undefined}>
          {off ? <Icon id="warning" size={14} /> : null}
          {off ? t("web.home.target.missed", { target }) : target}
        </span>
      ) : null}
      <span className="home-sub">{changeText(figure)}</span>
      {figure.left_out > 0 ? (
        <span className="home-sub">
          {t("web.home.figure.leftOut", { count: figure.left_out })}
        </span>
      ) : null}
      {figure.money?.excludes_labour ? (
        <span className="home-sub">{t("web.home.figure.withoutLabour")}</span>
      ) : null}
    </div>
  );
}

/** The groups and jobs behind one figure, with their own age and refresh. */
export function Breakdown({
  view,
  context,
  onClose,
  onRetry,
}: {
  view: NonNullable<SiteHomeView["breakdown"]>;
  context: HomeContext;
  onClose: () => void;
  onRetry: () => void;
}) {
  const { value, status } = view;
  const { openOrder } = context;
  const definition = [
    ...new Set(value?.figures.flatMap((figure) => figure.definition)),
  ].join(" ");
  return (
    <div className="home-breakdown">
      <div className="home-card-head">
        <h3>{t("web.home.breakdown.title")}</h3>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onClose}
        >
          {t("web.home.breakdown.close")}
        </button>
      </div>
      {!value ? (
        status === "failed" ? (
          <WidgetFailed
            online={context.online}
            busy={false}
            onRetry={onRetry}
          />
        ) : (
          <SkeletonLines label={t("web.home.breakdown.loading")} />
        )
      ) : (
        <>
          {definition ? <p className="home-sub">{definition}</p> : null}
          {value.groups.length > 0 ? (
            <div className="home-scroll">
              <table className="hum-data-table home-table">
                <thead>
                  <tr>
                    <th scope="col">{t("web.home.breakdown.group")}</th>
                    {value.figures.map(({ id }) => (
                      <th key={id} scope="col">
                        {figureName(id)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {value.groups.map((group) => (
                    <tr key={group.key ?? "none"}>
                      <th scope="row">
                        {group.label ?? t("web.home.breakdown.noGroup")}
                      </th>
                      {value.figures.map((figure) => {
                        const each = group.values[figure.id];
                        return (
                          <td key={figure.id}>
                            {each === null || each === undefined
                              ? t("web.home.figure.none")
                              : figureValue(figure, each)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {value.jobs.length > 0 ? (
            <ul className="home-rows">
              {value.jobs.map((job) => (
                <JobRow
                  key={job.id}
                  order={job}
                  onOpen={openOrder && (() => openOrder(job.id))}
                />
              ))}
            </ul>
          ) : (
            <Quiet>{t("web.home.breakdown.noJobs")}</Quiet>
          )}
          <Freshness
            asOf={value.as_of}
            stale={false}
            failed={status === "failed"}
            refreshing={status === "loading"}
            timeZone={context.timeZone}
            name={value.figures.map(({ id }) => figureName(id)).join(", ")}
            onRefresh={onRetry}
          />
        </>
      )}
    </div>
  );
}

interface SiteSectionsProps {
  session: Session;
  personId: string;
  jobRunning: boolean;
  visit: HomeVisit;
  context: HomeContext;
  onApproval: ((approval: SiteApproval) => void) | undefined;
}

/** Six site measures beside the purchases waiting for this person. */
export function SiteSections(props: SiteSectionsProps) {
  // A role change must discard the old controller before rendering its values.
  const scope = siteVisitKey(props.session, props.personId);
  return <SiteSectionsForScope key={scope} scope={scope} {...props} />;
}

function SiteSectionsForScope({
  scope,
  session,
  personId,
  jobRunning,
  visit,
  context,
  onApproval,
}: SiteSectionsProps & { scope: string }) {
  const { siteId } = context;
  const store = useController(() => ({
    ...createSiteHome(),
    close() {},
  }));
  const state = useStore(store, () => store?.state() ?? null);
  const latest = useRef(session);
  latest.current = session;
  useEffect(() => {
    if (!store) return;
    const leave = startSiteVisit({
      store,
      scope: siteHomeScope(
        latest.current,
        personId,
        createSiteHomeReads(siteId),
      ),
      key: scope,
      visit,
    });
    const automatic = createSiteHomeReads(siteId, automaticFetch);
    const timer = setInterval(() => void store.refresh(automatic), 60_000);
    return () => {
      clearInterval(timer);
      leave();
    };
  }, [store, siteId, personId, scope, visit]);
  const buttons = useRef(new Map<SiteMeasure, HTMLButtonElement>());
  const view = state && siteHomeView(state);
  const back = view?.breakdown ? null : (view?.returnTo ?? null);
  useEffect(() => {
    if (back) buttons.current.get(back)?.focus();
  }, [back]);
  useLostAccess(
    view?.status === "lost" ||
      (view?.duty === "manager" &&
        view.approvals === null &&
        mayHere(session, "decidePurchases")),
  );

  const name = t("web.home.site.title");
  if (!store || !view || view.status === "lost" || !view.duty) return null;
  const lift = homeLift({ running: jobRunning, reviews: 0, site: view.lifts });
  const { approvals, lead } = view;
  const measure = (
    { measure: id, figures }: SiteHomeView["measures"][number],
    lifted: boolean,
  ) => (
    <button
      key={id}
      ref={(element) => {
        if (element) buttons.current.set(id, element);
        else buttons.current.delete(id);
      }}
      type="button"
      className="home-measure"
      data-lifted={lifted || undefined}
      aria-expanded={view.breakdown?.measure === id}
      onClick={() =>
        view.breakdown?.measure === id
          ? store.closeBreakdown()
          : void store.openBreakdown(id)
      }
    >
      {figures.map((figure) => (
        <Figure key={figure.id} figure={figure} />
      ))}
    </button>
  );
  return (
    <>
      <HomeCard title={name} span={approvals ? "wide" : "full"}>
        {view.range && view.comparison ? (
          <p className="home-sub">
            {t("web.home.site.range", {
              from: dayLabel(view.range.from),
              to: dayLabel(view.range.to),
              beforeFrom: dayLabel(view.comparison.from),
              beforeTo: dayLabel(view.comparison.to),
            })}
          </p>
        ) : null}
        {view.as_of === null ? (
          view.status === "failed" ? (
            <WidgetFailed
              online={context.online}
              busy={false}
              onRetry={() => void store.refresh()}
            />
          ) : (
            <SkeletonLines label={t("web.home.loading", { name })} />
          )
        ) : (
          <>
            <div className="home-measures">
              {[...(lead ? [lead] : []), ...view.measures].map((each) =>
                measure(each, each === lead && lift === "target"),
              )}
            </div>
            {view.breakdown ? (
              <Breakdown
                view={view.breakdown}
                context={context}
                onClose={store.closeBreakdown}
                onRetry={() => {
                  if (view.breakdown)
                    void store.openBreakdown(view.breakdown.measure);
                }}
              />
            ) : null}
            <Freshness
              asOf={view.as_of}
              stale={false}
              failed={view.status === "failed"}
              refreshing={view.status === "loading"}
              timeZone={context.timeZone}
              name={name}
              onRefresh={() => void store.refresh()}
            />
          </>
        )}
      </HomeCard>
      {approvals ? (
        <HomeCard
          title={t("web.home.approvals.title")}
          count={approvals.complete ? approvals.rows.length : undefined}
          span="compact"
          lifted={lift === "approval"}
        >
          {approvals.quiet ? (
            <Quiet>{t("web.home.approvals.none")}</Quiet>
          ) : null}
          <ul className="home-rows">
            {approvals.rows.map((row) => (
              <li key={`${row.kind}:${row.id}`}>
                <button
                  type="button"
                  className="home-row"
                  disabled={!onApproval}
                  onClick={() => onApproval?.(row)}
                >
                  <span className="home-row-main">
                    <strong>
                      {row.name ?? row.code ?? t("web.home.approvals.purchase")}
                    </strong>
                    <span className="home-row-facts">
                      <span>{row.vendor}</span>
                      <span>{movementMoney(row.currency, row.total)}</span>
                    </span>
                  </span>
                  <span className="home-chevron">
                    <Icon id="chevron-right" size={16} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {approvals.status === "loading" && approvals.rows.length === 0 ? (
            <SkeletonLines
              label={t("web.home.loading", {
                name: t("web.home.approvals.title"),
              })}
            />
          ) : null}
          {approvals.status === "ready" && !approvals.complete ? (
            <p className="home-sub">{t("web.home.approvals.more")}</p>
          ) : null}
          {approvals.status === "failed" ? (
            <WidgetFailed
              online={context.online}
              busy={false}
              onRetry={() => void store.refresh()}
            />
          ) : null}
        </HomeCard>
      ) : null}
    </>
  );
}

function cellText(cell: PlannerCapacityCell): string {
  const booked = hoursText(cell.booked);
  if (cell.kind === "off_shift")
    return cell.booked > 0
      ? t("web.home.planner.offBooked", { booked })
      : t("web.home.planner.off");
  if (cell.kind === "unknown")
    return cell.missing === "shift"
      ? t("web.home.planner.noShift", { booked })
      : t("web.home.planner.noCrew", { booked });
  return t("web.home.planner.booked", {
    booked,
    available: hoursText(cell.available),
  });
}

function cellNote(cell: PlannerCapacityCell): string | null {
  if (cell.kind === "working" && cell.over > 0)
    return t("web.home.planner.over", { hours: hoursText(cell.over) });
  return cell.unestimated > 0
    ? t("web.home.planner.unestimated", { count: cell.unestimated })
    : null;
}

const plannerNote = ({ unmet, late, order }: PlannerJob) => {
  const parts = [
    late && order.scheduled_day
      ? t("web.home.reason.late", { day: dayLabel(order.scheduled_day) })
      : null,
    unmet.length > 0
      ? t("web.home.reason.notReady", {
          checks: unmet.map((check) => readinessCheckLabels[check]).join(", "),
        })
      : null,
  ].filter(Boolean);
  return parts.length > 0
    ? { icon: "warning" as const, text: parts.join(" · ") }
    : null;
};

function PlannerJobs({
  jobs,
  context,
  empty,
}: {
  jobs: readonly PlannerJob[];
  context: HomeContext;
  empty: string;
}) {
  const { openOrder } = context;
  if (jobs.length === 0) return <Quiet>{empty}</Quiet>;
  return (
    <ul className="home-rows">
      {jobs.map((job) => (
        <JobRow
          key={job.order.id}
          order={job.order}
          facts={[
            job.order.scheduled_day && dayLabel(job.order.scheduled_day),
            job.order.scheduled_start_time,
          ]}
          note={plannerNote(job)}
          onOpen={openOrder && (() => openOrder(job.order.id))}
        />
      ))}
    </ul>
  );
}

/** A week of booked and available hours beside the jobs that need the Planner. */
export function PlannerSections({
  session,
  personId,
  visit,
  context,
  onDay,
}: {
  session: Session;
  personId: string;
  visit: HomeVisit;
  context: HomeContext;
  onDay: ((day: string) => void) | undefined;
}) {
  const who = useRef({ person_id: personId, session });
  who.current = { person_id: personId, session };
  const store = useController(() =>
    createPlannerHome({
      who: () => who.current,
      read: createPlannerHomeRead(context.siteId),
      again: createPlannerHomeRead(context.siteId, automaticFetch),
      day: visit.day,
      dataChanged: writeSignal.subscribe,
    }),
  );
  const state = useStore(store, () => store?.current() ?? null);
  useLostAccess(state?.kind === "lost");
  const name = t("web.home.planner.title");
  if (!store || !state || state.kind === "hidden" || state.kind === "lost")
    return null;
  if (state.kind !== "ready")
    return (
      <HomeCard title={name} span="full">
        {state.kind === "loading" ? (
          <SkeletonLines label={t("web.home.loading", { name })} />
        ) : (
          <WidgetFailed
            online={context.online}
            busy={state.refreshing}
            expired={state.kind === "expired"}
            onRetry={() => void store.refresh()}
          />
        )}
      </HomeCard>
    );
  const { capacity, selected } = state;
  const day = capacity.days.find((each) => each.day === selected);
  return (
    <>
      <HomeCard title={name} span="wide">
        <p className="home-sub">{capacity.label}</p>
        <div className="home-scroll">
          <table
            className="hum-data-table home-table home-week"
            aria-label={name}
          >
            <thead>
              <tr>
                <th scope="col">{t("web.home.planner.crew")}</th>
                {capacity.days.map((each) => (
                  <th key={each.day} scope="col">
                    <button
                      type="button"
                      aria-pressed={each.day === selected}
                      onClick={() => {
                        visit.day = each.day;
                        store.select(each.day);
                      }}
                    >
                      {each.label}
                      {each.unready > 0 ? (
                        <small>
                          {t("web.home.planner.unready", {
                            count: each.unready,
                          })}
                        </small>
                      ) : null}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {capacity.rows.map((row) => (
                <tr key={row.id}>
                  <th scope="row">
                    {row.name}
                    {row.shift && row.shift !== row.name ? (
                      <small>{row.shift}</small>
                    ) : null}
                  </th>
                  {row.cells.map((cell) => {
                    const note = cellNote(cell);
                    return (
                      <td
                        key={cell.day}
                        data-over={
                          (cell.kind === "working" && cell.over > 0) ||
                          undefined
                        }
                      >
                        {cellText(cell)}
                        {note ? <small>{note}</small> : null}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {day ? (
          <div className="home-list">
            <h3>{t("web.home.planner.dayJobs", { day: day.label })}</h3>
            {day.unplaced > 0 ? (
              <p className="home-sub">
                {t("web.home.planner.unplaced", { count: day.unplaced })}
              </p>
            ) : null}
            <PlannerJobs
              jobs={day.jobs}
              context={context}
              empty={t("web.home.planner.dayEmpty")}
            />
            {onDay ? (
              <LinkButton onClick={() => onDay(day.day)}>
                {t("web.home.planner.openDay")}
              </LinkButton>
            ) : null}
          </div>
        ) : null}
        <Freshness
          asOf={state.as_of}
          stale={state.stale}
          failed={state.failure !== null}
          refreshing={state.refreshing}
          timeZone={context.timeZone}
          name={name}
          onRefresh={() => void store.refresh()}
        />
      </HomeCard>
      <HomeCard
        title={t("web.home.attention.title")}
        count={capacity.attention.length}
        span="compact"
      >
        <PlannerJobs
          jobs={capacity.attention}
          context={context}
          empty={t("web.home.planner.ready")}
        />
      </HomeCard>
    </>
  );
}

function deliveryText({ delivery }: ShortageRow): string | null {
  switch (delivery.state) {
    case "expected":
      return t("web.home.stock.due", { day: dayLabel(delivery.on) });
    case "unknown":
      return t("web.home.stock.undated");
    case "none":
      return t("web.home.stock.noOrder");
    case "withheld":
      return null;
  }
}

function StockList({
  title,
  rows,
  canOpen,
  onOpen,
}: {
  title: string;
  rows: readonly ShortageRow[];
  canOpen: (target: ShortageTarget) => boolean;
  onOpen: (target: ShortageTarget, row: string) => void;
}) {
  if (rows.length === 0) return null;
  return (
    <div className="home-list">
      <h3>{title}</h3>
      <ul className="home-rows">
        {rows.map((row) => (
          <li key={row.key} data-home-row={row.key} className="home-stock">
            <strong>{row.part.name}</strong>
            <span className="home-row-facts">
              <span className="home-tag">{row.part.code}</span>
              {row.storeroom ? <span>{row.storeroom.name}</span> : null}
              <span>
                {row.minimum === null
                  ? t("web.home.stock.available", {
                      amount: row.available,
                      unit: row.part.stock_unit,
                    })
                  : t("web.home.stock.ofMinimum", {
                      amount: row.available,
                      minimum: row.minimum,
                      unit: row.part.stock_unit,
                    })}
              </span>
              {row.jobs.length > 0 ? (
                <span>
                  {t("web.home.stock.jobs", {
                    count: row.jobs.length,
                    today: row.jobs_today,
                  })}
                </span>
              ) : null}
              {deliveryText(row) ? <span>{deliveryText(row)}</span> : null}
            </span>
            {row.jobs.map((job) => {
              const target = {
                kind: "pick_list",
                work_order_id: job.id,
              } as const;
              return canOpen(target) ? (
                <LinkButton
                  key={job.id}
                  onClick={() => onOpen(target, row.key)}
                >
                  {t("web.home.stock.pickFor", { title: job.title })}
                </LinkButton>
              ) : null;
            })}
          </li>
        ))}
      </ul>
    </div>
  );
}

function landOnRow({ row, offset }: { row: string | null; offset: number }) {
  const line =
    row === null
      ? null
      : document.querySelector<HTMLElement>(
          `[data-home-row="${CSS.escape(row)}"]`,
        );
  const sheet = document.querySelector(".home-sheet");
  if (sheet) sheet.scrollTop = offset;
  line?.scrollIntoView({ block: "nearest" });
  const active = document.activeElement;
  if (active && active !== document.body) return;
  const target = line?.querySelector<HTMLElement>("button, .home-row") ?? line;
  if (target && target.tagName !== "BUTTON") target.tabIndex = -1;
  (target ?? pageHeading())?.focus({ preventScroll: true });
}

/** Parts that are out or low beside the kits to pick and the deliveries to receive. */
export function ShortageSections({
  session,
  personId,
  visit,
  offset,
  context,
  onPickList,
  onReceipt,
}: {
  session: Session;
  personId: string;
  visit: Pick<HomeVisit, "stock">;
  /** Where the person is on Home, to come back to. */
  offset: () => number;
  context: HomeContext;
  onPickList: ((workOrderId: string) => void) | undefined;
  onReceipt: ((orderId: string, allocated: boolean) => void) | undefined;
}) {
  const access = {
    person_id: personId,
    session,
    openPickList: onPickList,
    openReceipt: onReceipt,
  };
  const latest = useRef(access);
  latest.current = access;
  const store = useController(() =>
    createShortageBoard({
      read: createShortagesRead(context.siteId),
      access: () => latest.current,
      dataChanged: writeSignal.subscribe,
    }),
  );
  const state = useStore(store, () => store?.current() ?? null);
  const view = state && !state.lost ? state.view : null;
  useEffect(() => {
    const back = view && takeShortageReturn(visit, view);
    if (back) landOnRow(back);
  }, [view, visit]);
  useLostAccess(Boolean(state?.lost));
  const name = t("web.home.stock.title");
  if (!store || !state || state.lost) return null;
  const refresh = () => void store.refresh();
  if (!view)
    return (
      <HomeCard title={name} span="full">
        {state.failure || state.expired ? (
          <WidgetFailed
            online={context.online}
            busy={state.refreshing}
            expired={state.expired}
            onRetry={refresh}
          />
        ) : (
          <SkeletonLines label={t("web.home.loading", { name })} />
        )}
      </HomeCard>
    );
  const open = (target: ShortageTarget, row: string) => {
    const place = { row, expanded: [], offset: offset() };
    if (store.open(target, place))
      visit.stock = { place, rows: shortageRowKeys(view) };
  };
  const receipts = (
    title: string,
    orders: readonly ShortageOrder[],
  ): ReactNode =>
    orders.length === 0 ? null : (
      <div className="home-list">
        <h3>{title}</h3>
        <ul className="home-rows">
          {orders.map((order) => {
            const target = { kind: "receipt", order_id: order.id } as const;
            return (
              <JobRow
                key={order.id}
                rowKey={`receipt:${order.id}`}
                order={{ code: order.code, title: order.vendor }}
                facts={[
                  order.expected_date && dayLabel(order.expected_date),
                  t("web.home.stock.dueUnits", { count: order.due }),
                ]}
                action={t("web.home.stock.receive")}
                onOpen={
                  store.canOpen(target)
                    ? () => open(target, `receipt:${order.id}`)
                    : undefined
                }
              />
            );
          })}
        </ul>
      </div>
    );
  const { stockouts, low_stock, job_short } = view;
  return (
    <>
      <HomeCard
        title={name}
        count={stockouts.length + low_stock.length + job_short.length}
        span="half"
      >
        {view.affected_jobs > 0 ? (
          <p className="home-sub">
            {t("web.home.stock.affected", { count: view.affected_jobs })}
          </p>
        ) : null}
        {stockouts.length + low_stock.length + job_short.length === 0 ? (
          <Quiet>{t("web.home.stock.none")}</Quiet>
        ) : null}
        <StockList
          title={t("web.home.stock.out")}
          rows={stockouts}
          canOpen={store.canOpen}
          onOpen={open}
        />
        <StockList
          title={t("web.home.stock.low")}
          rows={low_stock}
          canOpen={store.canOpen}
          onOpen={open}
        />
        <StockList
          title={t("web.home.stock.jobShort")}
          rows={job_short}
          canOpen={store.canOpen}
          onOpen={open}
        />
        {state.as_of ? (
          <Freshness
            asOf={state.as_of}
            stale={state.stale}
            failed={state.failure !== null}
            refreshing={state.refreshing}
            timeZone={context.timeZone}
            name={name}
            onRefresh={refresh}
          />
        ) : null}
      </HomeCard>
      <HomeCard title={t("web.home.kits.title")} span="half">
        {view.kits.length > 0 ? (
          <div className="home-list">
            <h3>{t("web.home.kits.toPick")}</h3>
            <ul className="home-rows">
              {view.kits.map((kit) => {
                const target = {
                  kind: "pick_list",
                  work_order_id: kit.work_order_id,
                } as const;
                return (
                  <JobRow
                    key={kit.work_order_id}
                    rowKey={`kit:${kit.work_order_id}`}
                    order={kit}
                    facts={[
                      dayLabel(kit.scheduled_day),
                      t("web.home.kits.lines", { count: kit.lines }),
                    ]}
                    note={
                      kit.short > 0
                        ? {
                            icon: "warning",
                            text: t("web.home.kits.short", {
                              count: kit.short,
                            }),
                          }
                        : null
                    }
                    action={t("web.home.kits.pick")}
                    onOpen={
                      store.canOpen(target)
                        ? () => open(target, `kit:${kit.work_order_id}`)
                        : undefined
                    }
                  />
                );
              })}
            </ul>
          </div>
        ) : (
          <Quiet>{t("web.home.kits.none")}</Quiet>
        )}
        {view.receipts ? (
          <>
            {receipts(t("web.home.kits.receive"), view.receipts.due)}
            {receipts(t("web.home.kits.undated"), view.receipts.undated)}
            {view.receipts.due.length + view.receipts.undated.length === 0 ? (
              <Quiet>{t("web.home.kits.noReceipts")}</Quiet>
            ) : null}
          </>
        ) : null}
      </HomeCard>
    </>
  );
}

/** The site's open work, read-only. */
export function SiteWork({
  monitor,
  state,
  context,
}: {
  monitor: Monitor;
  state: MonitorState;
  context: HomeContext;
}) {
  const name = t("web.home.siteWork.title");
  const { openOrder } = context;
  const following = state.following.assigned_work;
  const slot = state.widgets.assigned_work;
  return (
    <HomeCard
      title={name}
      count={slot.value?.data.orders.length}
      span="full"
      actions={
        <Checkbox
          isSelected={following.follows}
          onChange={(follow) => monitor.follow("assigned_work", follow)}
        >
          {t("web.home.filters.follow")}
        </Checkbox>
      }
    >
      <SlotBody
        slot={slot}
        name={name}
        context={context}
        onRefresh={() => void monitor.retry("assigned_work")}
      >
        {({ orders }) =>
          orders.length === 0 ? (
            <Quiet>{t("web.home.siteWork.none")}</Quiet>
          ) : (
            <ul className="home-rows">
              {orders.map((order) => (
                <JobRow
                  key={order.id}
                  order={order}
                  facts={[
                    workOrderStatusLabels[order.status],
                    order.scheduled_day && dayLabel(order.scheduled_day),
                  ]}
                  onOpen={openOrder && (() => openOrder(order.id))}
                />
              ))}
            </ul>
          )
        }
      </SlotBody>
    </HomeCard>
  );
}

/** Whole-site counts for an Admin. A count that wasn't read is never zero. */
export function AdminSummary({ summary }: { summary: HomeSummary }) {
  const rows = [
    [t("web.home.admin.work"), summary.assigned_work],
    [t("web.home.admin.maintenance"), summary.maintenance],
    [t("web.home.admin.stock"), summary.low_stock],
    [t("web.home.admin.backlog"), summary.backlog],
  ] as const;
  return (
    <HomeCard title={t("web.home.admin.title")} span="full">
      <dl className="home-summary">
        {rows.map(([label, figure]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {figure.count ?? t("web.home.figure.none")}
              {figure.failure || figure.stale ? (
                <small>{t("web.home.admin.old")}</small>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
    </HomeCard>
  );
}
