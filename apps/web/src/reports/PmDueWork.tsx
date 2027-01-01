import {
  PM_DUE_TABS,
  type PmComplianceCycle,
  type PmComplianceCyclesAnswer,
  type PmDueFacts,
  type PmWeekGrid,
  pmColumnText,
  pmComplianceCycleId,
  pmDueRows,
  pmDueTabText,
  pmDueText,
  pmMarkKind,
  pmMarkName,
  pmMarkOpen,
  pmOutcomeWords,
  pmPageDays,
  pmPageText,
  pmWeekGrid,
  pmWeekMarkWord,
} from "@hum/session";
import { type ReactNode, useMemo, useRef } from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { Tab, TabList, TabPanel, Tabs } from "@/tabs.tsx";
import {
  PM_MORE,
  type PmPage,
  pmCycleKey,
  pmFirstRows,
  pmMarkIcons,
  pmMoreText,
} from "../pm-page-model.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { useShowAll, useTabInView } from "./pm-focus.ts";
import { usePmJump } from "./usePmJump.ts";

type SetPage = (next: (was: PmPage) => PmPage) => void;

export function PmDueWork({
  work,
  facts,
  dates,
  page,
  setPage,
  turn,
  narrow,
  onOpen,
  onOpenOrder,
}: {
  work: PmComplianceCyclesAnswer;
  facts: PmDueFacts;
  dates: string;
  page: PmPage;
  setPage: SetPage;
  turn: number;
  narrow: boolean;
  onOpen: (cycle: PmComplianceCycle) => void;
  onOpenOrder?: ((id: string, cycle: string) => void) | undefined;
}) {
  const ref = useRef<HTMLElement>(null);
  const { query, due, more } = page;
  const { tab, all, oldestFirst } = due;
  useTabInView(ref, tab);
  const marked = usePmJump(ref, turn);
  // The weeks don't fit a narrow page, so it always lists by date.
  const view = narrow ? "date" : due.view;
  const { today } = work.range;
  const rows = useMemo(
    () => pmDueRows(work.cycles, { tab, query, oldestFirst }),
    [work, tab, query, oldestFirst],
  );
  const grid = useMemo(
    () => (view === "week" ? pmWeekGrid(work, { tab, query }) : null),
    [work, tab, query, view],
  );
  const setDue = (next: Partial<PmPage["due"]>) =>
    setPage((was) => ({ ...was, due: { ...was.due, ...next } }));
  const total = grid ? grid.rows.length : rows.length;
  const first = pmFirstRows(rows, all);
  const shown = grid ? pmFirstRows(grid.rows, all).length : first.length;
  const showAll = useShowAll(ref, shown);
  const list = (): ReactNode => {
    if (total === 0)
      return (
        <p className="pmp-none">
          {query.trim() ? pmPageText.noMatch(query) : pmPageText.noneHere()}
        </p>
      );
    if (grid)
      return (
        <WeekTable
          grid={{ ...grid, rows: pmFirstRows(grid.rows, all) }}
          facts={facts}
          tab={tab}
          today={today}
          onOpen={onOpen}
        />
      );
    return narrow ? (
      <ul className="pmp-rows">
        {first.map((c) => (
          <DueItem
            key={pmComplianceCycleId(c)}
            cycle={c}
            today={today}
            marked={marked}
            onOpen={onOpen}
          />
        ))}
      </ul>
    ) : (
      <div className="pmp-table-scroll">
        <table
          className="pmp-table is-work"
          aria-label={pmPageText.dueWorkTitle()}
        >
          <thead>
            <tr>
              <th scope="col">{pmColumnText.machine()}</th>
              <th scope="col">{pmColumnText.code()}</th>
              <th
                scope="col"
                aria-sort={oldestFirst ? "ascending" : "descending"}
              >
                <button
                  type="button"
                  onClick={() => setDue({ oldestFirst: !oldestFirst })}
                >
                  {pmColumnText.due()}
                  <Icon
                    id={oldestFirst ? "arrow-up" : "arrow-down"}
                    size={13}
                  />
                </button>
              </th>
              <th scope="col">{pmColumnText.pm()}</th>
              <th scope="col">{pmColumnText.outcome()}</th>
              <th scope="col">{pmColumnText.order()}</th>
              <td />
            </tr>
          </thead>
          <tbody>
            {first.map((c) => (
              <DueRow
                key={pmComplianceCycleId(c)}
                cycle={c}
                today={today}
                marked={marked}
                onOpen={onOpen}
                onOpenOrder={onOpenOrder}
              />
            ))}
          </tbody>
        </table>
      </div>
    );
  };
  return (
    <section className="pmp-panel" ref={ref}>
      <Tabs
        className="pmp-tabs"
        selectedKey={tab}
        onSelectionChange={(key) =>
          setDue({ tab: key as typeof tab, all: false })
        }
      >
        <header className="pmp-panel-head">
          <h2>{pmPageText.dueWorkTitle()}</h2>
          <TabList
            aria-label={pmPageText.dueWorkTitle()}
            className="pmp-tab-list"
          >
            {PM_DUE_TABS.map((of) => (
              <Tab key={of} id={of} count={facts.tabs[of]}>
                {pmDueTabText(of)}
              </Tab>
            ))}
          </TabList>
          <p className="pmp-quiet">{pmPageText.dueDates(dates)}</p>
          {narrow ? null : (
            <SegmentedControl
              aria-label={pmPageText.view()}
              selectedKeys={[view]}
              onSelectionChange={onChoice((view: PmPage["due"]["view"]) =>
                setDue({ view, all: false }),
              )}
            >
              <SegmentedControlItem id="date" fitLabel>
                {pmPageText.byDate()}
              </SegmentedControlItem>
              <SegmentedControlItem id="week" fitLabel>
                {pmPageText.byWeek()}
              </SegmentedControlItem>
            </SegmentedControl>
          )}
        </header>
        <TabPanel id={tab} className="pmp-tab-panel">
          {list()}
          {shown < total ? (
            <footer className="pmp-rest">
              <p>{pmPageText.shownOf(shown, total)}</p>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => {
                  showAll();
                  setDue({ all: true });
                }}
              >
                {grid
                  ? pmPageText.showAllMachines(total)
                  : pmPageText.showAllWork(total)}
              </button>
            </footer>
          ) : null}
        </TabPanel>
      </Tabs>
      <footer className="pmp-links">
        <p>{pmPageText.more()}</p>
        {PM_MORE.map((of) => (
          <button
            key={of}
            type="button"
            className="pmp-act"
            aria-expanded={more === of}
            aria-controls={more === of ? `pmp-more-${of}` : undefined}
            onClick={() =>
              setPage((was) => ({ ...was, more: was.more === of ? null : of }))
            }
          >
            {pmMoreText(of)}
          </button>
        ))}
      </footer>
    </section>
  );
}

