import { type RefObject, useCallback, useLayoutEffect, useRef } from "react";

// Where focus goes on the PM compliance page when what had it goes away (#1709).

/** Gives focus to what a script alone may reach, and scrolls no more than it must. */
function take(node: HTMLElement | null | undefined): HTMLElement | null {
  if (!node) return null;
  if (node.tabIndex < 0 && !node.hasAttribute("tabindex")) node.tabIndex = -1;
  node.focus({ preventScroll: true });
  if (document.activeElement !== node) return null;
  node.scrollIntoView({
    block: "nearest",
    inline: "nearest",
    behavior: "instant",
  });
  return node;
}

const rowsIn = (list: HTMLElement | null) => [
  ...(list?.querySelectorAll<HTMLElement>("[data-row]") ?? []),
];

/** A row takes focus where it says so, else on what opens it. */
const takeRow = (row: HTMLElement | undefined) =>
  take(
    row?.querySelector<HTMLElement>("[data-lands]") ??
      row?.querySelector<HTMLElement>("button") ??
      row,
  );

/**
 * `Show all` goes away as it is pressed, so focus goes to the first row it
 * added. Call the answer on the press; `shown` is how many rows there are.
 */
export function useShowAll(
  list: RefObject<HTMLElement | null>,
  shown: number,
): () => void {
  const from = useRef<number | null>(null);
  useLayoutEffect(() => {
    const at = from.current;
    from.current = null;
    if (at !== null && at < shown) takeRow(rowsIn(list.current)[at]);
  }, [list, shown]);
  return () => {
    from.current = shown;
  };
}

/**
 * The chosen tab is always in view (DESIGN.md, Tabs), also after a press on
 * one cut off at the edge. It moves the strip alone, never the page.
 */
export function useTabInView(
  panel: RefObject<HTMLElement | null>,
  tab: string,
) {
  useLayoutEffect(() => {
    void tab;
    const strip = panel.current?.querySelector<HTMLElement>('[role="tablist"]');
    const chosen = strip?.querySelector('[aria-selected="true"]');
    if (!strip || !chosen || strip.scrollWidth <= strip.clientWidth) return;
    const seen = strip.getBoundingClientRect();
    const box = chosen.getBoundingClientRect();
    const { paddingLeft, paddingRight } = getComputedStyle(strip);
    const before = seen.left + Number.parseFloat(paddingLeft) - box.left;
    const after = box.right - seen.right + Number.parseFloat(paddingRight);
    if (before > 0) strip.scrollLeft -= before;
    else if (after > 0) strip.scrollLeft += after;
  }, [panel, tab]);
}

interface Left {
  siteId: string;
  /** The row's machine and which of its buttons opened the form. */
  id: string;
  kind: string;
  /** The list as it was, to find the row's neighbours. */
  rows: string[];
  /** Where focus was put, once it was. */
  at: HTMLElement | null;
  /** The form was taken away, so focus keeps to the coverage heading. */
  taken?: true;
}

/**
 * Notes, as the form goes, whether focus was still in it or in the question
 * over it, the only dialogs then open. Later is too late.
 */
export function useHadFocus(had: RefObject<boolean>) {
  useLayoutEffect(
    () => () => {
      had.current = !!document.activeElement?.closest("dialog");
    },
    [had],
  );
}

const idOf = (row: HTMLElement) => row.dataset.record ?? "";

/** The row's own button, else the next row, the one before, or the open tab. */
function inList(list: HTMLElement, { id, kind, rows }: Left) {
  const now = rowsIn(list);
  const find = (of: string) => now.findIndex((row) => idOf(row) === of);
  const own = now[find(id)];
  if (own)
    return (
      take(
        own.querySelector<HTMLElement>(`[data-act="${kind}"]`) ??
          own.querySelector<HTMLElement>("[data-act]"),
      ) ?? takeRow(own)
    );
  const was = rows.indexOf(id);
  const next = rows.slice(was + 1).find((of) => find(of) >= 0);
  const last = rows.slice(0, was).findLast((of) => find(of) >= 0);
  const row =
    next !== undefined
      ? now[find(next)]
      : last !== undefined
        ? // A row from past the end may have come in after it.
          (now[find(last) + 1] ?? now[find(last)])
        : now[0];
  return (
    takeRow(row) ??
    take(list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]'))
  );
}

/** The coverage card: it is on the page, heading first, whatever coverage is. */
const coverCard = (page: HTMLElement) =>
  page.querySelector(".pmp-cards")?.lastElementChild;

/** Coverage is gone: `Try again`, or the line that says why. */
function inStead(page: HTMLElement) {
  const card = coverCard(page);
  if (!card) return null;
  return (
    take(card.querySelector<HTMLElement>("button, .pmp-none")) ??
    take(card as HTMLElement)
  );
}

/**
 * Keeps a person where they were in `Machines now` once the exception form
 * has closed (DESIGN.md, Dialogs (web)). The button that opened it may have
 * left with its row, and the whole list may go while coverage isn't now; focus
 * follows what stands there, until the person puts it somewhere else. Call the
 * answer as the form opens.
 *
 * `taken` counts the times Hum closed the form because the right to it was
 * lost. Someone may still be typing then, so focus goes to the coverage
 * heading, where a key does nothing, and only from inside the form.
 */
export function useActReturn(
  page: RefObject<HTMLElement | null>,
  siteId: string,
  open: boolean,
  taken: number,
  hadFocus: RefObject<boolean>,
): (kind: string, id: string) => void {
  const left = useRef<Left | null>(null);
  const seen = useRef(taken);
  // Each commit may take away what has focus.
  useLayoutEffect(() => {
    if (seen.current !== taken) {
      seen.current = taken;
      if (left.current)
        left.current = hadFocus.current
          ? { ...left.current, taken: true }
          : null;
    }
    const was = left.current;
    if (!was || open) return;
    const active = document.activeElement;
    const fell = !active?.isConnected || active === document.body;
    const moved = was.at && (was.at.isConnected ? active !== was.at : !fell);
    if (moved || was.siteId !== siteId || !page.current) {
      left.current = null;
      return;
    }
    if (was.at?.isConnected) return;
    if (was.taken) {
      was.at = take(coverCard(page.current)?.querySelector<HTMLElement>("h2"));
      return;
    }
    const list = page.current.querySelector<HTMLElement>("[data-machines]");
    was.at = list ? inList(list, was) : inStead(page.current);
  });
  return useCallback(
    (kind, id) => {
      const list = page.current?.querySelector<HTMLElement>("[data-machines]");
      left.current = {
        siteId,
        id,
        kind,
        rows: rowsIn(list ?? null).map(idOf),
        at: null,
      };
    },
    [page, siteId],
  );
}
