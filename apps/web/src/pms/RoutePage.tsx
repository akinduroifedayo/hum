import { t } from "@hum/i18n/web";
import {
  type PmSwitchMove,
  pmSkipTarget,
  pmSwitchLabel,
  pmSwitchOffer,
  type RouteDetail,
  type RouteStopView,
  routeAssetLabel,
  routeDayText,
  routeDoneOf,
  routeLiveStops,
  routeRetiredStops,
  routeStopPaused,
  siteToday,
  urgencyLabels,
} from "@hum/session";
import { type ReactNode, useRef, useState } from "react";
import { RecordActivity, useRecordActivity } from "../audit/RecordActivity.tsx";
import { switchedText } from "../pm-meter-copy.ts";
import { hoursText, intervalText, toleranceText } from "../pms-copy.ts";
import { pmDayText, pmOrderLate, routeDetailView } from "../pms-model.ts";
import {
  checkpointsText,
  routeDueDayText,
  routeNextText,
  routePathText,
  stopText,
} from "../routes-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import { PmAfterSave } from "./PmAfterSave.tsx";
import { SkipDialog } from "./PmDialogs.tsx";
import {
  LateOpen,
  PmFigure,
  PmFigures,
  PmRecordHead,
} from "./PmRecordParts.tsx";
import {
  Crumbs,
  DetailNotes,
  type PageProps,
  PmOrderLine,
  StateBadge,
  useHeading,
} from "./PmScreens.tsx";
import { PmStateNotes, SwitchDialog } from "./PmSwitch.tsx";
import { stepMeta } from "./PmVersions.tsx";
import { useWidth } from "./pm-drafts/use-width.ts";
import { RouteOutcomeView } from "./RouteRows.tsx";
import { type RouteMeters, useRouteMeters } from "./useRouteMeters.ts";

/** Cycles the page shows before `Show all`. */
const CYCLES_SHOWN = 4;
/** Checkpoints a narrow page shows first; any left out shows as well. */
const STOPS_FIRST = 3;

