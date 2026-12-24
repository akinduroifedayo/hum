import { t } from "@hum/i18n/web";
import {
  type Backlog,
  type BacklogChange,
  backlogAssetText,
  backlogJudgement,
  backlogMeasureTexts,
  backlogMissingText,
  backlogReportCopy,
  backlogShown,
  backlogTargetLines,
  judgePmCompliance,
  openingPmComplianceView,
  type PmComplianceAnswer,
  type PmCompliancePeriod,
  pmComplianceShare,
  siteDayTime,
  type WorkOrder,
} from "@hum/session";
import { type CSSProperties, lazy, Suspense, useState } from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { writeSignal } from "../api-call.ts";
import { ChartFigures } from "../charts/chart-figures.tsx";
import { pmDayText, pmRangeText } from "../pms-model.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import {
  HomeCard,
  type HomeContext,
  LinkButton,
  Quiet,
  SlotBody,
} from "./HomeParts.tsx";
import { WorkRow } from "./HomeRow.tsx";
import {
  type AgeRow,
  agedBacklog,
  ageRows,
  type BacklogSplit,
  type HomeAge,
  isHighPriority,
  listedBacklog,
  splitBacklog,
} from "./home-model.ts";
import { createHomeRead, createPmReads } from "./home-read.ts";
import { useController, useStore } from "./useHome.ts";

const FIRST_JOBS = 4;
/** With this many periods or fewer that had a PM due, the list says it all. */
const MAX_LISTED_ALONE = 4;
const COLUMNS_ROOM = { minHeight: 160 };

/** Without its file there are no columns, and the list still has every figure. */
const PmColumns = lazy(() =>
  import("./PmColumns.tsx").catch(() => ({ default: () => null })),
);

const daysText = (days: number) => t("web.home.age.days", { count: days });
const ageText = ({ from, to }: AgeRow["age"]) =>
  to === null
    ? t("web.home.age.over", { count: from - 1 })
    : from === 0
      ? t("web.home.age.upTo", { count: to })
      : t("web.home.age.between", { from, to });

