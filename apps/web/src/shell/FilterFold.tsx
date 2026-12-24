import { t } from "@hum/i18n/web";
import { t as part } from "@hum/i18n/web-ui";
import {
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Icon } from "./Icon.tsx";

/** The boxes laid out in the row, seeing through `display: contents`. */
const boxes = (el: Element): HTMLElement[] =>
  [...el.children].flatMap((child) =>
    getComputedStyle(child).display === "contents"
      ? boxes(child)
      : child instanceof HTMLElement && child.offsetHeight > 1
        ? [child]
        : [],
  );

function wraps(row: HTMLElement): boolean {
  const shown = boxes(row);
  const lineEnd = Math.min(
    ...shown.map((child) => child.offsetTop + child.offsetHeight),
  );
  return shown.some((child) => child.offsetTop >= lineEnd);
}

/**
 * Whether someone is using a control in this row. Its menus are drawn outside
 * the row, so an open one shows on the control that opened it. The fold button
 * says it is open too, but its row stays open after the person leaves.
 */
const inUse = (row: HTMLElement) =>
  row.contains(document.activeElement) ||
  row.querySelector('[aria-expanded="true"]:not(.filter-fold)') !== null;

/**
 * Whether a row of search, filters and sort is too narrow for one line, or
 * narrower than `minWidth` when given. Give the first value to the row as its
 * `ref`. A row in use keeps its controls, and settles when the person leaves.
 */
export function useFolded(minWidth?: number) {
  const [row, setRow] = useState<HTMLElement | null>(null);
  const [folded, setFolded] = useState(false);
  const tooNarrow = useRef(0);
  const held = useRef(false);
  const frame = useRef(0);

  const settle = () => {
    if (!row) return;
    if (inUse(row)) held.current = true;
    else if (held.current) release(row);
    else {
      const width = row.clientWidth;
      const narrow = minWidth
        ? width < minWidth
        : folded
          ? width <= tooNarrow.current
          : wraps(row);
      if (narrow === folded) return;
      if (narrow) tooNarrow.current = width;
      setFolded(narrow);
    }
  };
  // A menu gives focus back one frame after it has gone, so nobody has left
  // until focus is still elsewhere on the frame after that.
  const release = (el: HTMLElement, frames = 2) => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      if (document.querySelector("[data-exiting]")) release(el);
      else if (frames > 1) release(el, frames - 1);
      else {
        held.current = inUse(el);
        // What they changed may have made the row fit.
        if (!held.current) tooNarrow.current = 0;
        latest.current();
      }
    });
  };
  const latest = useRef(settle);
  // Every render, because a longer label or a late control can fill the row.
  useLayoutEffect(() => {
    latest.current = settle;
    settle();
  });
  useEffect(() => {
    if (!row) return;
    const look = () => latest.current();
    const watch = new ResizeObserver(look);
    watch.observe(row);
    document.addEventListener("focusin", look);
    document.addEventListener("focusout", look);
    return () => {
      watch.disconnect();
      document.removeEventListener("focusin", look);
      document.removeEventListener("focusout", look);
      cancelAnimationFrame(frame.current);
      held.current = false;
    };
  }, [row]);
  return [setRow, folded] as const;
}

/** The controls themselves, or one button that opens them on their own line. */
export function FilterFold({
  kind,
  folded,
  on,
  children,
}: {
  kind: "filter" | "sort";
  folded: boolean;
  /** How many of them are set. */
  on: number;
  children: ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  if (!folded) return children;
  const name =
    kind === "filter"
      ? t("web.activity.filter")
      : part("web-ui.gallery.overlays.sort");
  return (
    <>
      <button
        type="button"
        className="hum-btn hum-btn--secondary filter-fold"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        {on > 0 ? `${name} · ${on}` : name}
        <Icon id="chevron-down" size={14} />
      </button>
      {open ? (
        <div id={id} className="filter-fold-row">
          {children}
        </div>
      ) : null}
    </>
  );
}
