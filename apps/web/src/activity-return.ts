import type { RequestSource } from "./request-ways-in-model.ts";

// Going back (web, #768; DESIGN.md › Ways into a request from a work order
// or an asset (#764) › Going back). Opening a request from work order or
// asset Activity stamps the tab's current history entry with where the link
// was and pushes one entry for the request. The URL never changes. Browser
// Back, the source crumb and S5 `Back` all traverse to the stamped entry,
// whose page is rebuilt (access checked again) and put back at the link.

/** The link that was opened: by event and carried run, never row or label. */
export type ActivityAnchor =
  | { kind: "carried"; requestId: string; commentIds: readonly string[] }
  | { kind: "entry"; requestId: string; entryId: string };

/** Where in a record's Activity a request was opened. */
export interface ActivityPlace {
  /** The selected Kind; null is All. */
  kind: string | null;
  anchor: ActivityAnchor;
  /** The link's top below the visible top of its scrolling area, in px. */
  offset: number;
  /** That scrolling area's scroll, for when the link is gone. */
  scrollTop: number;
}

/** A pending return to a source record's Activity. */
export interface ActivityReturn extends ActivityPlace {
  id: number;
  table: RequestSource["table"];
  recordId: string;
}

export type HumEntry =
  | { at: "source"; source: RequestSource; place: ActivityPlace }
  | { at: "request"; requestId: string; source: RequestSource };

/** A history entry Hum stamped: this Shell's token, its site and its place in the tab. */
export interface Stamp {
  token: string;
  siteId: string;
  idx: number;
  entry: HumEntry;
}

const KEY = "humReturn";

export function stampState(stamp: Stamp): Record<string, unknown> {
  return { [KEY]: stamp };
}

const isText = (v: unknown): v is string => typeof v === "string";
const isNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null;

function sourceOf(v: unknown): RequestSource | null {
  if (!isObject(v)) return null;
  const { table, recordId, label } = v;
  if (table !== "work_order" && table !== "asset") return null;
  if (!isText(recordId) || !isText(label)) return null;
  return { table, recordId, label };
}

function anchorOf(v: unknown): ActivityAnchor | null {
  if (!isObject(v) || !isText(v.requestId)) return null;
  if (
    v.kind === "carried" &&
    Array.isArray(v.commentIds) &&
    v.commentIds.every(isText)
  )
    return {
      kind: "carried",
      requestId: v.requestId,
      commentIds: v.commentIds,
    };
  if (v.kind === "entry" && isText(v.entryId))
    return { kind: "entry", requestId: v.requestId, entryId: v.entryId };
  return null;
}

function placeOf(v: unknown): ActivityPlace | null {
  if (!isObject(v)) return null;
  const anchor = anchorOf(v.anchor);
  if (!anchor || !isNumber(v.offset) || !isNumber(v.scrollTop)) return null;
  if (v.kind !== null && !isText(v.kind)) return null;
  return { kind: v.kind, anchor, offset: v.offset, scrollTop: v.scrollTop };
}

/**
 * The stamp on a history entry, only when this Shell (`token`) wrote it at
 * the open site. Anything else is stale: another sign-in, another site, or
 * not Hum's, and never reopens anything.
 */
export function readStamp(
  state: unknown,
  token: string,
  siteId: string,
): Stamp | null {
  const raw = isObject(state) ? state[KEY] : null;
  if (!isObject(raw) || raw.token !== token || raw.siteId !== siteId)
    return null;
  if (!isNumber(raw.idx) || !isObject(raw.entry)) return null;
  const source = sourceOf(raw.entry.source);
  if (!source) return null;
  const stamp = { token, siteId, idx: raw.idx };
  if (raw.entry.at === "source") {
    const place = placeOf(raw.entry.place);
    return place ? { ...stamp, entry: { at: "source", source, place } } : null;
  }
  if (raw.entry.at === "request" && isText(raw.entry.requestId))
    return {
      ...stamp,
      entry: { at: "request", requestId: raw.entry.requestId, source },
    };
  return null;
}

/** The two stamps an open from Activity writes: the source in place, then the request. */
export function openStamps(
  here: number | null,
  token: string,
  siteId: string,
  source: RequestSource,
  place: ActivityPlace,
  requestId: string,
): { source: Stamp; request: Stamp } {
  const idx = here ?? 0;
  return {
    source: { token, siteId, idx, entry: { at: "source", source, place } },
    request: {
      token,
      siteId,
      idx: idx + 1,
      entry: { at: "request", requestId, source },
    },
  };
}

/**
 * What a `popstate` does. `here` is the entry Hum shows; `passing` the entry
 * a confirmed move is on its way to; `asking` whether the leave dialog is
 * open; `guarded` whether the page shown asks before it is left.
 *  - ignore: not Hum's entry, or the step back after a held move
 *  - apply: show the entry's page
 *  - hold: step back to `here`; the open dialog stays as it is
 *  - ask: step back to `here` and ask before going on
 */
export function popStep(now: {
  here: number | null;
  to: Stamp | null;
  passing: number | null;
  asking: boolean;
  guarded: boolean;
}): "ignore" | "apply" | "hold" | "ask" {
  const { here, to } = now;
  if (to === null || here === null) return "ignore";
  if (to.idx === here) return "ignore";
  if (now.passing === to.idx) return "apply";
  if (now.asking) return "hold";
  return now.guarded ? "ask" : "apply";
}

