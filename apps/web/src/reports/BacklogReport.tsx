import {
  type Backlog,
  type BacklogOrder,
  backlogCopy,
  backlogCountText,
  backlogOrderFacts,
  backlogRefreshedText,
} from "@hum/session";
import { type ReactNode, useEffect, useRef } from "react";
import { pmComplianceOfflineText } from "../pm-compliance-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import {
  EmptyView,
  LoadFailed,
  LoadFailedPill,
  QuietLine,
  SkeletonLines,
  TryAgain,
} from "../shell/States.tsx";
import { codeOf } from "../work-orders-model.ts";
import type { BacklogRead } from "./useBacklog.ts";
import "../pm-compliance.css";

type OpenOrder = ((id: string) => void) | undefined;

export function BacklogReport({
  report,
  siteName,
  timeZone,
  narrow,
  views,
  change,
  onOpenOrder,
}: {
  report: BacklogRead;
  siteName: string;
  timeZone: string;
  narrow: boolean;
  views: ReactNode;
  change?: ReactNode;
  onOpenOrder: OpenOrder;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  const { backlog, online } = report;

  if (!report.may)
    return (
      <main className="shell-sheet pmc-sheet is-washed">
        <EmptyView
          className="pm-empty"
          title={backlogCopy.accessTitle}
          body={backlogCopy.accessBody}
        />
      </main>
    );

  return (
    <main
      className="shell-sheet pmc-sheet is-washed"
      aria-busy={report.loading}
    >
      <header className="pmc-head">
        <div className="pmc-head-titles">
          <h1 className="hum-type-title-page" tabIndex={-1} ref={heading}>
            {backlogCopy.title}
          </h1>
          <p className="pmc-facts">{siteName}</p>
          {views}
        </div>
        {backlog && online && !report.failed ? (
          <TryAgain
            label={backlogCopy.refresh}
            onClick={report.retry}
            busy={report.loading}
          />
        ) : null}
      </header>
      <div className="pmc-body">
        {backlog ? (
          <>
            {online && report.failed ? (
              <div className="pmc-range-failed wash-card" role="alert">
                <LoadFailedPill />
                <p className="hum-type-row-title">{backlogCopy.loadFailed}</p>
                <p className="hum-type-body">{backlogCopy.errorBody}</p>
                <TryAgain onClick={report.retry} busy={report.loading} />
              </div>
            ) : null}
            <Population
              backlog={backlog}
              online={online}
              timeZone={timeZone}
              narrow={narrow}
              change={change}
              onOpenOrder={onOpenOrder}
            />
          </>
        ) : report.failed || !online ? (
          <LoadFailed
            className="wash-card pmc-failed"
            title={backlogCopy.loadFailed}
            body={online ? backlogCopy.errorBody : backlogCopy.offlineNothing}
            offline={!online}
            onRetry={report.retry}
            busy={report.loading}
          />
        ) : (
          <div className="pmc-card wash-card">
            <SkeletonLines rows={4} label={backlogCopy.loading} />
          </div>
        )}
      </div>
    </main>
  );
}

function Population({
  backlog,
  online,
  timeZone,
  narrow,
  change,
  onOpenOrder,
}: {
  backlog: Backlog;
  online: boolean;
  timeZone: string;
  narrow: boolean;
  change: ReactNode;
  onOpenOrder: OpenOrder;
}) {
  return (
    <div className="pmc-grid">
      <section className="pmc-card wash-card">
        {online ? null : (
          <p className="pmc-offline" role="status">
            <Icon id="wifi-off" size={14} />
            <span>{pmComplianceOfflineText(backlog.as_of, timeZone)}</span>
          </p>
        )}
        <p className="sr-only">{backlogCountText(backlog)}</p>
        <div className="pmc-card-main">
          <span className="pmc-number" aria-hidden="true">
            {backlog.orders.length}
          </span>
          <span className="pmc-judgement">
            <span className="pmc-state">{backlogCopy.noTarget}</span>
          </span>
        </div>
        <div className="pmc-card-foot">
          <p>{backlogRefreshedText(backlog, timeZone)}</p>
        </div>
      </section>
      <details className={`pmc-how${narrow ? "" : " wash-card"}`}>
        <summary
          className={narrow ? "pmc-how-label" : "hum-type-title-section"}
        >
          {backlogCopy.howCounted}
        </summary>
        <p>{backlog.definition}</p>
      </details>
      {change}
      {backlog.orders.length === 0 ? (
        <QuietLine text={backlogCopy.clear} />
      ) : (
        <section className="pmc-plate wash-card">
          <header className="pmc-plate-head">
            <h2 className="hum-type-title-section">{backlogCopy.orders}</h2>
          </header>
          <ul className="pmc-rows">
            {backlog.orders.map((order) => (
              <li key={order.id}>
                <BacklogRow order={order} onOpen={onOpenOrder} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function BacklogRow({
  order,
  note = null,
  onOpen,
}: {
  order: BacklogOrder;
  note?: string | null;
  onOpen: OpenOrder;
}) {
  const body = (
    <>
      <span className="pmc-group-text">
        <span className="pmc-group-name">{order.title}</span>
        <span className="pmc-meta">
          {[...(note ? [note] : []), ...backlogOrderFacts(order)].join(" · ")}
        </span>
      </span>
      <span className="pmc-group-rate">{codeOf(order)}</span>
      <span className="pmc-row-go">
        {onOpen ? <Icon id="chevron-right" size={14} /> : null}
      </span>
    </>
  );
  return onOpen ? (
    <button
      type="button"
      className="pmc-group-row"
      onClick={() => onOpen(order.id)}
    >
      {body}
    </button>
  ) : (
    <div className="pmc-group-row">{body}</div>
  );
}
