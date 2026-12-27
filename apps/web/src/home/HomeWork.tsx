import { t } from "@hum/i18n/web";
import {
  backlogPriorityText,
  type CrewHomeGroup,
  type CrewMemberRow,
  type CrewReason,
  type CrewRow,
  creditedWords,
  crewHomeView,
  dayLabel,
  type HoldReason,
  hoursText,
  initials,
  type Monitor,
  type MonitorOrder,
  type MonitorState,
  mayHere,
  namesOf,
  readinessCheckLabels,
  type Session,
  type TimeCategory,
  todayLists,
  type WorkOrder,
  workOrderStatusLabels,
} from "@hum/session";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { Checkbox } from "@/checkbox.tsx";
import { Select } from "@/select.tsx";
import {
  createJobTimer,
  type HomeJobDetail,
  type HomeJobsInput,
  homeJobsOf,
  type TimerPress,
} from "../home-jobs.ts";
import { WordsBy } from "../people/WordsBy.tsx";
import { ProblemRaisedByLine } from "../requests/RaisedBy.tsx";
import { Icon } from "../shell/Icon.tsx";
import { SkeletonLines } from "../shell/States.tsx";
import { approvalMark } from "../work-order-approval-model.ts";
import { formatDuration } from "../work-order-hold-model.ts";
import { OrderApproval } from "../work-orders/OrderApproval.tsx";
import type { WorkOrders } from "../work-orders/useWorkOrders.ts";
import { StatusPill } from "../work-orders/WorkOrderStatusPill.tsx";
import { codeOf } from "../work-orders-model.ts";
import {
  type CardSpan,
  Freshness,
  HomeCard,
  type HomeContext,
  HomeDetails,
  Quiet,
  SlotBody,
  Tag,
  useDetails,
  WidgetFailed,
} from "./HomeParts.tsx";
import { buttonClass, RowGroup, type RowState, WorkRow } from "./HomeRow.tsx";
import { useLostAccess } from "./home-access.ts";
import { type CrewPart, splitAttention } from "./home-model.ts";
import type { HomeVisit } from "./useHome.ts";

export type HomeWorks = Pick<
  WorkOrders,
  "list" | "details" | "loadDetail" | "logTime" | "reload"
>;

export const recordsOf = (
  works: HomeWorks | null,
): readonly WorkOrder[] | null =>
  works && works.list.kind !== "loading"
    ? (works.list.view?.work_orders ?? null)
    : null;

function reasonText(reason: CrewReason, row: CrewRow): string {
  const { hold, unmet, scheduled_day } = row.order;
  switch (reason) {
    case "on_hold":
      return hold
        ? t("web.home.reason.onHold", { reason: hold.reason })
        : t("web.home.reason.onHoldPlain");
    case "not_ready":
      return t("web.home.reason.notReady", {
        checks: unmet.map((check) => readinessCheckLabels[check]).join(", "),
      });
    case "late":
      return scheduled_day
        ? t("web.home.reason.late", { day: dayLabel(scheduled_day) })
        : t("web.home.reason.latePlain");
    case "complete":
      return t("web.home.reason.complete");
  }
}

const reasonState = (row: CrewRow): RowState | null =>
  row.reasons.length > 0
    ? {
        icon: "warning",
        text: row.reasons.map((reason) => reasonText(reason, row)).join(" · "),
      }
    : null;

function CrewRows({
  rows,
  context,
  empty,
}: {
  rows: readonly CrewRow[];
  context: HomeContext;
  empty: string;
}) {
  if (rows.length === 0) return <Quiet>{empty}</Quiet>;
  return (
    <ul className="home-rows">
      {rows.map((row) => (
        <WorkRow
          key={row.order.id}
          order={row.order}
          facts={[row.order.asset ?? row.order.location]}
          state={reasonState(row)}
          onOpen={
            context.openOrder && (() => context.openOrder?.(row.order.id))
          }
        />
      ))}
    </ul>
  );
}

