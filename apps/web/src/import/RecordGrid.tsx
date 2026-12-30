import {
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  moveCell,
  pinsWide,
  revealShift,
  tabLineOf,
  windowOf,
} from "../import-model.ts";

const ROW = 40;
const HEAD = 64;

export interface GridColumn {
  key: string;
  width: number;
  head: ReactNode;
  /**
   * Stays in place while the rest scrolls sideways. A `wide` one does so only
   * where the sheet still has room for another column beside it.
   */
  pinned?: "always" | "wide";
  className?: string;
  cell: (line: number) => ReactNode;
  /** The whole value, for a cell too narrow to show it. */
  title?: (line: number) => string | undefined;
}

/** A pinned head, which the stylesheet draws above the others, as wide screens pin one more. */
const isPinned = (head: Element) => getComputedStyle(head).zIndex === "2";

/**
 * Scrolls sideways until a cell or its control stands clear of the pinned
 * columns. A browser counts what is behind them as in view.
 */
export function reveal(scroller: HTMLElement, target: HTMLElement) {
  const cell = target.closest("td") ?? target.closest("th");
  if (!cell) return;
  const heads = [...scroller.querySelectorAll("thead th")];
  const own = heads[cell.cellIndex];
  if (!own || isPinned(own)) return;
  const start = scroller.getBoundingClientRect().left + scroller.clientLeft;
  const pinned = heads
    .filter(isPinned)
    .map((head) => head.getBoundingClientRect().right);
  scroller.scrollLeft += revealShift(
    cell.getBoundingClientRect(),
    target.getBoundingClientRect(),
    { left: Math.max(start, ...pinned), right: start + scroller.clientWidth },
  );
}

/**
 * The import's sheet: one 40px line for each row, drawn as it scrolls into
 * view. One cell is in the Tab order, and the arrow keys move from it.
 */
