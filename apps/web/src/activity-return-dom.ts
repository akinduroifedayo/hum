import {
  type ActivityPlace,
  clearOf,
  type Focusable,
  type FocusMark,
  findMark,
  focusMark,
  nearestEntry,
  type RequestArrival,
  type RequestPlace,
  scrollFor,
} from "./activity-return.ts";

// The page side of Going back (#768): measuring where a link sat, putting it
// back there and putting the request view back as it was left. The rules
// these follow are in activity-return.ts, which the tests cover.

/** The links to requests in a record's Activity, after its head row, in reading order. */
export function activityLinks(head: HTMLElement): HTMLElement[] {
  const box = head.parentElement;
  if (!box) return [];
  return [...box.querySelectorAll<HTMLElement>(".request-way-in")].filter(
    (link) =>
      head.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
}

const scrolls = (el: Element) =>
  /(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY) &&
  el.scrollHeight > el.clientHeight;

/** The area that scrolls `el`: its nearest scrolling ancestor, else the page. */
export function scrollParent(el: Element): Element {
  for (let at = el.parentElement; at; at = at.parentElement)
    if (scrolls(at)) return at;
  return document.scrollingElement ?? document.documentElement;
}

const isPage = (area: Element) =>
  area === document.scrollingElement || area === document.documentElement;

/** The visible top and bottom of a scrolling area, on screen. */
function viewOf(area: Element): { top: number; bottom: number } {
  if (isPage(area)) return { top: 0, bottom: window.innerHeight };
  const box = area.getBoundingClientRect();
  return { top: box.top, bottom: box.top + area.clientHeight };
}

/** Where a link sits when it is opened: its offset below the visible top, and the area's scroll. */
export function placeOfLink(
  link: HTMLElement,
): Pick<ActivityPlace, "offset" | "scrollTop"> {
  const area = scrollParent(link);
  return {
    offset: Math.round(link.getBoundingClientRect().top - viewOf(area).top),
    scrollTop: Math.round(area.scrollTop),
  };
}

function scrollLinkTo(link: HTMLElement, area: Element, offset: number) {
  const box = link.getBoundingClientRect();
  area.scrollTop = scrollFor({
    scrollTop: area.scrollTop,
    linkTop: box.top - viewOf(area).top,
    linkHeight: box.height,
    offset,
    clientHeight: isPage(area) ? window.innerHeight : area.clientHeight,
    scrollHeight: area.scrollHeight,
  });
}

const pinned = (el: Element) => {
  const { position } = getComputedStyle(el);
  return position === "sticky" || position === "fixed";
};

/** Scrolls the link out from under a sticky bar (a pinned composer, an action bar). */
function clearSticky(link: HTMLElement, area: Element) {
  const box = link.getBoundingClientRect();
  const x = box.left + Math.min(box.width / 2, 24);
  for (const y of [box.top + 2, box.bottom - 2]) {
    let hit = document.elementFromPoint(x, y);
    if (!hit || link.contains(hit) || hit.contains(link)) continue;
    while (hit && hit !== area && !pinned(hit)) hit = hit.parentElement;
    if (!hit || hit === area) continue;
    const delta = clearOf(box, hit.getBoundingClientRect());
    if (delta !== 0) {
      area.scrollTop += delta;
      return;
    }
  }
}

/**
 * Keeps a placed link where it was put while late rows and pictures settle,
 * until the reader scrolls, points, touches or types.
 */
function holdPlace(link: HTMLElement, area: Element, offset: number) {
  const until = performance.now() + 1200;
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const type of STOPS) window.removeEventListener(type, stop, true);
  };
  const tick = () => {
    if (!link.isConnected || performance.now() > until) return stop();
    const now = link.getBoundingClientRect().top - viewOf(area).top;
    if (Math.abs(now - offset) > 1) scrollLinkTo(link, area, offset);
    frame = requestAnimationFrame(tick);
  };
  for (const type of STOPS)
    window.addEventListener(type, stop, { capture: true, passive: true });
  frame = requestAnimationFrame(tick);
}

/** Whether `el` is in one of Activity's own failed states, beside its head. */
export function inActivityRetry(el: EventTarget | null): boolean {
  if (!(el instanceof Element)) return false;
  const state = el.closest(
    '.at-rail-failed, .audit-activity-more[role="alert"], .comment-state, .state-failed',
  );
  return !!state?.parentElement?.querySelector(":scope > .audit-activity-head");
}

/** What the reader does that ends a pending return or a held place. */
export const STOPS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/** Puts the opened link back at its height, clear of sticky bars, and focuses it without scrolling. */
export function placeLink(link: HTMLElement, offset: number) {
  const area = scrollParent(link);
  scrollLinkTo(link, area, offset);
  clearSticky(link, area);
  link.focus({ preventScroll: true });
  const settled = link.getBoundingClientRect().top - viewOf(area).top;
  holdPlace(link, area, settled);
}

/**
 * The entries of a record's Activity, after its head row, in reading order:
 * one per line, a carried run whole. Under `Comments` the lines sit beside
 * the head rather than in its list.
 */
