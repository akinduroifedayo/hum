import { t } from "@hum/i18n/web";
import {
  createPlannerHome,
  createShortageBoard,
  creditedWords,
  dayLabel,
  dayWithYear,
  type HomeSummary,
  hoursText,
  incompleteChangeText,
  mayHere,
  movementMoney,
  type PlannerCapacityCell,
  type PlannerCapacityDay,
  type PlannerDayHours,
  type PlannerHomeState,
  type PlannerJob,
  readinessCheckLabels,
  type Session,
  type ShortageOrder,
  type ShortageRow,
  type ShortageState,
  type ShortageTarget,
  type ShortageView,
  shortageRowKeys,
} from "@hum/session";
import {
  noFigureText,
  type OtherCurrency,
  otherCurrenciesText,
} from "@hum/session/report-cost";
import {
  createSiteHome,
  type SiteApproval,
  type SiteHomeView,
  sharedSiteNotes,
  siteHomeScope,
  siteHomeView,
} from "@hum/session/site-home";
import {
  type ReadSiteFigure,
  SITE_FIGURES,
  type SiteFigure,
  type SiteFigureId,
  type SiteMeasure,
  siteCurrencyNotes,
  siteFigureLeftOut,
} from "@hum/session/site-performance";
import { type CSSProperties, type ReactNode, useEffect, useRef } from "react";
import { automaticFetch, writeSignal } from "../api-call.ts";
import { pageHeading } from "../focus-return.ts";
import { createShortagesRead } from "../monitor-api.ts";
import { createPlannerHomeRead } from "../planner-home-api.ts";
import { overviewTicks } from "../reports/overview/overview-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { SkeletonLines } from "../shell/States.tsx";
import { createSiteHomeReads } from "../site-performance-api.ts";
import {
  Freshness,
  HomeCard,
  type HomeContext,
  LinkButton,
  Quiet,
  Tag,
  WidgetFailed,
} from "./HomeParts.tsx";
import { HomeRow, RowGroup, type RowState, WorkRow } from "./HomeRow.tsx";
import { useLostAccess } from "./home-access.ts";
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

const noEarlierText = (since: string | null) =>
  since
    ? t("web.home.change.noneBefore", {
        day: dayWithYear(since.slice(0, 10)),
      })
    : t("web.home.change.missing");

