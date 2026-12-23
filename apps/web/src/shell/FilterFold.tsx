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
import { lookIsNext } from "../look.ts";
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

/** Folding would take the control away from under the person using it. */
const inUse = (row: HTMLElement) =>
  row.contains(document.activeElement) ||
  row.querySelector('[aria-expanded="true"]') !== null;

/**
 * Whether a row of search, filters and sort is too narrow for one line, in
 * the new look only. Give the first value to the row as its `ref`.
 */
export function useFolded() {
  const [row, setRow] = useState<HTMLElement | null>(null);
  const [folded, setFolded] = useState(false);
  const tooNarrow = useRef(0);
  const fold = (el: HTMLElement) => {
    tooNarrow.current = el.clientWidth;
    setFolded(true);
  };
  // Every render, because a longer label or a late control can fill the row.
  useLayoutEffect(() => {
    if (row && !folded && lookIsNext() && !inUse(row) && wraps(row)) fold(row);
  });
  useEffect(() => {
    if (!row || !lookIsNext()) return;
    let width = row.clientWidth;
    const watch = new ResizeObserver(() => {
      if (row.clientWidth === width) return;
      width = row.clientWidth;
      if (!folded && wraps(row)) fold(row);
      if (folded && width > tooNarrow.current) setFolded(false);
    });
    watch.observe(row);
    return () => watch.disconnect();
  }, [row, folded]);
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
