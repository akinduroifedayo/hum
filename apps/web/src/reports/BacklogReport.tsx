import {
  type Backlog,
  type BacklogGroup,
  type BacklogMeasure,
  type BacklogOrder,
  type BacklogPresentation,
  type BacklogView,
  backlogChoices,
  backlogColumnText,
  backlogCopy,
  backlogFilterFields,
  backlogGroupText,
  backlogHoursText,
  backlogListHead,
  backlogMeasureTexts,
  backlogMissingText,
  backlogNoneMissingText,
  backlogOrderCells,
  backlogOrderFacts,
  backlogPresentations,
  backlogPriorityText,
  backlogRefreshedText,
  backlogReport,
  backlogReportCopy,
  backlogSelectionDefinition,
  backlogTargetLines,
  clearBacklogFilters,
  filterBacklog,
  judgeBacklogSelection,
  measureBacklogBy,
  openBacklogGroup,
  type Priority,
  showBacklogAs,
} from "@hum/session";
import {
  lazy,
  memo,
  type ReactNode,
  Suspense,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { pmComplianceOfflineText } from "../pm-compliance-copy.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { RecordPicker } from "../shell/RecordPicker.tsx";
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
import "../backlog-report.css";

type OpenOrder = ((id: string) => void) | undefined;

export interface BarsProps {
  groups: BacklogGroup[];
  maxOrderCount: number;
}

const Plot = memo(
  lazy(() => import("./BacklogPlot.tsx").catch(() => ({ default: PlainBars }))),
);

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
              view={report.view}
              show={report.show}
              online={online}
              fresh={online && !report.failed}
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
  view,
  show,
  online,
  fresh,
  timeZone,
  narrow,
  change,
  onOpenOrder,
}: {
  backlog: Backlog;
  view: BacklogView;
  show: (view: BacklogView) => void;
  online: boolean;
  fresh: boolean;
  timeZone: string;
  narrow: boolean;
  change: ReactNode;
  onOpenOrder: OpenOrder;
}) {
  const controls = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLHeadingElement>(null);
  const [cleared, setCleared] = useState(0);
  const shown = backlogReport(backlog.orders, view);
  const { open, evidence } = shown;
  const { title, action } = backlogListHead(view, shown);
  const [first, second] = backlogMeasureTexts(shown, view.measure);
  const judgement = judgeBacklogSelection(shown, backlog.limits);
  const lifted = fresh && Boolean(judgement?.lead);
  const choices = backlogChoices(backlog.orders, view.filters);
  const measureBy = (measure: BacklogMeasure) =>
    show(measureBacklogBy(view, measure));
  const present = (as: BacklogPresentation) => show(showBacklogAs(view, as));
  const clear = () => {
    show(clearBacklogFilters(view));
    setCleared(cleared + 1);
    controls.current?.focus({ preventScroll: true });
  };
  const clearButton = (
    <button
      type="button"
      className="hum-btn hum-btn--secondary"
      onClick={clear}
    >
      {backlogReportCopy.clearFilters}
    </button>
  );
  return (
    <div className="pmc-grid">
      <section
        className={`pmc-card wash-card${lifted ? " lift is-lifted" : ""}`}
      >
        <SegmentedControl
          className="pmc-measure"
          aria-label={backlogCopy.measure}
          selectedKeys={[view.measure]}
          onSelectionChange={onChoice(measureBy)}
        >
          <SegmentedControlItem id="count" fitLabel>
            {backlogCopy.measureCount}
          </SegmentedControlItem>
          <SegmentedControlItem id="hours" fitLabel>
            {backlogCopy.measureHours}
          </SegmentedControlItem>
        </SegmentedControl>
        {online ? null : (
          <p className="pmc-offline" role="status">
            <Icon id="wifi-off" size={14} />
            <span>{pmComplianceOfflineText(backlog.as_of, timeZone)}</span>
          </p>
        )}
        <p className="sr-only" role="status">
          {first}
        </p>
        <div className="pmc-card-main">
          <span className="pmc-number" aria-hidden="true">
            {view.measure === "count"
              ? shown.orders.length
              : backlogHoursText(shown.orders)}
          </span>
          {judgement ? null : (
            <span className="pmc-judgement">
              <span className="pmc-state">
                {backlogReportCopy.targetSubset}
              </span>
            </span>
          )}
        </div>
        {judgement ? (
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
        ) : null}
        <div className="pmc-card-foot">
          <p>{[second, backlogMissingText(shown.orders)].join(" · ")}</p>
          <p>{backlogRefreshedText(backlog, timeZone)}</p>
        </div>
      </section>
      <details className={`pmc-how${narrow ? "" : " wash-card"}`}>
        <summary
          className={narrow ? "pmc-how-label" : "hum-type-title-section"}
        >
          {backlogCopy.howCounted}
        </summary>
        <p>{backlogSelectionDefinition(backlog, shown.scope)}</p>
      </details>
      {change}
      {backlog.orders.length === 0 ? (
        <QuietLine text={backlogCopy.clear} />
      ) : (
        <>
          <section className="blg-controls wash-card">
            <h2 className="hum-type-title-section" tabIndex={-1} ref={controls}>
              {backlogReportCopy.filters}
            </h2>
            <div className="blg-filters">
              {backlogFilterFields.map((field) => (
                <RecordPicker
                  key={`${field}:${cleared}`}
                  label={backlogReportCopy.fields[field]}
                  placeholder={backlogReportCopy.all[field]}
                  disabled={false}
                  options={choices[field]}
                  value={view.filters[field]}
                  onChange={(id) => show(filterBacklog(view, field, id))}
                />
              ))}
            </div>
            <div className="blg-controls-foot">
              <SegmentedControl
                aria-label={backlogReportCopy.showAs}
                selectedKeys={[view.presentation]}
                onSelectionChange={onChoice(present)}
              >
                {backlogPresentations.map((as) => (
                  <SegmentedControlItem key={as} id={as} fitLabel>
                    {backlogReportCopy.presentations[as]}
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>
              {shown.scope === "subset" && shown.orders.length > 0
                ? clearButton
                : null}
            </div>
          </section>
          {shown.orders.length === 0 ? (
            <section className="pmc-card wash-card">
              <EmptyView
                title={backlogReportCopy.noMatches}
                body={backlogReportCopy.noMatchesBody}
                actions={clearButton}
              />
            </section>
          ) : (
            <>
              {view.presentation === "bars" ? (
                <PriorityBars
                  groups={shown.groups}
                  open={open}
                  onOpen={(priority) => show(openBacklogGroup(view, priority))}
                />
              ) : null}
              <section className="pmc-plate wash-card">
                <header className="pmc-plate-head">
                  <h2
                    className="hum-type-title-section"
                    tabIndex={-1}
                    ref={list}
                  >
                    {title}
                  </h2>
                  {action ? (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      onClick={() => {
                        show(action.view);
                        list.current?.focus({ preventScroll: true });
                      }}
                    >
                      {action.label}
                    </button>
                  ) : null}
                </header>
                {evidence.orders.length === 0 ? (
                  <QuietLine text={backlogNoneMissingText(shown.scope)} />
                ) : view.presentation === "table" ? (
                  <BacklogTable
                    orders={evidence.orders}
                    columns={view.columns}
                    onOpen={onOpenOrder}
                  />
                ) : (
                  <ul className="pmc-rows">
                    {evidence.orders.map((order) => (
                      <li key={order.id}>
                        <BacklogRow order={order} onOpen={onOpenOrder} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}

function PlainBars({ groups, maxOrderCount }: BarsProps) {
  return (
    <div className="blg-plain" aria-hidden="true">
      {groups.map(({ priority, orders }) => (
        <span
          key={priority}
          style={{ width: `${(100 * orders.length) / maxOrderCount}%` }}
        />
      ))}
    </div>
  );
}

type OpenGroup = (priority: Priority | null) => void;

function PriorityBars({
  groups,
  open,
  onOpen,
}: {
  groups: BacklogGroup[];
  open: BacklogGroup | null;
  onOpen: OpenGroup;
}) {
  const maxOrderCount = Math.max(...groups.map((group) => group.orders.length));
  return (
    <section className="pmc-plate wash-card">
      <header className="pmc-plate-head">
        <h2 className="hum-type-title-section">
          {backlogReportCopy.byPriority}
        </h2>
        <p className="pmc-note">{backlogReportCopy.targetSubset}</p>
      </header>
      <div className="blg-plot">
        <ul className="blg-rows">
          {groups.map((group) => (
            <li key={group.priority}>
              <PriorityBar
                group={group}
                open={group.priority === open?.priority}
                onOpen={onOpen}
              />
            </li>
          ))}
        </ul>
        <Suspense
          fallback={<PlainBars groups={groups} maxOrderCount={maxOrderCount} />}
        >
          <Plot groups={groups} maxOrderCount={maxOrderCount} />
        </Suspense>
      </div>
    </section>
  );
}

export function PriorityBar({
  group,
  open,
  onOpen,
}: {
  group: BacklogGroup;
  open: boolean;
  onOpen: OpenGroup;
}) {
  const body = (
    <>
      <span>{backlogPriorityText(group.priority)}</span>
      <span>{group.orders.length}</span>
    </>
  );
  return group.orders.length > 0 ? (
    <button
      type="button"
      className="blg-row"
      aria-label={backlogGroupText(group)}
      aria-pressed={open}
      onClick={() => onOpen(open ? null : group.priority)}
    >
      {body}
    </button>
  ) : (
    <div className="blg-row">{body}</div>
  );
}

function BacklogTable({
  orders,
  columns,
  onOpen,
}: {
  orders: readonly BacklogOrder[];
  columns: BacklogView["columns"];
  onOpen: OpenOrder;
}) {
  return (
    <div className="pmc-table-wrap">
      <table className="pmc-table blg-table">
        <caption className="sr-only">{backlogCopy.orders}</caption>
        <thead>
          <tr>
            <th scope="col" className="pmc-name">
              {backlogReportCopy.workOrder}
            </th>
            {columns.map((column) => (
              <th key={column} scope="col">
                {backlogColumnText(column)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => {
            const name = (
              <>
                {order.title}
                <span className="blg-code">{codeOf(order)}</span>
              </>
            );
            return (
              <tr key={order.id}>
                <th scope="row" className="pmc-name">
                  {onOpen ? (
                    <button
                      type="button"
                      className="blg-open"
                      onClick={() => onOpen(order.id)}
                    >
                      {name}
                    </button>
                  ) : (
                    name
                  )}
                </th>
                {backlogOrderCells(order, columns).map(({ column, text }) => (
                  <td key={column}>{text}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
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
