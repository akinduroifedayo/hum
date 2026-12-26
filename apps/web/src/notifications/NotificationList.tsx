import {
  type NotificationActor,
  type NotificationFilter,
  notificationFilters,
  notificationSettingsCopy,
  type UpgradeOrder,
} from "@hum/session";
import { iconSize } from "@hum/tokens";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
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
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { EmptyView, LoadFailed, TryAgain } from "../shell/States.tsx";
import { copy, type IconId } from "../shell-model.ts";
import type { Notifications } from "./useNotifications.ts";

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

/** Mounted only while disclosed. A different site, notice or count starts fresh. */
function UpgradeOrders({
  id,
  row,
  site,
  count,
  load,
  refresh,
  onOpen,
}: {
  id: string;
  row: NotificationView;
  site: string;
  count: number;
  load: NonNullable<Notifications["upgradeOrders"]>;
  refresh: () => void;
  onOpen: (row: NotificationView) => void;
}) {
  const [orders, setOrders] = useState<UpgradeOrder[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [request, setRequest] = useState<{ after: string | null }>({
    after: null,
  });
  const [status, setStatus] = useState<"loading" | "failed" | "ready">(
    "loading",
  );
  const firstNew = useRef<HTMLButtonElement>(null);
  const notification = row.id;
  useEffect(() => {
    let current = true;
    setStatus("loading");
    void load(notification, site, request.after).then((result) => {
      if (!current) return;
      if (!result.ok || result.value.count !== count) {
        if (result.ok || result.error.error !== "no_connection") {
          setOrders([]);
          setNext(null);
          refresh();
        }
        setStatus("failed");
        return;
      }
      const page = result.value;
      setOrders((previous) =>
        request.after === null ? page.orders : [...previous, ...page.orders],
      );
      setNext(page.next);
      setStatus("ready");
    });
    return () => {
      current = false;
    };
  }, [load, notification, site, count, request, refresh]);
  useEffect(() => {
    if (status === "ready" && request.after) firstNew.current?.focus();
  }, [status, request]);
  return (
    <ul id={id} className="notif-items" aria-busy={status === "loading"}>
      {orders.map((order, index) => (
        <li key={order.id} className="notif-item">
          <button
            type="button"
            className="notif-item-open"
            onKeyDown={moveInFeed}
            ref={orders[index - 1]?.id === request.after ? firstNew : undefined}
            onClick={() => onOpen(upgradeOrderOpen(row, order))}
          >
            {order.code ? (
              <span className="hum-tag-id notif-tag">{order.code}</span>
            ) : null}
            <span className="notif-order-title">{order.title}</span>
          </button>
        </li>
      ))}
      {status === "failed" ? (
        <li className="notif-item" role="alert">
          {words.ordersFailed}
          <TryAgain onClick={() => setRequest({ after: next })} />
        </li>
      ) : status === "loading" ? (
        <li className="notif-item" role="status">
          {words.loadingOlder}
        </li>
      ) : next ? (
        <li className="notif-item">
          <button
            type="button"
            className="notif-text-btn"
            onClick={() => setRequest({ after: next })}
          >
            {words.moreOrders}
          </button>
        </li>
      ) : null}
    </ul>
  );
}

export function Row({
  row,
  upgradeOrders,
  refresh,
  now,
  timeZone,
  onOpen,
}: {
  row: NotificationView;
  upgradeOrders: Notifications["upgradeOrders"];
  refresh: () => void;
  now: Date;
  timeZone: string;
  onOpen: (row: NotificationView) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const text = rowText(row, now, timeZone);
  const updatesId = useId();
  const count =
    row.kind === "approval_upgrade_summary" ? row.what.params.count : null;
  return (
    <li className={`notif-row${row.unread ? " is-unread" : ""}`}>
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
            onKeyDown={moveInFeed}
            aria-expanded={expanded}
            aria-controls={expanded ? updatesId : undefined}
            onClick={() => setExpanded((open) => !open)}
          >
            {count ? words.upgradeOrders(count) : text.what}
            <Icon id="chevron-down" size={iconSize.compact} />
          </button>
          {expanded && count && row.site_id && upgradeOrders ? (
            <UpgradeOrders
              id={updatesId}
              site={row.site_id}
              row={row}
              count={count}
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
                          // A poll that changes the count invalidates every loaded page.
                          // Close the disclosure so a timer never makes a person's read.
                          key={
                            row.kind === "approval_upgrade_summary"
                              ? `${row.site_id}:${row.id}:${row.what.params.count}`
                              : row.id
                          }
                          upgradeOrders={n.upgradeOrders}
                          refresh={n.retry}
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
