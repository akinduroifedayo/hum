import { t } from "@hum/i18n/web";
import {
  creditedWords,
  hasUnmetChecks,
  type WorkOrder,
  workOrderStatusLabels,
} from "@hum/session";
import {
  type ColumnDef,
  getCoreRowModel,
  getGroupedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { Fragment, type ReactNode, useMemo, useState } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/table.tsx";
import { readinessCopy } from "../readiness-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import { workOrdersCopy as words } from "../work-orders-copy.ts";
import {
  listPlanCells,
  type OrderDisplay,
  type OrderGroup,
  orderGroupValue,
  type QueueFilters,
  toggleOrderGroup,
} from "../work-orders-model.ts";
import { SortHeading, UnmetChecks } from "./QueueControls.tsx";
import type { OrderSet, queueList } from "./queue-groups.ts";
import { useRecordWidth } from "./RecordPage.tsx";
import { groupWord } from "./row-words.ts";

type Column = keyof typeof words.columns;
type Plan = Parameters<typeof listPlanCells>[1];

const groupColumn = (id: OrderGroup): ColumnDef<WorkOrder> => ({
  id,
  accessorFn: (order) => orderGroupValue(order, id),
});
const columns: ColumnDef<WorkOrder>[] = [
  groupColumn("priority"),
  { id: "id", accessorKey: "code" },
  { id: "workOrder", accessorKey: "title" },
  groupColumn("status"),
  { id: "type", accessorKey: "work_type" },
  groupColumn("lead"),
  groupColumn("dayAndShift"),
];

function groupLabel(group: OrderGroup, first: WorkOrder, plan: Plan) {
  switch (group) {
    case "status":
      return workOrderStatusLabels[first.status];
    case "priority":
      return words.priority(first.priority);
    case "lead":
    case "dayAndShift":
      return listPlanCells(first, plan)[group];
  }
}

/**
 * What the table, the list beside a record and the narrow list all show, and
 * the one order the pager and arrow keys follow. The sets are the group someone
 * chose, or else the queue's own by finish time; `orders` leaves out folded ones.
 */
export function useOrderRegister(
  queue: ReturnType<typeof queueList>,
  display: OrderDisplay,
  plan: Plan,
) {
  const { group, hidden, folded } = display;
  const grouping = useMemo(() => (group ? [group] : []), [group]);
  const columnVisibility = useMemo(
    () => Object.fromEntries(hidden.map((key) => [key, false])),
    [hidden],
  );
  const table = useReactTable({
    data: queue.orders,
    columns,
    getRowId: (order) => order.id,
    getCoreRowModel: getCoreRowModel(),
    getGroupedRowModel: getGroupedRowModel(),
    groupedColumnMode: false,
    autoResetExpanded: false,
    autoResetPageIndex: false,
    state: { columnVisibility, grouping },
  });
  const keys = table
    .getVisibleLeafColumns()
    .map((column) => column.id as Column);
  const set = (id: string, label: string, orders: WorkOrder[]): OrderSet => ({
    id,
    label,
    open: !folded.includes(id),
    orders,
  });
  const sets = group
    ? table.getRowModel().rows.map((row) =>
        set(
          row.id,
          groupLabel(group, row.original, plan),
          row.subRows.map((item) => item.original),
        ),
      )
    : (queue.groups?.map(({ key, rows }) => set(key, groupWord(key), rows)) ??
      null);
  const ordersOf = (shown: OrderSet[] | null) =>
    shown ? shown.flatMap((set) => set.orders) : queue.orders;
  return {
    keys,
    sets,
    all: ordersOf(sets),
    orders: ordersOf(sets?.filter((set) => set.open) ?? null),
  };
}

export function OrderTable({
  register,
  dense,
  display,
  onDisplay,
  filters,
  change,
  cells,
  preview,
  actions,
}: {
  register: ReturnType<typeof useOrderRegister>;
  dense: boolean;
  display: OrderDisplay;
  onDisplay: (display: OrderDisplay) => void;
  filters: QueueFilters;
  change: (filters: QueueFilters) => void;
  actions: (order: WorkOrder) => ReactNode;
  preview: (order: WorkOrder) => ReactNode;
  cells: (order: WorkOrder) => Record<Column, ReactNode>;
}) {
  const { sets, orders } = register;
  const inlineChecks = useRecordWidth() === "single";
  const keys = register.keys.flatMap<Column | "waiting">((key) =>
    key === "status" && !inlineChecks ? [key, "waiting"] : [key],
  );
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const line = (order: WorkOrder) => {
    const expanded = expandedId === order.id;
    const name = t("web.register.preview", {
      title: creditedWords(order.title, order.title_by),
    });
    const field = cells(order);
    return (
      <Fragment key={order.id}>
        <TableRow data-state={order.status} data-preview={expanded}>
          {keys.map((key) => (
            <TableCell key={key} data-column={key}>
              {key !== "waiting" && field[key]}
              {(key === "waiting" || (key === "status" && inlineChecks)) && (
                <UnmetChecks order={order} compact brief />
              )}
            </TableCell>
          ))}
          <TableCell data-column="actions">
            <div className="wo-row-tools">
              <button
                className="wo-preview-button"
                type="button"
                aria-label={name}
                title={name}
                aria-expanded={expanded}
                onClick={() => setExpandedId(expanded ? null : order.id)}
              >
                <Icon id="chevron-down" size={16} />
              </button>
              {actions(order)}
            </div>
          </TableCell>
        </TableRow>
        {expanded && (
          <TableRow>
            <TableCell className="wo-preview-cell" colSpan={keys.length + 1}>
              {preview(order)}
            </TableCell>
          </TableRow>
        )}
      </Fragment>
    );
  };
  return (
    <Table
      aria-label={words.workOrders}
      className={`wo-table${dense ? " is-dense" : ""}`}
    >
      <TableHeader>
        <TableRow>
          {keys.map((key) =>
            key === "waiting" ? (
              <TableHead key={key} data-column={key}>
                {t("web.register.waiting")}
              </TableHead>
            ) : key === "type" || key === "lead" ? (
              <TableHead key={key} data-column={key}>
                {words.columns[key]}
              </TableHead>
            ) : (
              <SortHeading
                key={key}
                column={key}
                filters={filters}
                change={change}
              />
            ),
          )}
          <TableHead data-column="actions">
            <span className="sr-only">{words.workOrders}</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      {sets ? (
        sets.map((set) => {
          const blocked = set.orders.filter(hasUnmetChecks).length;
          return (
            <TableBody key={set.id}>
              <TableRow>
                <TableHead
                  scope="rowgroup"
                  colSpan={keys.length + 1}
                  className="wo-set-heading"
                >
                  <button
                    type="button"
                    aria-expanded={set.open}
                    onClick={() => onDisplay(toggleOrderGroup(display, set.id))}
                  >
                    <Icon
                      id={set.open ? "chevron-down" : "chevron-right"}
                      size={15}
                    />
                    {set.label}
                    <span className="wo-set-count">
                      {t("web.workQueue.groupCount", {
                        count: set.orders.length,
                      })}
                    </span>
                    {blocked > 0 && (
                      <span className="wo-set-unmet">
                        <Icon id="warning" size={14} />
                        {readinessCopy.notReady} {blocked}
                      </span>
                    )}
                  </button>
                </TableHead>
              </TableRow>
              {set.open && set.orders.map(line)}
            </TableBody>
          );
        })
      ) : (
        <TableBody>{orders.map(line)}</TableBody>
      )}
    </Table>
  );
}
