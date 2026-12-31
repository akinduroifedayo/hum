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
 * `short` when the page ends too soon to scroll that far. `by` is how far Hum
 * scrolled.
 */
export function keepStill(
  section: HTMLElement | null,
  stay: Stay,
): { stay: Stay; short: boolean; by: number } {
  const area = areaOf(section);
  if (!area) return { stay, short: false, by: 0 };
  const by = scrolledBy(area, stay);
  if (by !== 0 && area.scrollTop < 1)
    return { stay: whatTheyAreOn(section), short: false, by: 0 };
  const marks = stay.marks.map((mark) => ({ ...mark, top: mark.top - by }));
  const from = area.scrollTop;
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
    by: area.scrollTop - from,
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

/** How far each key goes: up, down, or not at all. */
function keyGoes({ key, shiftKey, target }: KeyboardEvent): number {
  const on = target instanceof Element ? target : null;
  // These have a use of their own for the keys that scroll a page.
  if (on?.closest("input,select,textarea,[role=slider],[role=radio]")) return 0;
  if (key === " ") return on?.closest("button,a") ? 0 : shiftKey ? -1 : 1;
  if (["ArrowUp", "PageUp", "Home"].includes(key)) return -1;
  return ["ArrowDown", "PageDown", "End"].includes(key) ? 1 : 0;
}

/** Whether something can scroll up (-1) or down (1) from where it is. */
const canGo = (el: Element, way: number) =>
  way < 0
    ? el.scrollTop >= 1
    : el.scrollTop + el.clientHeight <= el.scrollHeight - 1;

/** Whether an input that goes that way scrolls this page, not a part of it. */
function goesTo(area: Element, target: EventTarget | null, way: number) {
  if (way === 0 || !canGo(area, way)) return false;
  let at = target instanceof Element ? target : null;
  if (!at || at === document.body) return true;
  for (; at && at !== area; at = at.parentElement)
    if (
      at.scrollHeight > at.clientHeight &&
      /auto|scroll/.test(getComputedStyle(at).overflowY) &&
      canGo(at, way)
    )
      return false;
  return at === area;
}

/**
 * Lets a person's own scroll win over Hum's, however late the page shows it.
 *
 * The browser takes a wheel, a finger or a key and scrolls on its own. It tells
 * the page at the start of its next frame: the new `scrollTop`, then `scroll`,
 * then the frame's callbacks, with the input itself in that frame. Rows drawn in between are
 * drawn from the old `scrollTop`, and the browser adds Hum's scroll to theirs.
 * A scroll that reached the top of the old list so ends as far down as Hum
 * scrolled. It is known by that: it was made before the new rows showed, and
 * is at or past what was the top. They wanted the top, so that is where it goes.
 */
export function followScroll(
  section: () => HTMLElement | null,
  /** Something they did that scrolls the page, heard of before it shows. */
  onScrolling: () => void,
): { scrolledByHum: (by: number) => void; stop: () => void } {
  /** Where the top of the list they were looking at is now, while it matters. */
  let oldTop: number | null = null;
  /** How far down Hum left the page. */
  let left = 0;
  /** When the new rows had shown: input made later is about what they see now. */
  let shownAt = Number.POSITIVE_INFINITY;
  let draws = 0;
  /** An input they made is still scrolling the page. */
  let going = false;
  let finger: { x: number; y: number } | null = null;
  // Without this event, each input is taken to have ended before the next.
  const tellsEnd = "onscrollend" in window;

  const acts = (way: number, event: Event) => {
    const area = areaOf(section());
    const fresh = event.timeStamp > shownAt;
    if (fresh && !(going && tellsEnd)) oldTop = null;
    if (!area || !goesTo(area, event.target, way)) return;
    going = true;
    onScrolling();
  };
  const hear: { [type: string]: (event: never) => void } = {
    wheel: (event: WheelEvent) => {
      const { deltaX, deltaY, ctrlKey } = event;
      const across = Math.abs(deltaX) > Math.abs(deltaY);
      acts(ctrlKey || across ? 0 : Math.sign(deltaY), event);
    },
    keydown: (event: KeyboardEvent) => acts(keyGoes(event), event),
    touchstart: ({ touches: [at] }: TouchEvent) => {
      finger = at ? { x: at.clientX, y: at.clientY } : null;
    },
    touchmove: (event: TouchEvent) => {
      const [at] = event.touches;
      if (!at || !finger) return;
      const [x, y] = [at.clientX - finger.x, at.clientY - finger.y];
      if (Math.abs(y) > Math.abs(x)) acts(-Math.sign(y), event);
    },
    pointerdown: (event: PointerEvent) => {
      if (event.timeStamp > shownAt) [oldTop, going] = [null, false];
    },
    // Focus moves the page to show itself. That is not a scroll of theirs.
    focusin: () => {
      if (!going) oldTop = null;
    },
    scroll: () => {
      const area = areaOf(section());
      if (!area || oldTop === null || left - area.scrollTop < 1) return;
      going = true;
      if (area.scrollTop > oldTop + 1) return;
      oldTop = null;
      area.scrollTo({ top: 0, behavior: "instant" });
    },
    scrollend: () => {
      going = false;
    },
  };
  const all = { capture: true, passive: true };
  for (const type in hear)
    window.addEventListener(type, hear[type] as EventListener, all);
  return {
    scrolledByHum(by) {
      const area = areaOf(section());
      if (!area || Math.abs(by) < 1) return;
      oldTop = (oldTop ?? 0) + by;
      left = area.scrollTop;
      shownAt = Number.POSITIVE_INFINITY;
      const draw = ++draws;
      // The next frame draws the rows. By the one after, they have shown.
      requestAnimationFrame(() =>
        requestAnimationFrame((at) => {
          if (draw !== draws) return;
          shownAt = at;
          // A scroll begun before would have moved the page by now.
          if (Math.abs(area.scrollTop - left) < 1) going = false;
        }),
      );
    },
    stop() {
      for (const type in hear)
        window.removeEventListener(type, hear[type] as EventListener, all);
    },
  };
}
