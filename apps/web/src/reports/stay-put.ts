import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { areaOf, pageTop, type RecordPlace, rowOf } from "./record-place.ts";

/** Something on the page, and where it was on screen. */
type Mark = ({ row: string } | { el: Element }) & { top: number };

/** What a person is on, to keep still while a list around it is read again. */
export interface Stay {
  /** What is kept still, or null for only the page. */
  mark: Mark | null;
  /** Where Hum knows the page to be. Anywhere else, something has moved it. */
  scroll: number;
  /** The window then. A browser may move the page as that changes. */
  size: string;
}

/** A person put back on the row they left, wherever that is in the list. */
export const onRecord = (
  section: HTMLElement | null,
  { record, top }: RecordPlace,
): Stay => ({
  mark: { row: record, top },
  scroll: pageTop(section),
  size: windowSize(),
});

/** Nothing on it is kept still, but where the page is, is known. */
export const onlyThePage = (section: HTMLElement | null): Stay => ({
  mark: null,
  scroll: pageTop(section),
  size: windowSize(),
});

const rowsOf = (section: HTMLElement | null) => [
  ...(section?.querySelectorAll<HTMLElement>("[data-record]") ?? []),
];
const nameOf = (row: HTMLElement) => row.dataset.record ?? "";
const topOf = (el: Element) => el.getBoundingClientRect().top;

/** What has focus, and where it was when it was last looked at. */
export interface Focus {
  el: Element;
  /** The name of the row it is in. */
  row: string | null;
  top: number;
  height: number;
  across: number;
  scroll: number;
  /** The person's window. What they put out of view by changing it is theirs. */
  size: string;
}

export const windowSize = () => `${window.innerWidth} ${window.innerHeight}`;

/** From where to where the page shows, clear of anything that sticks over it. */
function sight(section: Element | null, area: Element, across: number) {
  const page = area === document.scrollingElement;
  const top = page ? 0 : topOf(area);
  let from = Math.max(0, top);
  let to = Math.min(window.innerHeight, top + area.clientHeight);
  const stuckAt = (y: number) => {
    let at = document.elementFromPoint(across, y);
    // What holds the list itself, such as the drawer, isn't over it.
    for (; at && at !== area && !at.contains(section); at = at.parentElement)
      if (/sticky|fixed/.test(getComputedStyle(at).position))
        return area.contains(at) ? at.getBoundingClientRect() : null;
    return null;
  };
  from = Math.max(from, stuckAt(from + 1)?.bottom ?? 0);
  to = Math.min(to, stuckAt(to - 1)?.top ?? to);
  return { from, to };
}

type Box = Pick<Focus, "top" | "height" | "across">;
const boxOf = (el: Element): Box => {
  const { top, bottom, left, right } = el.getBoundingClientRect();
  return { top, height: bottom - top, across: (left + right) / 2 };
};
/** How much of its height shows. */
function shown(section: Element | null, area: Element, box: Box): number {
  const { from, to } = sight(section, area, box.across);
  return Math.min(box.top + box.height, to) - Math.max(box.top, from);
}

/** Whether a person can see it: at least half of its height shows. */
export function inSight(section: HTMLElement | null, el: Element | null) {
  const area = areaOf(section);
  if (!area || !el?.isConnected) return false;
  const box = boxOf(el);
  return shown(section, area, box) >= box.height / 2;
}

export const nothingHasFocus = () =>
  document.activeElement === null || document.activeElement === document.body;

/**
 * Whether Hum's own update took focus: what the person last had it on has gone
 * from the page, or can't have focus any more, and nothing has it now. That
 * nothing has focus proves nothing by itself: they can have pressed a blank
 * part of the page, or selected words.
 */
export const tookFocus = (had: Element | null): boolean =>
  had !== null &&
  nothingHasFocus() &&
  (!had.isConnected || (had as Partial<HTMLButtonElement>).disabled === true);

/**
 * What the person last had focus on, through any update of Hum's. Null once
 * they leave it for nothing.
 */
