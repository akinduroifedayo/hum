import { t } from "@hum/i18n/web";
import { type WorkOrder, workOrderStatusLabels } from "@hum/session";
import { type KeyboardEvent, type ReactNode, useEffect, useState } from "react";
import { TypeIconSvg } from "../asset-types/Drawing.tsx";
import { hasFinish } from "../imported-work-model.ts";
import { WordsBy } from "../people/WordsBy.tsx";
import { Icon } from "../shell/Icon.tsx";
import { orderState } from "../work-order-approval-model.ts";
import { workOrdersCopy as words } from "../work-orders-copy.ts";
import { codeOf } from "../work-orders-model.ts";
import { ApprovalWords } from "./OrderApproval.tsx";
import { finishMark, type OrderSet } from "./queue-groups.ts";
import { rowState } from "./row-state.ts";
import { finishWords, rowStateWord } from "./row-words.ts";
import { StatusPill } from "./WorkOrderStatusPill.tsx";

export interface QueueRowsProps {
  label: string;
  /** Null when a chosen sort, filter or search orders the list. */
  sets: readonly OrderSet[] | null;
  /** The rows on show, without a folded group's. */
  orders: readonly WorkOrder[];
  onFold: (id: string) => void;
  selected: string;
  /** The one row Tab lands on. */
  tabRow: string | null;
  now: Date;
  timeZone: string;
  breakIn: ReadonlySet<string>;
  drawingOf: (order: WorkOrder) => string | null;
  placeCode: (order: WorkOrder) => string;
  isStopped: (order: WorkOrder) => boolean;
  onArrow: (id: string) => void;
  onEnter: (id: string) => void;
  onOpen: (id: string) => void;
}

/** Rows under headings that fold, as the table's do, or in one run when a choice orders them. */
export function GroupedRows({
  sets,
  orders,
  onFold,
  level,
  row,
}: Pick<QueueRowsProps, "sets" | "orders" | "onFold"> & {
  /** Which heading each group gets. */
  level: 2 | 3;
  row: (order: WorkOrder) => ReactNode;
}) {
  if (!sets) return orders.map(row);
  const Heading = `h${level}` as const;
  return sets.map((set) => (
    <li key={set.id} className="nq-group">
      <Heading className={`nq-head${set.id === "late" ? " is-late" : ""}`}>
        <button
          type="button"
          aria-expanded={set.open}
          onClick={() => onFold(set.id)}
        >
          <Icon id={set.open ? "chevron-down" : "chevron-right"} size={15} />
          <span className="nq-head-label">{set.label}</span>
          <span aria-hidden="true">{set.orders.length}</span>
          <span className="sr-only">
            {t("web.orderPage.group.count", { count: set.orders.length })}
          </span>
        </button>
      </Heading>
      {set.open ? <ul>{set.orders.map(row)}</ul> : null}
    </li>
  ));
}

