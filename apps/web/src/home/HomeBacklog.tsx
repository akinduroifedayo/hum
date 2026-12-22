import { t } from "@hum/i18n/web";
import {
  type Backlog,
  type BacklogChange,
  type BacklogOrder,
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
  siteDayTime,
  type WorkOrder,
} from "@hum/session";
import { type CSSProperties, useRef, useState } from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { writeSignal } from "../api-call.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { codeOf } from "../work-orders-model.ts";
import {
  HomeCard,
  type HomeContext,
  JobRow,
  LinkButton,
  Quiet,
  SlotBody,
} from "./HomeParts.tsx";
import {
  type AgedOrder,
  ageBar,
  agedBacklog,
  type BacklogSplit,
  barAfterKey,
  isHighPriority,
  pmTiles,
  splitBacklog,
} from "./home-model.ts";
import { createHomeRead, createPmRead } from "./home-read.ts";
import { useController, useStore } from "./useHome.ts";

const FIRST_JOBS = 4;

const daysText = (days: number) => t("web.home.age.days", { count: days });
const openText = (days: number) => t("web.home.age.daysOpen", { count: days });

/** A bar for each job, oldest first. Arrow keys move between them; Tab passes them once. */
function AgeBars({
  jobs,
  oldest,
  onOpen,
}: {
  jobs: readonly AgedOrder[];
  /** The oldest age in the whole backlog, so a split keeps the same scale. */
  oldest: number;
  onOpen: ((id: string) => void) | undefined;
}) {
  const [active, setActive] = useState<string | null>(null);
  const [stop, setStop] = useState<string | null>(null);
  const bars = useRef<HTMLFieldSetElement>(null);
  const read = jobs.find(({ order }) => order.id === active);
  const [first] = jobs;
  const last = jobs.at(-1);
  if (!first || !last) return null;
  const tabStop = jobs.some(({ order }) => order.id === stop)
    ? stop
    : first.order.id;
  return (
    <>
      <fieldset
        ref={bars}
        className="home-bars"
        aria-label={t("web.home.backlog.byAge")}
      >
        {jobs.map(({ order, days }, at) => (
          <button
            key={order.id}
            type="button"
            tabIndex={order.id === tabStop ? 0 : -1}
            data-high={isHighPriority(order) || undefined}
            data-dim={(read && order.id !== active) || undefined}
            aria-label={t("web.home.backlog.jobBar", {
              code: codeOf(order),
              title: order.title,
              priority: order.priority,
              count: days,
            })}
            onPointerEnter={() => setActive(order.id)}
            onPointerLeave={() => setActive(null)}
            onFocus={() => {
              setActive(order.id);
              setStop(order.id);
            }}
            onBlur={() => setActive(null)}
            onKeyDown={(event) => {
              const to = barAfterKey(event.key, at, jobs.length);
              if (to === null) return;
              event.preventDefault();
              const next = bars.current?.children[to];
              if (next instanceof HTMLElement) next.focus();
            }}
            onClick={() => onOpen?.(order.id)}
          >
            <span
              style={{ "--home-bar": ageBar(days, oldest) } as CSSProperties}
            />
          </button>
        ))}
      </fieldset>
      <p className="home-readout" aria-hidden="true">
        {read ? (
          <>
            <b>{daysText(read.days)}</b>
            <span>{read.order.title}</span>
          </>
        ) : (
          <>
            <span>{openText(first.days)}</span>
            {jobs.length > 1 ? <span>{openText(last.days)}</span> : null}
          </>
        )}
      </p>
    </>
  );
}

/** Every open job by age, beside the oldest ones. */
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
  const [every, setEvery] = useState(false);
  const { orders } = backlog;
  const all = agedBacklog(orders, records ?? [], context.timeZone, context.now);
  const kept = new Set(splitBacklog(orders, split));
  const aged = all.aged.filter(({ order }) => kept.has(order));
  const unknown = all.unknown.filter((order) => kept.has(order));
  const listed: { order: BacklogOrder; days: number | null }[] = [
    ...aged,
    ...unknown.map((order) => ({ order, days: null })),
  ];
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
            {[line.label, line.target, line.state].filter(Boolean).join(" · ")}
          </p>
        ))}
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
        {aged.length > 0 ? (
          <>
            <AgeBars
              jobs={aged}
              oldest={all.aged[0]?.days ?? 0}
              onOpen={context.openOrder}
            />
            <p className="home-key" aria-hidden="true">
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
        {onAsk ? (
          <LinkButton onClick={onAsk}>{t("web.home.backlog.ask")}</LinkButton>
        ) : null}
        {onReport ? (
          <LinkButton onClick={onReport}>
            {t("web.home.backlog.report")}
          </LinkButton>
        ) : null}
      </div>
      <div className="home-oldest">
        <h3>{t("web.home.backlog.oldest")}</h3>
        {listed.length === 0 ? (
          <Quiet>
            {orders.length === 0
              ? t("web.home.backlog.clear")
              : t("web.home.backlog.noneHere")}
          </Quiet>
        ) : (
          <ul className="home-rows">
            {shown.map(({ order, days }) => (
              <JobRow
                key={order.id}
                order={order}
                facts={[
                  order.asset && backlogAssetText(order.asset),
                  days === null ? null : daysText(days),
                ]}
                note={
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
  const onTime = site.counts.on_time;
  const { on, off, each } = pmTiles(onTime, site.due);
  return (
    <>
      <p className="home-figure">
        <strong>{t("web.home.percent", { value: site.rate })}</strong>
        <span>{t("web.home.pm.count", { onTime, count: site.due })}</span>
      </p>
      <PmTarget answer={answer} />
      <div className="home-tiles" aria-hidden="true">
        {Array.from({ length: on + off }, (_, tile) => (
          <i key={tile} data-missed={tile >= on || undefined} />
        ))}
      </div>
      <p className="home-key">
        <span data-mark="on">{t("web.home.pm.onTime", { count: onTime })}</span>
        <span data-mark="off">
          {t("web.home.pm.notOnTime", { count: site.due - onTime })}
        </span>
        {each === "share" ? <span>{t("web.home.pm.shareTile")}</span> : null}
      </p>
      {leftOut}
    </>
  );
}

/** The site's PM compliance over the last 30 days, as Reports opens with. */
export function PmCard({
  context,
  onReport,
}: {
  context: HomeContext;
  onReport: (() => void) | undefined;
}) {
  const store = useController(() =>
    createHomeRead({
      read: createPmRead(context.siteId, openingPmComplianceView),
      dataChanged: writeSignal.subscribe,
    }),
  );
  const slot = useStore(store, () => store?.current() ?? null);
  const name = t("web.home.pm.title");
  if (store && !slot) return null;
  return (
    <HomeCard title={name} span="compact" plain>
      <p className="home-sub">{t("web.home.pm.range")}</p>
      {store && slot ? (
        <SlotBody
          slot={slot}
          name={name}
          context={context}
          onRefresh={() => void store.refresh()}
        >
          {(answer) => <PmFigure answer={answer} />}
        </SlotBody>
      ) : null}
      {onReport ? (
        <LinkButton onClick={onReport}>{t("web.home.pm.report")}</LinkButton>
      ) : null}
    </HomeCard>
  );
}