export function useHadFocus(): RefObject<Element | null> {
  const had = useRef<Element | null>(null);
  // Read before this update changes the page. With the browser's Find bar open
  // no event tells of a match that lets go of what had focus.
  if (nothingHasFocus() && !tookFocus(had.current)) had.current = null;
  useLayoutEffect(() => {
    const note = () => {
      had.current = nothingHasFocus() ? null : document.activeElement;
    };
    const hear = ({ type }: Event) => {
      if (type !== "focusout") return note();
      // What Hum takes away tells of it just before it has gone. Anything that
      // is still there after that lost focus some other way, such as a press on
      // nothing.
      queueMicrotask(() => {
        if (!tookFocus(had.current)) note();
      });
    };
    note();
    const heard = ["focusin", "focusout", "pointerdown"];
    const all = { capture: true, passive: true };
    for (const type of heard) window.addEventListener(type, hear, all);
    return () => {
      for (const type of heard) window.removeEventListener(type, hear, all);
    };
  }, []);
  return had;
}

/**
 * Each update makes up for the focus it took, or nothing does: a later one
 * never does it for it. Goes after every effect that asks for that.
 */
export function useOneUpdate(had: RefObject<Element | null>): void {
  useEffect(() => {
    if (had.current?.isConnected === false) had.current = null;
  });
}

/** How far Hum's ring on a heading lies around it. */
const RING = 5;

const unring = ({ currentTarget }: Event) =>
  (currentTarget as HTMLElement).toggleAttribute("data-ring", false);

/** How far the page has to move, at least, to show all of it, ring and all. */
function awayFrom(section: HTMLElement | null, el: Element): number {
  const area = areaOf(section);
  if (!area) return 0;
  const { top, height, across } = boxOf(el);
  const { from, to } = sight(section, area, across);
  const [over, under] = [top - RING - from, top + height + RING - to];
  return over < 0 ? over : Math.max(0, Math.min(over, under));
}

/** Moves the page by the least that shows all of it, if some of it is hidden. */
export function showWhole(section: HTMLElement | null, el: Element) {
  const by = awayFrom(section, el);
  if (by !== 0) areaOf(section)?.scrollBy({ top: by, behavior: "instant" });
}

/**
 * Focus on a heading, which then shows Hum's ring where a key was used. After
 * a press of theirs the browser may bring it into view.
 */
export function ringHeading(heading: HTMLElement | null, preventScroll = true) {
  if (!heading) return;
  heading.toggleAttribute("data-ring", true);
  heading.addEventListener("blur", unring, { once: true });
  heading.focus({ preventScroll });
}

/**
 * Focus once access was refused and that took it: the list's heading, or the
 * page's if only that shows whole, ring and all. With neither whole the page
 * moves by the least that shows all of the list's.
 */
export function focusAfterRefusal(
  section: HTMLElement | null,
  /** The list's heading, where it is still on the page. */
  list: HTMLElement | null,
  /** The page's, unless the list lies over it. */
  page: HTMLElement | null,
) {
  if (
    !list ||
    (awayFrom(section, list) !== 0 &&
      page?.isConnected &&
      awayFrom(section, page) === 0)
  )
    return ringHeading(page);
  ringHeading(list);
  showWhole(section, list);
}

/** What has focus on the page now, or null for nothing on it. */
export function focusNow(section: HTMLElement | null): Focus | null {
  const area = areaOf(section);
  const { activeElement: el, body } = document;
  if (!area || !el || el === body || !area.contains(el)) return null;
  const row = rowsOf(section).find((row) => row.contains(el));
  return {
    el,
    row: row ? nameOf(row) : null,
    ...boxOf(el),
    scroll: area.scrollTop,
    size: windowSize(),
  };
}

/**
 * Whether Hum's own update, not the person, put what has focus out of view
 * since: it showed more then, and less than half of it shows now. They may
 * have scrolled it away themselves, heard of or not, or changed the window.
 */
export function putOutOfSight(
  section: HTMLElement | null,
  was: Focus,
): boolean {
  const area = areaOf(section);
  const there = was.el.isConnected;
  if (!area || was.size !== windowSize()) return false;
  if (there ? document.activeElement !== was.el : !tookFocus(was.el))
    return false;
  const { by, cut } = movedBy(area, was);
  const before = shown(section, area, {
    ...was,
    top: was.top - (cut ? 0 : by),
  });
  if (before < 1) return false;
  if (!there) return true;
  const now = shown(section, area, boxOf(was.el));
  return now < was.height / 2 && before - now >= 1;
}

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
 * view the page stays as far down as it is.
 */
export function whatTheyAreOn(section: HTMLElement | null): Stay {
  const area = areaOf(section);
  const scroll = area?.scrollTop ?? 0;
  const rows = rowsOf(section);
  const { activeElement: el, body } = document;
  const inRow = el ? rows.findIndex((row) => row.contains(el)) : -1;
  const size = windowSize();
  let mark: Mark | null = null;
  if (area && scroll >= 1) {
    const on = el && el !== body && area.contains(el) && shows(area, el);
    const row = on ? rows[inRow] : rows.find((row) => shows(area, row));
    if (row) mark = { row: nameOf(row), top: topOf(row) };
    else if (on) mark = { el, top: topOf(el) };
  }
  return { mark, scroll, size };
}