/** A line of Activity as far as its link goes (`CommentActivityItem`). */
export type AnchorLine =
  | {
      kind: "carried";
      from: { request_id: string };
      comments: readonly { id: string }[];
    }
  | { kind: "entry"; entry: { id: string; request?: { id: string } | null } }
  | { kind: "comment" };

/** Whether a line shows a link to a request (#764): the order links show in. */
export function linksTo(line: AnchorLine): boolean {
  return (
    line.kind === "carried" || (line.kind === "entry" && !!line.entry.request)
  );
}

export function anchorFor(line: AnchorLine): ActivityAnchor | null {
  if (line.kind === "carried")
    return {
      kind: "carried",
      requestId: line.from.request_id,
      commentIds: line.comments.map((c) => c.id),
    };
  if (line.kind === "entry" && line.entry.request)
    return {
      kind: "entry",
      requestId: line.entry.request.id,
      entryId: line.entry.id,
    };
  return null;
}

/**
 * The anchor's link among the lines' links, counted in the order they
 * show, or -1. A carried run is the run from the same request holding any
 * of the run's comments, so a newer comment or a withdrawn one doesn't lose it.
 */
export function findAnchor(
  lines: readonly AnchorLine[],
  anchor: ActivityAnchor,
): number {
  const linked = lines.filter(linksTo);
  return linked.findIndex((line) =>
    anchor.kind === "carried"
      ? line.kind === "carried" &&
        line.from.request_id === anchor.requestId &&
        line.comments.some((c) => anchor.commentIds.includes(c.id))
      : line.kind === "entry" && line.entry.id === anchor.entryId,
  );
}

/**
 * The next step of a return once Activity shows: put the link back, wait for
 * the list (a failed load waits for `Try again` or the connection), load the
 * next older page, or fall back when the whole list is in and the link is gone.
 */
export function restoreStep(now: {
  found: boolean;
  loading: boolean;
  failed: boolean;
  hasMore: boolean;
  more: "idle" | "loading" | "failed";
}): "place" | "wait" | "more" | "fallback" {
  if (now.loading) return "wait";
  if (now.found) return "place";
  if (now.failed) return "wait";
  if (now.hasMore) return now.more === "idle" ? "more" : "wait";
  return "fallback";
}

/** The Kind to return to: the one picked, even at 0, or All when it no longer exists. */
export function returnKind(
  kind: string | null,
  kinds: readonly string[],
): string | null {
  return kind !== null && kinds.includes(kind) ? kind : null;
}

const clamp = (n: number, low: number, high: number) =>
  Math.min(Math.max(n, low), Math.max(low, high));

/**
 * The scroll that puts a link `offset` below the visible top again, within
 * the area's scroll bounds. A narrower or shorter area keeps the whole link
 * in view.
 */
export function scrollFor(now: {
  scrollTop: number;
  /** The link's top below the visible top now. */
  linkTop: number;
  linkHeight: number;
  offset: number;
  clientHeight: number;
  scrollHeight: number;
}): number {
  const offset = clamp(
    now.offset,
    0,
    now.clientHeight - Math.min(now.linkHeight, now.clientHeight),
  );
  return clamp(
    now.scrollTop + now.linkTop - offset,
    0,
    now.scrollHeight - now.clientHeight,
  );
}

interface Band {
  top: number;
  bottom: number;
}

/**
 * How far to scroll so a sticky bar no longer covers the link: down past a
 * bar pinned above it, up from one pinned below. 0 when nothing covers it.
 */
export function clearOf(link: Band, cover: Band, gap = 8): number {
  if (cover.bottom <= link.top || cover.top >= link.bottom) return 0;
  const above = cover.top + cover.bottom < link.top + link.bottom;
  return above
    ? -(cover.bottom - link.top + gap)
    : link.bottom - cover.top + gap;
}

/**
 * The surviving link to focus when the original is gone: of those in view,
 * the one nearest where the original sat. -1 when none is in view.
 */
export function nearestLink(
  links: readonly Band[],
  view: Band,
  offset: number,
): number {
  let best = -1;
  let distance = Number.POSITIVE_INFINITY;
  links.forEach((link, i) => {
    if (link.top < view.top || link.bottom > view.bottom) return;
    const d = Math.abs(link.top - view.top - offset);
    if (d < distance) {
      best = i;
      distance = d;
    }
  });
  return best;
}

/** A focused control, told apart from its look-alikes on the page by count. */
export interface FocusMark {
  tag: string;
  role: string;
  label: string;
  nth: number;
}

export interface Focusable {
  tag: string;
  role: string;
  label: string;
}

const same = (a: Focusable, b: Focusable) =>
  a.tag === b.tag && a.role === b.role && a.label === b.label;

export function focusMark(
  all: readonly Focusable[],
  at: number,
): FocusMark | null {
  const it = all[at];
  if (!it) return null;
  return { ...it, nth: all.slice(0, at).filter((o) => same(o, it)).length };
}

/** The control a mark names, if it is still on the page, or -1. */
export function findMark(all: readonly Focusable[], mark: FocusMark): number {
  let seen = 0;
  for (let i = 0; i < all.length; i++) {
    const it = all[i];
    if (!it || !same(it, mark)) continue;
    if (seen === mark.nth) return i;
    seen++;
  }
  return -1;
}

/** The request view as it was left: each scrolling area's scroll and the focused control. */
export interface RequestPlace {
  scrolls: readonly { key: string; top: number }[];
  focus: FocusMark | null;
}

/** How the request view lands: its heading on a first open, as it was left on a repeat visit. */
export type RequestArrival =
  | { kind: "heading" }
  | { kind: "revisit"; place: RequestPlace };
