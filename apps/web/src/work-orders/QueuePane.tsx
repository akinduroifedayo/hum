import { t } from "@hum/i18n/web";
import { type Priority, priorities, workOrderStatusLabels } from "@hum/session";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useState,
} from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import {
  ChipMenu,
  ChipMenuRows,
  MenuOption,
} from "../audit/AuditTrailPage.tsx";
import { readinessCopy } from "../readiness-copy.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, TryAgain } from "../shell/States.tsx";
import { isFilterShortcut } from "../shell-model.ts";
import { statesCopy } from "../states-copy.ts";
import { loadFailureBody } from "../states-model.ts";
import { workOrdersCopy as words } from "../work-orders-copy.ts";
import {
  nextOrderSort,
  type OrderColumn,
  type OrderDisplay,
  priorityChipText,
  type QueueFilters,
  type queueOf,
  togglePriority,
  type WorkOrderView,
} from "../work-orders-model.ts";
import { OrderGroupMenu, QueueControls } from "./QueueControls.tsx";
import { QueueRows, type QueueRowsProps } from "./QueueRows.tsx";
import {
  filtersBeyondTab,
  type QueueTab,
  queueTab,
  tabFilters,
} from "./queue-tabs.ts";
import type { ListState } from "./useWorkOrders.ts";

const sortColumns: readonly OrderColumn[] = [
  "id",
  "workOrder",
  "status",
  "priority",
  "dayAndShift",
];

type Tab = readonly [id: QueueTab, label: string, count: number];