/** How far the page has moved since, and whether that is only its end coming up. */
function movedBy(area: Element, { scroll }: Pick<Stay, "scroll">) {
  const by = area.scrollTop - scroll;
  const end = area.scrollHeight - area.clientHeight;
  return {
    by: Math.abs(by) < 1 ? 0 : by,
    cut: by < 0 && area.scrollTop >= end,
  };
}

/**
 * Whether the page has moved from where Hum knows it to be, and why isn't
 * known: a person may have scrolled it, and the page need not have heard.
 * It is known when the page got shorter and ends here (`cut`), when the window
 * changed size, and when the browser showed what has just been given focus.
 */
export function hasMoved(
  section: HTMLElement | null,
  stay: Stay,
  /** What was given focus since, by anyone but Hum. */
  given: Element | null,
): "no" | "cut" | "known" | "unknown" {
  const area = areaOf(section);
  if (!area) return "no";
  const { by, cut } = movedBy(area, stay);
  if (by === 0) return "no";
  if (cut) return "cut";
  if (stay.size !== windowSize()) return "known";
  if (!given || given !== document.activeElement) return "unknown";
  // A press on its scrollbar can give focus to what is around it.
  if (given === area || !area.contains(given)) return "unknown";
  const { top, bottom } = given.getBoundingClientRect();
  const from = area === document.scrollingElement ? 0 : topOf(area);
  const to = from + area.clientHeight;
  const inView = (down: number) =>
    top + down >= from - 1 && bottom + down <= to + 1;
  if (bottom - top <= area.clientHeight || inView(0))
    return !inView(by) && inView(0) ? "known" : "unknown";
  // Taller than the view, it can't all show. A browser leaves one that fills
  // the view, and puts any other in the middle or with an edge at the view's.
  if (top + by <= from + 1 && bottom + by >= to - 1) return "unknown";
  const [over, under] = [top - from, bottom - to];
  const put = [over, under, (over + under) / 2];
  return put.some((off) => Math.abs(off) <= 1) ? "known" : "unknown";
}

/**
 * A press on a scrollbar gives focus to what is around the part that scrolls,
 * and in a dialog that is the dialog, so Tab would start at its top. Focus
 * stays where it was instead. What scrolls covers all of it but the scrollbar.
 */
export function scrollbarPressed(event: {
  target: EventTarget;
  currentTarget: Element;
  preventDefault: () => void;
}) {
  const { target, currentTarget: part } = event;
  if (target === part && part.scrollHeight > part.clientHeight)
    event.preventDefault();
}

/**
 * Puts what the person is on back where it was on screen. `short` when the
 * page ends too soon to scroll that far. `by` is how far Hum scrolled.
 */
export function keepStill(
  section: HTMLElement | null,
  stay: Stay,
): { stay: Stay; short: boolean; by: number } {
  const area = areaOf(section);
  if (!area) return { stay, short: false, by: 0 };
  const from = area.scrollTop;
  const { mark } = stay;
  const el = mark && ("row" in mark ? rowOf(section, mark.row) : mark.el);
  let short = false;
  if (mark && el?.isConnected) {
    area.scrollBy({ top: topOf(el) - mark.top, behavior: "instant" });
    short = topOf(el) - mark.top >= 1;
  }
  return {
    stay: { ...stay, scroll: area.scrollTop, size: windowSize() },
    short,
    by: area.scrollTop - from,
  };
}

const heightOf = (el: Element) => {
  const { top, bottom } = el.getBoundingClientRect();
  return bottom - top;
};

/** What gets taller or shorter as the rows change, apart from the rows. */
export interface Grows {
  /** What is over the rows, and the part of it that grows. */
  over: number;
  from: Element | null;
  /** What is under them. */
  under: number;
}

/** How tall each row is now, and will be, by its name. */
function sizesOf(section: HTMLElement | null) {
  const rows = rowsOf(section);
  const names = rows.map(nameOf);
  const was = new Map(rows.map((row) => [nameOf(row), heightOf(row)]));
  const will = new Map(was);
  for (const el of section?.querySelectorAll<HTMLElement>("[data-coming]") ??
    [])
    will.set(el.dataset.coming ?? "", heightOf(el));
  return { rows, names, was, will };
}
const sum = (sizes: Map<string, number>, of: readonly string[]) =>
  of.reduce((all, name) => all + (sizes.get(name) ?? 0), 0);

