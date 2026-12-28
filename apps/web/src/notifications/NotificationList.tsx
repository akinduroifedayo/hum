import {
  type NotificationActor,
  type NotificationFilter,
  notificationFilters,
  notificationSettingsCopy,
} from "@hum/session";
import { iconSize } from "@hum/tokens";
import {
  type KeyboardEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import type { NotificationView } from "../notifications-api.ts";
import { notificationsCopy as words } from "../notifications-copy.ts";
import {
  badgeText,
  groupByDay,
  itemOpen,
  kindIcon,
  metaWho,
  type ProgramSentence,
  programMention,
  rowText,
  upgradeOrderOpen,
  type WaitingView,
  waitingRows,
  whatText,
  whenText,
} from "../notifications-model.ts";
import { ProgramName } from "../people/ProgramBadge.tsx";
import { WordsBy } from "../people/WordsBy.tsx";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { EmptyView, LoadFailed, TryAgain } from "../shell/States.tsx";
import { copy, type IconId } from "../shell-model.ts";
import { statesCopy } from "../states-copy.ts";
import { workOrdersCopy } from "../work-orders-copy.ts";
import type { Notifications } from "./useNotifications.ts";
import {
  type DetailCount,
  focusOutsideSummary,
  type OrdersProps,
  useUpgradeOrders,
} from "./useUpgradeOrders.ts";

/** A program by its badge and name (#1473); anyone else by `text`. */
function Who({
  actor,
  text,
}: {
  actor: NotificationActor | null;
  text: string;
}) {
  return actor?.program ? <ProgramName {...actor.program} /> : text;
}

/** Words around a program, with a code such as `WO-1042` kept on one line. */
function Words({ text }: { text: string }) {
  return text.split(/(\S*-\d\S*)/).map((part, at) =>
    at % 2 ? (
      <span key={at} className="notif-code">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/** What happened; a program's mention names it by its badge inside the sentence. */
function What({
  mention,
  text,
}: {
  mention: ProgramSentence | null;
  text: string;
}) {
  return (
    <span className="notif-what">
      {mention ? (
        <>
          <Words text={mention.before} />
          <ProgramName {...mention.program} />
          <Words text={mention.after} />
        </>
      ) : (
        text
      )}
    </span>
  );
}

/** Who · when, with the site clock in mono. */
function Meta({
  actor,
  who,
  when,
}: {
  actor: NotificationActor | null;
  who: string | null;
  when: { text: string; clock: boolean };
}) {
  const time = when.clock ? (
    <span className="notif-clock">{when.text}</span>
  ) : (
    when.text
  );
  return (
    <span className="notif-meta">
      {who ? (
        <>
          <span>
            <Who actor={actor} text={who} />
          </span>
          <span className="notif-divider">{" · "}</span>
          <span>{time}</span>
        </>
      ) : (
        time
      )}
    </span>
  );
}

function moveInFeed(event: KeyboardEvent<HTMLButtonElement>) {
  const { key, currentTarget } = event;
  if (
    event.defaultPrevented ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    event.shiftKey ||
    // i18n-ignore: KeyboardEvent.key values
    !["ArrowDown", "ArrowUp", "Home", "End"].includes(key)
  )
    return;
  const list = currentTarget.closest(".notif-list");
  if (!list) return;
  const items = [
    ...list.querySelectorAll<HTMLButtonElement>(
      ".notif-waiting-row,.notif-row-main,.notif-updates,.notif-item-open",
    ),
  ].filter((item) => !item.closest("details:not([open])"));
  const index = items.indexOf(currentTarget);
  if (index < 0) return;
  event.preventDefault();
  const next =
    key === "Home"
      ? 0
      : key === "End"
        ? items.length - 1
        : index + (key === "ArrowDown" ? 1 : -1);
  items[next]?.focus();
}

/** Mounted only while disclosed. */
function UpgradeOrders({
  id,
  row,
  onOpen,
  ...options
}: OrdersProps & {
  id: string;
  row: NotificationView;
  onOpen: (row: NotificationView) => void;
}) {
  const { page, status, list, height, more } = useUpgradeOrders(row, options);
  const loading = options.online && status === "loading";
  return (
    <>
      <ul
        id={id}
        ref={list}
        tabIndex={-1}
        className="notif-items notif-orders"
        aria-busy={loading}
        style={height ? { minHeight: height } : undefined}
      >
        {page?.orders.map((order) => (
          <li key={order.id} className="notif-item">
            <button
              type="button"
              className="notif-item-open"
              data-order={order.id}
              onKeyDown={moveInFeed}
              onClick={() => onOpen(upgradeOrderOpen(row, order))}
            >
              {order.code ? (
                <span className="hum-tag-id notif-tag">{order.code}</span>
              ) : null}
              <span className="notif-order-title">
                {order.title} <WordsBy by={order.title_by} />
              </span>
            </button>
          </li>
        ))}
        {!options.online && !page ? (
          <li className="notif-item">
            <LoadFailed
              offline
              title={workOrdersCopy.loadFailedTitle}
              body={statesCopy.connectWorkOrders}
            />
          </li>
        ) : options.online && status === "failed" ? (
          <li className="notif-item notif-order-error">
            <span role="alert">{words.ordersFailed}</span>
            <TryAgain onClick={more} />
          </li>
        ) : loading ? (
          <li className="notif-item">
            <span tabIndex={-1} role="status">
              {words.loadingOlder}
            </span>
          </li>
        ) : page?.next && options.online ? (
          <li className="notif-item">
            <button type="button" className="notif-text-btn" onClick={more}>
              {words.moreOrders}
            </button>
          </li>
        ) : null}
      </ul>
      <span className="sr-only" role="status" aria-atomic="true">
        {status === "ready" && page
          ? words.upgradeOrders(page.orders.length)
          : ""}
      </span>
    </>
  );
}

export function Row({
  row,
  upgradeOrders,
  returnOrder,
  online = true,
  check,
  refresh,
  now,
  timeZone,
  onOpen,
}: {
  row: NotificationView;
  returnOrder?: string;
  upgradeOrders: Notifications["upgradeOrders"];
  online: boolean;
  check: string;
  refresh: () => void;
  now: Date;
  timeZone: string;
  onOpen: (row: NotificationView) => void;
}) {
  const [requested, setRequested] = useState(Boolean(returnOrder));
  const [detail, report] = useState<DetailCount | null>(null);
  const updatesId = useId();
  const feedCount =
    row.kind === "approval_upgrade_summary" ? row.what.params.count : null;
  // Refresh can return the same summary as a new object. Leave it closed
  // until the feed count changes or the person explicitly retries.
  const expanded = requested && detail?.refusedCount !== feedCount;
  const count = detail && detail.feed === row.what ? detail.count : feedCount;
  const toggle = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!count) return;
    const control = toggle.current;
    return () => focusOutsideSummary(control);
  }, [!!count]);
  if (count === 0) return null;
  const text = rowText(row, now, timeZone);
  if (count) text.what = whatText({ ...row.what, params: { count } });
  return (
    <li
      className={`notif-row${row.unread ? " is-unread" : ""}${count ? " notif-upgrade" : ""}`}
    >
      <button
        type="button"
        className="notif-row-main"
        onKeyDown={moveInFeed}
        data-notification-id={row.id}
        onClick={() => onOpen(row)}
      >
        <span className="notif-kind">
          <Icon id={text.icon} size={iconSize.small} />
        </span>
        <span className="notif-body">
          <span className="notif-head">
            {text.code ? (
              <span className="hum-tag-id notif-tag">{text.code}</span>
            ) : null}
            <span className="notif-title">{text.title}</span>
          </span>
          <WordsBy by={text.by} />
          {text.grouped ? null : (
            <What mention={text.mention} text={text.what} />
          )}
          <Meta actor={row.actor} who={text.who} when={text.when} />
        </span>
        <span className="notif-trail">
          {row.unread ? (
            <span className="notif-dot">
              <span className="sr-only">{words.unread}</span>
            </span>
          ) : null}
        </span>
      </button>
      {text.grouped || (count && row.site_id && upgradeOrders) ? (
        <>
          <button
            type="button"
            className="notif-updates"
            ref={toggle}
            onKeyDown={moveInFeed}
            aria-expanded={expanded}
            aria-controls={expanded ? updatesId : undefined}
            onClick={() => {
              if (detail?.refusedCount !== undefined) report(null);
              setRequested(!expanded);
            }}
          >
            {count ? words.upgradeOrders(count) : text.what}
            <Icon id="chevron-down" size={iconSize.compact} />
          </button>
          {expanded && feedCount && row.site_id && upgradeOrders ? (
            <UpgradeOrders
              id={updatesId}
              site={row.site_id}
              row={row}
              count={feedCount}
              check={check}
              online={online}
              report={report}
              returnOrder={returnOrder}
              load={upgradeOrders}
              refresh={refresh}
              onOpen={onOpen}
            />
          ) : expanded ? (
            <ul id={updatesId} className="notif-items">
              {row.items.map((item, i) => {
                const when = whenText(item.at, now, timeZone);
                const mention = programMention(row, item);
                const who = mention ? null : metaWho(item);
                const parts = (
                  <>
                    <span className="notif-kind">
                      <Icon
                        id={kindIcon(item.what.kind, item.what.params)}
                        size={iconSize.compact}
                      />
                    </span>
                    <span className="notif-item-text">
                      <What mention={mention} text={whatText(item.what)} />
                      {who ? (
                        <span className="notif-meta">
                          <Who actor={item.actor} text={who} />
                        </span>
                      ) : null}
                    </span>
                    <span
                      className={`notif-meta${when.clock ? " notif-clock" : ""}`}
                    >
                      {when.text}
                    </span>
                  </>
                );
                // A mention opens on its own comment (#706, Notifications rule 6).
                const opens = itemOpen(row, item);
                return (
                  <li key={i} className="notif-item">
                    {opens ? (
                      <button
                        type="button"
                        className="notif-item-open"
                        onKeyDown={moveInFeed}
                        onClick={() => onOpen(opens)}
                      >
                        {parts}
                      </button>
                    ) : (
                      parts
                    )}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </>
      ) : null}
    </li>
  );
}

const WAITING_ICONS: Record<WaitingView["key"], IconId> = {
  approvals: "approval",
  requests: "status-requested",
  conflicts: "alert",
};

function Waiting({
  rows,
  onOpen,
}: {
  rows: WaitingView[];
  onOpen: (key: WaitingView["key"]) => void;
}) {
  const headingId = useId();
  return (
    <section className="notif-section" aria-labelledby={headingId}>
      <h3 id={headingId} className="notif-group">
        {words.waiting}
      </h3>
      <ul className="notif-waiting">
        {rows.map((row) => (
          <li key={row.key}>
            <button
              type="button"
              className="notif-waiting-row"
              onKeyDown={moveInFeed}
              onClick={() => onOpen(row.key)}
            >
              <span className="notif-waiting-icon">
                {/* The kit's `requested` flag (board 409-01) and the sidebar's
                    `alert`, 20px in neutral ink; only the count is coloured. */}
                <Icon id={WAITING_ICONS[row.key]} size={iconSize.prominent} />
              </span>
              <span className="notif-body">
                <span className="notif-waiting-label">{row.label}</span>
                <span className="notif-meta">{row.sub}</span>
              </span>
              {row.count > 0 ? (
                <span
                  className={`notif-count${row.tone === "redline" ? " is-redline" : ""}`}
                >
                  {row.count}
                </span>
              ) : null}
              <Icon id="chevron-right" size={iconSize.small} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Skeleton() {
  return (
    <ul className="notif-skeleton" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <li key={i} className="notif-skeleton-row">
          <span className="hum-skeleton notif-skeleton-icon" />
          <span className="notif-skeleton-lines">
            <span className="hum-skeleton" style={{ width: "70%" }} />
            <span className="hum-skeleton" style={{ width: "45%" }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * `Couldn't load notifications`, with no skeletons behind it. Online:
 * `Hum couldn't reach the list.` + `Try again`. Offline: `Connect to Hum…`,
 * no Try again, and it reloads on reconnect.
 */
export function LoadError({
  online,
  onRetry,
}: {
  online: boolean;
  onRetry: () => void;
}) {
  return (
    <LoadFailed
      title={words.loadFailedTitle}
      body={online ? words.loadFailedBody : words.loadOfflineBody}
      offline={!online}
      onRetry={onRetry}
    />
  );
}

/**
 * The inbox the panel and the page both show: filters, Waiting for you, then
 * the feed grouped Today / Earlier.
 */
export function NotificationList({
  notifications: n,
  fullPage = false,
  timeZone,
  onOpenRow,
  onOpenWaiting,
  onOpenSettings,
}: {
  notifications: Notifications;
  fullPage?: boolean;
  timeZone: string;
  onOpenRow: (row: NotificationView) => void;
  onOpenWaiting: (key: WaitingView["key"]) => void;
  onOpenSettings?: () => void;
}) {
  const { feed } = n;
  const ids = useId();
  const all = useRef<HTMLButtonElement>(null);
  const now = new Date();
  if (feed.load === "failed")
    return <LoadError online={n.online} onRetry={n.retry} />;
  const unread = badgeText(n.unread);
  const label = (filter: NotificationFilter) =>
    filter === "unread" && unread
      ? words.unreadCount(unread)
      : words.filters[filter];
  const waiting = waitingRows(n.waiting, copy.conflictInbox, now);
  const groups = groupByDay(feed.rows, now, timeZone);
  const queues =
    waiting.length > 0 ? (
      <Waiting rows={waiting} onOpen={onOpenWaiting} />
    ) : null;
  return (
    <div className="notif-list">
      {fullPage ? queues : null}
      <div className="notif-feed">
        <SegmentedControl
          className="notif-filters"
          aria-label={words.filterLabel}
          selectedKeys={[feed.filter]}
          onSelectionChange={onChoice<NotificationFilter>(n.setFilter)}
        >
          {notificationFilters.map((filter) => (
            <SegmentedControlItem
              key={filter}
              id={filter}
              ref={filter === "all" ? all : undefined}
            >
              {label(filter)}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
        {feed.load === "loading" ? (
          <div
            className="notif-loading"
            role="status"
            aria-busy="true"
            aria-label={words.loading}
          >
            {n.skeleton ? <Skeleton /> : null}
          </div>
        ) : (
          <>
            {fullPage ? null : queues}
            {groups.length === 0 &&
            feed.filter !== "all" &&
            feed.next === null ? (
              <EmptyView
                art={{ icon: feed.filter === "mentions" ? "at" : "bell" }}
                title={
                  feed.filter === "mentions"
                    ? words.emptyMentions
                    : words.noUnread
                }
                actions={
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={() => {
                      n.setFilter("all");
                      all.current?.focus();
                    }}
                  >
                    {words.showAll}
                  </button>
                }
              />
            ) : groups.length === 0 && feed.next === null ? (
              <EmptyView
                art={{ icon: "bell" }}
                title={words.emptyTitle}
                body={`${words.emptyBody} ${words.emptyWaiting}`}
                actions={
                  onOpenSettings ? (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      onClick={onOpenSettings}
                    >
                      {notificationSettingsCopy.choose}
                    </button>
                  ) : undefined
                }
              />
            ) : (
              groups.map((group) => (
                <section
                  key={group.key}
                  className="notif-section"
                  aria-labelledby={`${ids}-${group.key}`}
                >
                  <details className="notif-day" open>
                    <summary id={`${ids}-${group.key}`} className="notif-group">
                      {group.label}
                      <span className="row-quantity">{group.rows.length}</span>
                      <Icon id="chevron-down" size={15} />
                    </summary>
                    <ul className="notif-rows">
                      {group.rows.map((row) => (
                        <Row
                          key={
                            row.kind === "approval_upgrade_summary"
                              ? `${row.site_id}:${row.id}:${n.roles}`
                              : row.id
                          }
                          returnOrder={
                            row.kind === "approval_upgrade_summary" &&
                            n.upgradeReturn?.notificationId === row.id
                              ? n.upgradeReturn.orderId
                              : undefined
                          }
                          upgradeOrders={n.upgradeOrders}
                          online={n.online}
                          check={n.ordersCheck}
                          refresh={n.refreshAutomatically}
                          row={row}
                          now={now}
                          timeZone={timeZone}
                          onOpen={onOpenRow}
                        />
                      ))}
                    </ul>
                  </details>
                </section>
              ))
            )}
            {feed.next !== null ? (
              feed.more === "failed" ? (
                <div className="notif-more" role="alert">
                  <p>{words.olderFailed}</p>
                  <TryAgain onClick={n.loadMore} />
                </div>
              ) : (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary notif-more"
                  aria-busy={feed.more === "loading" ? true : undefined}
                  disabled={feed.more === "loading"}
                  onClick={n.loadMore}
                >
                  {feed.more === "loading"
                    ? words.loadingOlder
                    : words.loadOlder}
                </button>
              )
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
