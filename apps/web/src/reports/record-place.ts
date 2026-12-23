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

/** Puts the opened row back where it was, with focus on it. */
export function returnToRecord(
  page: HTMLElement | null,
  place: RecordPlace | null,
): boolean {
  const row = place && rowOf(page, place.record);
  if (!place || !row) return false;
  areaOf(row.parentElement)?.scrollBy({
    top: row.getBoundingClientRect().top - place.top,
    behavior: "instant",
  });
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