/** The new look's work order list, beside the record from 1024px. */
export function QueuePane({
  list,
  rows,
  counts,
  shown,
  onShow,
  filters,
  change,
  chosen,
  onChoose,
  display,
  onDisplay,
  narrowed,
  searching,
  clear,
  search,
  boards,
  skeleton,
  filterRef,
  tabsAsMenu,
  online,
  onNew,
  onTable,
  onRetry,
}: {
  list: ListState;
  rows: QueueRowsProps;
  counts: ReturnType<typeof queueOf>;
  shown: WorkOrderView;
  onShow: (view: WorkOrderView) => void;
  filters: QueueFilters;
  change: (filters: QueueFilters) => void;
  chosen: readonly Priority[];
  onChoose: (chosen: Priority[]) => void;
  display: OrderDisplay;
  onDisplay: (display: OrderDisplay) => void;
  narrowed: boolean;
  searching: boolean;
  clear: () => void;
  search: ReactNode;
  boards: ReactNode;
  skeleton: ReactNode;
  filterRef: RefObject<HTMLInputElement | null>;
  /** The narrowest list has no room for four tabs. */
  tabsAsMenu: boolean;
  online: boolean;
  onNew: (() => void) | undefined;
  /** Closes the record for the full-width table. */
  onTable: () => void;
  onRetry: () => void;
}) {
  const [tools, setTools] = useState(false);
  const toolsId = useId();
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (!isFilterShortcut(event.key, target)) return;
      setTools(true);
      requestAnimationFrame(() => filterRef.current?.focus());
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [filterRef]);

  const { sort } = filters;
  const tab = queueTab(shown, filters);
  const tabs: readonly Tab[] = [
    ["open", words.open, counts.open],
    ["waiting", readinessCopy.notReady, counts.waitingTotal],
    ["progress", workOrderStatusLabels.in_progress, counts.progressTotal],
    ["closed", t("web.register.history"), counts.closed],
  ];
  const showTab = (key: QueueTab) => {
    onShow(key === "closed" ? "closed" : "open");
    change(tabFilters(key, filters));
  };
  const filtering = searching || filtersBeyondTab(shown, filters, chosen);
  const changed = filtering || sort !== null || display.group !== null;
  const empty = rows.orders.length === 0;
  const first = list.kind === "loading";
  const failed = list.kind === "failed";
  const missing = failed && list.view === null;
  const counted = !first && !missing;
  const clearAll = () => {
    clear();
    if (tools) filterRef.current?.focus();
  };

  return (
    <>
      <h2 className="sr-only">{words.workOrders}</h2>
      <div className="nq-list-head">
        {tabsAsMenu ? (
          <ViewMenu tabs={tabs} tab={tab} counted={counted} onTab={showTab} />
        ) : (
          <SegmentedControl
            className="nq-tabs"
            presentation="navigation"
            aria-label={words.views}
            selectedKeys={[tab]}
            onSelectionChange={onChoice<QueueTab>(showTab)}
          >
            {tabs.map(([id, label, count]) => (
              <SegmentedControlItem
                key={id}
                id={id}
                aria-label={
                  counted
                    ? t("web.orderPage.view", { view: label, count })
                    : label
                }
              >
                {label}
                {id === "closed" || !counted ? null : (
                  <span className="nq-tab-count">{count}</span>
                )}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        )}
        <button
          type="button"
          className={`nq-icon-button${changed ? " is-changed" : ""}`}
          aria-label={t("web.orderPage.filters")}
          aria-description={
            filtering
              ? words.filteredCount(rows.orders.length, counts.total)
              : undefined
          }
          aria-expanded={tools}
          aria-controls={tools ? toolsId : undefined}
          onClick={() => setTools(!tools)}
        >
          <Icon id="filter" size={16} />
        </button>
        {onNew ? (
          <button
            type="button"
            className="nq-icon-button"
            aria-label={words.newWorkOrder}
            title={words.newWorkOrder}
            disabled={!online}
            onClick={onNew}
          >
            <Icon id="plus" size={18} />
          </button>
        ) : null}
      </div>
      {tools ? (
        <div id={toolsId} className="nq-tools">
          {search}
          {boards}
          <div className="nq-tool-chips">
            <ChipMenu
              label={priorityChipText(chosen)}
              name={words.priorityChip}
              active={chosen.length > 0}
              onClear={() => onChoose([])}
              choice="multiple"
            >
              <ChipMenuRows selected={chosen.map(String)}>
                {priorities.map((p) => (
                  <MenuOption
                    key={p}
                    id={String(p)}
                    label={words.priority(p)}
                    count={counts.byPriority[p]}
                    onPick={() => onChoose(togglePriority(chosen, p))}
                  />
                ))}
              </ChipMenuRows>
            </ChipMenu>
            <QueueControls
              filters={filters}
              counts={counts}
              shown={shown}
              change={change}
            />
            <SortMenu shown={shown} filters={filters} change={change} />
            <OrderGroupMenu display={display} onDisplay={onDisplay} />
            <button type="button" className="nq-link" onClick={onTable}>
              {t("web.orderPage.asTable")}
            </button>
          </div>
          {filtering ? (
            <p className="nq-tool-count">
              {words.filteredCount(rows.orders.length, counts.total)}
              {empty ? null : (
                <button type="button" className="nq-link" onClick={clearAll}>
                  {words.clearFilters}
                </button>
              )}
            </p>
          ) : null}
        </div>
      ) : null}
      <p className="sr-only" role="status">
        {first || missing
          ? null
          : filtering
            ? words.filteredCount(rows.orders.length, counts.total)
            : shown === "open"
              ? words.openCount(counts.open)
              : words.closedCount(counts.closed)}
      </p>
      {failed && !missing ? (
        <div className="nq-list-note" role="status">
          <Icon id={online ? "alert" : "wifi-off"} size={14} />
          <p>{online ? words.loadFailedTitle : words.listOfflineBody}</p>
          {online ? <TryAgain onClick={onRetry} /> : null}
        </div>
      ) : null}
      {first ? (
        skeleton
      ) : missing ? (
        <LoadFailed
          className="nq-list-empty"
          title={words.loadFailedTitle}
          body={
            loadFailureBody(online) === "server"
              ? statesCopy.serverBody
              : statesCopy.connectWorkOrders
          }
          offline={!online}
          onRetry={onRetry}
        />
      ) : empty ? (
        <div className="nq-list-empty">
          {narrowed || searching ? (
            <>
              <p>{t("web.orderPage.noMatch")}</p>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={clearAll}
              >
                {words.clearFilters}
              </button>
            </>
          ) : (
            <>
              <p>
                {shown === "open"
                  ? words.emptyOpenTitle
                  : words.emptyClosedTitle}
              </p>
              {onNew && shown === "open" ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={!online}
                  onClick={onNew}
                >
                  {words.newWorkOrder}
                </button>
              ) : null}
            </>
          )}
        </div>
      ) : (
        <QueueRows {...rows} />
      )}
    </>
  );
}

function ViewMenu({
  tabs,
  tab,
  counted,
  onTab,
}: {
  tabs: readonly Tab[];
  tab: QueueTab;
  counted: boolean;
  onTab: (tab: QueueTab) => void;
}) {
  const current = tabs.find(([id]) => id === tab);
  return (
    <div className="nq-view-menu">
      <ChipMenu
        name={words.views}
        label={
          current && counted
            ? t("web.orderPage.view", { view: current[1], count: current[2] })
            : (current?.[1] ?? words.views)
        }
        active={false}
        onClear={() => onTab("open")}
        choice="single"
      >
        <ChipMenuRows selected={[tab]}>
          {tabs.map(([id, label, count]) => (
            <MenuOption
              key={id}
              id={id}
              label={label}
              count={counted ? count : undefined}
              onPick={() => onTab(id)}
            />
          ))}
        </ChipMenuRows>
      </ChipMenu>
    </div>
  );
}

/** Picking the sorted column again turns it round, as its table heading does. */
function SortMenu({
  shown,
  filters,
  change,
}: {
  shown: WorkOrderView;
  filters: QueueFilters;
  change: (filters: QueueFilters) => void;
}) {
  const { sort } = filters;
  const name = t("web.orderPage.sort");
  return (
    <ChipMenu
      name={name}
      label={
        sort
          ? t(
              sort.descending
                ? "web.workQueue.descending"
                : "web.workQueue.ascending",
              { column: words.columns[sort.column] },
            )
          : name
      }
      active={sort !== null}
      onClear={() => change({ ...filters, sort: null })}
      choice="single"
    >
      <ChipMenuRows selected={[sort?.column ?? "default"]}>
        <MenuOption
          id="default"
          label={
            shown === "open"
              ? t("web.orderPage.byFinish")
              : t("web.orderPage.newestFirst")
          }
          onPick={() => change({ ...filters, sort: null })}
        />
        {sortColumns.map((column) => (
          <MenuOption
            key={column}
            id={column}
            label={words.columns[column]}
            onPick={() =>
              change({ ...filters, sort: nextOrderSort(sort, column) })
            }
          />
        ))}
      </ChipMenuRows>
    </ChipMenu>
  );
}