/** A row for each age: its bar, its exact count, and a press that lists its work orders. */
export function AgeRows({
  rows,
  chosen,
  onChoose,
}: {
  rows: readonly AgeRow[];
  chosen: HomeAge | null;
  /** Null once the chosen age is pressed again. */
  onChoose: (age: HomeAge | null) => void;
}) {
  return (
    <ul className="home-ages" aria-label={t("web.home.age.title")}>
      {rows.map(({ age, jobs, highShare, otherShare }) => (
        <li key={age.id}>
          <button
            type="button"
            className="home-row home-age"
            aria-current={age.id === chosen ? "true" : undefined}
            onClick={() => onChoose(age.id === chosen ? null : age.id)}
          >
            <span className="home-age-name">{ageText(age)}</span>
            <span className="home-age-bar" aria-hidden="true">
              {highShare > 0 ? (
                <i
                  data-mark="on"
                  style={{ "--home-bar": highShare } as CSSProperties}
                />
              ) : null}
              {otherShare > 0 ? (
                <i
                  data-mark="other"
                  style={{ "--home-bar": otherShare } as CSSProperties}
                />
              ) : null}
            </span>
            <strong>{jobs.length}</strong>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Four ages of open work, beside the oldest work orders or the chosen age's. */
export function BacklogAges({
  backlog,
  change,
  records,
  context,
  onReport,
  onAsk,
}: {
  backlog: Backlog;
  /** The recorded change since the earlier reading, when there is one. */
  change: BacklogChange | null;
  /** The site's work orders, which say when each job began. Null while unread. */
  records: readonly WorkOrder[] | null;
  context: HomeContext;
  onReport: (() => void) | undefined;
  onAsk: (() => void) | undefined;
}) {
  const [split, setSplit] = useState<BacklogSplit>("all");
  const [chosen, setChosen] = useState<HomeAge | null>(null);
  const [every, setEvery] = useState(false);
  const { orders } = backlog;
  const all = agedBacklog(orders, records ?? [], context.timeZone, context.now);
  const unknown = splitBacklog(all.unknown, split);
  const rows = all.aged.length > 0 ? ageRows(all.aged, split) : [];
  const open = rows.find(({ age }) => age.id === chosen);
  const listed = listedBacklog(all, split, open?.age.id ?? null);
  const choose = (age: HomeAge | null) => {
    setChosen(age);
    setEvery(false);
  };
  const shown = every ? listed : listed.slice(0, FIRST_JOBS);
  const high = splitBacklog(orders, "high").length;
  const limits = backlogTargetLines(
    backlogJudgement(orders, backlog.limits, "whole_site"),
  );
  const before = change?.before.orders.length;
  const [, hours] = backlogMeasureTexts({ scope: "site", orders }, "count");
  const labour =
    backlogShown(orders, true).length > 0
      ? [hours, backlogMissingText(orders)].join(" · ")
      : hours;

  return (
    <div className="home-backlog">
      <div className="home-backlog-summary">
        <p className="home-figure">
          <strong>{orders.length}</strong>
          <span>
            {change === null || before === undefined
              ? t("web.home.backlog.jobs", { count: orders.length })
              : before === orders.length
                ? t("web.home.backlog.same", {
                    at: siteDayTime(change.before.as_of, context.timeZone),
                  })
                : t(
                    before < orders.length
                      ? "web.home.backlog.up"
                      : "web.home.backlog.down",
                    {
                      before,
                      at: siteDayTime(change.before.as_of, context.timeZone),
                    },
                  )}
          </span>
        </p>
        <p className="home-sub">{labour}</p>
        <div className="home-limits">
          {limits.map((line) => (
            <p
              key={line.measure}
              className="home-limit"
              data-tone={line.tone ?? undefined}
            >
              {line.tone ? (
                <Icon
                  id={line.tone === "amber" ? "warning" : "check-circle"}
                  size={16}
                />
              ) : null}
              {[line.label, line.target, line.state]
                .filter(Boolean)
                .join(" · ")}
            </p>
          ))}
        </div>
        <SegmentedControl
          aria-label={t("web.home.backlog.split")}
          selectedKeys={[split]}
          onSelectionChange={onChoice((next: BacklogSplit) => {
            setSplit(next);
            setEvery(false);
          })}
        >
          <SegmentedControlItem id="all" fitLabel>
            {t("web.home.backlog.all", { count: orders.length })}
          </SegmentedControlItem>
          <SegmentedControlItem id="high" fitLabel>
            {t("web.home.backlog.high", { count: high })}
          </SegmentedControlItem>
          <SegmentedControlItem id="other" fitLabel>
            {t("web.home.backlog.other", { count: orders.length - high })}
          </SegmentedControlItem>
        </SegmentedControl>
        {rows.length > 0 ? (
          <>
            <AgeRows
              rows={rows}
              chosen={open?.age.id ?? null}
              onChoose={choose}
            />
            <p className="home-key">
              <span data-mark="on">{t("web.home.backlog.keyHigh")}</span>
              <span data-mark="other">{t("web.home.backlog.keyOther")}</span>
            </p>
          </>
        ) : null}
        {unknown.length > 0 ? (
          <p className="home-sub">
            {records === null
              ? t("web.home.backlog.agesUnread")
              : t("web.home.backlog.agesUnknown", { count: unknown.length })}
          </p>
        ) : null}
        {onAsk || onReport ? (
          <div className="home-links">
            {onAsk ? (
              <LinkButton onClick={onAsk}>
                {t("web.home.backlog.ask")}
              </LinkButton>
            ) : null}
            {onReport ? (
              <LinkButton onClick={onReport}>
                {t("web.home.backlog.report")}
              </LinkButton>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="home-oldest">
        <h3>{open ? ageText(open.age) : t("web.home.backlog.oldest")}</h3>
        {listed.length === 0 ? (
          <Quiet>
            {orders.length === 0
              ? t("web.home.backlog.clear")
              : t("web.home.backlog.noneHere")}
          </Quiet>
        ) : (
          <ul className="home-rows">
            {shown.map(({ order, days }) => (
              <WorkRow
                key={order.id}
                order={order}
                facts={[
                  order.asset && backlogAssetText(order.asset),
                  days === null ? null : daysText(days),
                ]}
                state={
                  days !== null && days > 30 && isHighPriority(order)
                    ? { icon: "clock", text: t("web.home.age.longHigh") }
                    : null
                }
                onOpen={
                  context.openOrder && (() => context.openOrder?.(order.id))
                }
              />
            ))}
          </ul>
        )}
        {listed.length > FIRST_JOBS || open ? (
          <div className="home-links">
            {listed.length > FIRST_JOBS ? (
              <button
                type="button"
                className="home-link"
                aria-expanded={every}
                onClick={() => setEvery(!every)}
              >
                {every
                  ? t("web.home.showFewer")
                  : t("web.home.showAll", { count: listed.length })}
              </button>
            ) : null}
            {open ? (
              <LinkButton onClick={() => choose(null)}>
                {t("web.home.backlog.oldest")}
              </LinkButton>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function PmTarget({ answer }: { answer: PmComplianceAnswer }) {
  const judged = judgePmCompliance(answer);
  if (!judged)
    return <p className="home-sub">{backlogReportCopy.targetSubset}</p>;
  const { target, state } = judged;
  if (target === null || state === "no_target_set")
    return <p className="home-limit">{t("web.home.target.none")}</p>;
  if (state === "no_data")
    return (
      <p className="home-limit">
        {t("web.home.target.atLeast", {
          value: t("web.home.percent", { value: target }),
        })}
      </p>
    );
  const below = state === "below_target";
  return (
    <p className="home-limit" data-tone={below ? "amber" : "clear"}>
      <Icon id={below ? "warning" : "check-circle"} size={16} />
      {below
        ? t("web.home.pm.below", { target })
        : t("web.home.pm.onTarget", { target })}
    </p>
  );
}

/** Each period's columns, then its exact figures. Few periods need only the figures. */
function PmPeriods({
  periods,
  today,
}: {
  periods: readonly PmCompliancePeriod[];
  today: string;
}) {
  const withDue = periods.filter(({ due }) => due > 0);
  if (withDue.length === 0) return null;
  const drawn = withDue.length > MAX_LISTED_ALONE;
  const unfinished = periods.at(-1)?.to === today;
  const dates = ({ from, to }: PmCompliancePeriod) => {
    const value =
      from === to
        ? pmDayText(from)
        : pmRangeText(from, to, from.slice(0, 4) !== to.slice(0, 4));
    return to === today ? t("web.charts.valueSoFar", { value }) : value;
  };
  return (
    <>
      {drawn ? (
        <Suspense fallback={<div style={COLUMNS_ROOM} />}>
          <PmColumns periods={periods} unfinished={unfinished} />
        </Suspense>
      ) : null}
      <ChartFigures
        caption={t("web.pmHistory.controls")}
        head={
          <>
            <th scope="col">{t("web.reports-overview.period")}</th>
            <th scope="col" className="is-number">
              {t("web.pmHistory.onTime")}
            </th>
            <th scope="col" className="is-number">
              {t("web.charts.rate")}
            </th>
          </>
        }
        rows={(drawn ? periods : withDue).toReversed().map((period) => {
          const { from, on_time: onTime, due } = period;
          const rate = pmComplianceShare(onTime, due);
          return (
            <tr key={from}>
              <th scope="row">{dates(period)}</th>
              {rate === null ? (
                <td colSpan={2} className="is-number is-words">
                  {t("web.charts.noneDue")}
                </td>
              ) : (
                <>
                  <td className="is-number">
                    {t("web.home.pm.onTimeOfDue", { onTime, due })}
                  </td>
                  <td className="is-number">
                    {t("web.home.percent", { value: rate })}
                  </td>
                </>
              )}
            </tr>
          );
        })}
      />
    </>
  );
}

export function PmFigure({ answer }: { answer: PmComplianceAnswer }) {
  const { site } = answer;
  const leftOut =
    site.left_out > 0 ? (
      <p className="home-sub">
        {t("web.home.pm.leftOut", { count: site.left_out })}
      </p>
    ) : null;
  if (site.rate === null)
    return (
      <>
        <Quiet>{t("web.home.pm.nothingDue")}</Quiet>
        <PmTarget answer={answer} />
        {leftOut}
      </>
    );
  return (
    <>
      <p className="home-figure home-pm-rate">
        <strong>{t("web.home.percent", { value: site.rate })}</strong>
        <span>
          {t("web.pmHistory.compare", {
            onTime: site.counts.on_time,
            due: site.due,
          })}
        </span>
      </p>
      <PmTarget answer={answer} />
      {answer.periods ? (
        <PmPeriods periods={answer.periods} today={answer.range.today} />
      ) : null}
      {leftOut}
    </>
  );
}

/** The site's PM compliance over the last 30 days, as Reports opens with. */
export function PmCard({
  rows,
  context,
  onReport,
}: {
  /** How many cards stand one over the other beside it. */
  rows?: number | undefined;
  context: HomeContext;
  onReport: (() => void) | undefined;
}) {
  const store = useController(() =>
    createHomeRead({
      ...createPmReads(context.siteId, openingPmComplianceView),
      dataChanged: writeSignal.subscribe,
    }),
  );
  const slot = useStore(store, () => store?.current() ?? null);
  const name = t("web.home.pm.title");
  if (store && !slot) return null;
  const links = onReport ? (
    <LinkButton onClick={onReport}>{t("web.home.pm.report")}</LinkButton>
  ) : null;
  return (
    <HomeCard
      title={name}
      note={t("web.home.pm.range")}
      span="compact"
      rows={rows}
    >
      {store && slot ? (
        <SlotBody
          slot={slot}
          name={name}
          context={context}
          links={links}
          onRefresh={() => void store.refresh()}
        >
          {(answer) => <PmFigure answer={answer} />}
        </SlotBody>
      ) : (
        links
      )}
    </HomeCard>
  );
}
