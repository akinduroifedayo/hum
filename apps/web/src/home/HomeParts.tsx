import { t } from "@hum/i18n/web";
import {
  backlogPriorityText,
  type MonitorSlot,
  siteDayTime,
  type WorkOrder,
} from "@hum/session";
import { Children, Fragment, type ReactNode, useContext, useId } from "react";
import { Icon } from "../shell/Icon.tsx";
import { SkeletonLines, TryAgain } from "../shell/States.tsx";
import type { IconId } from "../shell-model.ts";
import { codeOf } from "../work-orders-model.ts";
import { HomeAccessContext } from "./home-access.ts";

/** What every section needs from the page. */
export interface HomeContext {
  siteId: string;
  timeZone: string;
  online: boolean;
  now: Date;
  /** Undefined where this person has no work order screen. */
  openOrder: ((id: string) => void) | undefined;
}

/** Keep the primary duty's cards together before the optional Insight. */
export function HomeDutyGroups({
  children,
  insight,
}: {
  children: ReactNode;
  insight: ReactNode;
}) {
  const [primary, ...remaining] = Children.toArray(children);
  // One keyed list, so a duty that changes place keeps its state and reads.
  return (
    <>{[primary, <Fragment key="insight">{insight}</Fragment>, ...remaining]}</>
  );
}

export type CardSpan = "compact" | "half" | "wide" | "full";

export function HomeCard({
  title,
  count,
  span,
  lifted,
  plain,
  actions,
  children,
}: {
  title: string;
  count?: number | undefined;
  span: CardSpan;
  lifted?: boolean;
  plain?: boolean;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const heading = useId();
  return (
    <section
      className="home-card"
      data-span={span}
      data-lifted={lifted || undefined}
      data-plain={plain || undefined}
      aria-labelledby={heading}
    >
      <div className="home-card-head">
        <h2 id={heading}>
          {title}
          {count === undefined ? null : (
            <span className="home-count">{count}</span>
          )}
        </h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

/** When a widget was last read, why it may be old, and its own refresh. */
export function Freshness({
  asOf,
  stale,
  failed,
  refreshing,
  timeZone,
  name,
  onRefresh,
}: {
  asOf: string;
  stale: boolean;
  failed: boolean;
  refreshing: boolean;
  timeZone: string;
  name: string;
  onRefresh: () => void;
}) {
  const { refreshed } = useContext(HomeAccessContext);
  const at = siteDayTime(asOf, timeZone);
  return (
    <div className="home-fresh" data-old={stale || failed || undefined}>
      {stale || failed ? <Icon id="warning" size={14} /> : null}
      <span>
        {failed
          ? t("web.home.fresh.failed", { at })
          : stale
            ? t("web.home.fresh.stale", { at })
            : t("web.home.fresh.updated", { at })}
      </span>
      <button
        type="button"
        className="home-icon"
        aria-label={t("web.home.fresh.refresh", { name })}
        aria-busy={refreshing || undefined}
        onClick={() => {
          onRefresh();
          refreshed();
        }}
      >
        <Icon id="refresh" size={14} />
      </button>
    </div>
  );
}

export function WidgetFailed({
  online,
  busy,
  expired,
  onRetry,
}: {
  online: boolean;
  busy: boolean;
  expired?: boolean;
  onRetry: () => void;
}) {
  const { refreshed } = useContext(HomeAccessContext);
  return (
    <div className="home-failed" role="status">
      <p>
        {!online
          ? t("web.home.failed.offline")
          : expired
            ? t("web.home.failed.expired")
            : t("web.home.failed.body")}
      </p>
      {online ? (
        <TryAgain
          onClick={() => {
            onRetry();
            refreshed();
          }}
          busy={busy}
        />
      ) : null}
    </div>
  );
}

/** One widget's own loading, failure and age, so the others carry on without it. */
export function SlotBody<T>({
  slot,
  name,
  context,
  onRefresh,
  children,
}: {
  slot: MonitorSlot<T>;
  name: string;
  context: HomeContext;
  onRefresh: () => void;
  children: (data: T) => ReactNode;
}) {
  if (slot.value)
    return (
      <>
        {children(slot.value.data)}
        <Freshness
          asOf={slot.value.as_of}
          stale={slot.stale}
          failed={slot.failure !== null}
          refreshing={slot.refreshing}
          timeZone={context.timeZone}
          name={name}
          onRefresh={onRefresh}
        />
      </>
    );
  if (slot.failure || slot.expired)
    return (
      <WidgetFailed
        online={context.online}
        busy={slot.refreshing}
        expired={slot.expired}
        onRetry={onRefresh}
      />
    );
  return <SkeletonLines label={t("web.home.loading", { name })} />;
}

export function Quiet({ children }: { children: ReactNode }) {
  return <p className="home-quiet">{children}</p>;
}

export function Tag({ children }: { children: ReactNode }) {
  return <span className="home-tag">{children}</span>;
}

/** A job by title and code. It is plain text where the person can't open it. */
export function JobRow({
  order,
  facts,
  note,
  selected,
  action,
  rowKey,
  onOpen,
}: {
  order: Pick<WorkOrder, "code" | "title"> &
    Partial<Pick<WorkOrder, "priority">>;
  facts?: readonly (string | null | undefined)[];
  note?: { text: string; icon?: IconId } | null;
  selected?: boolean;
  action?: string;
  /** Names the row, so Home can come back to it. */
  rowKey?: string;
  onOpen?: (() => void) | undefined;
}) {
  const shown = (facts ?? []).filter(Boolean);
  const body = (
    <>
      <span className="home-row-main">
        <strong>{order.title}</strong>
        <span className="home-row-facts">
          <Tag>{codeOf(order)}</Tag>
          {order.priority === undefined ? null : (
            <span>{backlogPriorityText(order.priority)}</span>
          )}
          {shown.map((fact) => (
            <span key={fact}>{fact}</span>
          ))}
        </span>
        {note ? (
          <span className="home-row-note">
            {note.icon ? <Icon id={note.icon} size={14} /> : null}
            {note.text}
          </span>
        ) : null}
      </span>
      {onOpen ? (
        <span className={action ? "home-go" : "home-chevron"}>
          {action}
          <Icon id="chevron-right" size={16} />
        </span>
      ) : null}
    </>
  );
  return (
    <li data-home-row={rowKey}>
      {onOpen ? (
        <button
          type="button"
          className="home-row"
          aria-current={selected ? "true" : undefined}
          onClick={onOpen}
        >
          {body}
        </button>
      ) : (
        <div className="home-row">{body}</div>
      )}
    </li>
  );
}

export function LinkButton({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" className="home-link" onClick={onClick}>
      {children}
      <Icon id="chevron-right" size={16} />
    </button>
  );
}