function Outcome({
  cycle,
  today,
}: {
  cycle: PmComplianceCycle;
  today: string;
}) {
  const kind = pmMarkKind(cycle);
  const { word, rest } = pmOutcomeWords(cycle, today);
  return (
    <span className={`pmp-mark${pmMarkOpen(kind) ? " is-open" : ""}`}>
      <Icon id={pmMarkIcons[kind]} size={14} stroke={1.9} />
      <span>
        {word}
        {rest === null ? null : <span>{` · ${rest}`}</span>}
      </span>
    </span>
  );
}

function DueRow({
  cycle,
  today,
  marked,
  onOpen,
  onOpenOrder,
}: {
  cycle: PmComplianceCycle;
  today: string;
  marked: boolean;
  onOpen: (cycle: PmComplianceCycle) => void;
  onOpenOrder: ((id: string, cycle: string) => void) | undefined;
}) {
  const key = pmCycleKey(cycle);
  const order = cycle.work_order;
  return (
    <tr data-row data-record={key} className={marked ? "is-marked" : ""}>
      <th scope="row">
        <button
          type="button"
          className="pmp-open"
          data-opens={key}
          aria-description={pmMarkName(cycle, today)}
          onClick={() => onOpen(cycle)}
        >
          {cycle.asset.name}
        </button>
      </th>
      <td className="pmp-code">{cycle.asset.code}</td>
      <td className={pmMarkOpen(pmMarkKind(cycle)) ? "pmp-late" : undefined}>
        {pmDueText(cycle, today)}
      </td>
      <td className="pmp-quiet">{cycle.pm.name}</td>
      <td>
        <Outcome cycle={cycle} today={today} />
      </td>
      <td className="pmp-code">
        {order && onOpenOrder ? (
          <button
            type="button"
            className="pmp-order"
            aria-label={pmPageText.openOrder(order.number)}
            onClick={() => onOpenOrder(order.id, key)}
          >
            {order.number}
          </button>
        ) : (
          order?.number
        )}
      </td>
      <td>
        <span className="pmp-row-end">
          <Icon id="chevron-right" size={14} />
        </span>
      </td>
    </tr>
  );
}