export function RoutePage({
  detail,
  pms,
  timeZone,
  notify,
  onOpenWorkOrder,
  onBack,
}: PageProps & { detail: RouteDetail; onBack?: () => void }) {
  const heading = useHeading<HTMLHeadingElement>();
  const today = siteToday(new Date(), timeZone);
  const view = routeDetailView(detail);
  const { pm } = view;
  const activity = useRecordActivity("pm", pm.id, pm.title, true);
  const skipButton = useRef<HTMLButtonElement>(null);
  const switchButton = useRef<HTMLButtonElement>(null);
  const [switching, setSwitching] = useState<PmSwitchMove | null>(null);
  const beside = useWidth() === "wide";
  const stops = routeLiveStops(pm);
  const meters = useRouteMeters({
    siteId: pms.siteId,
    assetIds: stops
      .filter((stop) => stop.readings.length > 0)
      .map((stop) => stop.asset_id),
    online: pms.online,
    onSignedOut: pms.onSignedOut,
  });
  const target = pmSkipTarget(view);
  const mayEdit = pms.may.build && pms.online && view.state !== "ended";
  const maySkip = pms.may.skip && pms.online && target !== null;
  const offer = pmSwitchOffer(view, pms.may, pms.online);

  return (
    <section className="shell-sheet pm-sheet pm-record route-page">
      <Crumbs pms={pms} current={pm.title} onBack={onBack} />
      <div className="pm-body">
        <PmRecordHead
          title={pm.title}
          headingRef={heading}
          facts={[
            [
              "code",
              pm.code ? <span className="hum-tag-id">{pm.code}</span> : null,
            ],
            ["state", <StateBadge key="state" view={view} />],
            [
              "line",
              <span key="line">
                {t("web.routes.line", {
                  location: routePathText(pm.location),
                  checkpoints: checkpointsText(stops.length),
                  interval: intervalText(pm.interval_days),
                })}
              </span>,
            ],
            [
              "due",
              beside || view.next.kind !== "date"
                ? null
                : t("web.routes.nextDueNarrow", {
                    date: routeNextText(view.next, today),
                  }),
            ],
          ]}
        >
          {mayEdit || maySkip || offer ? (
            <div className="pm-actions route-actions">
              {offer ? (
                <button
                  ref={switchButton}
                  type="button"
                  className="hum-btn pm-ghost"
                  onClick={() => setSwitching(offer)}
                >
                  {pmSwitchLabel(offer)}
                </button>
              ) : null}
              {maySkip ? (
                <button
                  ref={skipButton}
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={() => pms.setSkipping(true)}
                >
                  {t("web.pms.skipCycle")}
                </button>
              ) : null}
              {mayEdit ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={() => pms.openSetup(pm.id)}
                >
                  {t("web.routes.editRoute")}
                </button>
              ) : null}
            </div>
          ) : null}
        </PmRecordHead>
        <DetailNotes pms={pms} timeZone={timeZone} />
        {/* The readout says it when every asset is paused. */}
        <PmStateNotes
          view={{ ...view, pausedBy: null }}
          timeZone={timeZone}
          onOpenWorkOrder={onOpenWorkOrder}
        />
        <div className="pm-columns">
          <div className="pm-main">
            <RouteStops detail={detail} timeZone={timeZone} meters={meters} />
            <RouteHistory detail={detail} onOpenWorkOrder={onOpenWorkOrder} />
          </div>
          <div className="pm-side-column">
            <RouteReadout
              detail={detail}
              today={today}
              onOpenWorkOrder={onOpenWorkOrder}
            />
            <RouteSchedule
              detail={detail}
              today={today}
              timeZone={timeZone}
              subTypes={pms.lookups?.subTypes ?? []}
              crews={pms.lookups?.crews ?? []}
              onVersions={() => pms.openVersions(pm.id)}
            />
          </div>
          {activity ? (
            <section
              className="pm-section pm-activity"
              aria-labelledby="pm-activity"
            >
              <h2 id="pm-activity" className="hum-type-title-section">
                {t("web.pms.activity")}
              </h2>
              <RecordActivity activity={activity} />
            </section>
          ) : null}
        </div>
      </div>
      {pms.afterSave ? (
        <PmAfterSave
          outcome={pms.afterSave}
          api={pms.api}
          siteId={pms.siteId}
          pmId={pm.id}
          online={pms.online}
          today={today}
          unit=""
          onApplied={(next) => {
            pms.detail.put(next);
            pms.list.reload();
            pms.setAfterSave(null);
            if (next.open?.code && next.version)
              notify(
                t("web.pm-contents.updated", {
                  code: next.open.code,
                  number: next.version.number,
                }),
              );
            heading.current?.focus();
          }}
          onRefreshed={(next) => pms.detail.put(next)}
          onSignedOut={pms.onSignedOut}
          onClose={() => {
            pms.setAfterSave(null);
            heading.current?.focus();
          }}
        />
      ) : null}
      {switching ? (
        <SwitchDialog
          move={switching}
          view={view}
          today={today}
          online={pms.online}
          send={(reason) =>
            switching === "off"
              ? pms.api.switchOff(pms.siteId, pm.id, reason)
              : pms.api.switchOn(pms.siteId, pm.id)
          }
          read={() => pms.api.detail(pms.siteId, pm.id)}
          onDone={(next) => {
            pms.detail.put(next);
            pms.list.reload();
            setSwitching(null);
            notify(switchedText(switching, next, today));
            heading.current?.focus();
          }}
          onRead={(now) => {
            pms.detail.put(now);
            pms.list.reload();
          }}
          onLeft={(answer) => {
            setSwitching(null);
            if (answer.kind === "signed_out") return pms.onSignedOut();
            if (answer.role) pms.deny("build");
            pms.detail.reload();
            heading.current?.focus();
          }}
          onOpenWorkOrder={onOpenWorkOrder}
          onClose={() => {
            setSwitching(null);
            (switchButton.current ?? heading.current)?.focus();
          }}
        />
      ) : null}
      {pms.skipping && target ? (
        <SkipDialog
          target={target}
          today={today}
          online={pms.online}
          onClose={() => {
            pms.setSkipping(false);
            skipButton.current?.focus();
          }}
          onSkip={(body) => pms.api.skip(pms.siteId, pm.id, body)}
          onSkipped={(next) => {
            pms.detail.put(next);
            pms.list.reload();
            pms.setSkipping(false);
            notify(t("web.pms.skipped"));
            heading.current?.focus();
          }}
          onRefused={(failure) => {
            pms.setSkipping(false);
            if (failure === "signed_out") pms.onSignedOut();
            else pms.detail.reload();
          }}
        />
      ) : null}
    </section>
  );
}