function activityEntries(head: HTMLElement): HTMLElement[] {
  const box = head.parentElement;
  if (!box) return [];
  return [
    ...box.querySelectorAll<HTMLElement>(
      ".audit-activity > li, :scope > .comment-row, :scope > div:has(> .comment-carried)",
    ),
  ].filter(
    (entry) =>
      head.compareDocumentPosition(entry) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
}

const focusOn = (el: HTMLElement) => {
  if (!el.matches("a[href], button, [tabindex]")) el.tabIndex = -1;
  el.focus({ preventScroll: true });
};

/**
 * The link is gone: the old scroll, clamped, then focus on the nearest
 * entry still in view (its request link, if it has one), else the Activity
 * tab (or heading) above the list.
 */
export function placeNearest(head: HTMLElement, place: ActivityPlace) {
  const area = scrollParent(head);
  area.scrollTop = Math.min(
    place.scrollTop,
    Math.max(0, area.scrollHeight - area.clientHeight),
  );
  const entries = activityEntries(head);
  const entry =
    entries[
      nearestEntry(
        entries.map((e) => e.getBoundingClientRect()),
        viewOf(area),
        place.offset,
      )
    ];
  if (entry) {
    focusOn(entry.querySelector<HTMLElement>(".request-way-in") ?? entry);
    return;
  }
  focusActivityHeading(head);
}

/** Focus on the Activity tab (or heading) above the list. */
function focusActivityHeading(head: HTMLElement) {
  // i18n-ignore: a CSS selector
  const rail = head.closest("section, aside");
  const heading =
    rail?.querySelector<HTMLElement>(
      '.rail-tabs [role="radio"][aria-checked="true"]',
    ) ?? rail?.querySelector<HTMLElement>("h2");
  if (heading) focusOn(heading);
}

/**
 * A return waiting on a failed load: Activity's head at the top of the view,
 * its failure and `Try again` below it, and focus on the Activity tab (or
 * heading). The return stays, so `Try again` or the connection resumes it.
 */
export function placeHead(head: HTMLElement) {
  const area = scrollParent(head);
  scrollLinkTo(head, area, 0);
  clearSticky(head, area);
  focusActivityHeading(head);
}

/**
 * Selects a work order's `Activity · N` tab before the page paints. The
 * tab's state lives in WorkOrdersPage (Lane B, #881), which a return can't
 * set; pressing the tab is what the reader would do.
 */
export function selectWorkOrderActivityTab() {
  const tabs = document.querySelectorAll<HTMLElement>(
    '.wo-rail-in-page .rail-tabs [role="radio"], .wo-rail-in-sheet .rail-tabs [role="radio"]',
  );
  const activity = tabs[1];
  if (activity && activity.getAttribute("aria-checked") !== "true")
    activity.click();
}

const FOCUSABLE =
  'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';

function focusables(page: Element): { els: HTMLElement[]; all: Focusable[] } {
  const els = [...page.querySelectorAll<HTMLElement>(FOCUSABLE)];
  return {
    els,
    all: els.map((el) => ({
      tag: el.tagName,
      role: el.getAttribute("role") ?? "",
      label: (el.getAttribute("aria-label") ?? el.textContent ?? "")
        .trim()
        .slice(0, 120),
    })),
  };
}

function scrollAreas(page: Element): { key: string; el: Element }[] {
  const seen = new Map<string, number>();
  const areas: { key: string; el: Element }[] = [];
  const add = (el: Element, name: string) => {
    const n = seen.get(name) ?? 0;
    seen.set(name, n + 1);
    areas.push({ key: `${name}#${n}`, el });
  };
  const doc = document.scrollingElement;
  if (doc) add(doc, "page");
  for (const el of [page, ...page.querySelectorAll("*")])
    if (/(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY))
      add(el, `${el.tagName}.${el.className}`);
  return areas;
}

/** The request view as the reader leaves it, or null when it isn't showing. */
export function requestPlace(): RequestPlace | null {
  const page = document.querySelector(".rv-page");
  if (!page) return null;
  const { els, all } = focusables(page);
  const active = document.activeElement;
  const at = active instanceof HTMLElement ? els.indexOf(active) : -1;
  return {
    scrolls: scrollAreas(page)
      .filter((a) => a.el.scrollTop > 0)
      .map((a) => ({ key: a.key, top: Math.round(a.el.scrollTop) })),
    focus: at < 0 ? null : focusMark(all, at),
  };
}

function focusHeading(page: Element) {
  const heading = page.querySelector<HTMLElement>("h1");
  if (!heading) return;
  if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

function focusMarked(page: Element, mark: FocusMark | null): boolean {
  if (!mark) return false;
  const { els, all } = focusables(page);
  const el = els[findMark(all, mark)];
  if (!el) return false;
  el.focus({ preventScroll: true });
  return true;
}

/**
 * Lands a request opened from Activity: its heading on a first open (S1's
 * `Loading request`, then the request text); on a repeat visit its scroll
 * and the control that had focus, if still there, else the heading. Scrolls
 * are held while the page settles, until the reader scrolls, points,
 * touches or types.
 */
export function landRequest(arrival: RequestArrival, loaded: boolean) {
  const page = document.querySelector(".rv-page");
  if (!page) return () => {};
  if (arrival.kind === "heading" || !loaded) {
    focusHeading(page);
    return () => {};
  }
  const { scrolls: wanted, focus } = arrival.place;
  const put = () => {
    const areas = new Map(scrollAreas(page).map((a) => [a.key, a.el]));
    for (const { key, top } of wanted) {
      const el = areas.get(key);
      if (el && Math.abs(el.scrollTop - top) > 1) el.scrollTop = top;
    }
  };
  put();
  // A control whose words are still loading (a tab's count) takes focus
  // once they match; the heading holds it until then.
  let focused = focusMarked(page, focus);
  if (!focused) focusHeading(page);
  const until = performance.now() + 1200;
  let frame = requestAnimationFrame(function tick() {
    if (performance.now() > until) return stop();
    put();
    if (!focused) focused = focusMarked(page, focus);
    frame = requestAnimationFrame(tick);
  });
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const type of STOPS) window.removeEventListener(type, stop, true);
  };
  for (const type of STOPS)
    window.addEventListener(type, stop, { capture: true, passive: true });
  return stop;
}