function DueItem({
  cycle,
  today,
  marked,
  onOpen,
}: {
  cycle: PmComplianceCycle;
  today: string;
  marked: boolean;
  onOpen: (cycle: PmComplianceCycle) => void;
}) {
  const key = pmCycleKey(cycle);
  return (
    <li
      data-row
      data-record={key}
      className={`pmp-row${marked ? " is-marked" : ""}`}
    >
      <div className="pmp-row-main">
        <button
          type="button"
          className="pmp-open"
          data-opens={key}
          onClick={() => onOpen(cycle)}
        >
          {cycle.asset.name}
        </button>
        <span className="pmp-row-meta">
          <span className="pmp-code">{cycle.asset.code}</span>
          <span>{cycle.pm.name}</span>
          <span
            className={pmMarkOpen(pmMarkKind(cycle)) ? "pmp-late" : undefined}
          >
            {pmPageText.dueDates(pmDueText(cycle, today))}
          </span>
        </span>
        <Outcome cycle={cycle} today={today} />
      </div>
      <Icon id="chevron-right" size={14} />
    </li>
  );
}

/** One row a machine, its marks under the week each fell due. */
function WeekTable({
  grid,
  facts,
  tab,
  today,
  onOpen,
}: {
  grid: PmWeekGrid;
  facts: PmDueFacts;
  tab: PmPage["due"]["tab"];
  today: string;
  onOpen: (cycle: PmComplianceCycle) => void;
}) {
  const { weeks, rows, totals } = grid;
  const soFar = (at: number) => (weeks[at]?.so_far ? "is-so-far" : undefined);
  return (
    <section
      className="pmp-weeks"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, so a keyboard has to reach it
      tabIndex={0}
      aria-label={pmPageText.byWeek()}
    >
      <table className="pmp-week-table" aria-label={pmPageText.byWeek()}>
        <thead>
          <tr>
            <th scope="col">{pmColumnText.machine()}</th>
            <th scope="col">{pmColumnText.code()}</th>
            {weeks.map((week, at) => (
              <th key={week.from} scope="col" className={soFar(at)}>
                {pmPageDays(week, today)}
                {week.so_far ? <small>{` ${pmPageText.soFar()}`}</small> : null}
              </th>
            ))}
            <th scope="col">{pmDueTabText(tab)}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.asset.id} data-row>
              {/* Its marks may be weeks away, out of sight to the side. */}
              <th scope="row" data-lands>
                {row.asset.name}
              </th>
              <td className="pmp-code">{row.asset.code}</td>
              {row.cells.map((cell, at) => (
                <td key={weeks[at]?.from} className={soFar(at)}>
                  {cell.map((c) => (
                    <WeekMark
                      key={pmComplianceCycleId(c)}
                      cycle={c}
                      today={today}
                      onOpen={onOpen}
                    />
                  ))}
                </td>
              ))}
              <td>{row.count}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={2}>
              {pmPageText.allOnTime()}
            </th>
            {totals.map(({ on_time, due }, at) => (
              <td key={weeks[at]?.from} className={soFar(at)}>
                {pmPageText.onTimeOf(on_time, due)}
                {weeks[at]?.so_far ? (
                  <span>{` · ${pmPageText.soFar()}`}</span>
                ) : null}
              </td>
            ))}
            <td>{facts.tabs[tab]}</td>
          </tr>
        </tfoot>
      </table>
    </section>
  );
}

function WeekMark({
  cycle,
  today,
  onOpen,
}: {
  cycle: PmComplianceCycle;
  today: string;
  onOpen: (cycle: PmComplianceCycle) => void;
}) {
  const kind = pmMarkKind(cycle);
  return (
    <button
      type="button"
      className={`pmp-mark${pmMarkOpen(kind) ? " is-open" : ""}`}
      data-opens={pmCycleKey(cycle)}
      aria-label={pmMarkName(cycle, today)}
      onClick={() => onOpen(cycle)}
    >
      <Icon id={pmMarkIcons[kind]} size={14} stroke={1.9} />
      <span>
        {pmWeekMarkWord(kind)}
        <span>{` · ${pmDueText(cycle, today)}`}</span>
      </span>
    </button>
  );
}
