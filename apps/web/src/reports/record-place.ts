import { type RefObject, useEffect } from "react";

/** The record a person opened from a list, and where its row was on screen. */
export interface RecordPlace {
  /** The record's own row, `data-record`. */
  record: string;
  top: number;
}

const rowOf = (page: HTMLElement | null, record: string) =>
  page?.querySelector<HTMLElement>(`[data-record="${CSS.escape(record)}"]`) ??
  null;

export const recordPlace = (
  page: HTMLElement | null,
  record: string,
): RecordPlace => ({
  record,
  top: rowOf(page, record)?.getBoundingClientRect().top ?? 0,
});

/** A control that opened a sheet, for a page drawn again since. */
export interface OpenerPlace {
  /** What it opens, its `data-opens`. */
  opens: string;
  /** Which one, when several on the page open the same. */
  nth: number;
  /** Where it was on screen. */
  top: number;
}

const openersOf = (page: HTMLElement | null, opens: string) =>
  [
    ...(page?.querySelectorAll<HTMLElement>(
      `[data-opens="${CSS.escape(opens)}"]`,
    ) ?? []),
  ].filter((el) => !el.closest("dialog") && el.getClientRects().length > 0);

/** The first control stands in for an opener without a key of its own. */
export function openerPlace(
  page: HTMLElement | null,
  opens: string,
  opener: HTMLElement | null,
): OpenerPlace | null {
  const all = openersOf(page, opens);
  const nth = Math.max(
    0,
    all.findIndex((el) => el === opener),
  );
  const top = all[nth]?.getBoundingClientRect().top;
  return top === undefined ? null : { opens, nth, top };
}

/** That control on the page as it is now, scrolled to where it was. */
export function returnToOpener(
  page: HTMLElement | null,
  place: OpenerPlace | null,
): HTMLElement | null {
  const all = place ? openersOf(page, place.opens) : [];
  const opener = all[place?.nth ?? 0] ?? all[0] ?? null;
  if (place && opener) scrollBackTo(areaOf(page), opener, place.top);
  return opener;
}

const scrollBackTo = (area: Element | null, el: Element, top: number) =>
  area?.scrollBy({
    top: el.getBoundingClientRect().top - top,
    behavior: "instant",
  });

/** What scrolls a part of the page. */
function areaOf(part: Element | null): Element | null {
  let area = part;
  while (
    area &&
    !(
      area.scrollHeight > area.clientHeight &&
      /auto|scroll/.test(getComputedStyle(area).overflowY)
    )
  )
    area = area.parentElement;
  return area ?? document.scrollingElement;
}

/** How far down a page is. */
export const pageTop = (page: HTMLElement | null): number =>
  areaOf(page)?.scrollTop ?? 0;

export const toPageTop = (page: HTMLElement | null, top: number): void =>
  areaOf(page)?.scrollTo({ top, behavior: "instant" });

/** Keeps a row where it was on screen when rows above it come or go. */
export function keepRecord(page: HTMLElement | null, place: RecordPlace): void {
  const row = rowOf(page, place.record);
  if (row) scrollBackTo(areaOf(row.parentElement), row, place.top);
}

/** Puts the opened row back where it was, with focus on it. */
export function returnToRecord(
  page: HTMLElement | null,
  place: RecordPlace | null,
): boolean {
  const row = place && rowOf(page, place.record);
  if (!place || !row) return false;
  scrollBackTo(areaOf(row.parentElement), row, place.top);
  row.querySelector("button")?.focus({ preventScroll: true });
  return true;
}

/** Starts a page at the record it was left from, or at its heading. */
export function useRecordReturn(
  page: RefObject<HTMLElement | null>,
  heading: RefObject<HTMLElement | null>,
  place: RefObject<RecordPlace | null>,
): void {
  useEffect(() => {
    if (!returnToRecord(page.current, place.current))
      heading.current?.focus({ preventScroll: true });
    const done = setTimeout(() => {
      place.current = null;
    });
    return () => clearTimeout(done);
  }, [page, heading, place]);
}