function memberStatus({ status }: CrewMemberRow): string {
  switch (status.kind) {
    case "working":
      return t("web.home.member.working", {
        title: creditedWords(status.order.title, status.order.title_by),
        time: formatDuration(status.elapsed_ms),
      });
    case "free":
      return t("web.home.member.free");
    case "unknown":
      return t("web.home.member.unknown");
  }
}

function Members({
  members,
  context,
}: {
  members: readonly CrewMemberRow[];
  context: HomeContext;
}) {
  const { openOrder } = context;
  return (
    <ul className="home-members">
      {members.map((member) => {
        const { status, upcoming, blocked } = member;
        const summary = (
          <span className="home-member-summary">
            <span className="home-initials" aria-hidden="true">
              {initials(member.name)}
            </span>
            <strong>{member.name}</strong>
            <span data-status={status.kind}>{memberStatus(member)}</span>
            <span className="home-sub">
              {t("web.home.member.next", { count: upcoming.length })}
              {blocked.length > 0
                ? ` · ${t("web.home.member.blocked", { count: blocked.length })}`
                : ""}
            </span>
          </span>
        );
        return (
          <li key={member.person_id}>
            {status.kind === "working" || upcoming.length || blocked.length ? (
              <details>
                <summary>{summary}</summary>
                <div className="home-member-evidence">
                  {status.kind === "working" ? (
                    <ul className="home-rows">
                      <WorkRow
                        order={status.order}
                        facts={[
                          status.order.location,
                          formatDuration(status.elapsed_ms),
                        ]}
                        onOpen={openOrder && (() => openOrder(status.order.id))}
                      />
                    </ul>
                  ) : null}
                  <RowGroup
                    label={t("web.home.member.upcomingJobs")}
                    items={upcoming}
                  >
                    {(order) => (
                      <WorkRow
                        key={order.id}
                        order={order}
                        facts={[order.location ?? order.asset]}
                        onOpen={openOrder && (() => openOrder(order.id))}
                      />
                    )}
                  </RowGroup>
                  {blocked.length > 0 ? (
                    <div className="home-list">
                      <h3 className="home-group-head">
                        {t("web.home.member.blockedJobs")}{" "}
                        <span>{blocked.length}</span>
                      </h3>
                      <CrewRows
                        rows={blocked}
                        context={context}
                        empty={t("web.home.blocked.none")}
                      />
                    </div>
                  ) : null}
                </div>
              </details>
            ) : (
              summary
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The person's own job: the page's one dark card while their timer runs, else a row. */
function MyWork({
  work,
  context,
}: {
  work: Extract<CrewHomeGroup, { kind: "my_work" }>["work"];
  context: HomeContext;
}) {
  const title = t("web.home.myWork.title");
  if (work.kind === "idle")
    return (
      <HomeCard title={title} span="full">
        <Quiet>{t("web.home.myWork.idle")}</Quiet>
      </HomeCard>
    );
  const { order } = work;
  const place = order.asset ?? order.location;
  const open = context.openOrder && (() => context.openOrder?.(order.id));
  if (work.kind === "active" && work.elapsed_ms !== null)
    return (
      <HomeCard title={title} span="full" lifted>
        <div className="home-running">
          <Icon id="timer" size={16} />
          <div className="home-running-job">
            <strong>{order.title}</strong>
            <p className="home-row-facts">
              <WordsBy by={order.title_by} />
              <Tag>{codeOf(order)}</Tag>
              <span>{backlogPriorityText(order.priority)}</span>
              {place ? <span>{place}</span> : null}
            </p>
          </div>
          <p className="home-running-time">
            <span>{t("web.home.myWork.timerRunning")}</span>{" "}
            <strong>{formatDuration(work.elapsed_ms)}</strong>
          </p>
          {open ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={open}
            >
              {t("web.home.open")}
            </button>
          ) : null}
        </div>
      </HomeCard>
    );
  return (
    <HomeCard title={title} span="full">
      <ul className="home-rows">
        <WorkRow
          order={order}
          facts={[place]}
          state={
            work.kind === "next"
              ? { icon: "clock", text: t("web.home.myWork.next"), quiet: true }
              : {
                  icon: "timer",
                  text: t("web.home.myWork.stopped"),
                  quiet: true,
                }
          }
          action={{ text: t("web.home.open"), filled: false }}
          onOpen={open}
        />
      </ul>
    </HomeCard>
  );
}

/** Jobs waiting for this person to check and close, with who did them. */
function Reviews({
  rows,
  works,
  span,
  filled,
  context,
}: {
  rows: readonly CrewRow[];
  works: HomeWorks | null;
  span: CardSpan;
  /** Whether the first `Review` is the page's one filled button. */
  filled: boolean;
  context: HomeContext;
}) {
  const records = new Map(
    (recordsOf(works) ?? []).map((order) => [order.id, order]),
  );
  const people =
    works && works.list.kind !== "loading"
      ? (works.list.view?.people ?? [])
      : [];
  return (
    <HomeCard
      title={t("web.home.review.title")}
      count={rows.length}
      span={span}
    >
      {rows.length === 0 ? (
        <Quiet>{t("web.home.review.none")}</Quiet>
      ) : (
        <ul className="home-rows">
          {rows.map(({ order }, row) => {
            const record = records.get(order.id);
            return (
              <WorkRow
                key={order.id}
                order={order}
                facts={[
                  order.asset ?? order.location,
                  record?.lead_id ? namesOf([record.lead_id], people)[0] : null,
                  record?.estimated_hours == null
                    ? null
                    : hoursText(record.estimated_hours),
                ]}
                action={{
                  text: t("web.home.review.open"),
                  filled: filled && row === 0,
                }}
                onOpen={
                  context.openOrder && (() => context.openOrder?.(order.id))
                }
              />
            );
          })}
        </ul>
      )}
    </HomeCard>
  );
}

/** The person's own job, their reviews, and the crew beside what needs someone now, as `show` orders them. */
export function CrewSections({
  show,
  session,
  monitor,
  state,
  works,
  beside,
  filled,
  context,
}: {
  show: readonly CrewPart[];
  session: Session;
  monitor: Monitor;
  state: MonitorState;
  works: HomeWorks | null;
  /** The card that sits next to the reviews, and to `rows` cards in all. */
  beside: ((rows?: number) => ReactNode) | null;
  /** Whether the first `Review` is the page's one filled button. */
  filled: boolean;
  context: HomeContext;
}) {
  const view = crewHomeView({
    session,
    monitor: state,
    surface: "web",
    now: context.now,
  });
  const name = t("web.home.crew.title");
  const retry = () => void monitor.retry("crew");
  // Until the crew is read, one card stands in for every part.
  if (view.state !== "ready" && !show.includes("crew")) return null;
  if (view.state === "none") return beside?.();
  if (view.state !== "ready")
    return (
      <>
        <HomeCard title={name} span={beside ? "wide" : "full"}>
          {view.state === "loading" ? (
            <SkeletonLines label={t("web.home.loading", { name })} />
          ) : (
            <WidgetFailed
              online={context.online}
              busy={state.widgets.crew.refreshing}
              expired={view.state === "expired"}
              onRetry={retry}
            />
          )}
        </HomeCard>
        {beside?.()}
      </>
    );

  const mine = view.groups.find((group) => group.kind === "my_work");
  const crew = view.groups.find((group) => group.kind === "crew");
  const blocked = view.groups.find((group) => group.kind === "blocked");
  const waiting = view.groups.find((group) => group.kind === "attention");
  const { reviews, attention } = splitAttention(
    waiting?.rows ?? [],
    mayHere(session, "closeWorkOrders"),
  );
  const cards = (crew?.crews.length ?? 0) + (waiting ? 1 : 0);
  // The tall card beside the reviews has room for two of these under them.
  const reviewsAt = show.indexOf("reviews");
  const under = reviewsAt >= 0 && show.indexOf("crew") > reviewsAt;
  const stacked = beside && waiting && under ? Math.min(cards, 2) : 0;
  const spanOf = (at: number): CardSpan => {
    if (at < stacked) return "stacked";
    return (cards - stacked) % 2 && at === cards - 1 ? "full" : "half";
  };
  const fresh = (
    <Freshness
      asOf={view.as_of}
      stale={view.stale}
      failed={view.failure !== null}
      refreshing={state.widgets.crew.refreshing}
      timeZone={context.timeZone}
      name={name}
      onRefresh={retry}
    />
  );
  const parts: Record<CrewPart, ReactNode> = {
    my_work: mine ? <MyWork work={mine.work} context={context} /> : null,
    reviews: (
      <>
        {waiting ? (
          <Reviews
            rows={reviews}
            works={works}
            span={beside ? "wide" : "full"}
            filled={filled}
            context={context}
          />
        ) : null}
        {beside?.(stacked ? stacked + 1 : undefined)}
      </>
    ),
    crew: (
      <>
        {crew?.crews.map((each, at) => (
          <HomeCard key={each.id} title={each.name} span={spanOf(at)}>
            <Members members={each.members} context={context} />
            {fresh}
          </HomeCard>
        ))}
        {waiting ? (
          <HomeCard
            title={t("web.home.attention.title")}
            count={attention.length}
            span={spanOf(cards - 1)}
          >
            <CrewRows
              rows={attention}
              context={context}
              empty={t("web.home.attention.none")}
            />
            {fresh}
          </HomeCard>
        ) : null}
        {blocked?.crews.map((each) => (
          <HomeCard
            key={each.id}
            title={t("web.home.blocked.title", { crew: each.name })}
            count={each.rows.length}
            span="full"
          >
            <CrewRows
              rows={each.rows}
              context={context}
              empty={t("web.home.blocked.none")}
            />
            {fresh}
          </HomeCard>
        ))}
      </>
    ),
  };
  return (
    <>
      {show.map((part) => (
        <Fragment key={part}>{parts[part]}</Fragment>
      ))}
    </>
  );
}

/** What a work order says for itself, before anything read about its time. */
function JobFacts({ order, timeZone }: { order: WorkOrder; timeZone: string }) {
  return (
    <>
      <p className="home-row-facts">
        <WordsBy by={order.title_by} />
        <StatusPill status={order.status} />
        <OrderApproval order={order} />
        {order.estimated_hours === null ? null : (
          <span>{hoursText(order.estimated_hours)}</span>
        )}
      </p>
      {order.description ? <p>{order.description}</p> : null}
      <ProblemRaisedByLine order={order} timeZone={timeZone} />
    </>
  );
}

function OpenJob({ onOpen }: { onOpen: (() => void) | undefined }) {
  if (!onOpen) return null;
  return (
    <button
      type="button"
      className="hum-btn hum-btn--secondary"
      onClick={onOpen}
    >
      {t("web.home.job.open")}
    </button>
  );
}

function JobDetail({
  order,
  timeZone,
  detail,
  online,
  categories,
  filled,
  onPress,
  onRetry,
  onOpen,
}: {
  order: WorkOrder;
  timeZone: string;
  detail: HomeJobDetail;
  online: boolean;
  categories: readonly TimeCategory[];
  filled: boolean;
  onPress: (press: TimerPress) => Promise<boolean>;
  onRetry: () => void;
  onOpen: (() => void) | undefined;
}) {
  const [category, setCategory] = useState(categories[0]?.key ?? "");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const chosen = categories.some(({ key }) => key === category)
    ? category
    : (categories[0]?.key ?? "");
  const press = async (next: TimerPress) => {
    setBusy(true);
    setFailed(!(await onPress(next)));
    setBusy(false);
  };
  return (
    <>
      <JobFacts order={order} timeZone={timeZone} />
      {detail.state === "loading" ? (
        <SkeletonLines
          label={t("web.home.loading", {
            name: creditedWords(order.title, order.title_by),
          })}
          rows={2}
        />
      ) : detail.state === "failed" ? (
        <WidgetFailed online={online} busy={false} onRetry={onRetry} />
      ) : (
        <>
          {detail.hold ? (
            <p className="home-row-note">
              <Icon id="hold" size={14} />
              {[detail.hold.reason, detail.hold.note, detail.hold.duration]
                .filter(Boolean)
                .join(" · ")}
            </p>
          ) : null}
          <p className="home-sub">{detail.time.workedText}</p>
          <div className="home-actions">
            {detail.time.myTimer.canStart ? (
              <button
                type="button"
                className={buttonClass(filled)}
                disabled={!online || busy}
                aria-busy={busy || undefined}
                onClick={() => void press({ kind: "start" })}
              >
                <Icon id="play" size={14} />
                {t("web.home.timer.start")}
              </button>
            ) : null}
            {detail.time.myTimer.canStop && chosen ? (
              <>
                {categories.length > 1 ? (
                  <label className="home-inline">
                    <span>{t("web.home.timer.category")}</span>
                    <Select
                      className="hum-input"
                      value={chosen}
                      onChange={(event) => setCategory(event.target.value)}
                    >
                      {categories.map(({ key, name }) => (
                        <option key={key} value={key}>
                          {name}
                        </option>
                      ))}
                    </Select>
                  </label>
                ) : null}
                <button
                  type="button"
                  className={buttonClass(filled)}
                  disabled={!online || busy}
                  aria-busy={busy || undefined}
                  onClick={() => void press({ kind: "stop", category: chosen })}
                >
                  <Icon id="pause-bars" size={14} />
                  {t("web.home.timer.stop")}
                </button>
              </>
            ) : null}
          </div>
          {failed ? (
            <p className="home-problem" role="alert">
              {t("web.home.timer.failed")}
            </p>
          ) : null}
        </>
      )}
      <OpenJob onOpen={onOpen} />
    </>
  );
}

/** A technician's shift beside the job they are looking at, held jobs and their reasons included. */
export function ShiftSections({
  session,
  personId,
  works,
  holdReasons,
  categories,
  visit,
  filled,
  context,
}: {
  session: Session;
  personId: string;
  works: HomeWorks | null;
  holdReasons: readonly HoldReason[];
  categories: readonly TimeCategory[];
  visit: HomeVisit;
  /** Whether the timer is the page's one filled button. */
  filled: boolean;
  context: HomeContext;
}) {
  const [chosen, setChosen] = useState(visit.job);
  const { panel, press } = useDetails();
  const input: HomeJobsInput | null = works && {
    session,
    personId,
    works,
    chosen,
    holdReasons,
    now: context.now,
  };
  const latest = useRef({ input, works, online: context.online });
  latest.current = { input, works, online: context.online };
  const timer = useRef(
    createJobTimer({
      read: () => {
        const { input: now, works: held, online } = latest.current;
        if (!now || !held) throw new Error("no work orders to time");
        return { ...now, works: held, online };
      },
    }),
  );
  const jobs = input ? homeJobsOf(input) : null;
  const selected = jobs?.state === "ready" ? jobs.selected : null;
  const id = selected?.order.id;
  const unread = id !== undefined && !works?.details[id];
  const load = works?.loadDetail;
  useEffect(() => {
    if (id && unread) load?.(id);
  }, [id, unread, load]);
  useLostAccess(jobs?.state === "lost");

  const name = t("web.home.shift.title");
  if (!works || !jobs || jobs.state === "hidden" || jobs.state === "lost")
    return null;
  if (jobs.state !== "ready")
    return (
      <HomeCard title={name} span="full">
        {jobs.state === "loading" ? (
          <SkeletonLines label={t("web.home.loading", { name })} />
        ) : (
          <WidgetFailed
            online={context.online}
            busy={false}
            onRetry={works.reload}
          />
        )}
      </HomeCard>
    );
  const lists = [
    ["active", t("web.home.shift.active"), jobs.active],
    ["to_do", t("web.home.shift.toDo"), jobs.to_do],
    ["on_hold", t("web.home.shift.onHold"), jobs.on_hold],
  ] as const;
  const { openOrder } = context;
  return (
    <>
      <HomeCard
        title={name}
        count={jobs.active.length + jobs.to_do.length + jobs.on_hold.length}
        span="half"
      >
        {selected ? (
          lists.map(([key, label, orders]) => (
            <RowGroup key={key} label={label} items={orders}>
              {(order) => (
                <WorkRow
                  key={order.id}
                  order={order}
                  selected={order.id === id}
                  facts={[order.scheduled_start_time]}
                  onOpen={() => {
                    press();
                    visit.job = order.id;
                    setChosen(order.id);
                  }}
                />
              )}
            </RowGroup>
          ))
        ) : (
          <Quiet>{t("web.home.shift.none")}</Quiet>
        )}
        <Freshness
          asOf={jobs.as_of}
          stale={false}
          failed={jobs.failure !== null}
          refreshing={false}
          timeZone={context.timeZone}
          name={name}
          onRefresh={works.reload}
        />
      </HomeCard>
      {selected ? (
        <HomeDetails panel={panel}>
          <HomeCard
            key={selected.order.id}
            title={selected.order.title}
            span="half"
            lifted={
              selected.detail.state === "ready" &&
              selected.detail.time.myTimer.running
            }
          >
            <JobDetail
              timeZone={context.timeZone}
              order={selected.order}
              detail={selected.detail}
              online={context.online}
              categories={categories}
              filled={filled}
              onPress={async (press) =>
                (await timer.current(selected.order.id, press)).ok
              }
              onRetry={() => works.loadDetail(selected.order.id)}
              onOpen={openOrder && (() => openOrder(selected.order.id))}
            />
          </HomeCard>
        </HomeDetails>
      ) : null}
    </>
  );
}

/** A guest's Home is the work assigned to them, beside the job they are looking at. */
export function GuestWork({
  personId,
  works,
  visit,
  context,
}: {
  personId: string;
  works: HomeWorks | null;
  visit: Pick<HomeVisit, "job">;
  context: HomeContext;
}) {
  const [chosen, setChosen] = useState(visit.job);
  const { panel, press } = useDetails();
  const name = t("web.home.guest.title");
  if (!works) return null;
  const { list } = works;
  const view = list.kind === "loading" ? null : list.view;
  const today =
    view &&
    todayLists(view.work_orders, {
      personId,
      guest: true,
      crews: view.crews,
      shifts: view.shifts,
      now: context.now,
      timeZone: context.timeZone,
      worked: new Set(),
      completions: new Map(),
    });
  const lists = today
    ? ([
        ["active", t("web.home.shift.active"), today.active],
        ["up_next", t("web.home.shift.toDo"), today.up_next],
        ["carried_over", t("web.home.shift.onHold"), today.carried_over],
        ["done", workOrderStatusLabels.complete, today.done],
      ] as const)
    : [];
  const orders = lists.flatMap(([, , group]) => group);
  const selected = orders.find(({ id }) => id === chosen) ?? orders[0];
  const { openOrder } = context;
  return (
    <>
      <HomeCard
        title={name}
        count={today ? orders.length : undefined}
        span={selected ? "half" : "full"}
      >
        {!today ? (
          list.kind === "loading" ? (
            <SkeletonLines label={t("web.home.loading", { name })} />
          ) : (
            <WidgetFailed
              online={context.online}
              busy={false}
              onRetry={works.reload}
            />
          )
        ) : selected ? (
          lists.map(([key, label, group]) => (
            <RowGroup key={key} label={label} items={group}>
              {(order) => (
                <WorkRow
                  key={order.id}
                  order={order}
                  selected={order.id === selected.id}
                  facts={[order.scheduled_start_time]}
                  onOpen={() => {
                    press();
                    visit.job = order.id;
                    setChosen(order.id);
                  }}
                />
              )}
            </RowGroup>
          ))
        ) : (
          <Quiet>{t("web.home.guest.none")}</Quiet>
        )}
      </HomeCard>
      {selected ? (
        <HomeDetails panel={panel}>
          <HomeCard key={selected.id} title={selected.title} span="half">
            <JobFacts order={selected} timeZone={context.timeZone} />
            <OpenJob onOpen={openOrder && (() => openOrder(selected.id))} />
          </HomeCard>
        </HomeDetails>
      ) : null}
    </>
  );
}

/** Whether the site's open work takes Home's filters. */
export function FollowFilters({
  monitor,
  follows,
}: {
  monitor: Monitor;
  follows: boolean;
}) {
  return (
    <Checkbox
      isSelected={follows}
      onChange={(follow) => monitor.follow("assigned_work", follow)}
    >
      {t("web.home.filters.follow")}
    </Checkbox>
  );
}

/** The approval on a row whose group already names its status. */
function approvalState(order: MonitorOrder): RowState | null {
  const mark = approvalMark(order);
  // A decision that stops nothing leaves the row to what still needs doing.
  if (mark?.decision && mark.tone === "quiet") return null;
  return (
    mark && {
      text: mark.text,
      icon: mark.decision ? `status-${mark.decision}` : "approval",
      quiet: mark.tone === "quiet",
    }
  );
}

/** Orders by status. Groups and rows keep the order they were read in. */
function byStatus(orders: readonly MonitorOrder[]) {
  const groups = new Map<MonitorOrder["status"], MonitorOrder[]>();
  for (const order of orders)
    groups.set(order.status, [...(groups.get(order.status) ?? []), order]);
  return [...groups];
}

/** The site's open work, read-only, beside the work order they are looking at. */
export function SiteWork({
  monitor,
  state,
  visit,
  context,
}: {
  monitor: Monitor;
  state: MonitorState;
  visit: Pick<HomeVisit, "job">;
  context: HomeContext;
}) {
  const [chosen, setChosen] = useState(visit.job);
  const { panel, press } = useDetails();
  const name = t("web.home.siteWork.title");
  const slot = state.widgets.assigned_work;
  const orders = slot.value?.data.orders ?? [];
  const selected = orders.find(({ id }) => id === chosen) ?? orders[0];
  const { openOrder } = context;
  return (
    <>
      <HomeCard
        title={name}
        count={slot.value?.data.orders.length}
        span={selected ? "half" : "full"}
        actions={
          <FollowFilters
            monitor={monitor}
            follows={state.following.assigned_work.follows}
          />
        }
      >
        <SlotBody
          slot={slot}
          name={name}
          context={context}
          onRefresh={() => void monitor.retry("assigned_work")}
        >
          {() =>
            selected ? (
              byStatus(orders).map(([status, group]) => (
                <RowGroup
                  key={status}
                  label={workOrderStatusLabels[status]}
                  items={group}
                >
                  {(order) => (
                    <WorkRow
                      key={order.id}
                      order={order}
                      selected={order.id === selected.id}
                      facts={[
                        order.scheduled_day && dayLabel(order.scheduled_day),
                      ]}
                      state={approvalState(order)}
                      onOpen={() => {
                        press();
                        visit.job = order.id;
                        setChosen(order.id);
                      }}
                    />
                  )}
                </RowGroup>
              ))
            ) : (
              <Quiet>{t("web.home.siteWork.none")}</Quiet>
            )
          }
        </SlotBody>
      </HomeCard>
      {selected ? (
        <HomeDetails panel={panel}>
          <HomeCard key={selected.id} title={selected.title} span="half">
            <p className="home-row-facts">
              <Tag>{codeOf(selected)}</Tag>
              <span>{backlogPriorityText(selected.priority)}</span>
              <StatusPill status={selected.status} />
              <OrderApproval order={selected} />
              {selected.scheduled_day ? (
                <span>{dayLabel(selected.scheduled_day)}</span>
              ) : null}
            </p>
            <OpenJob onOpen={openOrder && (() => openOrder(selected.id))} />
          </HomeCard>
        </HomeDetails>
      ) : null}
    </>
  );
}