/** A missing earlier period reads differently from one that didn't change. */
export function changeText(figure: ReadSiteFigure): string {
  const { change } = figure;
  if (change.state === "no_data")
    return change.before_other_currencies
      ? incompleteChangeText()
      : t("web.home.change.noData");
  if (change.state === "missing_history")
    return noEarlierText(change.recorded_from);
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

/** In place of a value; cost only in other currencies isn't "no reading". */
const noValueText = (
  { money }: Pick<ReadSiteFigure, "money">,
  others: OtherCurrency[] | undefined,
) =>
  money && others ? noFigureText(money.currency) : t("web.home.figure.none");

type SharedNotes = ReturnType<typeof sharedSiteNotes>;

function Figure({
  figure,
  shared,
}: {
  figure: SiteFigure;
  /** What the panel says once under its title, so it is only heard here. */
  shared: SharedNotes;
}) {
  if (figure.state === "failed")
    return (
      <div className="home-measure-figure">
        <span>{figureName(figure.id)}</span>
        <span className="home-sub">{t("web.home.figure.failed")}</span>
      </div>
    );
  const off = figure.target?.state === "off_target";
  const target = targetText(figure);
  const { change } = figure;
  const saidOnce =
    shared.noEarlier !== null &&
    change.state === "missing_history" &&
    change.recorded_from === shared.noEarlier.since;
  return (
    <div className="home-measure-figure">
      <span>{figureName(figure.id)}</span>
      <strong data-empty={figure.value === null || undefined}>
        {figure.value === null
          ? noValueText(figure, figure.money?.other_currencies)
          : figureValue(figure, figure.value)}
      </strong>
      {target ? (
        <span
          className={shared.noTargets ? "sr-only" : "home-limit"}
          data-tone={off ? "amber" : undefined}
        >
          {off ? <Icon id="warning" size={14} /> : null}
          {off ? t("web.home.target.missed", { target }) : target}
        </span>
      ) : null}
      <span className={saidOnce ? "sr-only" : "home-sub"}>
        {changeText(figure)}
      </span>
      {siteFigureLeftOut(figure) > 0 ? (
        <span className="home-sub">
          {t("web.home.figure.leftOut", { count: siteFigureLeftOut(figure) })}
        </span>
      ) : null}
      {siteCurrencyNotes(figure).map((note) => (
        <span key={note} className="home-sub">
          {note}
        </span>
      ))}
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
          {value.groups.length > 0 ? (
            <div className="home-scroll">
              <table className="chart-figures">
                <thead>
                  <tr>
                    <th scope="col">{t("web.home.breakdown.group")}</th>
                    {value.figures.map(({ id }) => (
                      <th key={id} scope="col" className="is-number">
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
                        const none = each === null || each === undefined;
                        return (
                          <td
                            key={figure.id}
                            className={
                              none ? "is-number is-words" : "is-number"
                            }
                          >
                            {none
                              ? noValueText(figure, group.other_currencies)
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
          {value.groups.map(({ key, label, other_currencies }) =>
            other_currencies ? (
              <p key={key ?? "none"} className="home-sub">
                {t("web.home.breakdown.leftOut", {
                  group: label ?? t("web.home.breakdown.noGroup"),
                  note: otherCurrenciesText(other_currencies),
                })}
              </p>
            ) : null,
          )}
          {value.jobs.length > 0 ? (
            <ul className="home-rows">
              {value.jobs.map((job) => (
                <WorkRow
                  key={job.id}
                  order={job}
                  onOpen={openOrder && (() => openOrder(job.id))}
                />
              ))}
            </ul>
          ) : (
            <Quiet>{t("web.home.breakdown.noJobs")}</Quiet>
          )}
          {definition ? (
            <details className="home-definition">
              <summary>{t("web.home.breakdown.how")}</summary>
              <p>{definition}</p>
            </details>
          ) : null}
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

  if (!store || !view || view.status === "lost" || !view.duty) return null;
  return (
    <SiteCards
      view={view}
      context={context}
      buttons={buttons.current}
      onOpen={(measure) => void store.openBreakdown(measure)}
      onClose={store.closeBreakdown}
      onRefresh={() => void store.refresh()}
      onApproval={onApproval}
    />
  );
}

export function SiteCards({
  view,
  context,
  buttons,
  onOpen,
  onClose,
  onRefresh,
  onApproval,
}: {
  view: SiteHomeView;
  context: HomeContext;
  /** Keeps each figure's button, so closing what is behind it can return there. */
  buttons: Map<SiteMeasure, HTMLButtonElement>;
  onOpen: (measure: SiteMeasure) => void;
  onClose: () => void;
  onRefresh: () => void;
  onApproval: ((approval: SiteApproval) => void) | undefined;
}) {
  const name = t("web.home.site.title");
  const { approvals, lead } = view;
  const measures = [...(lead ? [lead] : []), ...view.measures];
  const shared = sharedSiteNotes(measures.flatMap(({ figures }) => figures));
  const measure = ({
    measure: id,
    figures,
  }: SiteHomeView["measures"][number]) => (
    <button
      key={id}
      ref={(element) => {
        if (element) buttons.set(id, element);
        else buttons.delete(id);
      }}
      type="button"
      className="home-measure"
      aria-expanded={view.breakdown?.measure === id}
      onClick={() => (view.breakdown?.measure === id ? onClose() : onOpen(id))}
    >
      {figures.map((figure) => (
        <Figure key={figure.id} figure={figure} shared={shared} />
      ))}
    </button>
  );
  return (
    <>
      <HomeCard title={name} span={approvals ? "wide" : "full"}>
        {view.range && view.comparison ? (
          <p className="home-notes">
            <span>
              {t("web.home.site.range", {
                from: dayLabel(view.range.from),
                to: dayLabel(view.range.to),
                beforeFrom: dayLabel(view.comparison.from),
                beforeTo: dayLabel(view.comparison.to),
              })}
            </span>
            {shared.noTargets ? (
              <span>{t("web.home.site.noTargets")}</span>
            ) : null}
            {shared.noEarlier ? (
              <span>{noEarlierText(shared.noEarlier.since)}</span>
            ) : null}
          </p>
        ) : null}
        {view.as_of === null ? (
          view.status === "failed" ? (
            <WidgetFailed
              online={context.online}
              busy={false}
              onRetry={onRefresh}
            />
          ) : (
            <SkeletonLines label={t("web.home.loading", { name })} />
          )
        ) : (
          <>
            <div className="home-measures">{measures.map(measure)}</div>
            {view.breakdown ? (
              <Breakdown
                view={view.breakdown}
                context={context}
                onClose={onClose}
                onRetry={() => {
                  if (view.breakdown) onOpen(view.breakdown.measure);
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
              onRefresh={onRefresh}
            />
          </>
        )}
      </HomeCard>
      {approvals ? (
        <HomeCard
          title={t("web.home.approvals.title")}
          count={approvals.complete ? approvals.rows.length : undefined}
          span="compact"
        >
          {approvals.quiet ? (
            <Quiet>{t("web.home.approvals.none")}</Quiet>
          ) : null}
          {approvals.rows.length > 0 ? (
            <ul className="home-rows">
              {approvals.rows.map((row) => (
                <HomeRow
                  key={`${row.kind}:${row.id}`}
                  title={
                    row.name ?? row.code ?? t("web.home.approvals.purchase")
                  }
                  end={movementMoney(row.currency, row.total)}
                  onOpen={onApproval && (() => onApproval(row))}
                >
                  <span>{row.vendor}</span>
                </HomeRow>
              ))}
            </ul>
          ) : null}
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
              onRetry={onRefresh}
            />
          ) : null}
        </HomeCard>
      ) : null}
    </>
  );
}

/** Hours for a narrow day column: the figure and its unit stay on one line. */
const cellHours = (hours: number) => hoursText(hours).replaceAll(" ", "\u00a0");

function cellText(cell: PlannerCapacityCell): string {
  const booked = cellHours(cell.booked);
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
    available: cellHours(cell.available),
  });
}

function cellNote(cell: PlannerCapacityCell): string | null {
  if (cell.kind === "working" && cell.over > 0)
    return t("web.home.planner.over", { hours: cellHours(cell.over) });
  return cell.unestimated > 0
    ? t("web.home.planner.unestimated", { count: cell.unestimated })
    : null;
}

const plannerNote = ({ unmet, late, order }: PlannerJob): RowState | null => {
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
  return parts.length > 0 ? { icon: "warning", text: parts.join(" · ") } : null;
};

/** The day is in the heading over these rows. */
function PlannerJobs({
  jobs,
  context,
}: {
  jobs: readonly PlannerJob[];
  context: HomeContext;
}) {
  const { openOrder } = context;
  return (
    <ul className="home-rows">
      {jobs.map((job) => (
        <WorkRow
          key={job.order.id}
          order={job.order}
          facts={[job.order.scheduled_start_time]}
          state={plannerNote(job)}
          onOpen={openOrder && (() => openOrder(job.order.id))}
        />
      ))}
    </ul>
  );
}

/** Late work, and planned work that can't start yet, under the day it is planned for. */
function PlannerAttention({
  jobs,
  context,
}: {
  jobs: readonly PlannerJob[];
  context: HomeContext;
}) {
  const dayOf = ({ order }: PlannerJob) => order.scheduled_day ?? "";
  return [...new Set(jobs.map(dayOf))].map((day) => {
    const on = jobs.filter((job) => dayOf(job) === day);
    return (
      <div key={day} className="home-list">
        <h3 className="home-group-head">
          {dayLabel(day)} <span>{on.length}</span>
        </h3>
        <PlannerJobs jobs={on} context={context} />
      </div>
    );
  });
}

const weekShare = (hours: number, top: number) =>
  ({ "--home-bar": top > 0 ? hours / top : 0 }) as CSSProperties;

/** Planned hours over the table's days, whose rows say the same in figures. */
function WeekPlot({ days }: { days: readonly PlannerCapacityDay[] }) {
  const ticks = overviewTicks(
    Math.max(
      1,
      ...days.map(({ hours }) => Math.max(hours.planned, hours.available)),
    ),
  );
  const top = ticks.at(-1) ?? 1;
  return (
    <div className="home-week-plot" aria-hidden="true">
      <div className="home-week-ticks">
        {ticks.toReversed().map((at) => (
          <span key={at}>{at}</span>
        ))}
      </div>
      {days.map(({ day, hours }) => (
        <div key={day} className="home-week-day">
          {ticks.map((at) => (
            <i key={at} className="home-week-line" style={weekShare(at, top)} />
          ))}
          <b
            className="home-week-planned"
            style={weekShare(hours.planned - hours.over, top)}
          />
          {hours.over > 0 ? (
            <b
              className="home-week-over"
              style={
                {
                  ...weekShare(hours.over, top),
                  "--home-from": (hours.planned - hours.over) / top,
                } as CSSProperties
              }
            />
          ) : null}
          {hours.available > 0 ? (
            <i
              className="home-week-capacity"
              style={weekShare(hours.available, top)}
            />
          ) : null}
        </div>
      ))}
    </div>
  );
}

function dayLeft({ over, left }: PlannerDayHours): ReactNode {
  if (over > 0)
    return (
      <span className="home-limit" data-tone="amber">
        {t("web.home.planner.over", { hours: hoursText(over) })}
      </span>
    );
  return left === null ? t("web.home.planner.unknown") : hoursText(left);
}

/** The whole day, added up from the crews that have a shift. */
function WeekTotals({ days }: { days: readonly PlannerCapacityDay[] }) {
  const rows: [string, (hours: PlannerDayHours) => ReactNode][] = [
    [
      t("web.home.planner.planned"),
      ({ planned, unestimated }) => (
        <>
          {hoursText(planned)}
          {unestimated > 0 ? (
            <small>
              {t("web.home.planner.unestimated", { count: unestimated })}
            </small>
          ) : null}
        </>
      ),
    ],
    [t("web.home.planner.available"), ({ available }) => hoursText(available)],
    [t("web.home.planner.left"), dayLeft],
  ];
  return rows.map(([label, cell]) => (
    <tr key={label} className="home-week-total">
      <th scope="row">{label}</th>
      {days.map(({ day, hours }) => (
        <td key={day}>{cell(hours)}</td>
      ))}
    </tr>
  ));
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
  return (
    <PlannerWeek
      state={state}
      context={context}
      onSelect={(day) => {
        visit.day = day;
        store.select(day);
      }}
      onRefresh={() => void store.refresh()}
      onDay={onDay}
    />
  );
}

export function PlannerWeek({
  state,
  context,
  onSelect,
  onRefresh,
  onDay,
}: {
  state: Extract<PlannerHomeState, { kind: "ready" }>;
  context: HomeContext;
  onSelect: (day: string) => void;
  onRefresh: () => void;
  onDay: ((day: string) => void) | undefined;
}) {
  const name = t("web.home.planner.title");
  const { capacity, selected } = state;
  const { days } = capacity;
  const day = days.find((each) => each.day === selected);
  const crews = capacity.rows.filter(({ counted }) => counted);
  // The day's totals are already the only crew's own hours.
  const only = crews.length === 1 ? crews[0] : undefined;
  return (
    <>
      <HomeCard
        title={only ? t("web.home.planner.oneCrew", { crew: only.name }) : name}
        note={
          <>
            <span>{capacity.label}</span>
            {only?.shift && only.shift !== only.name ? (
              <span>{only.shift}</span>
            ) : null}
          </>
        }
        span="wide"
      >
        <div className="home-scroll home-week-scroll">
          {crews.length > 0 ? <WeekPlot days={days} /> : null}
          <table className="home-week" aria-label={name}>
            <thead>
              <tr>
                <th scope="col">{t("web.home.planner.crew")}</th>
                {days.map((each) => (
                  <th key={each.day} scope="col">
                    <button
                      type="button"
                      aria-pressed={each.day === selected}
                      onClick={() => onSelect(each.day)}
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
              {crews.length > 0 ? <WeekTotals days={days} /> : null}
              {(only
                ? capacity.rows.filter((row) => row !== only)
                : capacity.rows
              ).map((row) => (
                <tr key={row.id}>
                  <th scope="row">
                    {row.name}
                    {row.shift && row.shift !== row.name ? (
                      <small>{row.shift}</small>
                    ) : null}
                  </th>
                  {row.cells.map((cell) => {
                    const note = cellNote(cell);
                    const over = cell.kind === "working" && cell.over > 0;
                    return (
                      <td key={cell.day}>
                        {cellText(cell)}
                        {note ? (
                          <small data-tone={over ? "amber" : undefined}>
                            {note}
                          </small>
                        ) : null}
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
            <h3 className="home-group-head">
              {t("web.home.planner.dayJobs", { day: day.label })}{" "}
              <span>{day.jobs.length}</span>
            </h3>
            {day.unplaced > 0 ? (
              <p className="home-sub">
                {t("web.home.planner.unplaced", { count: day.unplaced })}
              </p>
            ) : null}
            {day.jobs.length > 0 ? (
              <PlannerJobs jobs={day.jobs} context={context} />
            ) : (
              <Quiet>{t("web.home.planner.dayEmpty")}</Quiet>
            )}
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
          onRefresh={onRefresh}
        />
      </HomeCard>
      <HomeCard
        title={t("web.home.attention.title")}
        count={capacity.attention.length}
        span="compact"
      >
        {capacity.attention.length > 0 ? (
          <PlannerAttention jobs={capacity.attention} context={context} />
        ) : (
          <Quiet>{t("web.home.planner.ready")}</Quiet>
        )}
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
      <h3 className="home-group-head">
        {title} <span>{rows.length}</span>
      </h3>
      <ul className="home-rows">
        {rows.map((row) => (
          <li key={row.key} data-home-row={row.key} className="home-stock">
            <strong>{row.part.name}</strong>
            <span className="home-row-facts">
              <Tag>{row.part.code}</Tag>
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
                  {t("web.home.stock.pickFor", {
                    title: creditedWords(job.title, job.title_by),
                  })}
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
      again: createShortagesRead(context.siteId, automaticFetch),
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
  return (
    <ShortageCards
      state={state}
      view={view}
      context={context}
      canOpen={store.canOpen}
      onOpen={open}
      onRefresh={refresh}
    />
  );
}

export function ShortageCards({
  state,
  view,
  context,
  canOpen,
  onOpen,
  onRefresh,
}: {
  state: Omit<ShortageState, "view" | "lost">;
  view: ShortageView;
  context: HomeContext;
  canOpen: (target: ShortageTarget) => boolean;
  onOpen: (target: ShortageTarget, row: string) => void;
  onRefresh: () => void;
}) {
  const name = t("web.home.stock.title");
  const receipts = (
    title: string,
    orders: readonly ShortageOrder[],
  ): ReactNode => (
    <RowGroup label={title} items={orders}>
      {(order) => {
        const target = { kind: "receipt", order_id: order.id } as const;
        return (
          <WorkRow
            key={order.id}
            rowKey={`receipt:${order.id}`}
            order={{ code: order.code, title: order.vendor }}
            facts={[
              order.expected_date && dayLabel(order.expected_date),
              t("web.home.stock.dueUnits", { count: order.due }),
            ]}
            action={{ text: t("web.home.stock.receive"), filled: false }}
            onOpen={
              canOpen(target)
                ? () => onOpen(target, `receipt:${order.id}`)
                : undefined
            }
          />
        );
      }}
    </RowGroup>
  );
  const { stockouts, low_stock, job_short } = view;
  return (
    <>
      <HomeCard
        title={name}
        count={stockouts.length + low_stock.length + job_short.length}
        span="wide"
        rows={view.receipts ? 2 : undefined}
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
          canOpen={canOpen}
          onOpen={onOpen}
        />
        <StockList
          title={t("web.home.stock.low")}
          rows={low_stock}
          canOpen={canOpen}
          onOpen={onOpen}
        />
        <StockList
          title={t("web.home.stock.jobShort")}
          rows={job_short}
          canOpen={canOpen}
          onOpen={onOpen}
        />
        {state.as_of ? (
          <Freshness
            asOf={state.as_of}
            stale={state.stale}
            failed={state.failure !== null}
            refreshing={state.refreshing}
            timeZone={context.timeZone}
            name={name}
            onRefresh={onRefresh}
          />
        ) : null}
      </HomeCard>
      <HomeCard
        title={t("web.home.kits.toPick")}
        count={view.kits.length}
        span="compact"
      >
        {view.kits.length > 0 ? (
          <ul className="home-rows">
            {view.kits.map((kit) => {
              const target = {
                kind: "pick_list",
                work_order_id: kit.work_order_id,
              } as const;
              return (
                <WorkRow
                  key={kit.work_order_id}
                  rowKey={`kit:${kit.work_order_id}`}
                  order={kit}
                  facts={[
                    dayLabel(kit.scheduled_day),
                    t("web.home.kits.lines", { count: kit.lines }),
                  ]}
                  state={
                    kit.short > 0
                      ? {
                          icon: "warning",
                          text: t("web.home.kits.short", { count: kit.short }),
                        }
                      : null
                  }
                  action={{ text: t("web.home.kits.pick"), filled: false }}
                  onOpen={
                    canOpen(target)
                      ? () => onOpen(target, `kit:${kit.work_order_id}`)
                      : undefined
                  }
                />
              );
            })}
          </ul>
        ) : (
          <Quiet>{t("web.home.kits.none")}</Quiet>
        )}
      </HomeCard>
      {view.receipts ? (
        <HomeCard
          title={t("web.home.deliveries.title")}
          count={view.receipts.due.length + view.receipts.undated.length}
          span="compact"
        >
          {receipts(t("web.home.kits.receive"), view.receipts.due)}
          {receipts(t("web.home.kits.undated"), view.receipts.undated)}
          {view.receipts.due.length + view.receipts.undated.length === 0 ? (
            <Quiet>{t("web.home.kits.noReceipts")}</Quiet>
          ) : null}
        </HomeCard>
      ) : null}
    </>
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
