import {
  type Backlog,
  type BacklogMeasure,
  type BacklogOrder,
  backlogCopy,
  backlogCountText,
  backlogDefinitionText,
  backlogHoursText,
  backlogJudgement,
  backlogLabourText,
  backlogMissingText,
  backlogOrderFacts,
  backlogRefreshedText,
  backlogShown,
  backlogTargetLines,
} from "@hum/session";
import { type ReactNode, useEffect, useRef } from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { pmComplianceOfflineText } from "../pm-compliance-copy.ts";
import { onChoice } from "../segments.ts";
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
  onOpenOrder,
}: {
  report: BacklogRead;
  siteName: string;
  timeZone: string;
  narrow: boolean;
  views: ReactNode;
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
              report={report}
              backlog={backlog}
              timeZone={timeZone}
              narrow={narrow}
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
  report,
  backlog,
  timeZone,
  narrow,
  onOpenOrder,
}: {
  report: BacklogRead;
  backlog: Backlog;
  timeZone: string;
  narrow: boolean;
  onOpenOrder: OpenOrder;
}) {
  const { measure, missingOnly } = report;
  const { orders } = backlog;
  const shown = backlogShown(orders, missingOnly);
  const inspectable = missingOnly || backlogShown(orders, true).length > 0;
  const count = backlogCountText(backlog);
  const labour = backlogLabourText(orders);
  const [first, second] =
    measure === "count" ? [count, labour] : [labour, count];
  const judgement = backlogJudgement(orders, backlog.limits, "whole_site");
  const fresh = report.online && !report.failed;
  const lifted = fresh && judgement.lead !== null;
  return (
    <div className="pmc-grid">
      <section
        className={`pmc-card wash-card${lifted ? " lift is-lifted" : ""}`}
      >
        <SegmentedControl
          className="pmc-measure"
          aria-label={backlogCopy.measure}
          selectedKeys={[measure]}
          onSelectionChange={onChoice<BacklogMeasure>(report.setMeasure)}
        >
          <SegmentedControlItem id="count" fitLabel>
            {backlogCopy.measureCount}
          </SegmentedControlItem>
          <SegmentedControlItem id="hours" fitLabel>
            {backlogCopy.measureHours}
          </SegmentedControlItem>
        </SegmentedControl>
        {report.online ? null : (
          <p className="pmc-offline" role="status">
            <Icon id="wifi-off" size={14} />
            <span>{pmComplianceOfflineText(backlog.as_of, timeZone)}</span>
          </p>
        )}
        <p className="sr-only">{first}</p>
        <div className="pmc-card-main">
          <span className="pmc-number" aria-hidden="true">
            {measure === "count" ? orders.length : backlogHoursText(orders)}
          </span>
        </div>
        <ul className="pmc-limits">
          {backlogTargetLines(judgement).map((line) => (
            <li key={line.measure}>
              <span>{line.label}</span>
              {line.target ? (
                <span className="pmc-target">{line.target}</span>
              ) : null}
              <span
                className={`pmc-state${line.tone ? ` is-${line.tone}` : ""}`}
              >
                {line.tone ? (
                  <Icon
                    id={line.tone === "amber" ? "warning" : "check-circle"}
                    size={14}
                  />
                ) : null}
                {line.state}
              </span>
            </li>
          ))}
        </ul>
        <div className="pmc-card-foot">
          <p>{[second, backlogMissingText(orders)].join(" · ")}</p>
          <p>{backlogRefreshedText(backlog, timeZone)}</p>
        </div>
      </section>
      <details className={`pmc-how${narrow ? "" : " wash-card"}`}>
        <summary
          className={narrow ? "pmc-how-label" : "hum-type-title-section"}
        >
          {backlogCopy.howCounted}
        </summary>
        <p>{backlogDefinitionText(backlog)}</p>
      </details>
      {orders.length === 0 ? (
        <QuietLine text={backlogCopy.clear} />
      ) : (
        <section className="pmc-plate wash-card">
          <header className="pmc-plate-head">
            <h2 className="hum-type-title-section">
              {missingOnly ? backlogCopy.missingOrders : backlogCopy.orders}
            </h2>
            {inspectable ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => report.setMissingOnly(!missingOnly)}
              >
                {missingOnly ? backlogCopy.showAll : backlogCopy.showMissing}
              </button>
            ) : null}
          </header>
          {shown.length === 0 ? (
            <QuietLine text={backlogCopy.noneMissing} />
          ) : (
            <ul className="pmc-rows">
              {shown.map((order) => (
                <li key={order.id}>
                  <BacklogRow order={order} onOpen={onOpenOrder} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

export function BacklogRow({
  order,
  onOpen,
}: {
  order: BacklogOrder;
  onOpen: OpenOrder;
}) {
  const body = (
    <>
      <span className="pmc-group-text">
        <span className="pmc-group-name">{order.title}</span>
        <span className="pmc-meta">{backlogOrderFacts(order).join(" · ")}</span>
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
