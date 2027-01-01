import { t } from "@hum/i18n/web";
import {
  hasUnmetChecks,
  isLocked,
  permitBlocksStart,
  type ReadinessCheckName,
  readinessLine,
  unmetChecks,
  type WorkOrder,
  workOrderStatuses,
  workOrderStatusLabels,
} from "@hum/session";
import { Toggle } from "@ui-sdk/react/toggle";
import { ButtonGroup } from "@/button-group.tsx";
import { TableHead } from "@/table.tsx";
import {
  ChipMenu,
  ChipMenuRows,
  MenuOption,
} from "../audit/AuditTrailPage.tsx";

import { Icon } from "../shell/Icon.tsx";
import { rowShowsChecks } from "../work-order-approval-model.ts";
import { workOrdersCopy as words } from "../work-orders-copy.ts";
import {
  nextOrderSort,
  type OrderColumn,
  type OrderDisplay,
  type OrderGroup,
  optionalOrderColumns,
  orderGroups,
  type QueueFilters,
  type queueOf,
  toggleOrderColumn,
  type WorkOrderView,
  withStatuses,
} from "../work-orders-model.ts";

function pendingCheck(check: ReadinessCheckName, brief: boolean) {
  switch (check) {
    case "parts_kitted":
      return brief ? t("web.register.kit") : t("web.workQueue.kit");
    case "machine_available":
      return brief ? t("web.register.machine") : t("web.workQueue.machine");
    case "permit_or_lockout":
      return brief ? t("web.register.permit") : t("web.workQueue.permit");
    case "tools_or_contractor_booked":
      return brief ? t("web.register.tools") : t("web.workQueue.tools");
  }
}
export function pendingSummary(order: WorkOrder, brief = false) {
  const checks = unmetChecks(order.readiness);
  const first = permitBlocksStart(order.readiness)
    ? "permit_or_lockout"
    : checks[0];
  if (!first) return "";
  const label = pendingCheck(first, brief);
  return checks.length > 1 ? `${label} +${checks.length - 1}` : label;
}

export function UnmetChecks({
  order,
  compact = false,
  brief = false,
}: {
  order: WorkOrder;
  compact?: boolean;
  brief?: boolean;
}) {
  if (compact ? !rowShowsChecks(order) : !hasUnmetChecks(order)) return null;
  if (compact) {
    const lockout = permitBlocksStart(order.readiness);
    return (
      <span
        className="wo-unmet is-compact"
        title={readinessLine(order.readiness)}
      >
        <Icon id={lockout ? "lock" : "warning"} size={14} />
        <span className="sr-only">{readinessLine(order.readiness)}</span>
        <span aria-hidden="true">{pendingSummary(order, brief)}</span>
      </span>
    );
  }
  return (
    <span className="wo-unmet">
      <Icon id="warning" size={14} />
      {readinessLine(order.readiness)}
    </span>
  );
}

export function QueueControls({
  filters,
  counts,
  shown,
  change,
}: {
  filters: QueueFilters;
  counts: ReturnType<typeof queueOf>;
  shown: WorkOrderView;
  change: (filters: QueueFilters) => void;
}) {
  const { statuses, late } = filters;
  return (
    <>
      <ChipMenu
        name={words.status}
        active={!!late || statuses.length > 0}
        label={
          late
            ? t("web.workQueue.lateStatus")
            : statuses.length
              ? t("web.workQueue.chosenStatuses", {
                  statuses: statuses
                    .map((s) => workOrderStatusLabels[s])
                    .join(", "),
                })
              : words.status
        }
        onClear={() => change(withStatuses(filters, []))}
        choice="multiple"
      >
        <ChipMenuRows selected={statuses}>
          {workOrderStatuses
            .filter((s) => isLocked(s) === (shown === "closed"))
            .map((s) => (
              <MenuOption
                key={s}
                id={s}
                label={workOrderStatusLabels[s]}
                count={counts.byStatus.get(s) ?? 0}
                onPick={() =>
                  change(
                    withStatuses(
                      filters,
                      statuses.includes(s)
                        ? statuses.filter((v) => v !== s)
                        : [...statuses, s],
                    ),
                  )
                }
              />
            ))}
        </ChipMenuRows>
      </ChipMenu>
      {counts.showMine && (
        <Toggle
          className="wo-toggle"
          pressed={filters.mine}
          onPressedChange={(mine) => change({ ...filters, mine })}
        >
          <Icon id="person" size={15} /> {t("web.workQueue.mine")}{" "}
          <span>{counts.personal}</span>
        </Toggle>
      )}
      {counts.showUnplanned && (
        <Toggle
          className="wo-toggle"
          pressed={filters.unplanned}
          onPressedChange={(unplanned) => change({ ...filters, unplanned })}
        >
          {t("web.workOrders.unplanned")} <span>{counts.unplanned}</span>
        </Toggle>
      )}
    </>
  );
}

