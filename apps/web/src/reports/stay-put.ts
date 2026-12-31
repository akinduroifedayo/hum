import { areaOf, pageTop, type RecordPlace, rowOf } from "./record-place.ts";

/** Something on the page, and where it was on screen. */
type Mark = ({ row: string } | { el: Element }) & { top: number };

/**
 * What a person is on, to keep still while a list above, below or around it
 * is read again. The first of the marks still on the page is the one kept.
 */
export interface Stay {
  marks: readonly Mark[];
  /** How far down the page was, so a scroll since can be told apart. */
  scroll: number;
}

/** A person put back on the row they left, wherever that is in the list. */
export const onRecord = (
  section: HTMLElement | null,
  { record, top }: RecordPlace,
): Stay => ({ marks: [{ row: record, top }], scroll: pageTop(section) });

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
 * What the person is on now: what has focus, if it shows; else the first row
 * that shows. At the top of the page, or with no row in view, that is nothing,
 * and the page stays as far down as it is. A row's neighbours stand in for it,
 * nearest first, in case it isn't in the next list.
 */
export function whatTheyAreOn(section: HTMLElement | null): Stay {
  const area = areaOf(section);
  const scroll = area?.scrollTop ?? 0;
  if (!area) return { marks: [], scroll };
  const rows = rowsOf(section);
  const { activeElement: focused, body } = document;
  const marks: Mark[] = [];
  let at = -1;
  if (
    focused &&
    focused !== body &&
    area.contains(focused) &&
    shows(area, focused)
  ) {
    at = rows.findIndex((row) => row.contains(focused));
    if (at < 0) marks.push({ el: focused, top: topOf(focused) });
  }
  if (at < 0 && scroll >= 1) at = rows.findIndex((row) => shows(area, row));
  if (at >= 0)
    for (let by = 0; by < rows.length; by++)
      for (const row of by === 0 ? [rows[at]] : [rows[at + by], rows[at - by]])
        if (row) marks.push({ row: nameOf(row), top: topOf(row) });
  return { marks, scroll };
}

/** Whether the page has been scrolled since, by anyone but Hum. */
export const hasScrolled = (section: HTMLElement | null, { scroll }: Stay) =>
  Math.abs(pageTop(section) - scroll) >= 1;

/** The row to be kept still, by the names in a list; null when it's no row. */
export function rowToKeep(
  { marks }: Stay,
  names: readonly string[],
): string | null {
  const there = new Set(names);
  for (const mark of marks) {
    if ("el" in mark) {
      if (mark.el.isConnected) return null;
    } else if (there.has(mark.row)) return mark.row;
  }
  return null;
}

/**
 * Puts what the person is on back where it was on screen. Their own scroll can
 * be ahead of its event, so what they are on has moved by that much since.
 */
export function keepStill(
  section: HTMLElement | null,
  stay: Stay,
): { stay: Stay; scrolled: boolean } {
  const area = areaOf(section);
  if (!area) return { stay, scrolled: false };
  const now = area.scrollTop;
  // A shorter page ends sooner. The browser moved it then, not the person.
  const cut = now < stay.scroll && now >= area.scrollHeight - area.clientHeight;
  const by = cut ? 0 : now - stay.scroll;
  const scrolled = Math.abs(by) >= 1;
  if (scrolled && now < 1) return { stay: whatTheyAreOn(section), scrolled };
  const rows = new Map(rowsOf(section).map((row) => [nameOf(row), row]));
  for (const mark of stay.marks) {
    const el =
      "row" in mark
        ? rows.get(mark.row)
        : mark.el.isConnected
          ? mark.el
          : undefined;
    if (!el) continue;
    area.scrollBy({ top: topOf(el) - (mark.top - by), behavior: "instant" });
    break;
  }
  return {
    stay: scrolled
      ? whatTheyAreOn(section)
      : { ...stay, scroll: area.scrollTop },
    scrolled,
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
