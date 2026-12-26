import { t } from "@hum/i18n/web";
import {
  type Backlog,
  type BacklogFilterField,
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
  backlogListHead,
  backlogNoneMissingText,
  backlogOrderCells,
  backlogOrderFacts,
  backlogPresentations,
  backlogPriorityText,
  backlogReport,
  backlogReportCopy,
  backlogSelectionDefinition,
  clearBacklogFilters,
  filterBacklog,
  isBacklogClear,
  measureBacklogBy,
  openBacklogGroup,
  type Priority,
  showBacklogAs,
} from "@hum/session";
import {
  lazy,
  memo,
  type ReactNode,
  type RefObject,
  Suspense,
  useRef,
  useState,
} from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { WordsBy } from "../people/WordsBy.tsx";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { RecordPicker } from "../shell/RecordPicker.tsx";
import {
  EmptyView,
  LoadFailed,
  LoadFailedPill,
  QuietLine,
  TryAgain,
} from "../shell/States.tsx";
import { codeOf } from "../work-orders-model.ts";
import { BacklogSummary } from "./BacklogSummary.tsx";
import { LoadingPiece } from "./PmComplianceLoading.tsx";
import { recordPlace, useRecordReturn } from "./record-place.ts";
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
  views,
  exportAction,
  change,
  onOpenOrder,
  onAsk,
}: {
  /** Asks Hum about the backlog as filtered here (M5). */
  onAsk?: () => void;
  report: BacklogRead;
  siteName: string;
  timeZone: string;
  views: ReactNode;
  exportAction?: ReactNode;
  change?: ReactNode;
  onOpenOrder: OpenOrder;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const page = useRef<HTMLElement>(null);
  const { backlog, online, place } = report;
  useRecordReturn(page, heading, place);
  const openFrom = onOpenOrder
    ? (id: string) => {
        place.current = recordPlace(page.current, id);
        onOpenOrder(id);
      }
    : undefined;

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
      ref={page}
    >
      <header className="pmc-head">
        <div className="pmc-head-titles">
          <h1 className="hum-type-title-page" tabIndex={-1} ref={heading}>
            {backlogCopy.title}
          </h1>
          <p className="pmc-facts">{siteName}</p>
          {views}
        </div>
        <div className="blg-actions">
          {exportAction}
          {online && !report.failed ? (
            <TryAgain
              label={backlogCopy.refresh}
              disabled={!backlog}
              onClick={report.retry}
              busy={report.loading}
            />
          ) : null}
        </div>
      </header>
      <div className="pmc-body">
        {backlog || (online && !report.failed) ? (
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
              timeZone={timeZone}
              pageHeading={heading}
              change={change}
              onOpenOrder={openFrom}
              onAsk={onAsk}
            />
          </>
        ) : (
          <LoadFailed
            className="wash-card pmc-failed"
            title={backlogCopy.loadFailed}
            body={online ? backlogCopy.errorBody : backlogCopy.offlineNothing}
            offline={!online}
            onRetry={report.retry}
            busy={report.loading}
          />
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
  timeZone,
  pageHeading,
  change,
  onOpenOrder,
  onAsk,
}: {
  onAsk: (() => void) | undefined;
  /** Null until the first answer: the controls are there, the panels are still. */
  backlog: Backlog | null;
  view: BacklogView;
  show: (view: BacklogView) => void;
  online: boolean;
  timeZone: string;
  pageHeading: RefObject<HTMLHeadingElement | null>;
  change: ReactNode;
  onOpenOrder: OpenOrder;
}) {
  const controls = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLHeadingElement>(null);
  const [cleared, setCleared] = useState(0);
  const orders = backlog?.orders ?? [];
  const shown = backlogReport(orders, view);
  const { open, evidence } = shown;
  const { title, action } = backlogListHead(view, shown);
  const choices = backlogChoices(orders, view.filters);
  /** Before the first answer a chosen filter has an id and no name yet. */
  const listed = (field: BacklogFilterField) =>
    backlog
      ? choices[field]
      : choices[field].map((choice) => ({
          ...choice,
          name: backlogCopy.loading,
        }));
  const measureBy = (measure: BacklogMeasure) =>
    show(measureBacklogBy(view, measure));
  const present = (as: BacklogPresentation) => show(showBacklogAs(view, as));
  const refilter = (next: BacklogView) => {
    show(next);
    if (backlog && isBacklogClear(backlogReport(orders, next)))
      pageHeading.current?.focus({ preventScroll: true });
  };
  const clear = () => {
    setCleared(cleared + 1);
    controls.current?.focus({ preventScroll: true });
    refilter(clearBacklogFilters(view));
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
      {backlog ? (
        <div className="blg-overview wash-card">
          <BacklogSummary
            backlog={backlog}
            shown={shown}
            measure={view.measure}
            onMeasure={measureBy}
            online={online}
            timeZone={timeZone}
          />
          <details className="pmc-how">
            <summary className="pmc-how-label">
              {backlogCopy.howCounted}
            </summary>
            <p>{backlogSelectionDefinition(backlog, shown.scope)}</p>
          </details>
        </div>
      ) : (
        <div role="status" aria-busy="true">
          <span className="sr-only">{backlogCopy.loading}</span>
          <LoadingPiece kind="is-card" bars={["28%", "16%", "40%", "56%"]} />
        </div>
      )}
      {change}
      {backlog && isBacklogClear(shown) ? (
        <QuietLine text={backlogCopy.clear} />
      ) : (
        <>
          <section className="pmc-filters">
            <h2 className="sr-only" tabIndex={-1} ref={controls}>
              {backlogReportCopy.filters}
            </h2>
            {backlogFilterFields.map((field) => (
              <RecordPicker
                key={`${field}:${cleared}`}
                label={backlogReportCopy.fields[field]}
                placeholder={backlogReportCopy.all[field]}
                disabled={!backlog && choices[field].length === 0}
                options={listed(field)}
                value={view.filters[field]}
                onChange={(id) => refilter(filterBacklog(view, field, id))}
              />
            ))}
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
            {shown.scope === "subset" && (!backlog || shown.orders.length > 0)
              ? clearButton
              : null}
          </section>
          {!backlog ? (
            <LoadingPiece
              kind="is-rows"
              bars={["24%", "100%", "100%", "100%", "100%", "100%"]}
            />
          ) : shown.orders.length === 0 ? (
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
                  onAsk={onAsk}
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
                      <li key={order.id} data-record={order.id}>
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
  onAsk,
}: {
  groups: BacklogGroup[];
  open: BacklogGroup | null;
  onOpen: OpenGroup;
  onAsk: (() => void) | undefined;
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
      {onAsk ? (
        <button type="button" className="blg-ask" onClick={onAsk}>
          <Icon id="comment" size={16} />
          {t("web.ask.backlog")}
        </button>
      ) : null}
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
                {order.title} <WordsBy by={order.title_by} />
                <span className="blg-code">{codeOf(order)}</span>
              </>
            );
            return (
              <tr key={order.id} data-record={order.id}>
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
                  <td key={column} data-name={backlogColumnText(column)}>
                    {text}
                  </td>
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
        <WordsBy by={order.title_by} />
        <span className="pmc-meta">
          {[...(note ? [note] : []), ...backlogOrderFacts(order)].join(" · ")}
        </span>
      </span>
      <span className="blg-code">{codeOf(order)}</span>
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