export function QueueLayout({
  dense,
  onDensity,
  onSplit,
}: {
  dense: boolean;
  onDensity: (dense: boolean) => void;
  onSplit: (() => void) | null;
}) {
  return (
    <ButtonGroup
      className="wo-layout-choices"
      aria-label={t("web.workQueue.layout")}
    >
      <Toggle className="wo-toggle" pressed={dense} onPressedChange={onDensity}>
        <Icon id="table" size={16} />
        {t("web.workQueue.dense")}
      </Toggle>
      {onSplit && (
        <button type="button" className="wo-toggle" onClick={onSplit}>
          <Icon id="sidebar" size={16} />
          {t("web.workQueue.split")}
        </button>
      )}
    </ButtonGroup>
  );
}

export function OrderGroupMenu({
  display,
  onDisplay,
}: {
  display: OrderDisplay;
  onDisplay: (display: OrderDisplay) => void;
}) {
  const group = (value: OrderGroup | null) =>
    onDisplay({ ...display, group: value, folded: [] });
  const name = t("web.workQueue.group");
  return (
    <ChipMenu
      name={name}
      label={
        display.group
          ? t("web.workQueue.grouped", {
              field: words.columns[display.group],
            })
          : name
      }
      active={display.group !== null}
      onClear={() => group(null)}
      choice="single"
    >
      <ChipMenuRows selected={[display.group ?? "flat"]}>
        <MenuOption
          id="flat"
          label={t("web.workQueue.ungroup")}
          onPick={() => group(null)}
        />
        {orderGroups.map((key) => (
          <MenuOption
            key={key}
            id={key}
            label={words.columns[key]}
            onPick={() => group(key)}
          />
        ))}
      </ChipMenuRows>
    </ChipMenu>
  );
}

export function OrderColumns({
  display,
  onDisplay,
  filters,
  change,
}: {
  display: OrderDisplay;
  onDisplay: (display: OrderDisplay) => void;
  filters: QueueFilters;
  change: (filters: QueueFilters) => void;
}) {
  const columns = t("web.workQueue.columns");
  return (
    <div className="wo-display">
      <OrderGroupMenu display={display} onDisplay={onDisplay} />
      <ChipMenu
        name={columns}
        label={columns}
        active={display.hidden.length > 0}
        onClear={() => onDisplay({ ...display, hidden: [] })}
        choice="multiple"
      >
        <ChipMenuRows
          selected={optionalOrderColumns.filter(
            (key) => !display.hidden.includes(key),
          )}
        >
          {optionalOrderColumns.map((key) => (
            <MenuOption
              key={key}
              id={key}
              label={words.columns[key]}
              onPick={() => {
                const next = toggleOrderColumn(display, key);
                if (filters.sort?.column === key && next.hidden.includes(key))
                  change({ ...filters, sort: null });
                onDisplay(next);
              }}
            />
          ))}
        </ChipMenuRows>
      </ChipMenu>
    </div>
  );
}

export function SortHeading({
  column,
  filters,
  change,
}: {
  column: OrderColumn;
  filters: QueueFilters;
  change: (filters: QueueFilters) => void;
}) {
  const { sort } = filters;
  const active = sort?.column === column;
  return (
    <TableHead
      data-column={column}
      aria-sort={
        active ? (sort.descending ? "descending" : "ascending") : undefined
      }
    >
      <button
        className="wo-order-sort"
        type="button"
        onClick={() =>
          change({ ...filters, sort: nextOrderSort(sort, column) })
        }
      >
        {words.columns[column]}
        <Icon
          id={
            active
              ? sort.descending
                ? "arrow-down"
                : "arrow-up"
              : "chevron-down"
          }
          size={13}
        />
      </button>
    </TableHead>
  );
}
