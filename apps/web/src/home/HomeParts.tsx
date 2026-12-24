import { t } from "@hum/i18n/web";
import { type MonitorSlot, siteDayTime } from "@hum/session";
import {
  Children,
  Fragment,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useReducer,
  useRef,
} from "react";
import { Icon } from "../shell/Icon.tsx";
import { SkeletonLines, TryAgain } from "../shell/States.tsx";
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

/** `stacked` stands under a wide card, beside one that spans `rows`. */
export type CardSpan = "compact" | "half" | "stacked" | "wide" | "full";

export function HomeCard({
  title,
  note,
  count,
  span,
  lifted,
  rows,
  actions,
  children,
}: {
  title: string;
  /** What the panel covers, in quiet text beside its title. */
  note?: ReactNode;
  count?: number | undefined;
  span: CardSpan;
  lifted?: boolean;
  /** How many cards stand one over the other beside this one. */
  rows?: number | undefined;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const heading = useId();
  return (
    <section
      className="home-card"
      data-span={span}
      data-lifted={lifted || undefined}
      // i18n-ignore: a CSS value, not words
      style={rows ? { gridRow: `span ${rows}` } : undefined}
      aria-labelledby={heading}
    >
      <div className="home-card-head">
        <h2 id={heading}>
          {title}
          {count === undefined ? null : (
            <span className="home-count" data-empty={count === 0 || undefined}>
              {count}
            </span>
          )}
        </h2>
        {note ? <p className="home-notes">{note}</p> : null}
        {actions}
      </div>
      {children}
    </section>
  );
}

/**
 * The chosen row's details beside its list. Beside a long list they stay in
 * view; under one, a press on a row brings them there. A new read never does.
 */
export function useDetails() {
  const panel = useRef<HTMLDivElement>(null);
  const [presses, press] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (presses > 0)
      panel.current?.firstElementChild?.scrollIntoView({ block: "nearest" });
  }, [presses]);
  return { panel, press };
}

export function HomeDetails({
  panel,
  children,
}: {
  panel: RefObject<HTMLDivElement | null>;
  /** One `HomeCard`. */
  children: ReactNode;
}) {
  return (
    <div className="home-details" data-span="half" ref={panel}>
      {children}
    </div>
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
  links,
  onRefresh,
  children,
}: {
  slot: MonitorSlot<T>;
  name: string;
  context: HomeContext;
  /** Ways on that stay whether or not it was read, above when it was read. */
  links?: ReactNode;
  onRefresh: () => void;
  children: (data: T) => ReactNode;
}) {
  if (slot.value)
    return (
      <>
        {children(slot.value.data)}
        {links}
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
  return (
    <>
      {slot.failure || slot.expired ? (
        <WidgetFailed
          online={context.online}
          busy={slot.refreshing}
          expired={slot.expired}
          onRetry={onRefresh}
        />
      ) : (
        <SkeletonLines label={t("web.home.loading", { name })} />
      )}
      {links}
    </>
  );
}

export function Quiet({ children }: { children: ReactNode }) {
  return <p className="home-quiet">{children}</p>;
}

export function Tag({ children }: { children: ReactNode }) {
  return <span className="home-tag">{children}</span>;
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