/** How much taller the list gets once these rows take the others' place. */
export function tallerBy(
  section: HTMLElement | null,
  next: readonly string[],
  { over, under }: Pick<Grows, "over" | "under">,
): number {
  const { names, was, will } = sizesOf(section);
  return over + sum(will, next) - sum(was, names) + under;
}

/** The last thing in a part. A layer over it has no place among them. */
function lastIn(part: Element): Element {
  let el = part.lastElementChild;
  while (el && getComputedStyle(el).position === "absolute")
    el = el.previousElementSibling;
  return el ?? part;
}

/** How tall a part is by what is in it, where it's stretched beside another. */
export function ownHeight(part: HTMLElement): number {
  const last = lastIn(part).getBoundingClientRect().bottom;
  const pad = Number.parseFloat(getComputedStyle(part).paddingBottom) || 0;
  return last - topOf(part) + pad;
}

/**
 * How far Hum will scroll to keep what the person is on still once these rows
 * take the place of those there. Null unless every row that shows then keeps
 * its place and its size, and no other comes to show beside them. It is worked
 * out before that. What is new or has changed is already laid out on the page,
 * unseen, as `data-coming`.
 */
export function plannedScroll(
  section: HTMLElement | null,
  { mark }: Stay,
  /** The names of all that will be drawn, in order. */
  next: readonly string[],
  grows: Grows,
): number | null {
  const area = areaOf(section);
  if (!area || !section) return 0;
  const { rows, names, was, will } = sizesOf(section);
  const page = area === document.scrollingElement ? 0 : topOf(area);
  const end = page + area.clientHeight;
  const boxes = rows.map((row) => row.getBoundingClientRect());
  const shows = boxes.map(({ top, bottom }) => bottom > page && top < end);
  const [first, last] = [shows.indexOf(true), shows.lastIndexOf(true)];
  const [above, below] = [boxes[first], boxes[last]];
  const at = next.indexOf(names[first] ?? "");
  if (above && below) {
    const same = names.slice(first, last + 1).every((name, n) => {
      const grew = (will.get(name) ?? 0) - (was.get(name) ?? 0);
      return next[at + n] === name && Math.abs(grew) < 0.5;
    });
    if (at < 0 || !same) return null;
    // The list's own start or end shows, so a row put there would too.
    if (first === 0 && above.top > page && at > 0) return null;
    const ends = at + last - first === next.length - 1;
    if (last === rows.length - 1 && below.bottom < end && !ends) return null;
  }

  // How far down each goes, and then how far Hum can scroll to make up for it.
  const goes = (row: string) =>
    grows.over +
    sum(will, next.slice(0, next.indexOf(row))) -
    sum(was, names.slice(0, names.indexOf(row)));
  const taller = grows.over + sum(will, next) - sum(was, names) + grows.under;
  const { bottom } = section.getBoundingClientRect();
  const room = bottom - lastIn(section).getBoundingClientRect().bottom;
  const pad = Number.parseFloat(getComputedStyle(section).paddingBottom) || 0;
  // Beside a taller part of the page the list has room of its own to fill.
  const spare = Math.max(0, room - pad);
  const grown = spare > 0 ? Math.max(0, taller - spare) : taller;
  /** How far down the page what they are on goes. */
  const moves = (on: Mark, el: Element) => {
    if ("row" in on) return goes(on.row);
    if (!section.contains(el)) return 0;
    const row = rows[0];
    const under =
      row && row.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING;
    if (under) return taller - grows.under;
    // Only what starts below the part that grows goes with the rows.
    const end = grows.from?.getBoundingClientRect().bottom ?? Infinity;
    return topOf(el) >= end - 0.5 ? grows.over : 0;
  };
  const down = area.scrollTop;
  const most = area.scrollHeight - area.clientHeight;
  const ending = most > 0 ? most + grown : bottom + grown - end;
  const el = mark && ("row" in mark ? rowOf(section, mark.row) : mark.el);
  if (mark && above && !el?.isConnected) return null;
  const by = mark && el ? topOf(el) - mark.top + moves(mark, el) : 0;
  const scrolls = Math.max(0, Math.min(ending, down + by)) - down;
  if (above && Math.abs(goes(names[first] ?? "") - scrolls) >= 0.5) return null;
  return scrolls;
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

/** The keys that scroll a page: up (-1) or down (1). */
const KEYS: { readonly [key: string]: number } = {
  ArrowUp: -1,
  PageUp: -1,
  Home: -1,
  ArrowDown: 1,
  PageDown: 1,
  End: 1,
};
/** These have a use of their own for the keys that scroll a page. */
const OWN_KEYS =
  "input,select,textarea,[contenteditable],[role=slider],[role=radio],[role=spinbutton]";
/** Which way a key scrolls the page: up, down, or not at all. */
function keyGoes({ key, shiftKey, target }: KeyboardEvent): number {
  const on = target instanceof Element ? target : null;
  if (on?.closest(OWN_KEYS)) return 0;
  if (key !== " ") return KEYS[key] ?? 0;
  if (on?.closest("button") || on?.closest("a")) return 0;
  return shiftKey ? -1 : 1;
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
 * Hears when a person starts to scroll the page, with a wheel, a finger or a
 * key, before it has moved. It never says how far, or where that ends. Only
 * `hasMoved` tells of a scroll the page hasn't heard of.
 *
 * While it listens each scroll waits for the page, so stop it once it's told.
 */
export function onPersonScroll(
  section: () => HTMLElement | null,
  scrolls: () => void,
): () => void {
  let finger: { x: number; y: number } | null = null;
  const acts = (way: number, { target }: Event) => {
    const area = areaOf(section());
    if (area && goesTo(area, target, way)) scrolls();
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
  };
  // Not passive: the browser then asks before it scrolls, so the page can't
  // move before this has heard. It never says no.
  const all = { capture: true, passive: false };
  for (const type in hear)
    window.addEventListener(type, hear[type] as EventListener, all);
  return () => {
    for (const type in hear)
      window.removeEventListener(type, hear[type] as EventListener, all);
  };
}

/**
 * The row a notice comes right after, or null for before them all: the one the
 * person is on, so it is the next stop for Tab and every row keeps its own.
 * With nothing focused it is the last row before those that show.
 */
export function noticeAfter(section: HTMLElement | null): string | null {
  const area = areaOf(section);
  const rows = rowsOf(section);
  const { activeElement: el, body } = document;
  const on = el && el !== body && section?.contains(el) ? el : null;
  const inRow = on ? rows.findIndex((row) => row.contains(on)) : -1;
  const shown = area ? rows.findIndex((row) => shows(area, row)) : -1;
  const isPast = (row: HTMLElement) =>
    on !== null &&
    (row.compareDocumentPosition(on) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  const at =
    inRow >= 0
      ? inRow
      : on
        ? rows.filter(isPast).length - 1
        : Math.max(shown, 0) - 1;
  const row = rows[at];
  return row ? nameOf(row) : null;
}

export type Edge = "top" | "bottom";
/**
 * The edge of the page a notice lies at: the foot, or the top while it would
 * cover what has focus there. Focus on its own button leaves it where it is.
 */
export function noticeEdge(
  section: HTMLElement | null,
  button: Element | null,
  height: number,
  was: Edge,
): Edge {
  const area = areaOf(section);
  const { activeElement: el, body } = document;
  if (!area || !el || el === body || !section?.contains(el)) return "bottom";
  if (el === button) return was;
  const start = area === document.scrollingElement ? 0 : topOf(area);
  const end = Math.min(window.innerHeight, start + area.clientHeight);
  const { top, bottom } = el.getBoundingClientRect();
  const covered = top < end && bottom > end - height;
  return covered && top >= Math.max(0, start) + height ? "top" : "bottom";
}

/** How high the notice is, as the bar in `.wkr-held` has it. */
const NOTICE = 48;

/** The edge the notice is at, for as long as it shows. */
export function useNoticeEdge(
  isThere: boolean,
  section: RefObject<HTMLElement | null>,
  button: RefObject<HTMLElement | null>,
): Edge {
  const [edge, setEdge] = useState<Edge>("bottom");
  useLayoutEffect(() => {
    if (!isThere) return;
    const look = () =>
      setEdge((was) =>
        noticeEdge(section.current, button.current, NOTICE, was),
      );
    look();
    const all = { capture: true, passive: true };
    // Not when focus leaves: a press on the notice itself does that first, and
    // the button would go from under it.
    const heard = ["scroll", "focusin", "resize"];
    for (const type of heard) window.addEventListener(type, look, all);
    return () => {
      for (const type of heard) window.removeEventListener(type, look, all);
    };
  }, [isThere, section, button]);
  return edge;
}
