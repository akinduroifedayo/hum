import { t } from "@hum/i18n/web";
import {
  type CrewHomeGroup,
  type CrewMemberRow,
  type CrewReason,
  type CrewRow,
  crewHomeView,
  dayLabel,
  type HoldReason,
  hoursText,
  type Monitor,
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
import {
  createJobTimer,
  type HomeJobDetail,
  type HomeJobsInput,
  homeJobsOf,
  type TimerPress,
} from "../home-jobs.ts";
import { Icon } from "../shell/Icon.tsx";
import { SkeletonLines } from "../shell/States.tsx";
import { formatDuration } from "../work-order-hold-model.ts";
import type { WorkOrders } from "../work-orders/useWorkOrders.ts";
import {
  type CardSpan,
  Freshness,
  HomeCard,
  type HomeContext,
  JobRow,
  LinkButton,
  Quiet,
  WidgetFailed,
} from "./HomeParts.tsx";
import { useLostAccess } from "./home-access.ts";
import {
  type CrewPart,
  type HomeLift,
  homeLift,
  splitAttention,
} from "./home-model.ts";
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

const reasonNote = (row: CrewRow) =>
  row.reasons.length > 0
    ? {
        icon: "warning" as const,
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
        <JobRow
          key={row.order.id}
          order={row.order}
          facts={[row.order.asset ?? row.order.location]}
          note={reasonNote(row)}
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
        title: status.order.title,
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
                      <JobRow
                        order={status.order}
                        facts={[
                          status.order.location,
                          formatDuration(status.elapsed_ms),
                        ]}
                        onOpen={openOrder && (() => openOrder(status.order.id))}
                      />
                    </ul>
                  ) : null}
                  {upcoming.length > 0 ? (
                    <div className="home-list">
                      <h3>{t("web.home.member.upcomingJobs")}</h3>
                      <ul className="home-rows">
                        {upcoming.map((order) => (
                          <JobRow
                            key={order.id}
                            order={order}
                            facts={[order.location ?? order.asset]}
                            onOpen={openOrder && (() => openOrder(order.id))}
                          />
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {blocked.length > 0 ? (
                    <div className="home-list">
                      <h3>{t("web.home.member.blockedJobs")}</h3>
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

function MyWork({
  work,
  lifted,
  context,
}: {
  work: Extract<CrewHomeGroup, { kind: "my_work" }>["work"];
  lifted: boolean;
  context: HomeContext;
}) {
  return (
    <HomeCard title={t("web.home.myWork.title")} span="full" lifted={lifted}>
      {work.kind === "idle" ? (
        <Quiet>{t("web.home.myWork.idle")}</Quiet>
      ) : (
        <ul className="home-rows">
          <JobRow
            order={work.order}
            facts={[work.order.asset ?? work.order.location]}
            note={{
              icon: work.kind === "active" ? "timer" : "clock",
              text:
                work.kind === "next"
                  ? t("web.home.myWork.next")
                  : work.elapsed_ms === null
                    ? t("web.home.myWork.stopped")
                    : t("web.home.myWork.running", {
                        time: formatDuration(work.elapsed_ms),
                      }),
            }}
            action={t("web.home.open")}
            onOpen={
              context.openOrder && (() => context.openOrder?.(work.order.id))
            }
          />
        </ul>
      )}
    </HomeCard>
  );
}

/** Jobs waiting for this person to check and close, with who did them. */
function Reviews({
  rows,
  works,
  lifted,
  span,
  context,
}: {
  rows: readonly CrewRow[];
  works: HomeWorks | null;
  lifted: boolean;
  span: CardSpan;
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
      lifted={lifted}
    >
      {rows.length === 0 ? (
        <Quiet>{t("web.home.review.none")}</Quiet>
      ) : (
        <ul className="home-rows">
          {rows.map(({ order }) => {
            const record = records.get(order.id);
            return (
              <JobRow
                key={order.id}
                order={order}
                facts={[
                  order.asset ?? order.location,
                  record?.lead_id ? namesOf([record.lead_id], people)[0] : null,
                  record?.estimated_hours == null
                    ? null
                    : hoursText(record.estimated_hours),
                ]}
                action={t("web.home.review.open")}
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
  context,
}: {
  show: readonly CrewPart[];
  session: Session;
  monitor: Monitor;
  state: MonitorState;
  works: HomeWorks | null;
  /** The card that sits next to the reviews. */
  beside: ReactNode;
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
  if (view.state === "none") return beside;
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
        {beside}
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
  const lift: HomeLift = homeLift({
    running: mine?.work.kind === "active",
    reviews: reviews.length,
    site: [],
  });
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
    my_work: mine ? (
      <MyWork work={mine.work} lifted={lift === "job"} context={context} />
    ) : null,
    reviews: (
      <>
        {waiting ? (
          <Reviews
            rows={reviews}
            works={works}
            lifted={lift === "review"}
            span={beside ? "wide" : "full"}
            context={context}
          />
        ) : null}
        {beside}
      </>
    ),
    crew: (
      <>
        {crew?.crews.map((each) => (
          <HomeCard key={each.id} title={each.name} span="half">
            <Members members={each.members} context={context} />
            {fresh}
          </HomeCard>
        ))}
        {waiting ? (
          <HomeCard
            title={t("web.home.attention.title")}
            count={attention.length}
            span={crew ? "half" : "full"}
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

function JobDetail({
  order,
  detail,
  online,
  categories,
  onPress,
  onRetry,
  onOpen,
}: {
  order: WorkOrder;
  detail: HomeJobDetail;
  online: boolean;
  categories: readonly TimeCategory[];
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
      <p className="home-row-facts">
        <span>{workOrderStatusLabels[order.status]}</span>
        {order.estimated_hours === null ? null : (
          <span>{hoursText(order.estimated_hours)}</span>
        )}
      </p>
      {order.description ? <p>{order.description}</p> : null}
      {detail.state === "loading" ? (
        <SkeletonLines
          label={t("web.home.loading", { name: order.title })}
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
                className="hum-btn"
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
                    <select
                      className="hum-input"
                      value={chosen}
                      onChange={(event) => setCategory(event.target.value)}
                    >
                      {categories.map(({ key, name }) => (
                        <option key={key} value={key}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <button
                  type="button"
                  className="hum-btn"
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
      {onOpen ? (
        <LinkButton onClick={onOpen}>{t("web.home.job.open")}</LinkButton>
      ) : null}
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
  context,
}: {
  session: Session;
  personId: string;
  works: HomeWorks | null;
  holdReasons: readonly HoldReason[];
  categories: readonly TimeCategory[];
  visit: HomeVisit;
  context: HomeContext;
}) {
  const [chosen, setChosen] = useState(visit.job);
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
          lists.map(([key, label, orders]) =>
            orders.length > 0 ? (
              <div key={key} className="home-list">
                <h3>{label}</h3>
                <ul className="home-rows">
                  {orders.map((order) => (
                    <JobRow
                      key={order.id}
                      order={order}
                      selected={order.id === id}
                      facts={[order.scheduled_start_time]}
                      onOpen={() => {
                        visit.job = order.id;
                        setChosen(order.id);
                      }}
                    />
                  ))}
                </ul>
              </div>
            ) : null,
          )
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
        <HomeCard
          key={selected.order.id}
          title={selected.order.title}
          span="half"
          lifted={selected.order.status === "in_progress"}
        >
          <JobDetail
            order={selected.order}
            detail={selected.detail}
            online={context.online}
            categories={categories}
            onPress={async (press) =>
              (await timer.current(selected.order.id, press)).ok
            }
            onRetry={() => works.loadDetail(selected.order.id)}
            onOpen={openOrder && (() => openOrder(selected.order.id))}
          />
        </HomeCard>
      ) : null}
    </>
  );
}

/** A guest's Home is the work assigned to them and nothing else at the site. */
export function GuestWork({
  personId,
  works,
  context,
}: {
  personId: string;
  works: HomeWorks | null;
  context: HomeContext;
}) {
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
  const orders = today
    ? [...today.active, ...today.up_next, ...today.carried_over, ...today.done]
    : [];
  return (
    <HomeCard
      title={name}
      count={today ? orders.length : undefined}
      span="full"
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
      ) : orders.length === 0 ? (
        <Quiet>{t("web.home.guest.none")}</Quiet>
      ) : (
        <ul className="home-rows">
          {orders.map((order) => (
            <JobRow
              key={order.id}
              order={order}
              facts={[workOrderStatusLabels[order.status]]}
              onOpen={
                context.openOrder && (() => context.openOrder?.(order.id))
              }
            />
          ))}
        </ul>
      )}
    </HomeCard>
  );
}
