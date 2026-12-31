import { areaOf, pageTop, type RecordPlace, rowOf } from "./record-place.ts";

/** Something on the page, and where it was on screen. */
type Mark = ({ row: string } | { el: Element }) & { top: number };

/**
 * What a person is on, to keep still while a list above, below or around it
 * is read again. The first of the marks still on the page is the one kept.
 */
export interface Stay {
  marks: readonly Mark[];
  /** The row with focus, to be kept drawn even when it isn't kept still. */
  focused: string | null;
  /** How far down the page was, so a scroll since can be told apart. */
  scroll: number;
}

/** A person put back on the row they left, wherever that is in the list. */
export const onRecord = (
  section: HTMLElement | null,
  { record, top }: RecordPlace,
): Stay => ({
  marks: [{ row: record, top }],
  focused: record,
  scroll: pageTop(section),
});

const rowsOf = (section: HTMLElement | null) => [
  ...(section?.querySelectorAll<HTMLElement>("[data-record]") ?? []),
];
const nameOf = (row: HTMLElement) => row.dataset.record ?? "";
const topOf = (el: Element) => el.getBoundingClientRect().top;

/** Whether some of it shows in the part of the page that scrolls. */
function shows(area: Element, el: Element): boolean {
  const page = area === document.scrollingElement;
  const from = page ? 0 : topOf(area);
  const { top, bottom } = el.getBoundingClientRect();
  return bottom > from + 1 && top < from + area.clientHeight - 1;
}

/**
 * What the person is on now. At the top of the page that is the top, whatever
 * has focus, so nothing is marked and the page isn't moved. Below it, it is
 * what has focus, if it shows; else the first row that shows. With no row in
 * view the page stays as far down as it is. A row's neighbours stand in for
 * it, nearest first, in case it isn't in the next list.
 */
export function whatTheyAreOn(section: HTMLElement | null): Stay {
  const area = areaOf(section);
  const scroll = area?.scrollTop ?? 0;
  const rows = rowsOf(section);
  const { activeElement: el, body } = document;
  const inRow = el ? rows.findIndex((row) => row.contains(el)) : -1;
  const focused = rows[inRow] ? nameOf(rows[inRow]) : null;
  if (!area || scroll < 1) return { marks: [], focused, scroll };
  const marks: Mark[] = [];
  let at = -1;
  if (el && el !== body && area.contains(el) && shows(area, el)) {
    at = inRow;
    if (at < 0) marks.push({ el, top: topOf(el) });
  }
  if (at < 0) at = rows.findIndex((row) => shows(area, row));
  if (at >= 0)
    for (let by = 0; by < rows.length; by++)
      for (const row of by === 0 ? [rows[at]] : [rows[at + by], rows[at - by]])
        if (row) marks.push({ row: nameOf(row), top: topOf(row) });
  return { marks, focused, scroll };
}

/**
 * How far the person has scrolled since, heard of or not. A shorter page ends
 * sooner: the browser moved it then, not the person.
 */
function scrolledBy(area: Element, { scroll }: Stay): number {
  const now = area.scrollTop;
  const cut = now < scroll && now >= area.scrollHeight - area.clientHeight;
  return cut || Math.abs(now - scroll) < 1 ? 0 : now - scroll;
}

/** Whether the page has been scrolled since, by anyone but Hum. */
export function hasScrolled(section: HTMLElement | null, stay: Stay): boolean {
  const area = areaOf(section);
  return area !== null && scrolledBy(area, stay) !== 0;
}

/** How many of a list's rows must be drawn: to the one with focus and the one kept still. */
export function rowsToDraw(
  { marks, focused }: Stay,
  names: readonly string[],
): number {
  const at = new Map(names.map((name, n) => [name, n]));
  const kept = marks.find((mark) =>
    "el" in mark ? mark.el.isConnected : at.has(mark.row),
  );
  return (
    1 +
    Math.max(
      at.get(focused ?? "") ?? -1,
      kept && "row" in kept ? (at.get(kept.row) ?? -1) : -1,
    )
  );
}

/**
 * Puts what the person is on back where it was on screen. Their own scroll can
 * be ahead of its event, so what they are on has moved by that much since.
 * `short` when the page ends too soon to scroll that far.
 */
export function keepStill(
  section: HTMLElement | null,
  stay: Stay,
): { stay: Stay; short: boolean } {
  const area = areaOf(section);
  if (!area) return { stay, short: false };
  const by = scrolledBy(area, stay);
  if (by !== 0 && area.scrollTop < 1)
    return { stay: whatTheyAreOn(section), short: false };
  const marks = stay.marks.map((mark) => ({ ...mark, top: mark.top - by }));
  const rows = new Map(rowsOf(section).map((row) => [nameOf(row), row]));
  let short = false;
  for (const mark of marks) {
    const el =
      "row" in mark
        ? rows.get(mark.row)
        : mark.el.isConnected
          ? mark.el
          : undefined;
    if (!el) continue;
    area.scrollBy({ top: topOf(el) - mark.top, behavior: "instant" });
    short = topOf(el) - mark.top >= 1;
    break;
  }
  return {
    stay:
      by !== 0 && !short
        ? whatTheyAreOn(section)
        : { ...stay, marks, scroll: area.scrollTop },
    short,
  };
}

/** Focus on a row, with the page left where it is. */
export function focusRecord(section: HTMLElement | null, record: string) {
  const button = rowOf(section, record)?.querySelector("button");
  button?.focus({ preventScroll: true });
  return Boolean(button);
}

/**
 * The browser may keep some row still by its own rule, and not every browser
 * does. While Hum keeps a place it is the only one that moves the page.
 */
export function onlyHumKeepsStill(section: HTMLElement | null): () => void {
  const undo: (() => void)[] = [];
  for (let at = section?.parentElement; at; at = at.parentElement) {
    const { style } = at;
    const was = style.overflowAnchor;
    style.overflowAnchor = "none";
    undo.push(() => {
      style.overflowAnchor = was;
    });
  }
  return () => {
    for (const each of undo) each();
  };
}