export function RecordGrid({
  label,
  columns,
  lines,
  empty,
  onPins,
}: {
  label: string;
  columns: readonly GridColumn[];
  lines: number;
  empty: string;
  /** A pinned column let go or took its place, so what was clear of it may not be. */
  onPins?: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({
    top: 0,
    height: 800,
    width: Number.POSITIVE_INFINITY,
  });
  const [active, setActive] = useState({ line: 0, column: 0 });
  const moving = useRef(false);
  const pressed = useRef<Node | null>(null);

  const measure = useCallback(() => {
    const el = scroller.current;
    if (el)
      setView({
        top: el.scrollTop,
        height: el.clientHeight,
        width: el.clientWidth,
      });
  }, []);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [measure]);

  const { from, to } = windowOf(view.top, view.height, lines, ROW);
  const at = {
    line: Math.min(active.line, Math.max(0, lines - 1)),
    column: Math.min(active.column, columns.length - 1),
  };

  const tabLine = tabLineOf(at.line, view.top, { from, to }, ROW);

  // The cell an arrow key moved to takes focus once it is drawn.
  useLayoutEffect(() => {
    if (!moving.current) return;
    const cell = scroller.current?.querySelector<HTMLElement>(
      `[data-cell="${at.line}:${at.column}"]`,
    );
    if (!cell) return;
    moving.current = false;
    cell.focus({ preventScroll: true });
    cell.scrollIntoView({ block: "nearest", inline: "nearest" });
  });

  const onKeyDown = (event: KeyboardEvent<HTMLTableSectionElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    // A cell's own control stays out of the Tab order, so the cell passes on what presses it.
    if (event.target instanceof HTMLTableCellElement) {
      const own = event.target.querySelector<HTMLElement>("button, input");
      if (own && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        if (own.hasAttribute("popovertarget"))
          own.focus({ preventScroll: true });
        own.click();
      }
    }
    const next = moveCell(at, event.key, lines, columns.length);
    const el = scroller.current;
    if (!next || !el) return;
    event.preventDefault();
    moving.current = true;
    const top = next.line * ROW;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW + HEAD > el.scrollTop + el.clientHeight)
      el.scrollTop = top + ROW + HEAD - el.clientHeight;
    setActive(next);
    measure();
  };
  const onFocus = (event: FocusEvent<HTMLTableSectionElement>) => {
    const [line, column] = (event.target.closest("td")?.dataset.cell ?? "")
      .split(":")
      .map(Number);
    if (line === undefined || column === undefined || Number.isNaN(line))
      return;
    setActive({ line, column });
  };

  // What a pointer presses is already in sight, and scrolling would close the list it opens.
  const onAnyFocus = ({ target }: FocusEvent<HTMLElement>) => {
    const byPointer = target.contains(pressed.current);
    pressed.current = null;
    if (!byPointer && scroller.current) reveal(scroller.current, target);
  };

  const wide = pinsWide(columns, view.width);
  const pinOf = ({ pinned }: GridColumn) =>
    pinned === "wide" && !wide ? undefined : pinned;
  const settled = useRef(wide);
  useLayoutEffect(() => {
    if (settled.current === wide) return;
    settled.current = wide;
    const el = scroller.current;
    const { activeElement } = document;
    if (el?.contains(activeElement)) reveal(el, activeElement as HTMLElement);
    onPins?.();
  });

  let left = 0;
  const places = columns.map((column) => {
    const { width } = column;
    if (!pinOf(column)) return undefined;
    const style = { "--import-pin": `${left}px` } as CSSProperties;
    left += width;
    return style;
  });
  const nameOf = (column: GridColumn) => {
    const pinned = pinOf(column);
    return (
      [pinned && `is-pinned-${pinned}`, column.className]
        .filter(Boolean)
        .join(" ") || undefined
    );
  };

  return (
    <div
      ref={scroller}
      className="import-scroll"
      onScroll={measure}
      onPointerDownCapture={(event) => {
        pressed.current = event.target as Node;
      }}
      onKeyDownCapture={() => {
        pressed.current = null;
      }}
      onFocusCapture={onAnyFocus}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a table whose cells take the arrow keys is a grid */}
      <table
        className="import-grid"
        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: its cells take the arrow keys, which is what a grid is
        role="grid"
        aria-label={label}
        aria-rowcount={lines + 1}
        style={{ width: columns.reduce((sum, { width }) => sum + width, 0) }}
      >
        <colgroup>
          {columns.map(({ key, width }) => (
            <col key={key} style={{ width }} />
          ))}
        </colgroup>
        <thead>
          <tr aria-rowindex={1}>
            {columns.map((column, i) => (
              <th
                key={column.key}
                scope="col"
                className={nameOf(column)}
                style={places[i]}
              >
                {column.head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody
          onKeyDown={onKeyDown}
          onFocus={onFocus}
          onBlur={({ target, relatedTarget }) => {
            const cell = target.closest("td");
            if (cell && !cell.contains(relatedTarget))
              cell.querySelector<HTMLElement>(":popover-open")?.hidePopover();
          }}
        >
          {from > 0 ? (
            // biome-ignore lint/a11y/noAriaHiddenOnFocusable: it only holds the height of rows not drawn, and takes no focus
            <tr aria-hidden="true" style={{ height: from * ROW }} />
          ) : null}
          {Array.from({ length: to - from }, (_, i) => from + i).map((line) => (
            <tr key={line} aria-rowindex={line + 2}>
              {columns.map((column, i) => (
                <td
                  key={column.key}
                  data-cell={`${line}:${i}`}
                  tabIndex={line === tabLine && i === at.column ? 0 : -1}
                  className={nameOf(column)}
                  style={places[i]}
                  title={column.title?.(line)}
                >
                  {column.cell(line)}
                </td>
              ))}
            </tr>
          ))}
          {to < lines ? (
            // biome-ignore lint/a11y/noAriaHiddenOnFocusable: it only holds the height of rows not drawn, and takes no focus
            <tr aria-hidden="true" style={{ height: (lines - to) * ROW }} />
          ) : null}
        </tbody>
      </table>
      {lines === 0 ? <p className="import-none">{empty}</p> : null}
    </div>
  );
}
