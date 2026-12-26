import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import {
  questionPlace,
  questionShift,
  type SheetView,
  type Subject,
} from "./question-place.ts";
import { isPinned } from "./RecordGrid.tsx";

/** The question's column as it is drawn now, and the sheet around it. */
function measure(sheet: HTMLElement, subjects: readonly string[]) {
  const scroller = sheet.querySelector<HTMLElement>(".import-scroll");
  if (!scroller) return null;
  const from = sheet.getBoundingClientRect().left;
  const heads = [...scroller.querySelectorAll<HTMLElement>("thead th")].map(
    (head) => {
      const { left, right } = head.getBoundingClientRect();
      return {
        key: head.dataset.key ?? "",
        column: { left: left - from, right: right - from },
        pinned: isPinned(head),
      };
    },
  );
  const own = heads.find(({ key }) => key === subjects.at(-1));
  const end = (some: typeof heads) =>
    Math.max(0, ...some.filter((h) => h.pinned).map((h) => h.column.right));
  const view: SheetView = {
    width: scroller.clientWidth,
    height: scroller.clientHeight,
    scrolled: scroller.scrollLeft,
    scrollable: scroller.scrollWidth - scroller.clientWidth,
  };
  const subject: Subject | null = own
    ? {
        column: own.column,
        identifier: own.key === "source",
        pinned: own.pinned,
        after: end(heads),
        keep: end(heads.filter((h) => h !== own && subjects.includes(h.key))),
      }
    : null;
  return { scroller, view, subject };
}

/**
 * Keeps a question beside its column in the sheet: as it opens, as the sheet
 * scrolls sideways and as the window changes. `subjects` are the grid's column
 * keys: the last is the question's own, and any before it stay in sight too.
 */
export function QuestionPlace({
  subjects,
  children,
}: {
  subjects: readonly string[];
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const key = subjects.join(" ");
  const place = useCallback(() => {
    const element = box.current;
    const sheet = element?.parentElement;
    const found = sheet && measure(sheet, key.split(" "));
    if (!element || !found) return;
    const at = questionPlace(found.subject, found.view);
    const px = (value: number | null) =>
      value === null ? "auto" : `${value}px`;
    element.style.width = px(at.width);
    element.style.left = px(at.left);
    element.style.top = px(at.top);
    element.style.bottom = px(at.bottom);
    element.style.maxHeight = px(at.maxHeight);
  }, [key]);

  // Only as it opens or the window changes. In between, the sheet stays where the Admin scrolls it.
  const show = useCallback(() => {
    const sheet = box.current?.parentElement;
    const found = sheet && measure(sheet, key.split(" "));
    if (found?.subject)
      found.scroller.scrollLeft += questionShift(found.subject, found.view);
    place();
  }, [key, place]);
  useLayoutEffect(show, [show]);
  useLayoutEffect(place);
  useEffect(() => {
    const sheet = box.current?.parentElement;
    if (!sheet) return;
    const watch = new ResizeObserver(show);
    watch.observe(sheet);
    // A scroll doesn't bubble, and the grid may be drawn again under it.
    sheet.addEventListener("scroll", place, true);
    return () => {
      watch.disconnect();
      sheet.removeEventListener("scroll", place, true);
    };
  }, [place, show]);
  return (
    <div ref={box} className="import-question-place">
      {children}
    </div>
  );
}