/** The list beside a record. Rows are looked up by ID, so refreshed data never moves focus. */
export function QueueRows(props: QueueRowsProps) {
  const { sets, orders, onFold, label } = props;
  const listed = orders.some((order) => order.id === props.tabRow);
  const tabRow = listed ? props.tabRow : (orders[0]?.id ?? null);

  const [cut, setCut] = useState<CutTitle | null>(null);
  useEffect(() => {
    if (!cut) return;
    const hide = () => setCut(null);
    document.addEventListener("scroll", hide, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", hide, true);
  }, [cut]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, id: string) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
      return;
    if (event.key === "Escape") setCut(null);
    if (event.key === "Enter") {
      event.preventDefault();
      if (!event.repeat) props.onEnter(id);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const at = orders.findIndex((order) => order.id === id);
    const next = orders[at + (event.key === "ArrowDown" ? 1 : -1)];
    const pane = event.currentTarget.closest(".wo-tray");
    if (!next) {
      if (event.key === "ArrowUp" && !event.repeat)
        pane?.querySelector<HTMLInputElement>(".wo-search input")?.focus();
      return;
    }
    pane
      ?.querySelector<HTMLButtonElement>(
        `[data-work-id="${CSS.escape(next.id)}"]`,
      )
      ?.focus();
    props.onArrow(next.id);
  };

  const row = (order: WorkOrder) => (
    <QueueRow
      key={order.id}
      {...props}
      order={order}
      tabIndex={order.id === tabRow ? 0 : -1}
      onKeyDown={onKeyDown}
      onCut={setCut}
    />
  );

  return (
    <ul className="wo-queue" aria-label={label}>
      <GroupedRows
        sets={sets}
        orders={orders}
        onFold={onFold}
        level={3}
        row={row}
      />
      {cut ? (
        <li
          className="nq-full"
          aria-hidden="true"
          style={{ left: cut.left, width: cut.width, ...cut.at }}
        >
          {cut.title}
        </li>
      ) : null}
    </ul>
  );
}

/** A title too long for its line, and where to show it in full. */
interface CutTitle {
  title: string;
  left: number;
  width: number;
  at: { top: number } | { bottom: number };
}

const FULL_TITLE_ROOM = 96;

function cutTitleOf(row: HTMLElement): CutTitle | null {
  const title = row.querySelector<HTMLElement>(".nq-title");
  if (!title || title.scrollWidth <= title.clientWidth) return null;
  const box = row.getBoundingClientRect();
  const { left } = title.getBoundingClientRect();
  const below = window.innerHeight - box.bottom > FULL_TITLE_ROOM;
  return {
    title: title.textContent,
    left,
    width: box.right - left - 16,
    at: below
      ? { top: box.bottom - 6 }
      : { bottom: window.innerHeight - box.top - 6 },
  };
}

function QueueRow({
  order,
  selected,
  now,
  timeZone,
  breakIn,
  drawingOf,
  placeCode,
  isStopped,
  onOpen,
  tabIndex,
  onKeyDown,
  onCut,
}: QueueRowsProps & {
  order: WorkOrder;
  onCut: (cut: CutTitle | null) => void;
  tabIndex: number;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>, id: string) => void;
}) {
  const current = order.id === selected;
  const finish = finishMark(order, now, timeZone);
  const late = finish.kind === "late" || (finish.kind === "day" && finish.late);
  const state = rowState(order, breakIn.has(order.id));
  // Emergency work keeps its own state, with the approval after it.
  const approval =
    state?.kind === "approval"
      ? state.mark
      : orderState(order).showStatus
        ? orderState(order).approval
        : null;
  // When the state needs the right end of line two, share line one with
  // Priority 1 so the ID and the program can stay together below it.
  const priorityAbove =
    order.title_by && (state || approval) && order.priority === 1;
  const priority = (
    <span className={order.priority === 1 ? "nq-priority" : "sr-only"}>
      {words.priority(order.priority)}
    </span>
  );
  const heading = (
    <>
      <span className="nq-title">{order.title}</span>
      {priorityAbove ? priority : null}
      <span className={`nq-when${late ? " is-late" : ""}`}>
        {late && finish.kind === "day" ? (
          <span className="sr-only">{t("web.orderPage.late")} </span>
        ) : null}
        {hasFinish(order) ? finishWords(finish) : null}
      </span>
    </>
  );
  const place = <span className="nq-place">{placeCode(order)}</span>;
  const facts = (
    <>
      <span className="nq-code">{codeOf(order)}</span>
      {order.title_by ? null : place}
      {order.imported ? <span>{t("web.imported.mark")}</span> : null}
      {isStopped(order) ? (
        <span className="nq-stopped">
          <Icon id="downtime" size={13} />
          <span className="sr-only">{t("web.orderPage.machineStopped")}</span>
        </span>
      ) : null}
      <WordsBy by={order.title_by} />
      {priorityAbove ? null : priority}
    </>
  );
  const meta = (
    <span className="nq-meta">
      {order.title_by ? (
        <>
          <span className="nq-required">{facts}</span>
          {place}
        </>
      ) : (
        facts
      )}
    </span>
  );
  const approved = approval ? (
    <span className="nq-approval">
      <span className="sr-only">{workOrderStatusLabels[order.status]}. </span>
      <ApprovalWords mark={approval} />
    </span>
  ) : null;
  // With no other state between them, a program and an approval share a line
  // that breaks only where the name would be cut to a letter or two.
  const shared =
    order.title_by && approval && (!state || state.kind === "approval");
  return (
    <li>
      <button
        type="button"
        className={`wo-card nq-row${current ? " is-selected" : ""}`}
        data-work-id={order.id}
        aria-current={current ? "true" : undefined}
        aria-keyshortcuts="ArrowUp ArrowDown Enter"
        tabIndex={tabIndex}
        onClick={() => onOpen(order.id)}
        onKeyDown={(event) => onKeyDown(event, order.id)}
        onMouseEnter={(event) => onCut(cutTitleOf(event.currentTarget))}
        onMouseLeave={() => onCut(null)}
        onFocus={(event) => {
          // Focus can scroll the row into view, and a scroll hides the title.
          const row = event.currentTarget;
          requestAnimationFrame(() => {
            if (document.activeElement === row) onCut(cutTitleOf(row));
          });
        }}
        onBlur={() => onCut(null)}
      >
        <span className="nq-tile" aria-hidden="true">
          {order.asset_id ? (
            <TypeIconSvg drawing={drawingOf(order)} size={18} />
          ) : (
            <Icon id="pin" size={18} />
          )}
        </span>
        {priorityAbove ? (
          <span className="nq-heading">{heading}</span>
        ) : (
          heading
        )}
        {shared ? (
          <span className="nq-line">
            {meta}
            {approved}
          </span>
        ) : (
          meta
        )}
        {state?.kind === "status" ? (
          <StatusPill status={state.status} className="pill-end" />
        ) : state && state.kind !== "approval" ? (
          <span className={`nq-wait is-${state.tone}`}>
            {rowStateWord(state)}
          </span>
        ) : null}
        {shared ? null : approved}
      </button>
    </li>
  );
}
