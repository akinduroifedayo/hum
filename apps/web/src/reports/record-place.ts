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

/** Puts the opened row back where it was, with focus on it. */
function returnToRecord(
  page: HTMLElement | null,
  place: RecordPlace | null,
): boolean {
  const row = place && rowOf(page, place.record);
  if (!place || !row) return false;
  let area = row.parentElement;
  while (
    area &&
    !(
      area.scrollHeight > area.clientHeight &&
      /auto|scroll/.test(getComputedStyle(area).overflowY)
    )
  )
    area = area.parentElement;
  (area ?? document.scrollingElement)?.scrollBy({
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
