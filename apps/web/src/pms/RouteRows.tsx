import { t } from "@hum/i18n/web";
import {
  type PmView,
  type RouteOutcome,
  type RouteOutcomeLines,
  type RouteOutcomeTone,
  type RouteRow,
  type RouteStopView,
  routeDayText,
  routeOutcomeLines,
} from "@hum/session";
import { lookIsNext } from "../look.ts";
import { pmRowNotes } from "../pm-state-model.ts";
import { intervalText } from "../pms-copy.ts";
import { routeNextText, routePlaceText } from "../routes-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import type { IconId } from "../shell-model.ts";
import { StateBadge } from "./PmScreens.tsx";

const COLUMNS = 6;

function outcomeIcon({ kind, tone }: RouteOutcomeLines): IconId {
  if (kind === "skipped") return "ban";
  if (kind === "paused") return "pause-bars";
  if (kind === "switched_off") return "lock";
  return tone === "clear" ? "check-circle" : "warning";
}

const toneClass: Record<RouteOutcomeTone, string> = {
  clear: "is-clear",
  amber: "is-amber",
  neutral: "is-neutral",
};

/** A route cycle's two lines: the count, then every part that is not zero. */
export function RouteOutcomeView({
  outcome,
  stops,
  day,
  history = false,
}: {
  outcome: RouteOutcome;
  stops: readonly RouteStopView[];
  /** Put before the second line where the cycle's date is not beside it. */
  day?: string;
  history?: boolean;
}) {
  const lines = routeOutcomeLines(outcome, stops);
  const detail = [day, history ? lines.history : lines.detail]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="route-outcome">
      <p className={`route-outcome-title ${toneClass[lines.tone]}`}>
        <Icon id={outcomeIcon(lines)} size={16} />
        {lines.title}
      </p>
      {detail ? <p className="route-second">{detail}</p> : null}
    </div>
  );
}

export function RouteGroup({
  routes,
  today,
  onOpen,
  onNew,
}: {
  routes: PmView<RouteRow>[];
  today: string;
  onOpen: (id: string) => void;
  /** Set where no route exists yet: the group says so and may offer one. */
  onNew?: (() => void) | null;
}) {
  return (
    <tbody>
      <tr className="pm-asset-row">
        <th scope="colgroup" colSpan={COLUMNS}>
          <span className="pm-asset-head">
            <span className="pm-asset-icon" aria-hidden="true">
              <Icon id="route" size={16} />
            </span>
            <span className="pm-asset-name">{t("web.routes.group")}</span>
            <span className="pm-muted wo-mono-reading">{routes.length}</span>
          </span>
        </th>
      </tr>
      {routes.map((view) => (
        <RouteListRow
          key={view.pm.id}
          view={view}
          today={today}
          onOpen={onOpen}
        />
      ))}
      {onNew === undefined ? null : (
        <tr className="route-none-row">
          <td colSpan={COLUMNS}>
            <div className="route-none">
              <div>
                <p className="route-strong">{t("web.routes.emptyTitle")}</p>
                <p className="route-second">{t("web.routes.emptyBody")}</p>
              </div>
              {onNew ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={onNew}
                >
                  {t("web.routes.newRoute")}
                </button>
              ) : null}
            </div>
          </td>
        </tr>
      )}
    </tbody>
  );
}

function RouteListRow({
  view,
  today,
  onOpen,
}: {
  view: PmView<RouteRow>;
  today: string;
  onOpen: (id: string) => void;
}) {
  const { pm } = view;
  const interval = intervalText(pm.interval_days);
  const next = routeNextText(view.next, today);
  const open = pm.open_work_order;
  // The outcome and the state already say every asset is paused.
  const notes = pmRowNotes({ ...view, pausedBy: null });
  return (
    <tr className="pm-row route-row">
      <td className="pm-row-main">
        <button
          type="button"
          className="pm-row-open"
          data-pm={pm.id}
          title={lookIsNext() ? pm.title : undefined}
          onClick={() => onOpen(pm.id)}
        >
          <span className="route-name-line">
            <span className="pm-row-title route-name">{pm.title}</span>
            {pm.code ? <span className="hum-tag-id">{pm.code}</span> : null}
          </span>
          <span className="route-second">
            {routePlaceText(pm)}
            <span className="route-narrow"> · {interval}</span>
          </span>
          {notes.length ? (
            <span className="pm-row-notes">{notes.join(" · ")}</span>
          ) : null}
          {lookIsNext() ? (
            <span className="sr-only pm-row-last-said">
              {t("web.pms.colLast")}{" "}
              {pm.last_outcome
                ? routeOutcomeLines(pm.last_outcome, pm.stops).title
                : t("web.routes.noOutcome")}
            </span>
          ) : null}
        </button>
      </td>
      <td className="pm-row-interval route-wide">{interval}</td>
      <td className="pm-row-due">
        <p className={view.next.kind === "date" ? undefined : "pm-muted"}>
          <span className="route-wide">{next}</span>
          <span className="route-narrow">
            {view.next.kind === "date"
              ? t("web.routes.nextDueNarrow", { date: next })
              : next}
          </span>
        </p>
        {open?.code ? (
          <p className="route-second">
            {open.due_on
              ? t("web.routes.orderOpenDue", {
                  code: open.code,
                  date: routeDayText(open.due_on),
                })
              : t("web.routes.orderOpen", { code: open.code })}
          </p>
        ) : null}
      </td>
      <td className="pm-row-state">
        <StateBadge view={view} />
      </td>
      <td className="pm-row-last">
        {pm.last_outcome ? (
          <RouteOutcomeView outcome={pm.last_outcome} stops={pm.stops} />
        ) : (
          <span className="pm-muted">{t("web.routes.noOutcome")}</span>
        )}
      </td>
      <td className="pm-chevron-col" aria-hidden="true">
        <Icon id="chevron-right" size={16} />
      </td>
    </tr>
  );
}