function RouteReadout({
  detail,
  today,
  onOpenWorkOrder,
}: {
  detail: RouteDetail;
  today: string;
  onOpenWorkOrder: (id: string) => void;
}) {
  const view = routeDetailView(detail);
  const { pm } = view;
  const { open } = detail;
  const last = pm.last_outcome;
  const paused = view.state === "paused";
  const done = open?.progress ? routeDoneOf(open.progress) : null;
  // A route is late for the checkpoints still to do, not for its open order.
  const late =
    open !== null &&
    !paused &&
    (done === null || done.done < done.of) &&
    pmOrderLate(open, { today });
  const nextDue = (
    <PmFigure label={t("web.routes.nextDue")}>
      <p className="pm-readout-words">{routeNextText(view.next, today)}</p>
      {view.next.kind === "date" ? (
        <p className="route-second">
          {routeDueDayText(view.next.due_on, pm, today)}
        </p>
      ) : paused ? (
        <p className="route-second">{t("web.routes.resumes")}</p>
      ) : null}
    </PmFigure>
  );
  return (
    <PmFigures>
      {open ? null : nextDue}
      <PmFigure label={t("web.routes.openOrder")}>
        {open ? (
          <>
            <PmOrderLine open={open} onOpen={onOpenWorkOrder} />
            {late ? <LateOpen /> : null}
            {open.due_on ? (
              <p className={late ? "route-second is-late" : "route-second"}>
                {t("web.routes.orderDue", { date: routeDayText(open.due_on) })}
              </p>
            ) : null}
            {done ? (
              <p className="route-second">
                {[
                  open.assigned_to,
                  t("web.routes.doneOf", { done: done.done, total: done.of }),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            ) : null}
          </>
        ) : (
          <>
            <p className="pm-readout-words">{t("web.routes.noOrder")}</p>
            {paused && last?.outcome === "paused" && last.work_order_code ? (
              <p className="route-second">
                {t("web.routes.wasCancelled", { code: last.work_order_code })}
              </p>
            ) : null}
          </>
        )}
      </PmFigure>
      {open ? nextDue : null}
      <PmFigure label={t("web.routes.lastOutcome")}>
        {last ? (
          <RouteOutcomeView
            outcome={last}
            stops={pm.stops}
            {...(last.due_on && { day: routeDayText(last.due_on) })}
          />
        ) : (
          <p className="pm-muted">{t("web.routes.noOutcome")}</p>
        )}
      </PmFigure>
    </PmFigures>
  );
}

export function RoutePlate({
  id,
  title,
  count,
  note,
  children,
}: {
  id: string;
  title: string;
  count?: number;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section className="route-plate" aria-labelledby={id}>
      <header className="route-plate-head">
        <h2 id={id} className="hum-type-title-section">
          {title}
          {count === undefined ? null : (
            <span className="route-count"> {count}</span>
          )}
        </h2>
        {note ? <p className="route-second">{note}</p> : null}
      </header>
      {children}
    </section>
  );
}

function RouteStops({
  detail,
  timeZone,
  meters,
}: {
  detail: RouteDetail;
  timeZone: string;
  meters: RouteMeters;
}) {
  const [all, setAll] = useState(false);
  const stops = routeLiveStops(detail.pm);
  const folds = stops.some(
    (stop, at) => at >= STOPS_FIRST && !routeStopPaused(stop),
  );
  return (
    <RoutePlate
      id="route-stops"
      title={t("web.routes.checkpoints")}
      count={stops.length}
      note={t("web.routes.walkNote")}
    >
      {routeRetiredStops(detail.pm).map((stop) => (
        <div key={stop.asset_id} className="route-retired" role="note">
          <Icon id="information" size={16} />
          <p>
            {t("web.routes.retired", {
              asset: routeAssetLabel(stop) ?? t("web.routes.unnamedAsset"),
            })}
          </p>
          {stop.retired_at ? (
            <p className="route-second">
              {routeDayText(siteToday(new Date(stop.retired_at), timeZone))}
            </p>
          ) : null}
        </div>
      ))}
      <ol className="route-stops">
        {stops.map((stop, at) => (
          <RouteStopRow
            key={stop.asset_id}
            stop={stop}
            number={at + 1}
            folded={!all && at >= STOPS_FIRST && !routeStopPaused(stop)}
            names={meterNames(stop, meters)}
          />
        ))}
      </ol>
      {folds && !all ? (
        <button
          type="button"
          className="route-show-all route-narrow-row"
          onClick={() => setAll(true)}
        >
          {t("web.routes.showAllCheckpoints", { count: stops.length })}
        </button>
      ) : null}
    </RoutePlate>
  );
}

function meterNames(stop: RouteStopView, { byAsset }: RouteMeters): string[] {
  const meters = byAsset.get(stop.asset_id)?.meters ?? [];
  const names = stop.readings.map(
    (reading) => meters.find((meter) => meter.id === reading.meter_id)?.name,
  );
  return names.every((name) => name !== undefined) ? names : [];
}

function RouteStopRow({
  stop,
  number,
  folded,
  names,
}: {
  stop: RouteStopView;
  number: number;
  folded: boolean;
  names: string[];
}) {
  const paused = routeStopPaused(stop);
  const description = (
    <>
      <span>{stopText(stop, names)}</span>
      {paused ? (
        <span className="route-left-out">
          <Icon id="pause-bars" size={16} />
          {t("web.routes.leftOut")}
        </span>
      ) : null}
    </>
  );
  return (
    <li
      className={`route-stop${paused ? " is-paused" : ""}${folded ? " is-folded" : ""}`}
    >
      <span className="route-stop-number">{number}</span>
      <div className="route-stop-text">
        <p className="route-stop-name">
          <span className="route-strong">
            {stop.asset_name ?? t("web.routes.unnamedAsset")}
          </span>
          {stop.asset_code ? (
            <span className="hum-tag-id">{stop.asset_code}</span>
          ) : null}
        </p>
        {stop.checklist.length > 0 ? (
          <details className="route-instructions">
            <summary className="route-second">
              {description}
              <span className="sr-only">
                {" "}
                · {stop.asset_name ?? stop.asset_code}
              </span>
              <Icon id="chevron-down" size={14} />
            </summary>
            <ol>
              {stop.checklist.map((step, index) => (
                <li key={`${index}-${step.title}`}>
                  <div>{step.title}</div>
                  <span className="cl-meta">{stepMeta(step)}</span>
                </li>
              ))}
            </ol>
          </details>
        ) : (
          <p className="route-second route-stop-state">{description}</p>
        )}
      </div>
      {stop.place ? (
        <p className="route-second route-stop-place">{stop.place.name}</p>
      ) : null}
    </li>
  );
}

function RouteHistory({
  detail,
  onOpenWorkOrder,
}: {
  detail: RouteDetail;
  onOpenWorkOrder: (id: string) => void;
}) {
  const [all, setAll] = useState(false);
  const { outcomes, pm } = detail;
  const shown = all ? outcomes : outcomes.slice(0, CYCLES_SHOWN);
  return (
    <RoutePlate
      id="route-history"
      title={t("web.routes.history")}
      note={t("web.routes.historyNote")}
    >
      {outcomes.length === 0 ? (
        <div className="route-none">
          <div>
            <p className="route-strong">{t("web.routes.noHistory")}</p>
            <p className="route-second">{t("web.routes.noHistoryBody")}</p>
          </div>
        </div>
      ) : (
        <table className="pm-history-table route-cycles">
          <thead>
            <tr>
              <th scope="col">{t("web.pms.colDue")}</th>
              <th scope="col">{t("web.pms.colOutcome")}</th>
              <th scope="col">
                {t("web.work-orders-copy.workOrdersCopy.columns.workOrder")}
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((outcome) => {
              const order = outcome.work_order_id;
              return (
                <tr key={outcome.id}>
                  <td className="wo-mono-reading">
                    {outcome.due_on ? routeDayText(outcome.due_on) : null}
                  </td>
                  <td>
                    <RouteOutcomeView
                      outcome={outcome}
                      stops={pm.stops}
                      history
                    />
                  </td>
                  <td>
                    {outcome.outcome === "paused" ? (
                      <span className="route-second">
                        {t("web.routes.noWorkOrder")}
                      </span>
                    ) : order &&
                      outcome.work_order_code &&
                      outcome.outcome !== "skipped" ? (
                      <button
                        type="button"
                        className="audit-link hum-tag-id"
                        onClick={() => onOpenWorkOrder(order)}
                      >
                        {outcome.work_order_code}
                      </button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {outcomes.length > shown.length ? (
        <button
          type="button"
          className="route-show-all"
          onClick={() => setAll(true)}
        >
          {t("web.routes.showAllCycles", { count: outcomes.length })}
        </button>
      ) : null}
    </RoutePlate>
  );
}

function RouteSchedule({
  detail,
  today,
  timeZone,
  subTypes,
  crews,
  onVersions,
}: {
  detail: RouteDetail;
  today: string;
  timeZone: string;
  subTypes: readonly { id: string; name: string }[];
  crews: readonly { id: string; name: string }[];
  /** Absent in the builder, where leaving for a version would drop the draft. */
  onVersions?: () => void;
}) {
  const view = routeDetailView(detail);
  const { pm } = view;
  const { version } = detail;
  const crew = crews.find((c) => c.id === pm.default_crew_id)?.name;
  const subType = subTypes.find((s) => s.id === pm.sub_type_id)?.name;
  const rows: [string, ReactNode][] = [
    // The route page says its state in the head.
    ...(onVersions
      ? []
      : [
          [
            t("web.pms.colState"),
            <StateBadge key="state" view={view} />,
          ] satisfies [string, ReactNode],
        ]),
    [
      t("web.routes.repeats"),
      t("web.routes.byTime", { interval: intervalText(pm.interval_days) }),
    ],
    [
      t("web.routes.opens"),
      pm.lead_days === 0
        ? t("web.routes.opensDueDay")
        : t("web.routes.opensBefore", { count: pm.lead_days }),
    ],
    [t("web.routes.location"), routePathText(pm.location)],
    [t("web.pms.startDate"), pmDayText(pm.start_on, today, true)],
    [
      t("web.pms.schedule"),
      pm.mode === "fixed"
        ? t("web.pms.mode.fixed")
        : t("web.pms.mode.floating"),
    ],
    [t("web.pms.toleranceWindow"), toleranceText(view.tolerance)],
  ];
  if (!pm.default_crew_id)
    rows.push([t("web.pms.defaultCrew"), t("web.pms.notSet")]);
  else if (crew) rows.push([t("web.pms.defaultCrew"), crew]);
  rows.push(
    [t("web.pms.urgency"), urgencyLabels[pm.urgency]],
    [
      t("web.pms.estimatedHours"),
      pm.estimated_hours === null
        ? t("web.pms.notSet")
        : hoursText(pm.estimated_hours),
    ],
  );
  if (subType) rows.push([t("web.pms.subType"), subType]);
  if (version) {
    const date = version.created_at
      ? pmDayText(siteToday(new Date(version.created_at), timeZone), today)
      : null;
    const text =
      date && version.created_by_name
        ? t("web.routes.versionChanged", {
            number: version.number,
            date,
            name: version.created_by_name,
          })
        : date
          ? t("web.routes.versionDated", { number: version.number, date })
          : version.number;
    rows.push([
      t("web.routes.versionLabel"),
      onVersions ? (
        <button
          key="version"
          type="button"
          className="audit-link"
          onClick={onVersions}
        >
          {text}
        </button>
      ) : (
        text
      ),
    ]);
  }
  return (
    <RoutePlate id="route-schedule" title={t("web.routes.schedule")}>
      <dl className="route-settings">
        {rows.map(([term, value]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </RoutePlate>
  );
}

/** The route as someone else saved it, shown with a draft before it replaces it. */
export function CurrentRoute({
  detail,
  today,
  timeZone,
  pms,
}: {
  detail: RouteDetail;
  today: string;
  timeZone: string;
  pms: Pick<PageProps["pms"], "siteId" | "online" | "onSignedOut" | "lookups">;
}) {
  const meters = useRouteMeters({
    siteId: pms.siteId,
    assetIds: routeLiveStops(detail.pm)
      .filter((stop) => stop.readings.length > 0)
      .map((stop) => stop.asset_id),
    online: pms.online,
    onSignedOut: pms.onSignedOut,
  });
  return (
    <section className="route-current" aria-labelledby="route-current">
      <h2 id="route-current" className="hum-type-title-section">
        {t("web.routes.currentRoute")}
      </h2>
      <p className="route-strong">{detail.pm.title}</p>
      <RouteSchedule
        detail={detail}
        today={today}
        timeZone={timeZone}
        subTypes={pms.lookups?.subTypes ?? []}
        crews={pms.lookups?.crews ?? []}
      />
      <RouteStops detail={detail} timeZone={timeZone} meters={meters} />
    </section>
  );
}
